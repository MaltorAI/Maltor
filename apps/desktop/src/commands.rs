use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};

use maltor_contract::desktop::{
    DesktopBeforeQuitStatus, DesktopConfirmDialogOptions, DesktopConfirmDialogType,
    DesktopDocumentState, DesktopHexColor, DesktopLoginItemState, DesktopNotificationClickPayload,
    DesktopNotificationPayload, DesktopOpenTarget, DesktopProgressBarMode, DesktopProgressBarState,
    DesktopShellCommand, DesktopThemeSource, LocalDaemonCredentials, clamp_desktop_zoom_factor,
};
use serde::Serialize;
use tauri::window::{ProgressBarState, ProgressBarStatus};
use tauri::{AppHandle, Emitter, Manager, State, Theme};
use tauri_plugin_autostart::ManagerExt as AutostartManagerExt;
use tauri_plugin_dialog::{
    DialogExt, MessageDialogButtons, MessageDialogKind, MessageDialogResult,
};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;
use tokio::sync::oneshot;

use crate::daemon::DesktopDaemonManager;
use crate::lifecycle::{QuitCoordinator, QuitDecision};
use crate::open_targets::OpenTargetQueue;
use crate::platform::{format_document_title, hex_to_tauri_color, is_login_item_supported};
use crate::prefs::ShellPreferences;
use crate::security::validate_external_url;

pub const MAIN_WINDOW_LABEL: &str = "main";
pub const BRIDGE_TEMPLATE_JS: &str = include_str!("bridge.js.tpl");

pub const EVENT_NATIVE_THEME_CHANGE: &str = "maltor://native-theme-change";
pub const EVENT_FULLSCREEN_CHANGE: &str = "maltor://fullscreen-change";
pub const EVENT_WINDOW_FOCUS_CHANGE: &str = "maltor://window-focus-change";
pub const EVENT_SHELL_COMMAND: &str = "maltor://shell-command";
pub const EVENT_ZOOM_CHANGE: &str = "maltor://zoom-change";
pub const EVENT_NOTIFICATION_CLICK: &str = "maltor://notification-click";
pub const EVENT_OPEN_TARGET: &str = "maltor://open-target";

/// Shared handle managed before plugin initialization so pre-`.setup()` single-instance callbacks
/// can safely buffer targets without racing `ShellAppState`.
pub type SharedOpenTargetQueue = Arc<Mutex<OpenTargetQueue>>;

/// Shared state for thin OS shell commands and lifecycle hooks.
/// Contains zero business domain state.
pub struct ShellAppState {
    pub daemon: DesktopDaemonManager,
    pub config_dir: PathBuf,
    pub prefs: Mutex<ShellPreferences>,
    pub open_targets: SharedOpenTargetQueue,
    pub quit_coordinator: Mutex<QuitCoordinator>,
    pub document_state: Mutex<DesktopDocumentState>,
    pub window_shown: AtomicBool,
}

impl ShellAppState {
    #[must_use]
    pub fn new(daemon: DesktopDaemonManager, config_dir: PathBuf, prefs: ShellPreferences) -> Self {
        Self::with_open_targets(
            daemon,
            config_dir,
            prefs,
            Arc::new(Mutex::new(OpenTargetQueue::new())),
        )
    }

    #[must_use]
    pub fn with_open_targets(
        daemon: DesktopDaemonManager,
        config_dir: PathBuf,
        prefs: ShellPreferences,
        open_targets: SharedOpenTargetQueue,
    ) -> Self {
        Self {
            daemon,
            config_dir,
            prefs: Mutex::new(prefs),
            open_targets,
            quit_coordinator: Mutex::new(QuitCoordinator::new()),
            document_state: Mutex::new(DesktopDocumentState {
                represented_filename: None,
                document_edited: None,
            }),
            window_shown: AtomicBool::new(false),
        }
    }
}

/// Host bootstrap snapshot injected synchronously into `window.__MALTOR_DESKTOP__` before first paint.
#[derive(Debug, Clone, Copy)]
pub struct BridgeInitConfig<'a> {
    pub platform: &'a str,
    pub is_packaged: bool,
    pub initial_zoom_factor: f64,
    pub titlebar_inset: &'a str,
    pub draggable_titlebar: bool,
    pub initial_fullscreen: bool,
    pub initial_window_focused: bool,
    pub menu_owns_workspace_shortcuts: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct BridgeInitPayload<'a> {
    platform: &'a str,
    is_packaged: bool,
    initial_zoom_factor: f64,
    titlebar_inset: &'a str,
    draggable_titlebar: bool,
    initial_fullscreen: bool,
    initial_window_focused: bool,
    menu_owns_workspace_shortcuts: bool,
}

