//! Static web workbench hosting (`--web [path]`) and optional `embed-web` single-binary assets.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use axum::Router;
use axum::body::Body;
use axum::extract::{Request, State};
use axum::http::header::{ALLOW, CACHE_CONTROL, CONTENT_LENGTH, CONTENT_TYPE, HeaderValue};
use axum::http::{Method, StatusCode};
use axum::response::{IntoResponse, Response};
use maltor_contract::errors::{DomainErrorEnvelope, ErrorCode};
use maltor_daemon_core::runtime::normalize_canonical_path;

use crate::error::TransportError;
use crate::state::WebServeOption;

const IMMUTABLE_CACHE_CONTROL: &str = "public, max-age=31536000, immutable";
const NO_CACHE_CONTROL: &str = "no-cache";
const DEFAULT_WEB_DIST_DIR: &str = "./apps/web/dist";
const RESERVED_FIRST_SEGMENTS: [&str; 5] = ["api", "ws", "mcp", "healthz", "readyz"];

#[cfg(feature = "embed-web")]
#[derive(rust_embed::Embed)]
#[folder = "../../apps/web/dist"]
#[allow_missing = true]
struct EmbeddedWebAssets;

#[derive(Debug, thiserror::Error)]
pub enum WebStaticError {
    #[error("{0}")]
    InvalidRoot(String),
}

#[derive(Debug, Clone)]
enum WebAssetSource {
    Directory(Arc<PathBuf>),
    #[cfg(feature = "embed-web")]
    Embedded,
}

/// Builds the fallback static asset router for `--web [path]` or `embed-web`.
pub fn build_web_router(option: &WebServeOption) -> Result<Option<Router>, WebStaticError> {
    let source = match option {
        WebServeOption::Disabled => return Ok(None),
        WebServeOption::Directory(root) => {
            let canonical = validate_directory_root(root)?;
            WebAssetSource::Directory(Arc::new(canonical))
        }
        WebServeOption::EmbeddedOrDefault => resolve_embedded_or_default_source()?,
    };

    Ok(Some(
        Router::new()
            .fallback(handle_web_request)
            .with_state(source),
    ))
}

fn validate_directory_root(root: &Path) -> Result<PathBuf, WebStaticError> {
    let canonical = canonicalize_normalized(root).map_err(|err| {
        WebStaticError::InvalidRoot(format!(
            "web static root '{}' is invalid or inaccessible: {err}",
            root.display()
        ))
    })?;
    let meta = std::fs::metadata(&canonical).map_err(|err| {
        WebStaticError::InvalidRoot(format!(
            "failed to stat web static root '{}': {err}",
            canonical.display()
        ))
    })?;
    if !meta.is_dir() {
        return Err(WebStaticError::InvalidRoot(format!(
            "web static root '{}' is not a directory",
            canonical.display()
        )));
    }
    Ok(canonical)
}

fn resolve_embedded_or_default_source() -> Result<WebAssetSource, WebStaticError> {
    #[cfg(feature = "embed-web")]
    {
        if EmbeddedWebAssets::get("index.html").is_some() {
            return Ok(WebAssetSource::Embedded);
        }
        let default_dir = Path::new(DEFAULT_WEB_DIST_DIR);
        if default_dir.is_dir() {
            let canonical = validate_directory_root(default_dir)?;
            return Ok(WebAssetSource::Directory(Arc::new(canonical)));
        }
        Ok(WebAssetSource::Embedded)
    }

    #[cfg(not(feature = "embed-web"))]
    {
        let default_dir = Path::new(DEFAULT_WEB_DIST_DIR);
        if default_dir.is_dir() {
            let canonical = validate_directory_root(default_dir)?;
            return Ok(WebAssetSource::Directory(Arc::new(canonical)));
        }
        Err(WebStaticError::InvalidRoot(format!(
            "embedded web assets are disabled and fallback directory '{DEFAULT_WEB_DIST_DIR}' does not exist; pass --web <path> or rebuild with --features embed-web"
        )))
    }
}

