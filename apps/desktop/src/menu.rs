use maltor_contract::desktop::{DESKTOP_ZOOM_FACTOR_DEFAULT, DesktopShellCommand};
use tauri::menu::{MenuBuilder, MenuItem, MenuItemBuilder, SubmenuBuilder};
use tauri::{AppHandle, Manager, Wry};
use tauri_plugin_opener::OpenerExt;

use crate::commands::{
    ShellAppState, adjust_zoom_by, apply_zoom_factor, emit_shell_command, request_app_quit,
};
use crate::security::validate_external_url;

pub const MENU_ID_SETTINGS: &str = "menu.settings";
pub const MENU_ID_CHECK_UPDATES: &str = "menu.check-updates";
pub const MENU_ID_QUIT: &str = "menu.quit";
pub const MENU_ID_NEW_THREAD: &str = "menu.new-thread";
pub const MENU_ID_TOGGLE_SIDEBAR: &str = "menu.toggle-sidebar";
pub const MENU_ID_TOGGLE_INSPECT: &str = "menu.toggle-inspect";
pub const MENU_ID_TOGGLE_TERMINAL: &str = "menu.toggle-terminal";
pub const MENU_ID_SWAP_PANES: &str = "menu.swap-panes";
pub const MENU_ID_ZOOM_IN: &str = "menu.zoom-in";
pub const MENU_ID_ZOOM_OUT: &str = "menu.zoom-out";
pub const MENU_ID_ZOOM_RESET: &str = "menu.zoom-reset";
pub const MENU_ID_DOCS: &str = "menu.docs";

const DESKTOP_ZOOM_STEP: f64 = 0.1;
const MALTOR_DOCS_URL: &str = "https://maltorai.com/docs";

fn build_mac_accel_item(
    app: &AppHandle,
    id: &str,
    label: &str,
    #[cfg_attr(not(target_os = "macos"), allow(unused_variables))] mac_accel: &str,
) -> tauri::Result<MenuItem<Wry>> {
    let builder = MenuItemBuilder::with_id(id, label);
    #[cfg(target_os = "macos")]
    let builder = builder.accelerator(mac_accel);
    builder.build(app)
}

