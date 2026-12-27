pub mod commands;
pub mod daemon;
pub mod lifecycle;
pub mod menu;
pub mod open_targets;
pub mod platform;
pub mod prefs;
pub mod security;
pub mod tray;
pub mod updater;

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use maltor_contract::desktop::{
    DESKTOP_ZOOM_FACTOR_DEFAULT, DesktopOpenTarget, DesktopThemeSource,
};
use tauri::webview::NewWindowResponse;
use tauri::{Emitter, Manager, RunEvent, Theme, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_window_state::{StateFlags, WindowExt as WindowStateExt};

use crate::commands::{
    BridgeInitConfig, EVENT_FULLSCREEN_CHANGE, EVENT_NATIVE_THEME_CHANGE,
    EVENT_WINDOW_FOCUS_CHANGE, MAIN_WINDOW_LABEL, SharedOpenTargetQueue, ShellAppState,
    build_bridge_init_script, dispatch_open_targets, enqueue_open_targets_in_queue,
    focus_and_route_notification_click, lock_unpoisoned, request_app_quit, reveal_main_window_once,
    theme_source_to_tauri,
};
use crate::daemon::DesktopDaemonManager;
use crate::lifecycle::CloseAction;
use crate::open_targets::{OpenTargetQueue, extract_file_path_targets_from_args};
use crate::platform::{
    hex_to_tauri_color, host_bridge_platform, host_draggable_titlebar,
    host_menu_owns_workspace_shortcuts, host_titlebar_inset,
};
use crate::prefs::ShellPreferences;
use crate::security::{
    WebviewNavigationDecision, classify_webview_navigation, classify_webview_popup,
    parse_open_target,
};

const DEFAULT_WINDOW_WIDTH: f64 = 1280.0;
const DEFAULT_WINDOW_HEIGHT: f64 = 820.0;
const MIN_WINDOW_WIDTH: f64 = 720.0;
const MIN_WINDOW_HEIGHT: f64 = 480.0;
const WINDOW_REVEAL_FALLBACK_TIMEOUT: Duration = Duration::from_millis(2000);

/// Launches the Tauri v2 thin native desktop shell.
pub fn run() -> Result<(), Box<dyn std::error::Error>> {
    let _ = tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info")),
        )
        .try_init();

    // Manage the open-target queue before registering single-instance so a second launch
    // arriving while `.setup()` awaits daemon startup safely buffers targets without panicking.
    let open_targets: SharedOpenTargetQueue = Arc::new(Mutex::new(OpenTargetQueue::new()));
    let setup_open_targets = Arc::clone(&open_targets);

    // Register single-instance first (DI-01 / DI-02) before all other plugins.
    let app = tauri::Builder::default()
        .manage(open_targets)
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            let cwd_path = if cwd.trim().is_empty() {
                None
            } else {
                Some(PathBuf::from(cwd))
            };
            // `deep-link` feature forwards `maltor://` URLs to `on_open_url`; extract only file paths here.
            let targets =
                extract_file_path_targets_from_args(&args, cwd_path.as_deref(), |p| p.exists());
            if targets.is_empty() {
                crate::commands::show_and_focus_main_window(app);
            } else {
                dispatch_open_targets(app, targets);
            }
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::all() - StateFlags::VISIBLE)
                .build(),
        )
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(move |app| {
            let config_dir = app
                .path()
                .app_config_dir()
                .unwrap_or_else(|_| PathBuf::from(".maltor-shell"));
            let initial_prefs = ShellPreferences::load(&config_dir);

            let daemon = tauri::async_runtime::block_on(DesktopDaemonManager::start_default())
                .map_err(|err| -> Box<dyn std::error::Error> { Box::new(err) })?;
            tracing::info!(
                ownership = ?daemon.ownership(),
                base_url = %daemon.credentials().base_url,
                "local daemon ready for desktop shell"
            );

            let state = ShellAppState::with_open_targets(
                daemon,
                config_dir,
                initial_prefs.clone(),
                Arc::clone(&setup_open_targets),
            );
            app.manage(state);

            let app_handle = app.handle().clone();
            build_main_window(&app_handle, &initial_prefs)?;

            menu::setup_app_menu(&app_handle)?;
            app.on_menu_event(|app, event| {
                menu::handle_menu_event(app, event.id().as_ref());
            });

            if let Err(err) = tray::setup_tray(&app_handle) {
                tracing::warn!(error = %err, "system tray unavailable in this environment");
            }

            let notif_handle = app_handle.clone();
            if let Err(err) = app.notification().on_action(move |action| {
                if action.action_id() == "tap" {
                    let route = action
                        .notification()
                        .and_then(|n| n.extra().get("route"))
                        .and_then(|v| v.as_str())
                        .map(ToOwned::to_owned);
                    if let Err(err) = focus_and_route_notification_click(&notif_handle, route) {
                        tracing::warn!(error = %err, "failed to route notification click");
                    }
                }
            }) {
                tracing::warn!(error = %err, "notification action handler unavailable");
            }

            // Register deep-link listener and collect cold-launch URLs / CLI paths (DI-02).
            let deep_link_handle = app_handle.clone();
            app.deep_link().on_open_url(move |event| {
                let targets = event
                    .urls()
                    .into_iter()
                    .filter_map(|url| parse_open_target(url.as_str(), None, |p| p.exists()))
                    .filter(|target| matches!(target, DesktopOpenTarget::Url { .. }))
                    .collect::<Vec<_>>();
                dispatch_open_targets(&deep_link_handle, targets);
            });

            let mut cold_targets = Vec::new();
            if let Ok(Some(urls)) = app.deep_link().get_current() {
                for url in urls {
                    if let Some(target @ DesktopOpenTarget::Url { .. }) =
                        parse_open_target(url.as_str(), None, |p| p.exists())
                    {
                        cold_targets.push(target);
                    }
                }
            }
            let cli_args: Vec<String> = std::env::args().collect();
            let cwd = std::env::current_dir().ok();
            cold_targets.extend(extract_file_path_targets_from_args(
                &cli_args,
                cwd.as_deref(),
                |p| p.exists(),
            ));
            if !cold_targets.is_empty() {
                enqueue_open_targets_in_queue(&app_handle, &setup_open_targets, cold_targets);
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::shell_window_ready,
            commands::shell_get_local_daemon_credentials,
            commands::shell_pick_directory,
            commands::shell_open_external,
            commands::shell_set_theme_source,
            commands::shell_get_native_theme_should_use_dark,
            commands::shell_get_fullscreen_state,
            commands::shell_is_window_focused,
            commands::shell_should_suppress_notification,
            commands::shell_focus_and_route_notification_click,
            commands::shell_show_notification,
            commands::shell_set_badge_count,
            commands::shell_set_progress_bar,
            commands::shell_confirm_dialog,
            commands::shell_get_login_item_settings,
            commands::shell_set_login_item_settings,
            commands::shell_set_document_state,
            commands::shell_report_before_quit_status,
            commands::shell_set_zoom_factor,
            commands::shell_open_target_ready,
            commands::shell_open_target_not_ready,
        ])
        .build(tauri::generate_context!())?;

    app.run(|app_handle, event| match event {
        RunEvent::ExitRequested { api, code, .. } => {
            if code.is_none()
                && let Some(state) = app_handle.try_state::<ShellAppState>()
                && !lock_unpoisoned(&state.quit_coordinator).is_quitting()
            {
                api.prevent_exit();
                request_app_quit(app_handle);
            }
        }
        RunEvent::Exit => {
            if let Some(state) = app_handle.try_state::<ShellAppState>() {
                let daemon = state.daemon.clone();
                let _ = tauri::async_runtime::block_on(daemon.shutdown());
            }
        }
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => {
            crate::commands::show_and_focus_main_window(app_handle);
        }
        #[cfg(any(target_os = "macos", target_os = "ios"))]
        RunEvent::Opened { urls } => {
            // `tauri-plugin-deep-link` owns `maltor://` URLs; convert only `file://` URLs here.
            let targets = urls
                .into_iter()
                .filter(|url| url.scheme() == "file")
                .filter_map(|url| {
                    url.to_file_path()
                        .ok()
                        .and_then(|p| p.to_str().map(ToOwned::to_owned))
                        .and_then(|raw| parse_open_target(&raw, None, |p| p.exists()))
                })
                .filter(|target| matches!(target, DesktopOpenTarget::Path { .. }))
                .collect::<Vec<_>>();
            dispatch_open_targets(app_handle, targets);
        }
        _ => {}
    });

    Ok(())
}