async fn handle_web_request(State(source): State<WebAssetSource>, request: Request) -> Response {
    let raw_path = request.uri().path();

    if is_reserved_prefix(raw_path) {
        return TransportError::not_found("Not found").into_response();
    }

    if has_raw_traversal_or_forbidden_bytes(raw_path) {
        return TransportError::forbidden_origin("Path traversal is forbidden").into_response();
    }

    let decoded_path = match percent_decode_path(raw_path) {
        Ok(decoded) => decoded,
        Err(reason) => return TransportError::invalid_input(reason).into_response(),
    };

    if has_decoded_traversal_or_forbidden_bytes(&decoded_path) {
        return TransportError::forbidden_origin("Path traversal is forbidden").into_response();
    }

    if is_reserved_prefix(&decoded_path) {
        return TransportError::not_found("Not found").into_response();
    }

    let method = request.method();
    let is_head = if method == Method::GET {
        false
    } else if method == Method::HEAD {
        true
    } else {
        return method_not_allowed_response();
    };

    let (segments, is_spa_candidate) = normalize_request_segments(&decoded_path);

    match source {
        WebAssetSource::Directory(canonical_root) => {
            serve_from_directory(canonical_root, segments, is_spa_candidate, is_head).await
        }
        #[cfg(feature = "embed-web")]
        WebAssetSource::Embedded => {
            let relative_path = segments.join("/");
            serve_from_embedded(&relative_path, is_spa_candidate, is_head)
        }
    }
}

fn is_reserved_prefix(path: &str) -> bool {
    let first = path
        .split('/')
        .find(|segment| !segment.is_empty() && *segment != ".");
    first.is_some_and(|seg| {
        RESERVED_FIRST_SEGMENTS
            .iter()
            .any(|reserved| seg.eq_ignore_ascii_case(reserved))
    })
}

fn has_raw_traversal_or_forbidden_bytes(raw_path: &str) -> bool {
    if raw_path.contains('\0') || raw_path.contains('\\') || raw_path.contains(':') {
        return true;
    }
    let lower = raw_path.to_ascii_lowercase();
    if lower.contains("%00")
        || lower.contains("%5c")
        || lower.contains("%3a")
        || lower.contains("%2e%2e")
        || lower.contains("%252e")
    {
        return true;
    }
    raw_path.split('/').any(|segment| segment == "..")
}

fn has_decoded_traversal_or_forbidden_bytes(decoded_path: &str) -> bool {
    if decoded_path.contains('\0') || decoded_path.contains('\\') {
        return true;
    }
    let lower = decoded_path.to_ascii_lowercase();
    if lower.contains("%2e%2e") || lower.contains("%5c") || lower.contains("%00") {
        return true;
    }
    decoded_path
        .split('/')
        .any(|segment| segment == ".." || segment.contains(':'))
}

fn percent_decode_path(raw: &str) -> Result<String, String> {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0usize;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            if i + 2 >= bytes.len() {
                return Err("Malformed percent-encoding in request path".to_owned());
            }
            let hi = decode_hex_nibble(bytes[i + 1])
                .ok_or_else(|| "Malformed percent-encoding in request path".to_owned())?;
            let lo = decode_hex_nibble(bytes[i + 2])
                .ok_or_else(|| "Malformed percent-encoding in request path".to_owned())?;
            out.push((hi << 4) | lo);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).map_err(|_| "Request path is not valid UTF-8".to_owned())
}

const fn decode_hex_nibble(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

fn normalize_request_segments(decoded_path: &str) -> (Vec<String>, bool) {
    let segments: Vec<String> = decoded_path
        .split('/')
        .filter(|segment| !segment.is_empty() && *segment != ".")
        .map(ToOwned::to_owned)
        .collect();
    if segments.is_empty() {
        return (vec!["index.html".to_owned()], true);
    }
    let last_has_extension = segments.last().is_some_and(|seg| seg.contains('.'));
    (segments, !last_has_extension)
}

fn canonicalize_normalized(path: &Path) -> std::io::Result<PathBuf> {
    std::fs::canonicalize(path).map(normalize_canonical_path)
}

enum DirectoryLookup {
    Served {
        relative_path: String,
        content_len: usize,
        body: Option<Vec<u8>>,
    },
    Forbidden,
    Missing,
    IoError(String),
}

enum SafeFileCheck {
    File(PathBuf),
    Forbidden,
    Missing,
    IoError(String),
}

fn check_safe_file(canonical_root: &Path, candidate: &Path) -> SafeFileCheck {
    match canonicalize_normalized(candidate) {
        Ok(resolved) => {
            if !resolved.starts_with(canonical_root) {
                return SafeFileCheck::Forbidden;
            }
            match std::fs::metadata(&resolved) {
                Ok(meta) if meta.is_file() => SafeFileCheck::File(resolved),
                Ok(_) => SafeFileCheck::Missing,
                Err(err) if err.kind() == std::io::ErrorKind::NotFound => SafeFileCheck::Missing,
                Err(err) => SafeFileCheck::IoError(err.to_string()),
            }
        }
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            // A dangling symlink inside web_root cannot be canonicalized; treat symlink escape
            // attempts fail-closed as forbidden rather than falling back to index.html.
            if let Ok(sym_meta) = std::fs::symlink_metadata(candidate)
                && sym_meta.file_type().is_symlink()
            {
                return SafeFileCheck::Forbidden;
            }
            SafeFileCheck::Missing
        }
        Err(err) => SafeFileCheck::IoError(err.to_string()),
    }
}