/// Renders the `window.__MALTOR_DESKTOP__` initialization script with host bootstrap metadata.
#[must_use]
pub fn build_bridge_init_script(config: BridgeInitConfig<'_>) -> String {
    let payload = BridgeInitPayload {
        platform: config.platform,
        is_packaged: config.is_packaged,
        initial_zoom_factor: clamp_desktop_zoom_factor(config.initial_zoom_factor),
        titlebar_inset: config.titlebar_inset,
        draggable_titlebar: config.draggable_titlebar,
        initial_fullscreen: config.initial_fullscreen,
        initial_window_focused: config.initial_window_focused,
        menu_owns_workspace_shortcuts: config.menu_owns_workspace_shortcuts,
    };
    let json = serde_json::to_string(&payload).unwrap_or_else(|_| {
        r#"{"platform":"linux","isPackaged":false,"initialZoomFactor":1.0,"titlebarInset":"none","draggableTitlebar":false,"initialFullscreen":false,"initialWindowFocused":true,"menuOwnsWorkspaceShortcuts":false}"#.to_owned()
    });
    BRIDGE_TEMPLATE_JS.replace("__MALTOR_BRIDGE_INIT__", &json)
}

/// Locks a `Mutex`, recovering the inner value if a prior holder panicked.
pub(crate) fn lock_unpoisoned<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// Converts a contract theme preference to a Tauri window theme override.
#[must_use]
pub(crate) const fn theme_source_to_tauri(theme: DesktopThemeSource) -> Option<Theme> {
    match theme {
        DesktopThemeSource::System => None,
        DesktopThemeSource::Light => Some(Theme::Light),
        DesktopThemeSource::Dark => Some(Theme::Dark),
    }
}

