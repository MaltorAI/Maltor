use std::collections::{BTreeMap, BTreeSet};
use std::fmt;
use std::sync::Mutex;

use maltor_contract::errors::{DomainError, DomainErrorEnvelope, ErrorCode};
use sha2::{Digest, Sha256};
use url::Url;
use uuid::Uuid;

use crate::runtime::config::{DaemonEnvMode, format_url_host};
use crate::runtime::errors::RuntimeError;
use crate::transport::loopback_http1::is_loopback_host;

const TOKEN_RANDOM_BYTES: usize = 32;

const LOOPBACK_ALIASES: [&str; 3] = ["127.0.0.1", "localhost", "[::1]"];
const ELECTRON_DESKTOP_ORIGINS: [&str; 1] = ["app://maltor"];
const DEV_ALLOWED_ORIGINS: [&str; 2] = ["http://127.0.0.1:5173", "http://localhost:5173"];

pub struct TokenStore {
    primary_token: String,
    primary_hash: [u8; 32],
    mcp_session_hashes: Mutex<BTreeMap<String, [u8; 32]>>,
}

impl fmt::Debug for TokenStore {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let mcp_session_count = self
            .mcp_session_hashes
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .len();
        f.debug_struct("TokenStore")
            .field("primary_token", &"[REDACTED]")
            .field("mcp_session_count", &mcp_session_count)
            .finish()
    }
}

impl TokenStore {
    pub fn new(primary_token: Option<String>) -> Result<Self, RuntimeError> {
        let token = match primary_token {
            Some(explicit) => {
                if explicit.trim().is_empty() {
                    return Err(RuntimeError::InvalidConfig {
                        reason: "explicit auth token must not be empty or whitespace".to_owned(),
                    });
                }
                explicit
            }
            None => generate_csprng_hex_token()?,
        };
        let primary_hash = sha256_bytes(&token);
        Ok(Self {
            primary_token: token,
            primary_hash,
            mcp_session_hashes: Mutex::new(BTreeMap::new()),
        })
    }

    pub fn generate() -> Result<Self, RuntimeError> {
        Self::new(None)
    }

    #[must_use]
    pub fn primary_token(&self) -> &str {
        &self.primary_token
    }

    #[must_use]
    pub fn verify_bearer(&self, candidate: &str) -> bool {
        if candidate.is_empty() {
            return false;
        }
        let candidate_hash = sha256_bytes(candidate);
        constant_time_eq_32(&candidate_hash, &self.primary_hash)
    }

    pub fn issue_mcp_session_token(&self, session_key: impl Into<String>) -> String {
        let token = generate_csprng_hex_token_infallible();
        let digest = sha256_bytes(&token);
        let mut guard = self
            .mcp_session_hashes
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        guard.insert(session_key.into(), digest);
        token
    }

    pub fn revoke_mcp_session_token(&self, session_key: &str) -> bool {
        let mut guard = self
            .mcp_session_hashes
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        guard.remove(session_key).is_some()
    }

    #[must_use]
    pub fn verify_mcp_or_primary(&self, candidate: &str) -> bool {
        if candidate.is_empty() {
            return false;
        }
        let candidate_hash = sha256_bytes(candidate);
        let mut matched = constant_time_eq_32(&candidate_hash, &self.primary_hash);

        // Scan every stored digest without short-circuiting so verification timing does not leak
        // which slot matched.
        let guard = self
            .mcp_session_hashes
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        for stored_hash in guard.values() {
            matched |= constant_time_eq_32(&candidate_hash, stored_hash);
        }
        matched
    }

    #[must_use]
    pub fn extract_bearer_header(header_value: Option<&str>) -> Option<&str> {
        extract_bearer_header(header_value)
    }
}

#[must_use]
pub fn extract_bearer_header(header_value: Option<&str>) -> Option<&str> {
    let trimmed = header_value?.trim();
    let split_idx = trimmed.find(char::is_whitespace)?;
    let (scheme, rest) = trimmed.split_at(split_idx);
    if !scheme.eq_ignore_ascii_case("bearer") {
        return None;
    }
    let token = rest.trim();
    if token.is_empty() || token.chars().any(char::is_whitespace) {
        return None;
    }
    Some(token)
}