async fn serve_from_directory(
    canonical_root: Arc<PathBuf>,
    segments: Vec<String>,
    is_spa_candidate: bool,
    is_head: bool,
) -> Response {
    let lookup = tokio::task::spawn_blocking(move || -> DirectoryLookup {
        let mut candidate = canonical_root.as_ref().clone();
        for segment in &segments {
            candidate.push(segment);
        }
        let relative_path = segments.join("/");
        let target = match check_safe_file(&canonical_root, &candidate) {
            SafeFileCheck::File(path) => (path, relative_path),
            SafeFileCheck::Forbidden => return DirectoryLookup::Forbidden,
            SafeFileCheck::IoError(msg) => return DirectoryLookup::IoError(msg),
            SafeFileCheck::Missing => {
                if !is_spa_candidate {
                    return DirectoryLookup::Missing;
                }
                let index_candidate = canonical_root.join("index.html");
                match check_safe_file(&canonical_root, &index_candidate) {
                    SafeFileCheck::File(path) => (path, "index.html".to_owned()),
                    SafeFileCheck::Forbidden => return DirectoryLookup::Forbidden,
                    SafeFileCheck::Missing => return DirectoryLookup::Missing,
                    SafeFileCheck::IoError(msg) => return DirectoryLookup::IoError(msg),
                }
            }
        };

        let (resolved_file, served_rel) = target;
        if is_head {
            match std::fs::metadata(&resolved_file) {
                Ok(meta) => {
                    let len = usize::try_from(meta.len()).unwrap_or(usize::MAX);
                    DirectoryLookup::Served {
                        relative_path: served_rel,
                        content_len: len,
                        body: None,
                    }
                }
                Err(err) => DirectoryLookup::IoError(err.to_string()),
            }
        } else {
            match std::fs::read(&resolved_file) {
                Ok(bytes) => {
                    let len = bytes.len();
                    DirectoryLookup::Served {
                        relative_path: served_rel,
                        content_len: len,
                        body: Some(bytes),
                    }
                }
                Err(err) => DirectoryLookup::IoError(err.to_string()),
            }
        }
    })
    .await;

    match lookup {
        Ok(DirectoryLookup::Served {
            relative_path,
            content_len,
            body,
        }) => build_asset_response(&relative_path, content_len, body),
        Ok(DirectoryLookup::Forbidden) => {
            TransportError::forbidden_origin("Path traversal or symlink escape is forbidden")
                .into_response()
        }
        Ok(DirectoryLookup::Missing) => {
            TransportError::not_found("Asset not found").into_response()
        }
        Ok(DirectoryLookup::IoError(msg)) => {
            tracing::error!(error = %msg, "failed to read static web asset");
            TransportError::internal_error("Failed to serve static asset").into_response()
        }
        Err(err) => {
            tracing::error!(error = %err, "static file worker join failed");
            TransportError::internal_error("Failed to serve static asset").into_response()
        }
    }
}

#[cfg(feature = "embed-web")]
fn serve_from_embedded(relative_path: &str, is_spa_candidate: bool, is_head: bool) -> Response {
    let (served_rel, asset) = if let Some(file) = EmbeddedWebAssets::get(relative_path) {
        (relative_path, file)
    } else if is_spa_candidate {
        match EmbeddedWebAssets::get("index.html") {
            Some(index) => ("index.html", index),
            None => {
                return TransportError::not_found("Embedded web index.html not found")
                    .into_response();
            }
        }
    } else {
        return TransportError::not_found("Asset not found").into_response();
    };

    let len = asset.data.len();
    let body = if is_head {
        None
    } else {
        Some(asset.data.into_owned())
    };
    build_asset_response(served_rel, len, body)
}