/// Reveals the initially hidden main window at most once on startup (DN-13).
/// Subsequent calls (e.g. safety fallback timer after `shell_window_ready` or hide-to-tray) are no-ops.
pub fn reveal_main_window_once(app: &AppHandle) {
    if let Some(state) = app.try_state::<ShellAppState>()
        && state.window_shown.swap(true, Ordering::AcqRel)
    {
        return;
    }
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Shows, unminimizes, and focuses the main desktop window.
pub fn show_and_focus_main_window(app: &AppHandle) {
    if let Some(state) = app.try_state::<ShellAppState>() {
        state.window_shown.store(true, Ordering::Release);
    }
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Emits a pure OS shell command (e.g. from native menus or tray) to the main window.
pub fn emit_shell_command(app: &AppHandle, command: DesktopShellCommand) {
    show_and_focus_main_window(app);
    let _ = app.emit_to(MAIN_WINDOW_LABEL, EVENT_SHELL_COMMAND, command);
}

/// Enqueues validated deep links / file targets against a shared queue handle, emitting
/// immediately if the renderer is ready.
pub fn enqueue_open_targets_in_queue(
    app: &AppHandle,
    open_targets: &SharedOpenTargetQueue,
    targets: Vec<DesktopOpenTarget>,
) {
    let to_emit: Vec<DesktopOpenTarget> = {
        let mut queue = lock_unpoisoned(open_targets);
        targets
            .into_iter()
            .filter_map(|target| queue.enqueue_or_deliver(target))
            .collect()
    };

    for target in to_emit {
        let _ = app.emit_to(MAIN_WINDOW_LABEL, EVENT_OPEN_TARGET, target);
    }
}

/// Focuses the main window and dispatches validated targets through the managed queue (safe pre-`.setup()`).
pub(crate) fn dispatch_open_targets(app: &AppHandle, targets: Vec<DesktopOpenTarget>) {
    if targets.is_empty() {
        return;
    }
    show_and_focus_main_window(app);
    if let Some(queue) = app.try_state::<SharedOpenTargetQueue>() {
        enqueue_open_targets_in_queue(app, queue.inner(), targets);
    }
}

/// Validates a notification click route via the shared contract, focuses the main window, and
/// emits `maltor://notification-click`.
pub fn focus_and_route_notification_click(
    app: &AppHandle,
    route: Option<String>,
) -> Result<(), String> {
    let payload: DesktopNotificationClickPayload =
        serde_json::from_value(serde_json::json!({ "route": route }))
            .map_err(|err| format!("invalid notification click payload: {err}"))?;
    show_and_focus_main_window(app);
    let _ = app.emit_to(MAIN_WINDOW_LABEL, EVENT_NOTIFICATION_CLICK, payload);
    Ok(())
}

/// Single shell authority for zoom changes: clamps to `0.75..=1.75`, applies native webview zoom,
/// persists `shell-prefs.json` asynchronously, and broadcasts `maltor://zoom-change`.
pub fn apply_zoom_factor(
    app: &AppHandle,
    state: &ShellAppState,
    raw_factor: f64,
) -> Result<f64, String> {
    let (clamped, prefs_snapshot, config_dir) = {
        let mut prefs = lock_unpoisoned(&state.prefs);
        let clamped = prefs.set_zoom_factor(raw_factor);
        (clamped, prefs.clone(), state.config_dir.clone())
    };

    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        window
            .set_zoom(clamped)
            .map_err(|err| format!("failed to update webview zoom: {err}"))?;
    }

    let _ = app.emit_to(MAIN_WINDOW_LABEL, EVENT_ZOOM_CHANGE, clamped);

    tauri::async_runtime::spawn_blocking(move || {
        if let Err(err) = prefs_snapshot.save(&config_dir) {
            tracing::warn!(error = %err, "failed to persist desktop zoom preference");
        }
    });

    Ok(clamped)
}

/// Adjusts zoom by `delta` relative to the current persisted zoom factor.
pub fn adjust_zoom_by(app: &AppHandle, delta: f64) {
    let Some(state) = app.try_state::<ShellAppState>() else {
        return;
    };
    let current = lock_unpoisoned(&state.prefs).zoom_factor;
    let _ = apply_zoom_factor(app, &state, current + delta);
}

/// Routes explicit quit requests (App Menu Quit, Tray Quit, `ExitRequested`) through
/// `QuitCoordinator`, showing a native confirmation dialog when blocking work is active.
pub fn request_app_quit(app: &AppHandle) {
    let Some(state) = app.try_state::<ShellAppState>() else {
        app.exit(0);
        return;
    };
    let decision = {
        let mut qc = lock_unpoisoned(&state.quit_coordinator);
        if qc.is_confirmation_pending() {
            return;
        }
        qc.request_quit()
    };

    match decision {
        QuitDecision::AlreadyQuitting => {}
        QuitDecision::ProceedImmediate => {
            finalize_app_shutdown_and_exit(app.clone());
        }
        QuitDecision::NeedsConfirmation(status) => {
            show_and_focus_main_window(app);
            let detail = status
                .reason
                .as_deref()
                .filter(|r| !r.is_empty())
                .unwrap_or("Quitting now will interrupt active work in Maltor.");
            let message = format!("Active work is still running.\n\n{detail}");
            let app_clone = app.clone();
            app.dialog()
                .message(message)
                .title("Quit Maltor?")
                .kind(MessageDialogKind::Warning)
                .buttons(MessageDialogButtons::OkCancelCustom(
                    "Quit".to_owned(),
                    "Cancel".to_owned(),
                ))
                .show_with_result(move |result| {
                    let confirmed = matches!(
                        result,
                        MessageDialogResult::Ok | MessageDialogResult::Yes
                    ) || matches!(&result, MessageDialogResult::Custom(label) if label == "Quit");

                    let Some(state) = app_clone.try_state::<ShellAppState>() else {
                        if confirmed {
                            app_clone.exit(0);
                        }
                        return;
                    };
                    if confirmed {
                        lock_unpoisoned(&state.quit_coordinator).confirm_quit();
                        finalize_app_shutdown_and_exit(app_clone);
                    } else {
                        lock_unpoisoned(&state.quit_coordinator).cancel_quit();
                    }
                });
        }
    }
}

/// Performs idempotent daemon shutdown on the async runtime and exits the Tauri app cleanly.
pub fn finalize_app_shutdown_and_exit(app: AppHandle) {
    let Some(state) = app.try_state::<ShellAppState>() else {
        app.exit(0);
        return;
    };
    let should_run_cleanup = lock_unpoisoned(&state.quit_coordinator).mark_cleanup_started();
    if !should_run_cleanup {
        return;
    }

    let daemon = state.daemon.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(err) = daemon.shutdown().await {
            tracing::error!(error = %err, "error stopping embedded daemon during exit");
        }
        if let Some(state) = app.try_state::<ShellAppState>() {
            lock_unpoisoned(&state.quit_coordinator).mark_cleanup_completed();
        }
        app.exit(0);
    });
}

