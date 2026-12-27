use std::path::{Path, PathBuf};

use maltor_contract::desktop::DesktopOpenTarget;
use url::Url;

pub const MAX_URL_LENGTH: usize = 4096;

/// Policy decision for top-level / popup WebView navigations (DN-14 / DN-23).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum WebviewNavigationDecision {
    AllowInternal,
    OpenExternal(String),
    Deny,
}

fn is_same_origin(url: &Url, allowed: &Url) -> bool {
    url.scheme().eq_ignore_ascii_case(allowed.scheme())
        && url.port_or_known_default() == allowed.port_or_known_default()
        && match (url.host_str(), allowed.host_str()) {
            (Some(a), Some(b)) => a.eq_ignore_ascii_case(b),
            _ => false,
        }
}

fn is_pinned_tauri_asset_url(url: &Url) -> bool {
    match url.scheme() {
        "tauri" => {
            url.host_str()
                .is_some_and(|host| host.eq_ignore_ascii_case("localhost"))
                && url.port().is_none()
        }
        "http" | "https" => {
            url.host_str()
                .is_some_and(|host| host.eq_ignore_ascii_case("tauri.localhost"))
                && url.port().is_none()
        }
        _ => false,
    }
}

/// Classifies a top-level WebView navigation URL so pinned app origins (and the configured dev
/// server origin in non-packaged builds) load in-place, validated external `http(s)` / `mailto`
/// links hand off to the OS browser, and hostile schemes or credentialed URLs are denied.
#[must_use]
pub fn classify_webview_navigation(
    url: &Url,
    allowed_dev_origin: Option<&Url>,
) -> WebviewNavigationDecision {
    let raw = url.as_str();
    if has_control_characters(raw) || !url.username().is_empty() || url.password().is_some() {
        return WebviewNavigationDecision::Deny;
    }

    if is_pinned_tauri_asset_url(url) {
        return WebviewNavigationDecision::AllowInternal;
    }

    match url.scheme() {
        "about" => {
            if raw.eq_ignore_ascii_case("about:blank") {
                WebviewNavigationDecision::AllowInternal
            } else {
                WebviewNavigationDecision::Deny
            }
        }
        "http" | "https" => {
            if allowed_dev_origin.is_some_and(|dev_origin| is_same_origin(url, dev_origin)) {
                return WebviewNavigationDecision::AllowInternal;
            }
            match validate_external_url(raw) {
                Ok(validated) => WebviewNavigationDecision::OpenExternal(validated),
                Err(_) => WebviewNavigationDecision::Deny,
            }
        }
        "mailto" => match validate_external_url(raw) {
            Ok(validated) => WebviewNavigationDecision::OpenExternal(validated),
            Err(_) => WebviewNavigationDecision::Deny,
        },
        _ => WebviewNavigationDecision::Deny,
    }
}

/// Classifies a popup (`window.open` / `target="_blank"`) URL so valid external or local-server
/// `http(s)` / `mailto` URLs hand off to the OS browser while app-internal asset URLs and hostile
/// schemes are denied without spawning a second WebView.
#[must_use]
pub fn classify_webview_popup(url: &Url) -> WebviewNavigationDecision {
    let raw = url.as_str();
    if has_control_characters(raw)
        || !url.username().is_empty()
        || url.password().is_some()
        || is_pinned_tauri_asset_url(url)
    {
        return WebviewNavigationDecision::Deny;
    }

    match validate_external_url(raw) {
        Ok(validated) => WebviewNavigationDecision::OpenExternal(validated),
        Err(_) => WebviewNavigationDecision::Deny,
    }
}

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

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn classifies_internal_external_and_hostile_webview_navigations() {
        let dev_origin = Url::parse("http://127.0.0.1:5173").unwrap();

        for internal in [
            "tauri://localhost/index.html",
            "about:blank",
            "http://tauri.localhost/index.html",
            "https://tauri.localhost/index.html",
        ] {
            let parsed = Url::parse(internal).unwrap();
            assert_eq!(
                classify_webview_navigation(&parsed, None),
                WebviewNavigationDecision::AllowInternal,
                "expected AllowInternal in packaged mode for {internal}"
            );
        }

        // Exact dev server origin is allowed only when dev_origin is configured.
        let dev_page = Url::parse("http://127.0.0.1:5173/settings").unwrap();
        assert_eq!(
            classify_webview_navigation(&dev_page, Some(&dev_origin)),
            WebviewNavigationDecision::AllowInternal
        );
        assert_eq!(
            classify_webview_navigation(&dev_page, None),
            WebviewNavigationDecision::OpenExternal(dev_page.as_str().to_owned())
        );

        // Other local servers or port-spoofed tauri.localhost must hand off externally, never hijack main WebView.
        for external in [
            "https://maltorai.com/docs",
            "http://example.com/path?a=1#frag",
            "mailto:support@maltorai.com?subject=Hi",
            "http://localhost:3000/",
            "http://127.0.0.1:8080/admin",
            "http://tauri.localhost:8080/index.html",
        ] {
            let parsed = Url::parse(external).unwrap();
            assert_eq!(
                classify_webview_navigation(&parsed, Some(&dev_origin)),
                WebviewNavigationDecision::OpenExternal(parsed.as_str().to_owned()),
                "expected OpenExternal for {external}"
            );
            assert_eq!(
                classify_webview_popup(&parsed),
                WebviewNavigationDecision::OpenExternal(parsed.as_str().to_owned()),
                "expected popup OpenExternal for {external}"
            );
        }

        // Popups to the dev origin itself still route externally rather than silently dropping.
        assert_eq!(
            classify_webview_popup(&dev_page),
            WebviewNavigationDecision::OpenExternal(dev_page.as_str().to_owned())
        );
        assert_eq!(
            classify_webview_popup(&Url::parse("tauri://localhost/index.html").unwrap()),
            WebviewNavigationDecision::Deny
        );

        for denied in [
            "file:///etc/passwd",
            "javascript:alert(1)",
            "data:text/html,<script>alert(1)</script>",
            "ftp://example.com/file",
            "tel:+15551234567",
            "about:srcdoc",
            "about:blank#frag",
            "tauri://evil.example/index.html",
            "tauri://localhost:8080/index.html",
            "https://user:pass@example.com/secret",
            "https://user@example.com/secret",
            "http://user:pass@127.0.0.1:5173/",
            "tauri://user@localhost/index.html",
            "mailto:/etc/passwd",
            "mailto:not-an-email",
        ] {
            let parsed = Url::parse(denied).unwrap();
            assert_eq!(
                classify_webview_navigation(&parsed, Some(&dev_origin)),
                WebviewNavigationDecision::Deny,
                "expected Deny for {denied}"
            );
            assert_eq!(
                classify_webview_popup(&parsed),
                WebviewNavigationDecision::Deny,
                "expected popup Deny for {denied}"
            );
        }
    }
}
