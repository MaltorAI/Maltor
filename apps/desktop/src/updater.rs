use std::collections::HashSet;

use tauri_plugin_dialog::{
    DialogExt, MessageDialogButtons, MessageDialogKind, MessageDialogResult,
};
use tauri_plugin_updater::UpdaterExt;
use url::Url;

use crate::security::{SecurityError, has_control_characters, validate_https_url};

pub const ENV_UPDATER_ENDPOINTS: &str = "MALTOR_UPDATER_ENDPOINTS";
pub const MAX_UPDATER_URL_LENGTH: usize = 2048;
pub const MAX_UPDATER_ENDPOINTS: usize = 8;

pub const DEFAULT_UPDATER_ENDPOINTS: &[&str] = &[
    "https://releases.maltorai.com/latest.json",
    "https://github.com/MaltorAI/Maltor/releases/latest/download/latest.json",
];

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum UpdaterConfigError {
    #[error("updater endpoints must not be empty")]
    EmptyEndpoints,
    #[error("updater endpoints exceed maximum count of {MAX_UPDATER_ENDPOINTS}")]
    TooManyEndpoints,
    #[error("updater endpoint exceeds maximum length of {MAX_UPDATER_URL_LENGTH} bytes")]
    UrlTooLong,
    #[error("updater endpoint contains disallowed control characters or whitespace")]
    UnsafeCharacters,
    #[error("updater endpoint is not a valid URL")]
    InvalidUrl,
    #[error("updater endpoint must use https:// scheme")]
    InsecureScheme,
    #[error("updater endpoint must include a non-empty host")]
    MissingHost,
    #[error("updater endpoint must not embed credentials")]
    CredentialsNotAllowed,
}

#[derive(Debug, thiserror::Error)]
pub enum UpdaterBuildError {
    #[error(transparent)]
    Config(#[from] UpdaterConfigError),
    #[error(transparent)]
    Plugin(#[from] tauri_plugin_updater::Error),
}

#[must_use]
pub fn default_updater_endpoints() -> Vec<String> {
    DEFAULT_UPDATER_ENDPOINTS
        .iter()
        .map(|endpoint| (*endpoint).to_owned())
        .collect()
}

/// Extracts configured updater endpoints from the `plugins.updater` config block,
/// falling back to `DEFAULT_UPDATER_ENDPOINTS` when omitted.
#[must_use]
pub fn configured_endpoints_from_plugin_config(config: Option<&serde_json::Value>) -> Vec<String> {
    let extracted: Vec<String> = config
        .and_then(|value| value.get("endpoints"))
        .and_then(serde_json::Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(serde_json::Value::as_str)
                .map(ToOwned::to_owned)
                .collect()
        })
        .unwrap_or_default();

    if extracted.is_empty() {
        default_updater_endpoints()
    } else {
        extracted
    }
}

/// Resolves updater manifest endpoints using an optional `MALTOR_UPDATER_ENDPOINTS`
/// override (comma- or space-separated) with fallback to `configured` defaults.
///
/// Enforces fail-closed HTTPS-only validation: rejects non-`https://` schemes,
/// embedded credentials, missing hosts, control chars/whitespace, oversized URLs,
/// empty endpoint lists, and more than `MAX_UPDATER_ENDPOINTS` unique entries.
pub fn resolve_updater_endpoints(
    env_override: Option<&str>,
    configured: &[String],
) -> Result<Vec<Url>, UpdaterConfigError> {
    let candidates: Vec<&str> = match env_override {
        Some(raw) => {
            if has_control_characters(raw) {
                return Err(UpdaterConfigError::UnsafeCharacters);
            }
            if raw.trim().is_empty() {
                configured.iter().map(String::as_str).collect()
            } else {
                let parsed: Vec<&str> = raw
                    .split([',', ' '])
                    .filter(|token| !token.is_empty())
                    .collect();
                if parsed.is_empty() {
                    return Err(UpdaterConfigError::EmptyEndpoints);
                }
                parsed
            }
        }
        None => configured.iter().map(String::as_str).collect(),
    };

    if candidates.is_empty() {
        return Err(UpdaterConfigError::EmptyEndpoints);
    }

    let mut seen = HashSet::with_capacity(candidates.len().min(MAX_UPDATER_ENDPOINTS));
    let mut resolved = Vec::with_capacity(candidates.len().min(MAX_UPDATER_ENDPOINTS));

    for candidate in candidates {
        let url = validate_updater_endpoint(candidate)?;
        if seen.insert(url.as_str().to_owned()) {
            if resolved.len() >= MAX_UPDATER_ENDPOINTS {
                return Err(UpdaterConfigError::TooManyEndpoints);
            }
            resolved.push(url);
        }
    }

    if resolved.is_empty() {
        return Err(UpdaterConfigError::EmptyEndpoints);
    }

    Ok(resolved)
}

/// Resolves updater endpoints using the live `MALTOR_UPDATER_ENDPOINTS` environment variable.
pub fn resolve_updater_endpoints_from_env(
    configured: &[String],
) -> Result<Vec<Url>, UpdaterConfigError> {
    let env_override = std::env::var(ENV_UPDATER_ENDPOINTS).ok();
    resolve_updater_endpoints(env_override.as_deref(), configured)
}

/// Builds a Tauri updater handle configured with validated HTTPS endpoints.
pub fn build_updater<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    configured: &[String],
) -> Result<tauri_plugin_updater::Updater, UpdaterBuildError> {
    let endpoints = resolve_updater_endpoints_from_env(configured)?;
    let updater = app.updater_builder().endpoints(endpoints)?.build()?;
    Ok(updater)
}