#[tauri::command]
pub fn shell_window_ready(app: AppHandle) {
    reveal_main_window_once(&app);
}

#[tauri::command]
pub fn shell_get_local_daemon_credentials(
    state: State<'_, ShellAppState>,
) -> LocalDaemonCredentials {
    state.daemon.credentials()
}

#[tauri::command]
pub async fn shell_pick_directory(app: AppHandle) -> Result<Option<String>, String> {
    let (tx, rx) = oneshot::channel();
    app.dialog()
        .file()
        .set_can_create_directories(true)
        .pick_folder(move |selected| {
            let _ = tx.send(selected.map(|path| path.to_string()));
        });

    rx.await
        .map_err(|_| "directory picker channel closed unexpectedly".to_owned())
}

#[tauri::command]
pub fn shell_open_external(app: AppHandle, url: String) -> Result<(), String> {
    let validated = validate_external_url(&url).map_err(|err| err.to_string())?;
    app.opener()
        .open_url(&validated, None::<&str>)
        .map_err(|err| format!("failed to open external URL: {err}"))
}

#[tauri::command]
pub async fn shell_set_theme_source(
    app: AppHandle,
    state: State<'_, ShellAppState>,
    theme: DesktopThemeSource,
    background_color: Option<DesktopHexColor>,
) -> Result<(), String> {
    let tauri_theme = theme_source_to_tauri(theme);

    let (prefs_snapshot, config_dir) = {
        let mut prefs = lock_unpoisoned(&state.prefs);
        prefs.theme_source = theme;
        prefs.background_color = background_color;
        (prefs.clone(), state.config_dir.clone())
    };

    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = window.set_theme(tauri_theme);
        let is_dark = match theme {
            DesktopThemeSource::Dark => true,
            DesktopThemeSource::Light => false,
            DesktopThemeSource::System => matches!(window.theme(), Ok(Theme::Dark)),
        };
        let bg = prefs_snapshot.resolve_background_color(is_dark);
        let _ = window.set_background_color(Some(hex_to_tauri_color(&bg)));
        let _ = app.emit_to(MAIN_WINDOW_LABEL, EVENT_NATIVE_THEME_CHANGE, is_dark);
    }

    tokio::task::spawn_blocking(move || prefs_snapshot.save(&config_dir))
        .await
        .map_err(|err| format!("failed to join theme persistence task: {err}"))?
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub fn shell_get_native_theme_should_use_dark(app: AppHandle) -> bool {
    app.get_webview_window(MAIN_WINDOW_LABEL)
        .and_then(|window| window.theme().ok())
        .is_some_and(|theme| matches!(theme, Theme::Dark))
}

#[tauri::command]
pub fn shell_get_fullscreen_state(app: AppHandle) -> bool {
    app.get_webview_window(MAIN_WINDOW_LABEL)
        .and_then(|window| window.is_fullscreen().ok())
        .unwrap_or(false)
}

#[tauri::command]
pub fn shell_is_window_focused(app: AppHandle) -> bool {
    app.get_webview_window(MAIN_WINDOW_LABEL)
        .and_then(|window| window.is_focused().ok())
        .unwrap_or(false)
}

#[tauri::command]
pub fn shell_should_suppress_notification(app: AppHandle) -> bool {
    shell_is_window_focused(app)
}

#[tauri::command]
pub fn shell_focus_and_route_notification_click(
    app: AppHandle,
    route: Option<String>,
) -> Result<(), String> {
    focus_and_route_notification_click(&app, route)
}

