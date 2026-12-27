use maltor_contract::desktop::DesktopShellCommand;
use tauri::AppHandle;
use tauri::image::Image;
use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};

use crate::commands::{emit_shell_command, request_app_quit, show_and_focus_main_window};

pub const TRAY_ID_SHOW: &str = "tray.show";
pub const TRAY_ID_SETTINGS: &str = "tray.settings";
pub const TRAY_ID_QUIT: &str = "tray.quit";

const TRAY_ICON_PNG: &[u8] = include_bytes!("../icons/tray.png");

/// Builds the system tray icon (`Show Maltor`, `Settings…`, separator, `Quit Maltor`) with
/// macOS monochrome template tinting (NM-06) and left-click restore.
pub fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let show_item = MenuItemBuilder::with_id(TRAY_ID_SHOW, "Show Maltor").build(app)?;
    let settings_item = MenuItemBuilder::with_id(TRAY_ID_SETTINGS, "Settings…").build(app)?;
    let quit_item = MenuItemBuilder::with_id(TRAY_ID_QUIT, "Quit Maltor").build(app)?;

    let tray_menu = MenuBuilder::new(app)
        .item(&show_item)
        .item(&settings_item)
        .separator()
        .item(&quit_item)
        .build()?;

    let icon = Image::from_bytes(TRAY_ICON_PNG)?;

    let _tray = TrayIconBuilder::with_id("maltor-tray")
        .icon_templated(icon)
        .tooltip("Maltor")
        .menu(&tray_menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            TRAY_ID_SHOW => show_and_focus_main_window(app),
            TRAY_ID_SETTINGS => emit_shell_command(app, DesktopShellCommand::OpenSettings),
            TRAY_ID_QUIT => request_app_quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_and_focus_main_window(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}
