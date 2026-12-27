use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

use maltor_contract::desktop::{
    DESKTOP_ZOOM_FACTOR_DEFAULT, DesktopHexColor, DesktopThemeSource, clamp_desktop_zoom_factor,
};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

pub const SHELL_PREFS_FILENAME: &str = "shell-prefs.json";
pub const DEFAULT_LIGHT_BACKGROUND: &str = "#ffffff";
pub const DEFAULT_DARK_BACKGROUND: &str = "#121215";
const MAX_PREFS_FILE_BYTES: u64 = 64 * 1024;

#[derive(Debug, thiserror::Error)]
pub enum PrefsError {
    #[error("failed to persist shell preferences: {0}")]
    Io(#[from] std::io::Error),
    #[error("failed to serialize shell preferences: {0}")]
    Json(#[from] serde_json::Error),
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellPreferences {
    pub theme_source: DesktopThemeSource,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub background_color: Option<DesktopHexColor>,
    pub zoom_factor: f64,
}

impl Default for ShellPreferences {
    fn default() -> Self {
        Self {
            theme_source: DesktopThemeSource::System,
            background_color: None,
            zoom_factor: DESKTOP_ZOOM_FACTOR_DEFAULT,
        }
    }
}

impl ShellPreferences {
    #[must_use]
    pub fn prefs_path(config_dir: &Path) -> PathBuf {
        config_dir.join(SHELL_PREFS_FILENAME)
    }

    /// Loads `shell-prefs.json` synchronously before creating the main window so startup avoids a
    /// theme flash; recovers cleanly to defaults on missing, oversized, or corrupt JSON.
    #[must_use]
    pub fn load(config_dir: &Path) -> Self {
        let path = Self::prefs_path(config_dir);
        let Ok(meta) = fs::metadata(&path) else {
            return Self::default();
        };
        if !meta.is_file() || meta.len() > MAX_PREFS_FILE_BYTES {
            return Self::default();
        }
        let Ok(bytes) = fs::read(&path) else {
            return Self::default();
        };
        let Ok(raw_value) = serde_json::from_slice::<serde_json::Value>(&bytes) else {
            return Self::default();
        };
        let Some(obj) = raw_value.as_object() else {
            return Self::default();
        };

        let theme_source = obj
            .get("themeSource")
            .and_then(|v| serde_json::from_value::<DesktopThemeSource>(v.clone()).ok())
            .unwrap_or(DesktopThemeSource::System);

        let background_color = obj
            .get("backgroundColor")
            .and_then(|v| serde_json::from_value::<DesktopHexColor>(v.clone()).ok());

        let zoom_factor = obj
            .get("zoomFactor")
            .and_then(serde_json::Value::as_f64)
            .map_or(DESKTOP_ZOOM_FACTOR_DEFAULT, clamp_desktop_zoom_factor);

        Self {
            theme_source,
            background_color,
            zoom_factor,
        }
    }

    /// Atomically persists validated preferences with `0600` permissions on Unix.
    pub fn save(&self, config_dir: &Path) -> Result<(), PrefsError> {
        let normalized = Self {
            theme_source: self.theme_source,
            background_color: self.background_color.clone(),
            zoom_factor: clamp_desktop_zoom_factor(self.zoom_factor),
        };
        let mut serialized = serde_json::to_string_pretty(&normalized)?;
        serialized.push('\n');

        ensure_config_dir(config_dir)?;
        let target_path = Self::prefs_path(config_dir);
        let suffix = Uuid::new_v4().simple().to_string();
        let temp_path = config_dir.join(format!(
            ".shell-prefs.{}.{}.tmp",
            std::process::id(),
            &suffix[..8]
        ));

        let write_result = (|| -> Result<(), std::io::Error> {
            let mut opts = OpenOptions::new();
            opts.write(true).create_new(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                opts.mode(0o600);
            }

            let mut file = opts.open(&temp_path)?;
            file.write_all(serialized.as_bytes())?;
            file.sync_all()?;
            drop(file);

            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                fs::set_permissions(&temp_path, fs::Permissions::from_mode(0o600))?;
            }

            fs::rename(&temp_path, &target_path)?;
            Ok(())
        })();

        if write_result.is_err() {
            let _ = fs::remove_file(&temp_path);
        }
        write_result?;
        Ok(())
    }

    pub fn set_zoom_factor(&mut self, factor: f64) -> f64 {
        let clamped = clamp_desktop_zoom_factor(factor);
        self.zoom_factor = clamped;
        clamped
    }

    #[must_use]
    pub fn resolve_background_color(&self, is_dark: bool) -> DesktopHexColor {
        if let Some(hex) = &self.background_color {
            return hex.clone();
        }
        default_background_hex(is_dark)
    }
}

#[must_use]
pub fn default_background_hex(is_dark: bool) -> DesktopHexColor {
    let literal = if is_dark {
        DEFAULT_DARK_BACKGROUND
    } else {
        DEFAULT_LIGHT_BACKGROUND
    };
    match DesktopHexColor::new(literal) {
        Ok(color) => color,
        Err(_) => unreachable!("static default background hex must be valid"),
    }
}

fn ensure_config_dir(dir: &Path) -> Result<(), std::io::Error> {
    if dir.exists() {
        return Ok(());
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        let mut builder = fs::DirBuilder::new();
        builder.recursive(true).mode(0o700);
        builder.create(dir)?;
    }
    #[cfg(not(unix))]
    {
        fs::create_dir_all(dir)?;
    }
    Ok(())
}