#[tauri::command]
pub fn shell_show_notification(
    app: AppHandle,
    payload: DesktopNotificationPayload,
) -> Result<(), String> {
    // Suppress OS toast notifications while the main window is focused in foreground (DI-07).
    if shell_should_suppress_notification(app.clone()) {
        return Ok(());
    }

    let mut builder = app
        .notification()
        .builder()
        .title(&payload.title)
        .body(&payload.body);
    if let Some(route) = payload.route.as_deref() {
        builder = builder.extra("route", route);
    }
    builder
        .show()
        .map_err(|err| format!("failed to show native notification: {err}"))
}

#[tauri::command]
pub fn shell_set_badge_count(app: AppHandle, count: u64) -> Result<(), String> {
    let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) else {
        return Ok(());
    };
    let badge = if count == 0 {
        None
    } else {
        Some(i64::try_from(count).unwrap_or(i64::MAX))
    };
    let _ = window.set_badge_count(badge);
    Ok(())
}

#[tauri::command]
pub fn shell_set_progress_bar(
    app: AppHandle,
    state: DesktopProgressBarState,
) -> Result<(), String> {
    let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) else {
        return Ok(());
    };
    let (status, progress) = translate_progress_bar_state(&state);
    let _ = window.set_progress_bar(ProgressBarState {
        status: Some(status),
        progress,
    });
    Ok(())
}

#[tauri::command]
pub async fn shell_confirm_dialog(
    app: AppHandle,
    options: DesktopConfirmDialogOptions,
) -> Result<bool, String> {
    let kind = match options.kind {
        Some(DesktopConfirmDialogType::Error) => MessageDialogKind::Error,
        Some(DesktopConfirmDialogType::Warning) => MessageDialogKind::Warning,
        Some(
            DesktopConfirmDialogType::Info
            | DesktopConfirmDialogType::Question
            | DesktopConfirmDialogType::None,
        )
        | None => {
            if options.destructive == Some(true) {
                MessageDialogKind::Warning
            } else {
                MessageDialogKind::Info
            }
        }
    };

    let full_message = match options.detail.as_deref().map(str::trim) {
        Some(detail) if !detail.is_empty() => format!("{}\n\n{detail}", options.message),
        _ => options.message.clone(),
    };
    let confirm_label = options.confirm_label.clone();
    let cancel_label = options.cancel_label.clone();

    let (tx, rx) = oneshot::channel();
    app.dialog()
        .message(full_message)
        .title(&options.title)
        .kind(kind)
        .buttons(MessageDialogButtons::OkCancelCustom(
            confirm_label.clone(),
            cancel_label,
        ))
        .show_with_result(move |result| {
            let confirmed = matches!(result, MessageDialogResult::Ok | MessageDialogResult::Yes)
                || matches!(&result, MessageDialogResult::Custom(label) if label == &confirm_label);
            let _ = tx.send(confirmed);
        });

    rx.await
        .map_err(|_| "confirm dialog channel closed unexpectedly".to_owned())
}

#[tauri::command]
pub fn shell_get_login_item_settings(app: AppHandle) -> DesktopLoginItemState {
    if !is_login_item_supported() {
        return DesktopLoginItemState {
            supported: false,
            open_at_login: false,
        };
    }
    let open_at_login = app.autolaunch().is_enabled().unwrap_or(false);
    DesktopLoginItemState {
        supported: true,
        open_at_login,
    }
}

#[tauri::command]
pub fn shell_set_login_item_settings(
    app: AppHandle,
    open_at_login: bool,
) -> Result<DesktopLoginItemState, String> {
    if !is_login_item_supported() {
        return Ok(DesktopLoginItemState {
            supported: false,
            open_at_login: false,
        });
    }
    let launcher = app.autolaunch();
    if open_at_login {
        launcher
            .enable()
            .map_err(|err| format!("failed to enable login item: {err}"))?;
    } else {
        launcher
            .disable()
            .map_err(|err| format!("failed to disable login item: {err}"))?;
    }
    let actual = launcher.is_enabled().unwrap_or(open_at_login);
    Ok(DesktopLoginItemState {
        supported: true,
        open_at_login: actual,
    })
}

#[tauri::command]
pub fn shell_set_document_state(
    app: AppHandle,
    state: State<'_, ShellAppState>,
    document_state: DesktopDocumentState,
) -> Result<(), String> {
    let merged = {
        let mut current = lock_unpoisoned(&state.document_state);
        if document_state.represented_filename.is_some() {
            current.represented_filename = document_state.represented_filename;
        }
        if document_state.document_edited.is_some() {
            current.document_edited = document_state.document_edited;
        }
        current.clone()
    };

    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let title = format_document_title(&merged, cfg!(target_os = "macos"));
        let _ = window.set_title(&title);
    }
    Ok(())
}

