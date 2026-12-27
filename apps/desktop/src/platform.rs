use std::path::Path;

use maltor_contract::desktop::{DESKTOP_TITLEBAR_HEIGHT, DesktopDocumentState, DesktopHexColor};
use tauri::window::Color;

pub const LINUX_DMABUF_ENV: &str = "WEBKIT_DISABLE_DMABUF_RENDERER";
pub const LINUX_DMABUF_OPT_IN_ENV: &str = "MALTOR_LINUX_DMABUF";
pub const LINUX_DMABUF_DISABLE_ENV: &str = "MALTOR_DISABLE_DMABUF";
pub const LINUX_DMABUF_REEXEC_GUARD_ENV: &str = "MALTOR_DMABUF_REEXEC_GUARD";

/// Left inset aligning the macOS red traffic light to the 16px SidebarRail redline.
pub const MAC_TRAFFIC_LIGHT_X: f64 = 16.0;
// wry sets `title_bar_frame_height = close_h (16pt) + y`, and AppKit pins `close.origin.y = 6pt`
// from the bottom of `NSTitlebarContainerView`. Thus `center_y = (16 + y) - 6 - 8 = y + 2`,
// so centering on `titlebar / 2` requires `y = (titlebar / 2.0) - 2.0` (20.0 for a 44px bar).
const MAC_TRAFFIC_LIGHT_CENTER_OFFSET: f64 = 2.0;

/// Pure testable Linux WebKitGTK DMABUF pre-init policy (WQ-03).
/// Returns `Some("1")` when `WEBKIT_DISABLE_DMABUF_RENDERER=1` should be applied before GTK init.
#[must_use]
pub fn resolve_linux_dmabuf_policy(
    existing_webkit_disable: Option<&str>,
    maltor_dmabuf_opt_in: Option<&str>,
    session_type: Option<&str>,
    has_nvidia_device: bool,
) -> Option<&'static str> {
    resolve_linux_dmabuf_policy_with_flags(
        existing_webkit_disable,
        maltor_dmabuf_opt_in,
        None,
        session_type,
        has_nvidia_device,
    )
}

/// Extended pure DMABUF policy accepting both `MALTOR_LINUX_DMABUF` (opt-in) and
/// `MALTOR_DISABLE_DMABUF` (explicit disable).
#[must_use]
pub fn resolve_linux_dmabuf_policy_with_flags(
    existing_webkit_disable: Option<&str>,
    maltor_dmabuf_opt_in: Option<&str>,
    maltor_disable_dmabuf: Option<&str>,
    session_type: Option<&str>,
    has_nvidia_device: bool,
) -> Option<&'static str> {
    if existing_webkit_disable.is_some_and(|val| !val.trim().is_empty()) {
        return None;
    }

    if is_env_truthy(maltor_dmabuf_opt_in) {
        return None;
    }

    if is_env_truthy(maltor_disable_dmabuf) || is_env_falsy(maltor_dmabuf_opt_in) {
        return Some("1");
    }

    let is_wayland = session_type
        .map(str::trim)
        .is_some_and(|session| session.eq_ignore_ascii_case("wayland"));
    if is_wayland && has_nvidia_device {
        return Some("1");
    }

    None
}

/// Applies the Linux WebKitGTK DMABUF policy strictly before GTK/WebKitGTK initialization.
/// Uses an in-place `exec` with `Command::env` so `unsafe_code = "forbid"` stays intact
/// in Rust 2024 (where `std::env::set_var` is `unsafe`) while preserving PID, signals, and exit code.
pub fn apply_linux_dmabuf_policy_before_init() {
    #[cfg(target_os = "linux")]
    {
        use std::os::unix::process::CommandExt;

        if std::env::var_os(LINUX_DMABUF_REEXEC_GUARD_ENV).is_some() {
            return;
        }
        let existing = std::env::var(LINUX_DMABUF_ENV).ok();
        let opt_in = std::env::var(LINUX_DMABUF_OPT_IN_ENV).ok();
        let explicit_disable = std::env::var(LINUX_DMABUF_DISABLE_ENV).ok();
        let session = std::env::var("XDG_SESSION_TYPE").ok().or_else(|| {
            std::env::var("WAYLAND_DISPLAY")
                .ok()
                .filter(|v| !v.trim().is_empty())
                .map(|_| "wayland".to_owned())
        });
        let has_nvidia = Path::new("/dev/nvidia0").exists()
            || Path::new("/dev/nvidiactl").exists()
            || Path::new("/proc/driver/nvidia/version").exists();

        if let Some(value) = resolve_linux_dmabuf_policy_with_flags(
            existing.as_deref(),
            opt_in.as_deref(),
            explicit_disable.as_deref(),
            session.as_deref(),
            has_nvidia,
        ) && let Ok(exe) = std::env::current_exe()
        {
            let err = std::process::Command::new(exe)
                .args(std::env::args_os().skip(1))
                .env(LINUX_DMABUF_ENV, value)
                .env(LINUX_DMABUF_REEXEC_GUARD_ENV, "1")
                .exec();
            eprintln!("maltor-desktop: failed to exec with {LINUX_DMABUF_ENV}={value}: {err}");
        }
    }
}

/// Maps the host OS to `MaltorDesktopBridge.platform` (`"darwin" | "win32" | "linux"`).
#[must_use]
pub const fn host_bridge_platform() -> &'static str {
    if cfg!(target_os = "macos") {
        "darwin"
    } else if cfg!(target_os = "windows") {
        "win32"
    } else {
        "linux"
    }
}