fn generate_csprng_hex_token() -> Result<String, RuntimeError> {
    let mut bytes = [0u8; TOKEN_RANDOM_BYTES];
    getrandom::fill(&mut bytes).map_err(|err| RuntimeError::RandomSource {
        reason: format!("OS CSPRNG failed while generating auth token: {err}"),
    })?;
    Ok(bytes_to_hex(&bytes))
}

fn generate_csprng_hex_token_infallible() -> String {
    let mut bytes = [0u8; TOKEN_RANDOM_BYTES];
    if getrandom::fill(&mut bytes).is_err() {
        let first = Uuid::new_v4().into_bytes();
        let second = Uuid::new_v4().into_bytes();
        bytes[..16].copy_from_slice(&first);
        bytes[16..].copy_from_slice(&second);
    }
    bytes_to_hex(&bytes)
}

fn bytes_to_hex(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &byte in bytes {
        out.push(HEX[usize::from(byte >> 4)] as char);
        out.push(HEX[usize::from(byte & 0x0f)] as char);
    }
    out
}

fn sha256_bytes(input: &str) -> [u8; 32] {
    let digest = Sha256::digest(input.as_bytes());
    let mut out = [0u8; 32];
    out.copy_from_slice(&digest);
    out
}

fn constant_time_eq_32(lhs: &[u8; 32], rhs: &[u8; 32]) -> bool {
    let mut diff = 0u8;
    for i in 0..32 {
        diff |= lhs[i] ^ rhs[i];
    }
    std::hint::black_box(diff) == 0
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OriginHostPolicy {
    allowed_hosts: BTreeSet<String>,
    allowed_origins: BTreeSet<String>,
}

impl OriginHostPolicy {
    pub fn for_bind(
        host: &str,
        port: u16,
        mode: DaemonEnvMode,
        extra_allowed_origins: Vec<String>,
    ) -> Result<Self, RuntimeError> {
        let mut allowed_hosts = BTreeSet::new();
        let mut allowed_origins = BTreeSet::new();

        for raw in extra_allowed_origins {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                continue;
            }
            let normalized = normalize_origin(trimmed, true)
                .map_err(|reason| RuntimeError::InvalidOriginPolicy { reason })?;
            allowed_origins.insert(normalized);
        }

        let normalized_host = host.trim().to_ascii_lowercase();
        if normalized_host.is_empty() {
            return Err(RuntimeError::InvalidOriginPolicy {
                reason: "bind host must not be empty".to_owned(),
            });
        }

        let is_loopback = is_loopback_host(&normalized_host);
        if port > 0 {
            if is_loopback {
                for alias in LOOPBACK_ALIASES {
                    let host_port = format!("{alias}:{port}");
                    allowed_hosts.insert(host_port.clone());
                    if port == 80 || port == 443 {
                        allowed_hosts.insert(alias.to_owned());
                    }
                    for scheme in ["http", "https"] {
                        let raw_origin = format!("{scheme}://{host_port}");
                        let normalized = normalize_origin(&raw_origin, false)
                            .map_err(|reason| RuntimeError::InvalidOriginPolicy { reason })?;
                        allowed_origins.insert(normalized);
                    }
                }
            } else {
                let formatted = format_url_host(&normalized_host);
                let host_port = format!("{formatted}:{port}");
                allowed_hosts.insert(host_port.clone());
                if port == 80 || port == 443 {
                    allowed_hosts.insert(formatted);
                }
                for scheme in ["http", "https"] {
                    let raw_origin = format!("{scheme}://{host_port}");
                    let normalized = normalize_origin(&raw_origin, false)
                        .map_err(|reason| RuntimeError::InvalidOriginPolicy { reason })?;
                    allowed_origins.insert(normalized);
                }
            }
        }

        if is_loopback {
            for electron_origin in ELECTRON_DESKTOP_ORIGINS {
                allowed_origins.insert(electron_origin.to_owned());
            }
            if mode == DaemonEnvMode::Development {
                for dev_origin in DEV_ALLOWED_ORIGINS {
                    allowed_origins.insert(dev_origin.to_owned());
                }
            }
        }

        Ok(Self {
            allowed_hosts,
            allowed_origins,
        })
    }

    #[must_use]
    pub fn allowed_hosts(&self) -> Vec<String> {
        self.allowed_hosts.iter().cloned().collect()
    }

    #[must_use]
    pub fn allowed_origins(&self) -> Vec<String> {
        self.allowed_origins.iter().cloned().collect()
    }

    pub fn validate_host(&self, host_header: Option<&str>) -> Result<(), DomainError> {
        let Some(raw) = host_header else {
            return Err(forbidden_origin_error("Missing Host header", None));
        };
        let normalized = raw.trim().to_ascii_lowercase();
        if normalized.is_empty() || !self.allowed_hosts.contains(&normalized) {
            let mut details = BTreeMap::new();
            details.insert("host".to_owned(), serde_json::Value::String(normalized));
            return Err(forbidden_origin_error(
                "Disallowed Host header",
                Some(details),
            ));
        }
        Ok(())
    }

    pub fn validate_origin(
        &self,
        origin_header: Option<&str>,
    ) -> Result<Option<String>, DomainError> {
        let Some(raw) = origin_header else {
            return Ok(None);
        };
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            return Ok(None);
        }
        if trimmed.eq_ignore_ascii_case("null") {
            return Err(forbidden_origin_error(
                "Opaque null Origin header is forbidden",
                None,
            ));
        }
        let normalized = normalize_origin(trimmed, false)
            .map_err(|_| forbidden_origin_error("Malformed Origin header", None))?;
        if !self.allowed_origins.contains(&normalized) {
            let mut details = BTreeMap::new();
            details.insert("origin".to_owned(), serde_json::Value::String(normalized));
            return Err(forbidden_origin_error(
                "Disallowed Origin header",
                Some(details),
            ));
        }
        Ok(Some(normalized))
    }

    pub fn validate(
        &self,
        host_header: Option<&str>,
        origin_header: Option<&str>,
    ) -> Result<Option<String>, DomainError> {
        self.validate_host(host_header)?;
        self.validate_origin(origin_header)
    }
}