#[tauri::command]
pub fn shell_report_before_quit_status(
    state: State<'_, ShellAppState>,
    status: DesktopBeforeQuitStatus,
) {
    lock_unpoisoned(&state.quit_coordinator).set_before_quit_status(status);
}

#[tauri::command]
pub fn shell_set_zoom_factor(
    app: AppHandle,
    state: State<'_, ShellAppState>,
    factor: f64,
) -> Result<f64, String> {
    apply_zoom_factor(&app, &state, factor)
}

#[tauri::command]
pub fn shell_open_target_ready(app: AppHandle, state: State<'_, ShellAppState>) {
    let queued = lock_unpoisoned(&state.open_targets).mark_renderer_ready();
    for target in queued {
        let _ = app.emit_to(MAIN_WINDOW_LABEL, EVENT_OPEN_TARGET, target);
    }
}

#[tauri::command]
pub fn shell_open_target_not_ready(state: State<'_, ShellAppState>) {
    lock_unpoisoned(&state.open_targets).mark_renderer_not_ready();
}

#[must_use]
pub fn translate_progress_bar_state(
    state: &DesktopProgressBarState,
) -> (ProgressBarStatus, Option<u64>) {
    match state.mode {
        DesktopProgressBarMode::None => (ProgressBarStatus::None, None),
        DesktopProgressBarMode::Indeterminate => (ProgressBarStatus::Indeterminate, None),
        DesktopProgressBarMode::Normal => (
            ProgressBarStatus::Normal,
            scale_unit_percent(state.progress),
        ),
        DesktopProgressBarMode::Error => {
            (ProgressBarStatus::Error, scale_unit_percent(state.progress))
        }
        DesktopProgressBarMode::Paused => (
            ProgressBarStatus::Paused,
            scale_unit_percent(state.progress),
        ),
    }
}

#[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
fn scale_unit_percent(progress: Option<f64>) -> Option<u64> {
    let value = progress.unwrap_or(0.0);
    if !value.is_finite() {
        return Some(0);
    }
    Some((value.clamp(0.0, 1.0) * 100.0).round() as u64)
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn renders_bridge_init_script_and_translates_progress_bar_states() {
        let script = build_bridge_init_script(BridgeInitConfig {
            platform: "darwin",
            is_packaged: true,
            initial_zoom_factor: 5.0,
            titlebar_inset: "leading",
            draggable_titlebar: true,
            initial_fullscreen: false,
            initial_window_focused: true,
            menu_owns_workspace_shortcuts: true,
        });
        assert!(!script.contains("__MALTOR_BRIDGE_INIT__"));
        assert!(script.contains(r#""platform":"darwin""#));
        assert!(script.contains(r#""isPackaged":true"#));
        assert!(script.contains(r#""initialZoomFactor":1.75"#));
        assert!(script.contains(r#""titlebarInset":"leading""#));
        assert!(script.contains(r#""draggableTitlebar":true"#));
        assert!(script.contains(r#""initialFullscreen":false"#));
        assert!(script.contains(r#""initialWindowFocused":true"#));
        assert!(script.contains(r#""menuOwnsWorkspaceShortcuts":true"#));

        assert!(matches!(
            translate_progress_bar_state(&DesktopProgressBarState {
                mode: DesktopProgressBarMode::None,
                progress: Some(0.5),
            }),
            (ProgressBarStatus::None, None)
        ));
        assert!(matches!(
            translate_progress_bar_state(&DesktopProgressBarState {
                mode: DesktopProgressBarMode::Indeterminate,
                progress: None,
            }),
            (ProgressBarStatus::Indeterminate, None)
        ));
        assert!(matches!(
            translate_progress_bar_state(&DesktopProgressBarState {
                mode: DesktopProgressBarMode::Normal,
                progress: Some(0.426),
            }),
            (ProgressBarStatus::Normal, Some(43))
        ));
        assert!(matches!(
            translate_progress_bar_state(&DesktopProgressBarState {
                mode: DesktopProgressBarMode::Error,
                progress: Some(f64::NAN),
            }),
            (ProgressBarStatus::Error, Some(0))
        ));
    }
}