/// Semantic titlebar window-control inset reported by the native shell (`"leading"` on macOS Overlay,
/// `"none"` on Windows and Linux where native OS decorations own the titlebar).
#[must_use]
pub const fn host_titlebar_inset() -> &'static str {
    if cfg!(target_os = "macos") {
        "leading"
    } else {
        "none"
    }
}

/// Whether the native window relies on web titlebar drag regions (macOS Overlay titlebar).
#[must_use]
pub const fn host_draggable_titlebar() -> bool {
    cfg!(target_os = "macos")
}

/// Whether native OS menus own workspace shortcuts (macOS app menu bar).
#[must_use]
pub const fn host_menu_owns_workspace_shortcuts() -> bool {
    cfg!(target_os = "macos")
}

/// Computes macOS Overlay traffic-light coordinates aligned to the `44px` titlebar midline (WC-04).
/// `wry` computes `title_bar_frame_height = close_h (16pt) + y` and AppKit places the close button
/// `6pt` above the titlebar bottom, yielding `center_y = y + 2`. For a `44px` titlebar (`mid = 22`),
/// `y = 20.0` aligns the traffic-light centers to `22.0pt`.
#[must_use]
pub fn mac_traffic_light_position() -> (f64, f64) {
    let titlebar = f64::from(DESKTOP_TITLEBAR_HEIGHT);
    let y = (titlebar / 2.0) - MAC_TRAFFIC_LIGHT_CENTER_OFFSET;
    (MAC_TRAFFIC_LIGHT_X, y)
}

/// Login item APIs are supported natively on macOS and Windows; Linux reports unsupported.
#[must_use]
pub const fn is_login_item_supported() -> bool {
    cfg!(any(target_os = "macos", target_os = "windows"))
}

/// Formats the native OS window title for document and edited state parity (DI-08).
#[must_use]
pub fn format_document_title(state: &DesktopDocumentState, is_macos: bool) -> String {
    let edited = state.document_edited == Some(true);
    let filename = state
        .represented_filename
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|raw| {
            Path::new(raw)
                .file_name()
                .and_then(|name| name.to_str())
                .filter(|name| !name.is_empty())
                .unwrap_or(raw)
        });

    if is_macos {
        match (filename, edited) {
            (Some(name), true) => format!("{name} — Edited"),
            (Some(name), false) => name.to_owned(),
            (None, true) => "Maltor — Edited".to_owned(),
            (None, false) => "Maltor".to_owned(),
        }
    } else {
        let prefix = if edited { "*" } else { "" };
        match filename {
            Some(name) => format!("{prefix}{name} - Maltor"),
            None => format!("{prefix}Maltor"),
        }
    }
}

/// Converts a validated `#rrggbb` `DesktopHexColor` into a Tauri RGBA `Color`.
#[must_use]
pub fn hex_to_tauri_color(hex: &DesktopHexColor) -> Color {
    let raw = hex.as_str().trim_start_matches('#');
    if raw.len() == 6
        && let (Ok(r), Ok(g), Ok(b)) = (
            u8::from_str_radix(&raw[0..2], 16),
            u8::from_str_radix(&raw[2..4], 16),
            u8::from_str_radix(&raw[4..6], 16),
        )
    {
        return Color(r, g, b, 255);
    }
    Color(18, 18, 21, 255)
}

fn is_env_truthy(val: Option<&str>) -> bool {
    val.map(str::trim).is_some_and(|v| {
        v == "1"
            || v.eq_ignore_ascii_case("true")
            || v.eq_ignore_ascii_case("yes")
            || v.eq_ignore_ascii_case("on")
    })
}

fn is_env_falsy(val: Option<&str>) -> bool {
    val.map(str::trim).is_some_and(|v| {
        v == "0"
            || v.eq_ignore_ascii_case("false")
            || v.eq_ignore_ascii_case("no")
            || v.eq_ignore_ascii_case("off")
    })
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn formats_document_titles_and_mac_traffic_lights_consistently() {
        assert_eq!(mac_traffic_light_position(), (16.0, 20.0));
        if cfg!(target_os = "macos") {
            assert_eq!(host_titlebar_inset(), "leading");
            assert!(host_draggable_titlebar());
            assert!(host_menu_owns_workspace_shortcuts());
        } else {
            assert_eq!(host_titlebar_inset(), "none");
            assert!(!host_draggable_titlebar());
            assert!(!host_menu_owns_workspace_shortcuts());
        }

        let edited_doc = DesktopDocumentState {
            represented_filename: Some("/Users/dev/project/README.md".to_owned()),
            document_edited: Some(true),
        };
        assert_eq!(
            format_document_title(&edited_doc, true),
            "README.md — Edited"
        );
        assert_eq!(
            format_document_title(&edited_doc, false),
            "*README.md - Maltor"
        );

        let clean_doc = DesktopDocumentState {
            represented_filename: Some("notes.md".to_owned()),
            document_edited: Some(false),
        };
        assert_eq!(format_document_title(&clean_doc, true), "notes.md");
        assert_eq!(
            format_document_title(&clean_doc, false),
            "notes.md - Maltor"
        );

        let hex = DesktopHexColor::new("#121215").unwrap();
        assert_eq!(hex_to_tauri_color(&hex), Color(18, 18, 21, 255));
    }
}