/// Checks configured HTTPS update endpoints (honoring `MALTOR_UPDATER_ENDPOINTS`)
/// on the async runtime and guides the user through native dialogs.
pub fn spawn_interactive_update_check(app: &tauri::AppHandle) {
    let app_handle = app.clone();
    let configured = configured_endpoints_from_plugin_config(app.config().plugins.0.get("updater"));

    tauri::async_runtime::spawn(async move {
        let updater = match build_updater(&app_handle, &configured) {
            Ok(updater) => updater,
            Err(err) => {
                tracing::warn!(
                    error = %err,
                    env = ENV_UPDATER_ENDPOINTS,
                    "failed to build desktop updater"
                );
                show_update_dialog(
                    &app_handle,
                    "Update Check Failed",
                    format!("Could not check for updates.\n\n{err}"),
                    MessageDialogKind::Warning,
                );
                return;
            }
        };

        match updater.check().await {
            Ok(None) => {
                show_update_dialog(
                    &app_handle,
                    "No Updates Available",
                    "Maltor is up to date.",
                    MessageDialogKind::Info,
                );
            }
            Ok(Some(update)) => {
                let version = update.version.clone();
                let dialog_app = app_handle.clone();
                app_handle
                    .dialog()
                    .message(format!(
                        "Maltor v{version} is available. Download and install now?"
                    ))
                    .title("Update Available")
                    .kind(MessageDialogKind::Info)
                    .buttons(MessageDialogButtons::OkCancelCustom(
                        "Download & Install".to_owned(),
                        "Later".to_owned(),
                    ))
                    .show_with_result(move |result| {
                        let accepted = matches!(
                            result,
                            MessageDialogResult::Ok | MessageDialogResult::Yes
                        ) || matches!(
                            &result,
                            MessageDialogResult::Custom(label) if label == "Download & Install"
                        );
                        if !accepted {
                            return;
                        }
                        let install_app = dialog_app.clone();
                        let installed_version = version.clone();
                        tauri::async_runtime::spawn(async move {
                            match update.download_and_install(|_, _| {}, || {}).await {
                                Ok(()) => {
                                    show_update_dialog(
                                        &install_app,
                                        "Update Ready",
                                        format!(
                                            "Maltor v{installed_version} has been installed. Restart Maltor when ready to finish updating."
                                        ),
                                        MessageDialogKind::Info,
                                    );
                                }
                                Err(err) => {
                                    tracing::warn!(
                                        error = %err,
                                        version = %installed_version,
                                        "failed to download or install update"
                                    );
                                    show_update_dialog(
                                        &install_app,
                                        "Update Failed",
                                        format!(
                                            "Failed to install Maltor v{installed_version}.\n\n{err}"
                                        ),
                                        MessageDialogKind::Error,
                                    );
                                }
                            }
                        });
                    });
            }
            Err(err) => {
                tracing::warn!(error = %err, "desktop update check failed");
                show_update_dialog(
                    &app_handle,
                    "Update Check Failed",
                    format!("Could not check for updates.\n\n{err}"),
                    MessageDialogKind::Warning,
                );
            }
        }
    });
}

fn show_update_dialog(
    app: &tauri::AppHandle,
    title: &str,
    message: impl Into<String>,
    kind: MessageDialogKind,
) {
    app.dialog()
        .message(message)
        .title(title)
        .kind(kind)
        .show(|_| {});
}

fn validate_updater_endpoint(raw: &str) -> Result<Url, UpdaterConfigError> {
    validate_https_url(raw, MAX_UPDATER_URL_LENGTH).map_err(|err| match err {
        SecurityError::ControlCharacters => UpdaterConfigError::UnsafeCharacters,
        SecurityError::TooLong => UpdaterConfigError::UrlTooLong,
        SecurityError::DisallowedScheme => UpdaterConfigError::InsecureScheme,
        SecurityError::MissingHost => UpdaterConfigError::MissingHost,
        SecurityError::CredentialsNotAllowed => UpdaterConfigError::CredentialsNotAllowed,
        SecurityError::Empty
        | SecurityError::InvalidUrl
        | SecurityError::InvalidMailto
        | SecurityError::InvalidDeepLink => UpdaterConfigError::InvalidUrl,
    })
}
