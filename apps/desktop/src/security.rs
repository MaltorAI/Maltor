use std::path::{Path, PathBuf};

use maltor_contract::desktop::DesktopOpenTarget;
use url::Url;

pub const MAX_URL_LENGTH: usize = 4096;

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum SecurityError {
    #[error("URL must not be empty")]
    Empty,
    #[error("URL exceeds maximum length of {MAX_URL_LENGTH} bytes")]
    TooLong,
    #[error("URL contains disallowed ASCII control characters")]
    ControlCharacters,
    #[error("disallowed URL scheme")]
    DisallowedScheme,
    #[error("malformed URL")]
    InvalidUrl,
    #[error("URL must include a non-empty host")]
    MissingHost,
    #[error("URL must not embed credentials")]
    CredentialsNotAllowed,
    #[error("invalid mailto recipient")]
    InvalidMailto,
    #[error("invalid maltor:// deep link")]
    InvalidDeepLink,
}

#[must_use]
pub fn has_control_characters(input: &str) -> bool {
    input.bytes().any(|byte| byte <= 0x1F || byte == 0x7F)
}

/// Validates and trims an external URL before passing it to the OS opener.
/// Rejects ASCII control characters BEFORE `Url::parse`, because WHATWG URL parsing silently strips `\r\n\t`.
pub fn validate_external_url(raw: &str) -> Result<String, SecurityError> {
    if has_control_characters(raw) {
        return Err(SecurityError::ControlCharacters);
    }
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(SecurityError::Empty);
    }
    if trimmed.len() > MAX_URL_LENGTH {
        return Err(SecurityError::TooLong);
    }

    let parsed = Url::parse(trimmed).map_err(|_| SecurityError::InvalidUrl)?;
    match parsed.scheme() {
        "http" | "https" => {
            validate_http_like_url(trimmed, &parsed, &["http", "https"])?;
            Ok(trimmed.to_owned())
        }
        "mailto" => {
            let recipient = parsed.path().trim();
            if is_valid_mailto_recipient(recipient) {
                Ok(trimmed.to_owned())
            } else {
                Err(SecurityError::InvalidMailto)
            }
        }
        _ => Err(SecurityError::DisallowedScheme),
    }
}

/// Validates a strict HTTPS URL (no control chars or whitespace, bounded length,
/// explicit `https://` authority, non-empty host, and no embedded credentials).
pub fn validate_https_url(raw: &str, max_len: usize) -> Result<Url, SecurityError> {
    if has_control_characters(raw) || raw.chars().any(char::is_whitespace) {
        return Err(SecurityError::ControlCharacters);
    }
    if raw.is_empty() {
        return Err(SecurityError::Empty);
    }
    if raw.len() > max_len {
        return Err(SecurityError::TooLong);
    }
    let parsed = Url::parse(raw).map_err(|_| SecurityError::InvalidUrl)?;
    validate_http_like_url(raw, &parsed, &["https"])?;
    Ok(parsed)
}

fn validate_http_like_url(
    raw: &str,
    parsed: &Url,
    allowed_schemes: &[&str],
) -> Result<(), SecurityError> {
    if !allowed_schemes.contains(&parsed.scheme()) {
        return Err(SecurityError::DisallowedScheme);
    }
    // WHATWG URL parsing silently collapses extra slashes (e.g. `http:///no-host` -> `http://no-host/`).
    // Require an explicit `scheme://` followed immediately by a non-slash authority character.
    let authority_rest = raw
        .get(parsed.scheme().len()..)
        .and_then(|rest| rest.strip_prefix("://"));
    if authority_rest
        .is_none_or(|rest| rest.is_empty() || rest.starts_with('/') || rest.starts_with('\\'))
    {
        return Err(SecurityError::MissingHost);
    }
    if !parsed.has_host() || parsed.host_str().is_none_or(str::is_empty) {
        return Err(SecurityError::MissingHost);
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(SecurityError::CredentialsNotAllowed);
    }
    Ok(())
}

/// Validates a `maltor://` deep-link URL before queuing or forwarding it to the webview.
pub fn validate_deep_link_url(raw: &str) -> Result<String, SecurityError> {
    if has_control_characters(raw) {
        return Err(SecurityError::ControlCharacters);
    }
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(SecurityError::Empty);
    }
    if trimmed.len() > MAX_URL_LENGTH {
        return Err(SecurityError::TooLong);
    }

    let parsed = Url::parse(trimmed).map_err(|_| SecurityError::InvalidDeepLink)?;
    if parsed.scheme() != "maltor" {
        return Err(SecurityError::DisallowedScheme);
    }
    let has_host = parsed.host_str().is_some_and(|host| !host.is_empty());
    let has_path = !parsed.path().trim_start_matches('/').is_empty();
    if !has_host && !has_path {
        return Err(SecurityError::InvalidDeepLink);
    }
    Ok(trimmed.to_owned())
}

/// Parses a CLI argument or OS-opened target into a validated `DesktopOpenTarget`.
/// Rejects control characters, oversized strings, flags, and non-`maltor:` URI schemes.
pub fn parse_open_target<F>(
    raw: &str,
    cwd: Option<&Path>,
    exists_fn: F,
) -> Option<DesktopOpenTarget>
where
    F: Fn(&Path) -> bool,
{
    if has_control_characters(raw) {
        return None;
    }
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_URL_LENGTH || trimmed.starts_with('-') {
        return None;
    }

    if let Ok(url) = validate_deep_link_url(trimmed) {
        return Some(DesktopOpenTarget::Url { url });
    }

    // Reject unknown URI schemes (e.g. file://, javascript:, http://) while preserving
    // Windows drive-letter paths (e.g. C:\foo).
    if has_url_scheme_prefix(trimmed) && !Path::new(trimmed).is_absolute() {
        return None;
    }

    let candidate: PathBuf = match cwd {
        Some(base) if !Path::new(trimmed).is_absolute() => base.join(trimmed),
        _ => PathBuf::from(trimmed),
    };

    if !exists_fn(&candidate) {
        return None;
    }

    let file_path = candidate.to_str()?.to_owned();
    if file_path.is_empty()
        || file_path.len() > MAX_URL_LENGTH
        || has_control_characters(&file_path)
    {
        return None;
    }

    Some(DesktopOpenTarget::Path { file_path })
}

fn is_valid_mailto_recipient(recipient: &str) -> bool {
    if recipient.is_empty() || recipient.starts_with('/') {
        return false;
    }
    if recipient
        .chars()
        .any(|ch| ch.is_whitespace() || ch == '/' || ch == '\\')
    {
        return false;
    }
    let Some((local, domain)) = recipient.split_once('@') else {
        return false;
    };
    !local.is_empty() && !domain.is_empty() && !domain.contains('@')
}

fn has_url_scheme_prefix(input: &str) -> bool {
    let Some((scheme, _rest)) = input.split_once(':') else {
        return false;
    };
    let mut chars = scheme.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    // Single ASCII letter followed by `:` is a Windows drive prefix, not a URL scheme.
    if scheme.len() == 1 && first.is_ascii_alphabetic() {
        return false;
    }
    first.is_ascii_alphabetic()
        && chars.all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '+' | '-' | '.'))
}
