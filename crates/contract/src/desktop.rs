use std::fmt;
use std::str::FromStr;

use serde::{Deserialize, Deserializer, Serialize, Serializer, de};
use utoipa::ToSchema;

use crate::errors::ContractError;
use crate::ids::DaemonInstanceId;
use crate::validation::validate_hex_color;

/// Canonical titlebar height in CSS pixels shared by desktop chrome and the web shell.
pub const DESKTOP_TITLEBAR_HEIGHT: u16 = 44;
pub const DESKTOP_ZOOM_FACTOR_MIN: f64 = 0.75;
pub const DESKTOP_ZOOM_FACTOR_MAX: f64 = 1.75;
pub const DESKTOP_ZOOM_FACTOR_DEFAULT: f64 = 1.0;

/// Clamps a desktop renderer zoom factor into the safe `0.75..=1.75` window range,
/// rounded to two decimal places; non-finite values fall back to `1.0`.
pub fn clamp_desktop_zoom_factor(factor: f64) -> f64 {
    if !factor.is_finite() {
        return DESKTOP_ZOOM_FACTOR_DEFAULT;
    }
    let clamped = factor.clamp(DESKTOP_ZOOM_FACTOR_MIN, DESKTOP_ZOOM_FACTOR_MAX);
    (clamped * 100.0).round() / 100.0
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum DesktopPlatform {
    Macos,
    Windows,
    Linux,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum DesktopThemeSource {
    System,
    Light,
    Dark,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, ToSchema)]
#[schema(value_type = String, pattern = "^#[0-9a-fA-F]{6}$")]
pub struct DesktopHexColor(String);

impl DesktopHexColor {
    pub fn new(raw: impl AsRef<str>) -> Result<Self, ContractError> {
        validate_hex_color(raw.as_ref()).map(Self)
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl TryFrom<String> for DesktopHexColor {
    type Error = ContractError;

    fn try_from(value: String) -> Result<Self, Self::Error> {
        Self::new(value)
    }
}

impl TryFrom<&str> for DesktopHexColor {
    type Error = ContractError;

    fn try_from(value: &str) -> Result<Self, Self::Error> {
        Self::new(value)
    }
}

impl FromStr for DesktopHexColor {
    type Err = ContractError;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        Self::new(s)
    }
}

impl AsRef<str> for DesktopHexColor {
    fn as_ref(&self) -> &str {
        &self.0
    }
}

impl fmt::Display for DesktopHexColor {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl Serialize for DesktopHexColor {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        self.0.serialize(serializer)
    }
}

impl<'de> Deserialize<'de> for DesktopHexColor {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let raw = String::deserialize(deserializer)?;
        Self::new(raw).map_err(de::Error::custom)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "kebab-case")]
pub enum DesktopShellCommand {
    OpenSettings,
    ToggleSidebar,
    ToggleInspect,
    ToggleTerminal,
    SwapPanes,
    NewThread,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DesktopNotificationPayload {
    #[serde(deserialize_with = "crate::validation::de_trimmed_string::<_, 1, 120>")]
    #[schema(min_length = 1, max_length = 120, pattern = r"\S")]
    pub title: String,
    #[serde(deserialize_with = "crate::validation::de_trimmed_string::<_, 0, 500>")]
    #[schema(max_length = 500)]
    pub body: String,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "crate::validation::de_opt_trimmed_string::<_, 1, 512>"
    )]
    #[schema(min_length = 1, max_length = 512, pattern = r"\S")]
    pub route: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DesktopNotificationClickPayload {
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "crate::validation::de_opt_trimmed_string::<_, 1, 512>"
    )]
    #[schema(min_length = 1, max_length = 512, pattern = r"\S")]
    pub route: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct LocalDaemonCredentials {
    #[serde(deserialize_with = "crate::validation::de_http_url")]
    #[schema(format = "uri", min_length = 1)]
    pub base_url: String,
    #[serde(deserialize_with = "crate::validation::de_raw_string::<_, 1, 4096>")]
    #[schema(min_length = 1, max_length = 4096)]
    pub token: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub daemon_instance_id: Option<DaemonInstanceId>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DesktopWindowState {
    pub x: f64,
    pub y: f64,
    #[serde(deserialize_with = "crate::validation::de_positive_f64")]
    #[schema(exclusive_minimum = 0.0)]
    pub width: f64,
    #[serde(deserialize_with = "crate::validation::de_positive_f64")]
    #[schema(exclusive_minimum = 0.0)]
    pub height: f64,
    pub is_maximized: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_full_screen: Option<bool>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum DesktopConfirmDialogType {
    None,
    Info,
    Warning,
    Error,
    Question,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DesktopConfirmDialogOptions {
    #[serde(rename = "type", default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<DesktopConfirmDialogType>,
    #[serde(deserialize_with = "crate::validation::de_trimmed_string::<_, 1, 120>")]
    #[schema(min_length = 1, max_length = 120, pattern = r"\S")]
    pub title: String,
    #[serde(deserialize_with = "crate::validation::de_trimmed_string::<_, 1, 300>")]
    #[schema(min_length = 1, max_length = 300, pattern = r"\S")]
    pub message: String,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "crate::validation::de_opt_trimmed_string::<_, 0, 1000>"
    )]
    #[schema(max_length = 1000)]
    pub detail: Option<String>,
    #[serde(deserialize_with = "crate::validation::de_trimmed_string::<_, 1, 60>")]
    #[schema(min_length = 1, max_length = 60, pattern = r"\S")]
    pub confirm_label: String,
    #[serde(deserialize_with = "crate::validation::de_trimmed_string::<_, 1, 60>")]
    #[schema(min_length = 1, max_length = 60, pattern = r"\S")]
    pub cancel_label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub destructive: Option<bool>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum DesktopProgressBarMode {
    None,
    Normal,
    Indeterminate,
    Error,
    Paused,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DesktopProgressBarState {
    pub mode: DesktopProgressBarMode,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "crate::validation::de_opt_unit_interval_f64"
    )]
    #[schema(minimum = 0.0, maximum = 1.0)]
    pub progress: Option<f64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DesktopLoginItemState {
    pub supported: bool,
    pub open_at_login: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DesktopDocumentState {
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "crate::validation::de_opt_raw_string::<_, 0, 4096>"
    )]
    #[schema(max_length = 4096)]
    pub represented_filename: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub document_edited: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DesktopBeforeQuitStatus {
    pub has_blocking_work: bool,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "crate::validation::de_opt_trimmed_string::<_, 0, 300>"
    )]
    #[schema(max_length = 300)]
    pub reason: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
pub enum DesktopOpenTarget {
    Url {
        #[serde(deserialize_with = "crate::validation::de_raw_string::<_, 1, 4096>")]
        #[schema(min_length = 1, max_length = 4096)]
        url: String,
    },
    Path {
        #[serde(
            rename = "filePath",
            deserialize_with = "crate::validation::de_raw_string::<_, 1, 4096>"
        )]
        #[schema(min_length = 1, max_length = 4096)]
        file_path: String,
    },
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn clamp_desktop_zoom_factor_handles_non_finite_and_out_of_range_values() {
        let cases = [
            (f64::NAN, 1.0),
            (f64::INFINITY, 1.0),
            (f64::NEG_INFINITY, 1.0),
            (0.1, 0.75),
            (0.75, 0.75),
            (1.236, 1.24),
            (1.75, 1.75),
            (5.0, 1.75),
        ];
        for (input, expected) in cases {
            assert_eq!(clamp_desktop_zoom_factor(input), expected, "input={input}");
        }
    }

    #[test]
    fn desktop_platform_rejects_node_legacy_names_and_hex_color_validates_pattern() {
        for (variant, expected) in [
            (DesktopPlatform::Macos, "\"macos\""),
            (DesktopPlatform::Windows, "\"windows\""),
            (DesktopPlatform::Linux, "\"linux\""),
        ] {
            let encoded = serde_json::to_string(&variant).unwrap();
            assert_eq!(encoded, expected);
            let decoded: DesktopPlatform = serde_json::from_str(&encoded).unwrap();
            assert_eq!(decoded, variant);
        }
        for legacy in ["\"darwin\"", "\"win32\"", "\"freebsd\""] {
            assert!(serde_json::from_str::<DesktopPlatform>(legacy).is_err());
        }
        for valid in ["\"#ffffff\"", "\"#121215\"", "\"#AbCdEf\""] {
            assert!(serde_json::from_str::<DesktopHexColor>(valid).is_ok());
        }
        for invalid in [
            "\"#fff\"",
            "\"121215\"",
            "\"#zzzzzz\"",
            "\"#1234567\"",
            "\"\"",
        ] {
            assert!(
                serde_json::from_str::<DesktopHexColor>(invalid).is_err(),
                "expected hex color failure for {invalid}"
            );
        }
    }

    #[test]
    fn desktop_bridge_payloads_enforce_bounds_and_fail_closed() {
        let valid_notification =
            r#"{"title":"  Build Ready  ","body":"Done","route":"/threads/1"}"#;
        let parsed: DesktopNotificationPayload = serde_json::from_str(valid_notification).unwrap();
        assert_eq!(parsed.title, "Build Ready");

        let invalid_notifications = [
            r#"{"title":"   ","body":"ok"}"#,
            &format!(r#"{{"title":"{}","body":"ok"}}"#, "t".repeat(121)),
            &format!(r#"{{"title":"ok","body":"{}"}}"#, "b".repeat(501)),
        ];
        for raw in invalid_notifications {
            assert!(serde_json::from_str::<DesktopNotificationPayload>(raw).is_err());
        }

        let invalid_progress = [
            r#"{"mode":"normal","progress":-0.1}"#,
            r#"{"mode":"normal","progress":1.5}"#,
        ];
        for raw in invalid_progress {
            assert!(serde_json::from_str::<DesktopProgressBarState>(raw).is_err());
        }

        assert!(
            serde_json::from_str::<DesktopOpenTarget>(r#"{"kind":"unknown","url":"https://a"}"#)
                .is_err()
        );
        assert!(
            serde_json::from_str::<DesktopWindowState>(
                r#"{"x":0,"y":0,"width":0,"height":400,"isMaximized":false}"#
            )
            .is_err()
        );
    }
}