fn normalize_origin(raw: &str, allow_trailing_slash: bool) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("origin must not be empty".to_owned());
    }
    if trimmed == "*" || trimmed.contains('*') {
        return Err("wildcard origins are forbidden in OriginHostPolicy".to_owned());
    }
    if trimmed.eq_ignore_ascii_case("null") {
        return Err("opaque null origin is forbidden".to_owned());
    }

    let parsed = Url::parse(trimmed).map_err(|err| format!("malformed origin URL: {err}"))?;
    if !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.query().is_some()
        || parsed.fragment().is_some()
    {
        return Err("origin must not include credentials, query, or fragment".to_owned());
    }

    let path = parsed.path();
    if !path.is_empty() && path != "/" {
        return Err("origin must not include a path".to_owned());
    }
    if !allow_trailing_slash && trimmed.ends_with('/') {
        return Err("origin must not include a trailing slash".to_owned());
    }

    let scheme = parsed.scheme().to_ascii_lowercase();
    let host = parsed
        .host_str()
        .ok_or_else(|| "origin is missing a host".to_owned())?
        .to_ascii_lowercase();
    if host.is_empty() {
        return Err("origin host must not be empty".to_owned());
    }

    let scheme_allowed = match scheme.as_str() {
        "http" | "https" => true,
        "app" => host == "maltor" && parsed.port().is_none(),
        _ => false,
    };
    if !scheme_allowed {
        return Err(format!("unsupported origin scheme/host: {scheme}://{host}"));
    }

    match parsed.port() {
        Some(port) => Ok(format!("{scheme}://{host}:{port}")),
        None => Ok(format!("{scheme}://{host}")),
    }
}