fn build_main_window(app: &tauri::AppHandle, prefs: &ShellPreferences) -> tauri::Result<()> {
    let initial_theme = theme_source_to_tauri(prefs.theme_source);
    let initial_dark = matches!(prefs.theme_source, DesktopThemeSource::Dark);
    let initial_bg = prefs.resolve_background_color(initial_dark);

    let init_script = build_bridge_init_script(BridgeInitConfig {
        platform: host_bridge_platform(),
        is_packaged: !cfg!(debug_assertions),
        initial_zoom_factor: prefs.zoom_factor,
        titlebar_inset: host_titlebar_inset(),
        draggable_titlebar: host_draggable_titlebar(),
        initial_fullscreen: false,
        initial_window_focused: true,
        menu_owns_workspace_shortcuts: host_menu_owns_workspace_shortcuts(),
    });

    let nav_app = app.clone();
    let new_window_app = app.clone();
    let allowed_dev_origin = if cfg!(debug_assertions) {
        app.config().build.dev_url.clone()
    } else {
        None
    };

    // Disable Tauri native drop handler (WQ-04) so HTML5 Drag-and-Drop works on Windows WebView2,
    // and never override additional_browser_args (WQ-12).
    let builder = WebviewWindowBuilder::new(app, MAIN_WINDOW_LABEL, WebviewUrl::default())
        .title("Maltor")
        .inner_size(DEFAULT_WINDOW_WIDTH, DEFAULT_WINDOW_HEIGHT)
        .min_inner_size(MIN_WINDOW_WIDTH, MIN_WINDOW_HEIGHT)
        .visible(false)
        .disable_drag_drop_handler()
        .background_color(hex_to_tauri_color(&initial_bg))
        .theme(initial_theme)
        .initialization_script(init_script)
        .on_navigation(move |url| {
            match classify_webview_navigation(url, allowed_dev_origin.as_ref()) {
                WebviewNavigationDecision::AllowInternal => true,
                WebviewNavigationDecision::OpenExternal(validated) => {
                    if let Err(err) = nav_app.opener().open_url(&validated, None::<&str>) {
                        tracing::warn!(error = %err, "failed to open intercepted external URL");
                    }
                    false
                }
                WebviewNavigationDecision::Deny => false,
            }
        })
        .on_new_window(move |url, _features| {
            if let WebviewNavigationDecision::OpenExternal(validated) = classify_webview_popup(&url)
                && let Err(err) = new_window_app.opener().open_url(&validated, None::<&str>)
            {
                tracing::warn!(error = %err, "failed to open intercepted popup URL");
            }
            NewWindowResponse::Deny
        });

    #[cfg(target_os = "macos")]
    let builder = {
        let (tl_x, tl_y) = platform::mac_traffic_light_position();
        builder
            .title_bar_style(tauri::TitleBarStyle::Overlay)
            .hidden_title(true)
            .traffic_light_position(tauri::LogicalPosition::new(tl_x, tl_y))
            .allow_link_preview(false)
    };

    #[cfg(target_os = "windows")]
    let builder = builder
        .browser_accelerator_keys(cfg!(debug_assertions))
        .general_autofill_enabled(false)
        .scroll_bar_style(tauri::webview::ScrollBarStyle::FluentOverlay);

    let window = builder.build()?;

    let _ = window.restore_state(StateFlags::all() - StateFlags::VISIBLE);
    if (prefs.zoom_factor - DESKTOP_ZOOM_FACTOR_DEFAULT).abs() > f64::EPSILON {
        let _ = window.set_zoom(prefs.zoom_factor);
    }

    let last_fullscreen = AtomicBool::new(window.is_fullscreen().unwrap_or(false));
    let event_app = app.clone();
    let event_window = window.clone();
    window.on_window_event(move |event| match event {
        WindowEvent::CloseRequested { api, .. } => {
            let action = event_app
                .try_state::<ShellAppState>()
                .map_or(CloseAction::AllowClose, |state| {
                    lock_unpoisoned(&state.quit_coordinator).on_window_close_requested()
                });
            if action == CloseAction::HideToTray {
                api.prevent_close();
                let _ = event_window.hide();
            }
        }
        WindowEvent::Focused(focused) => {
            let _ = event_app.emit_to(MAIN_WINDOW_LABEL, EVENT_WINDOW_FOCUS_CHANGE, *focused);
        }
        WindowEvent::Resized(_) => {
            let current_fs = event_window.is_fullscreen().unwrap_or(false);
            let prev_fs = last_fullscreen.swap(current_fs, Ordering::Relaxed);
            if current_fs != prev_fs {
                let _ = event_app.emit_to(MAIN_WINDOW_LABEL, EVENT_FULLSCREEN_CHANGE, current_fs);
            }
        }
        WindowEvent::ThemeChanged(theme) => {
            let is_dark = matches!(theme, Theme::Dark);
            if let Some(state) = event_app.try_state::<ShellAppState>() {
                let bg = lock_unpoisoned(&state.prefs).resolve_background_color(is_dark);
                let _ = event_window.set_background_color(Some(hex_to_tauri_color(&bg)));
            }
            let _ = event_app.emit_to(MAIN_WINDOW_LABEL, EVENT_NATIVE_THEME_CHANGE, is_dark);
        }
        _ => {}
    });

    // Reveal the window once the renderer signals `shell_window_ready` after its first paint,
    // with a 2000ms fallback so slow or failed asset loads never strand the window hidden (DN-13).
    let reveal_app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(WINDOW_REVEAL_FALLBACK_TIMEOUT).await;
        reveal_main_window_once(&reveal_app);
    });
    Ok(())
}