/// Installs the native application menu with full predefined Edit items (NM-01) so
/// Cmd/Ctrl+C/V/X/A/Z continue working in WebViews, plus custom Quit routed through
/// `QuitCoordinator` (DI-03).
pub fn setup_app_menu(app: &AppHandle) -> tauri::Result<()> {
    let settings = build_mac_accel_item(app, MENU_ID_SETTINGS, "Settings…", "Cmd+,")?;
    let quit = build_mac_accel_item(app, MENU_ID_QUIT, "Quit Maltor", "Cmd+Q")?;
    let new_thread = build_mac_accel_item(app, MENU_ID_NEW_THREAD, "New Thread", "Cmd+N")?;
    let toggle_sidebar =
        build_mac_accel_item(app, MENU_ID_TOGGLE_SIDEBAR, "Toggle Sidebar", "Cmd+B")?;
    let toggle_inspect =
        build_mac_accel_item(app, MENU_ID_TOGGLE_INSPECT, "Toggle Inspector", "Cmd+Alt+B")?;
    let toggle_terminal =
        build_mac_accel_item(app, MENU_ID_TOGGLE_TERMINAL, "Toggle Terminal", "Cmd+J")?;
    let swap_panes = build_mac_accel_item(app, MENU_ID_SWAP_PANES, "Swap Panes", "Cmd+Shift+S")?;

    let zoom_in = MenuItemBuilder::with_id(MENU_ID_ZOOM_IN, "Zoom In")
        .accelerator("CmdOrCtrl+=")
        .build(app)?;
    let zoom_out = MenuItemBuilder::with_id(MENU_ID_ZOOM_OUT, "Zoom Out")
        .accelerator("CmdOrCtrl+-")
        .build(app)?;
    let zoom_reset = MenuItemBuilder::with_id(MENU_ID_ZOOM_RESET, "Actual Size")
        .accelerator("CmdOrCtrl+0")
        .build(app)?;

    let check_updates =
        MenuItemBuilder::with_id(MENU_ID_CHECK_UPDATES, "Check for Updates…").build(app)?;
    let docs = MenuItemBuilder::with_id(MENU_ID_DOCS, "Maltor Documentation").build(app)?;

    // Predefined Edit items are mandatory on macOS so Cmd+C/V/X/A/Z reach WKWebView (NM-01).
    let edit_menu = SubmenuBuilder::new(app, "Edit")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .separator()
        .select_all()
        .build()?;

    let view_menu = SubmenuBuilder::new(app, "View")
        .item(&toggle_sidebar)
        .item(&toggle_inspect)
        .item(&toggle_terminal)
        .item(&swap_panes)
        .separator()
        .item(&zoom_in)
        .item(&zoom_out)
        .item(&zoom_reset)
        .separator()
        .fullscreen()
        .build()?;

    let window_menu = SubmenuBuilder::new(app, "Window")
        .minimize()
        .maximize()
        .separator()
        .close_window()
        .build()?;

    #[cfg(target_os = "macos")]
    let help_menu = SubmenuBuilder::new(app, "Help").item(&docs).build()?;

    #[cfg(not(target_os = "macos"))]
    let help_menu = SubmenuBuilder::new(app, "Help")
        .item(&check_updates)
        .separator()
        .item(&docs)
        .build()?;

    #[cfg(target_os = "macos")]
    let menu = {
        let app_menu = SubmenuBuilder::new(app, "Maltor")
            .about(Some(tauri::menu::AboutMetadata::default()))
            .item(&check_updates)
            .separator()
            .item(&settings)
            .separator()
            .services()
            .separator()
            .hide()
            .hide_others()
            .show_all()
            .separator()
            .item(&quit)
            .build()?;

        let file_menu = SubmenuBuilder::new(app, "File")
            .item(&new_thread)
            .separator()
            .close_window()
            .build()?;

        MenuBuilder::new(app)
            .items(&[
                &app_menu,
                &file_menu,
                &edit_menu,
                &view_menu,
                &window_menu,
                &help_menu,
            ])
            .build()?
    };

    #[cfg(not(target_os = "macos"))]
    let menu = {
        let file_menu = SubmenuBuilder::new(app, "File")
            .item(&new_thread)
            .separator()
            .item(&settings)
            .separator()
            .item(&quit)
            .build()?;

        MenuBuilder::new(app)
            .items(&[&file_menu, &edit_menu, &view_menu, &window_menu, &help_menu])
            .build()?
    };

    app.set_menu(menu)?;
    Ok(())
}

/// Dispatches native menu item activations to thin shell actions.
pub fn handle_menu_event(app: &AppHandle, id: &str) {
    match id {
        MENU_ID_SETTINGS => emit_shell_command(app, DesktopShellCommand::OpenSettings),
        MENU_ID_NEW_THREAD => emit_shell_command(app, DesktopShellCommand::NewThread),
        MENU_ID_TOGGLE_SIDEBAR => emit_shell_command(app, DesktopShellCommand::ToggleSidebar),
        MENU_ID_TOGGLE_INSPECT => emit_shell_command(app, DesktopShellCommand::ToggleInspect),
        MENU_ID_TOGGLE_TERMINAL => emit_shell_command(app, DesktopShellCommand::ToggleTerminal),
        MENU_ID_SWAP_PANES => emit_shell_command(app, DesktopShellCommand::SwapPanes),
        MENU_ID_ZOOM_IN => adjust_zoom_by(app, DESKTOP_ZOOM_STEP),
        MENU_ID_ZOOM_OUT => adjust_zoom_by(app, -DESKTOP_ZOOM_STEP),
        MENU_ID_ZOOM_RESET => {
            if let Some(state) = app.try_state::<ShellAppState>() {
                let _ = apply_zoom_factor(app, &state, DESKTOP_ZOOM_FACTOR_DEFAULT);
            }
        }
        MENU_ID_CHECK_UPDATES => crate::updater::spawn_interactive_update_check(app),
        MENU_ID_QUIT => request_app_quit(app),
        MENU_ID_DOCS => {
            if let Ok(url) = validate_external_url(MALTOR_DOCS_URL) {
                let _ = app.opener().open_url(&url, None::<&str>);
            }
        }
        _ => {}
    }
}
