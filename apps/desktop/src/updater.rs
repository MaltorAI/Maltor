use std::collections::HashSet;

use tauri_plugin_updater::UpdaterExt;
use url::Url;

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

fn validate_updater_endpoint(raw: &str) -> Result<Url, UpdaterConfigError> {
    if has_control_characters(raw) || raw.chars().any(char::is_whitespace) {
        return Err(UpdaterConfigError::UnsafeCharacters);
    }
    if raw.is_empty() {
        return Err(UpdaterConfigError::InvalidUrl);
    }
    if raw.len() > MAX_UPDATER_URL_LENGTH {
        return Err(UpdaterConfigError::UrlTooLong);
    }

    let parsed = Url::parse(raw).map_err(|_| UpdaterConfigError::InvalidUrl)?;
    if parsed.scheme() != "https" {
        return Err(UpdaterConfigError::InsecureScheme);
    }

    // WHATWG URL parsing silently collapses extra slashes (`https:///no-host` -> `https://no-host/`).
    // Require `https://` followed immediately by a non-slash authority character.
    let authority_rest = raw
        .get(parsed.scheme().len()..)
        .and_then(|rest| rest.strip_prefix("://"));
    if authority_rest
        .is_none_or(|rest| rest.is_empty() || rest.starts_with('/') || rest.starts_with('\\'))
    {
        return Err(UpdaterConfigError::MissingHost);
    }

    if !parsed.has_host() || parsed.host_str().is_none_or(str::is_empty) {
        return Err(UpdaterConfigError::MissingHost);
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(UpdaterConfigError::CredentialsNotAllowed);
    }

    Ok(parsed)
}

fn has_control_characters(input: &str) -> bool {
    input.bytes().any(|byte| byte <= 0x1F || byte == 0x7F)
}