fn build_asset_response(
    relative_path: &str,
    content_len: usize,
    body: Option<Vec<u8>>,
) -> Response {
    let mime = content_type_for_path(relative_path);
    let cache_control = cache_control_for_relative_path(relative_path);
    let body = match body {
        Some(bytes) => Body::from(bytes),
        None => Body::empty(),
    };

    let mut response = Response::new(body);
    *response.status_mut() = StatusCode::OK;
    let headers = response.headers_mut();
    if let Ok(val) = HeaderValue::from_str(&mime) {
        headers.insert(CONTENT_TYPE, val);
    }
    headers.insert(CACHE_CONTROL, HeaderValue::from_static(cache_control));
    if let Ok(val) = HeaderValue::from_str(&content_len.to_string()) {
        headers.insert(CONTENT_LENGTH, val);
    }
    response
}

fn cache_control_for_relative_path(relative_path: &str) -> &'static str {
    let lower = relative_path.to_ascii_lowercase();
    if lower.ends_with(".html") {
        return NO_CACHE_CONTROL;
    }
    if relative_path.starts_with("assets/") || is_content_hashed_filename(relative_path) {
        return IMMUTABLE_CACHE_CONTROL;
    }
    NO_CACHE_CONTROL
}

fn is_content_hashed_filename(relative_path: &str) -> bool {
    let file_name = relative_path.rsplit('/').next().unwrap_or(relative_path);
    let Some((stem, _ext)) = file_name.rsplit_once('.') else {
        return false;
    };
    let Some((_prefix, hash)) = stem.rsplit_once('-') else {
        return false;
    };
    hash.len() >= 8 && hash.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
}

fn content_type_for_path(relative_path: &str) -> String {
    let ext = Path::new(relative_path)
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase);

    let known = match ext.as_deref() {
        Some("html" | "htm") => Some("text/html; charset=utf-8"),
        Some("js" | "mjs") => Some("text/javascript; charset=utf-8"),
        Some("css") => Some("text/css; charset=utf-8"),
        Some("json" | "map") => Some("application/json; charset=utf-8"),
        Some("svg") => Some("image/svg+xml"),
        Some("png") => Some("image/png"),
        Some("jpg" | "jpeg") => Some("image/jpeg"),
        Some("webp") => Some("image/webp"),
        Some("ico") => Some("image/x-icon"),
        Some("txt") => Some("text/plain; charset=utf-8"),
        Some("webmanifest") => Some("application/manifest+json; charset=utf-8"),
        Some("wasm") => Some("application/wasm"),
        Some("woff") => Some("font/woff"),
        Some("woff2") => Some("font/woff2"),
        Some("xml") => Some("application/xml; charset=utf-8"),
        _ => None,
    };

    if let Some(mime) = known {
        return mime.to_owned();
    }

    #[cfg(feature = "embed-web")]
    {
        mime_guess::from_path(relative_path)
            .first_or_octet_stream()
            .essence_str()
            .to_owned()
    }

    #[cfg(not(feature = "embed-web"))]
    {
        "application/octet-stream".to_owned()
    }
}

fn method_not_allowed_response() -> Response {
    let envelope = DomainErrorEnvelope {
        code: ErrorCode::InvalidInput,
        message: "Method not allowed for static asset".to_owned(),
        retryable: false,
        details: None,
    };
    let mut response = (StatusCode::METHOD_NOT_ALLOWED, axum::Json(envelope)).into_response();
    response
        .headers_mut()
        .insert(ALLOW, HeaderValue::from_static("GET, HEAD"));
    response
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn classifies_reserved_prefixes_and_cache_control() {
        for reserved in [
            "/api",
            "/api/v1/projects",
            "//api/v1/projects",
            "/./api/v1/projects",
            "/API/v1/projects",
            "/ws",
            "/WS",
            "/mcp",
            "/./mcp",
            "/MCP/sub",
            "/healthz",
            "/HealthZ",
            "/readyz",
            "//./readyz",
        ] {
            assert!(
                is_reserved_prefix(reserved),
                "expected reserved: {reserved}"
            );
        }
        assert!(!is_reserved_prefix("/api-docs"));
        assert!(!is_reserved_prefix("/assets/app.js"));
        assert!(!is_reserved_prefix("/"));
        assert!(!is_reserved_prefix("/."));

        assert_eq!(cache_control_for_relative_path("index.html"), "no-cache");
        assert_eq!(
            cache_control_for_relative_path("assets/app.js"),
            IMMUTABLE_CACHE_CONTROL
        );
        assert_eq!(
            cache_control_for_relative_path("vendor-abc12345.css"),
            IMMUTABLE_CACHE_CONTROL
        );
        assert_eq!(cache_control_for_relative_path("app.js"), "no-cache");
    }
}