fn forbidden_origin_error(
    message: &str,
    details: Option<BTreeMap<String, serde_json::Value>>,
) -> DomainError {
    DomainError::new(DomainErrorEnvelope {
        code: ErrorCode::ForbiddenOrigin,
        message: message.to_owned(),
        retryable: false,
        details,
    })
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn token_store_generates_csprng_hex_redacts_debug_and_verifies_primary_and_mcp_tokens() {
        let store = TokenStore::generate().expect("CSPRNG token generation succeeds");
        let primary = store.primary_token().to_owned();
        assert_eq!(primary.len(), 64);
        assert!(primary.chars().all(|c| c.is_ascii_hexdigit()));

        let debug = format!("{store:?}");
        assert!(!debug.contains(&primary));
        assert!(debug.contains("[REDACTED]"));

        assert!(store.verify_bearer(&primary));
        assert!(!store.verify_bearer(""));
        assert!(!store.verify_bearer("wrong-token"));

        let mcp_token = store.issue_mcp_session_token("sess-1");
        assert_eq!(mcp_token.len(), 64);
        assert_ne!(mcp_token, primary);
        assert!(!store.verify_bearer(&mcp_token));
        assert!(store.verify_mcp_or_primary(&primary));
        assert!(store.verify_mcp_or_primary(&mcp_token));

        assert!(store.revoke_mcp_session_token("sess-1"));
        assert!(!store.revoke_mcp_session_token("sess-1"));
        assert!(!store.verify_mcp_or_primary(&mcp_token));
        assert!(store.verify_mcp_or_primary(&primary));

        // Empty explicit primary token must fail closed
        assert!(TokenStore::new(Some("   ".to_owned())).is_err());
    }

    #[test]
    fn extract_bearer_header_accepts_only_strict_bearer_scheme_and_rejects_query_tokens() {
        let cases = [
            (Some("Bearer abc123"), Some("abc123")),
            (Some("bearer   tok_456 "), Some("tok_456")),
            (Some("BEARER xyz"), Some("xyz")),
            (Some("Basic abc123"), None),
            (Some("Bearer "), None),
            (Some("Bearer"), None),
            (Some("Bearer a b"), None),
            (Some("?token=abc123"), None),
            (Some(""), None),
            (None, None),
        ];
        for (input, expected) in cases {
            assert_eq!(
                TokenStore::extract_bearer_header(input),
                expected,
                "header={input:?}"
            );
        }
    }

    #[test]
    fn origin_host_policy_enforces_loopback_electron_dev_and_rejects_hostile_headers() {
        let dev_policy = OriginHostPolicy::for_bind(
            "127.0.0.1",
            14_310,
            DaemonEnvMode::Development,
            vec!["https://custom.local:8443".to_owned()],
        )
        .unwrap();

        let valid_cases = [
            (Some("127.0.0.1:14310"), None, None),
            (Some("localhost:14310"), Some(""), None),
            (
                Some("[::1]:14310"),
                Some("http://127.0.0.1:14310"),
                Some("http://127.0.0.1:14310"),
            ),
            (
                Some("127.0.0.1:14310"),
                Some("https://localhost:14310"),
                Some("https://localhost:14310"),
            ),
            (
                Some("127.0.0.1:14310"),
                Some("app://maltor"),
                Some("app://maltor"),
            ),
            (
                Some("127.0.0.1:14310"),
                Some("http://127.0.0.1:5173"),
                Some("http://127.0.0.1:5173"),
            ),
            (
                Some("127.0.0.1:14310"),
                Some("http://localhost:5173"),
                Some("http://localhost:5173"),
            ),
            (
                Some("127.0.0.1:14310"),
                Some("https://custom.local:8443"),
                Some("https://custom.local:8443"),
            ),
        ];
        for (host, origin, expected) in valid_cases {
            let actual = dev_policy
                .validate(host, origin)
                .unwrap_or_else(|e| panic!("expected ok for host={host:?} origin={origin:?}: {e}"));
            assert_eq!(actual.as_deref(), expected);
        }

        let hostile_cases = [
            (None, None),
            (Some(""), None),
            (Some("127.0.0.1:9999"), None),
            (Some("localhost.evil.com:14310"), None),
            (Some("127.0.0.1:14310"), Some("null")),
            (Some("127.0.0.1:14310"), Some("NULL")),
            (Some("127.0.0.1:14310"), Some("*")),
            (Some("127.0.0.1:14310"), Some("not-a-url")),
            (Some("127.0.0.1:14310"), Some("not://[valid")),
            (Some("127.0.0.1:14310"), Some("tauri://localhost")),
            (Some("127.0.0.1:14310"), Some("http://tauri.localhost")),
            (Some("127.0.0.1:14310"), Some("https://tauri.localhost")),
            (Some("127.0.0.1:14310"), Some("app://evil")),
            (Some("127.0.0.1:14310"), Some("app://maltor:8080")),
            (Some("127.0.0.1:14310"), Some("app://maltor/")),
            (Some("127.0.0.1:14310"), Some("app://maltor/path")),
            (Some("127.0.0.1:14310"), Some("app://user@maltor")),
            (Some("127.0.0.1:14310"), Some("file:///etc/passwd")),
            (
                Some("127.0.0.1:14310"),
                Some("http://localhost.evil.com:14310"),
            ),
            (Some("127.0.0.1:14310"), Some("http://127.0.0.1:5174")),
            (Some("127.0.0.1:14310"), Some("http://127.0.0.1:14310/evil")),
            (
                Some("127.0.0.1:14310"),
                Some("http://user:pass@127.0.0.1:14310"),
            ),
        ];
        for (host, origin) in hostile_cases {
            let err = dev_policy.validate(host, origin).expect_err(&format!(
                "expected rejection for host={host:?} origin={origin:?}"
            ));
            assert_eq!(err.envelope.code, ErrorCode::ForbiddenOrigin);
        }

        // Production mode allows app://maltor on loopback, rejects Vite dev port 5173, and port 80 allows portless Host
        let prod_port80 =
            OriginHostPolicy::for_bind("localhost", 80, DaemonEnvMode::Production, vec![]).unwrap();
        assert_eq!(
            prod_port80
                .validate(Some("localhost"), Some("http://localhost"))
                .unwrap(),
            Some("http://localhost".to_owned())
        );
        assert_eq!(
            prod_port80
                .validate(Some("localhost"), Some("app://maltor"))
                .unwrap(),
            Some("app://maltor".to_owned())
        );
        let vite_err = prod_port80
            .validate(Some("localhost:80"), Some("http://localhost:5173"))
            .expect_err("dev Vite origin must be rejected in production");
        assert_eq!(vite_err.envelope.code, ErrorCode::ForbiddenOrigin);

        // Non-loopback bind must not add default app://maltor origin.
        let non_loopback =
            OriginHostPolicy::for_bind("192.0.2.10", 4310, DaemonEnvMode::Production, vec![])
                .unwrap();
        assert_eq!(
            non_loopback
                .validate(Some("192.0.2.10:4310"), Some("app://maltor"))
                .expect_err("app://maltor must not be implicitly allowed on non-loopback binds")
                .envelope
                .code,
            ErrorCode::ForbiddenOrigin
        );

        // Wildcard and legacy tauri extra origins must be rejected at policy construction
        for bad_extra in ["*", "tauri://localhost", "app://evil", "app://maltor:8080"] {
            assert!(
                OriginHostPolicy::for_bind(
                    "127.0.0.1",
                    14_310,
                    DaemonEnvMode::Development,
                    vec![bad_extra.to_owned()]
                )
                .is_err(),
                "expected construction error for extra origin {bad_extra}"
            );
        }
    }

    mod prop_tests {
        use super::*;
        use proptest::prelude::*;

        proptest! {
            #![proptest_config(ProptestConfig::with_cases(64))]

            #[test]
            fn prop_origin_host_policy_rejects_arbitrary_non_loopback_domains(
                label in "[a-z]{3,12}",
                tld in prop_oneof![Just("com"), Just("net"), Just("org")],
                port in 1024u16..65535u16,
                scheme in prop_oneof![Just("http"), Just("https")],
            ) {
                let policy = OriginHostPolicy::for_bind(
                    "127.0.0.1",
                    14_310,
                    DaemonEnvMode::Production,
                    vec![],
                )
                .expect("policy builds");

                let host = format!("{label}.{tld}:{port}");
                let origin = format!("{scheme}://{host}");

                let host_err = policy.validate_host(Some(&host));
                prop_assert!(
                    matches!(host_err, Err(e) if e.envelope.code == ErrorCode::ForbiddenOrigin),
                    "expected ForbiddenOrigin for Host {host:?}"
                );

                let origin_err = policy.validate_origin(Some(&origin));
                prop_assert!(
                    matches!(origin_err, Err(e) if e.envelope.code == ErrorCode::ForbiddenOrigin),
                    "expected ForbiddenOrigin for Origin {origin:?}"
                );
            }
        }
    }
}
