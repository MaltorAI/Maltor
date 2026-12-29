use std::collections::BTreeMap;
use std::fmt;

use serde::{Deserialize, Serialize};
use thiserror::Error;
use url::Url;

/// Literal loopback and Tailscale suffixes that must always bypass outbound proxies.
/// CIDR ranges (e.g. `127.0.0.0/8`) are intentionally excluded because Node/Go/Rust HTTP clients
/// handle CIDR syntax inconsistently in `NO_PROXY`.
pub use maltor_agents::LOOPBACK_NO_PROXY_ENTRIES as REQUIRED_NO_PROXY_ENTRIES;

const ALLOWED_SCHEMES: [&str; 4] = ["http", "https", "socks5", "socks5h"];

#[derive(Debug, Error, Clone, PartialEq, Eq)]
pub enum ProxyError {
    #[error("invalid proxy URL: {reason}")]
    InvalidUrl { reason: String },
    #[error("unsupported proxy scheme '{scheme}'; expected http, https, socks5, or socks5h")]
    UnsupportedScheme { scheme: String },
    #[error("invalid NO_PROXY entry: {reason}")]
    InvalidNoProxyEntry { reason: String },
}

#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub struct ProxyUrl {
    raw: String,
    parsed: Url,
}

impl ProxyUrl {
    pub fn parse(raw: &str) -> Result<Self, ProxyError> {
        if raw.is_empty() {
            return Err(ProxyError::InvalidUrl {
                reason: "proxy URL must not be empty".to_owned(),
            });
        }
        // WHATWG URL parsing silently strips ASCII tabs/newlines; reject them fail-closed
        // to block header or environment injection.
        if raw.chars().any(|c| c.is_control() || c.is_whitespace()) {
            return Err(ProxyError::InvalidUrl {
                reason: "proxy URL must not contain whitespace or control characters".to_owned(),
            });
        }

        let parsed = Url::parse(raw).map_err(|_| ProxyError::InvalidUrl {
            reason: "malformed URL syntax".to_owned(),
        })?;

        let scheme = parsed.scheme();
        if !ALLOWED_SCHEMES.contains(&scheme) {
            return Err(ProxyError::UnsupportedScheme {
                scheme: scheme.to_owned(),
            });
        }

        if parsed.cannot_be_a_base() || !parsed.has_host() {
            return Err(ProxyError::InvalidUrl {
                reason: "proxy URL must include a non-empty host".to_owned(),
            });
        }

        Ok(Self {
            raw: raw.to_owned(),
            parsed,
        })
    }

    pub fn scheme(&self) -> &str {
        self.parsed.scheme()
    }

    /// Expose the full URL including any embedded credentials for child process env injection.
    pub fn expose_url(&self) -> &str {
        &self.raw
    }

    /// Return a credential-redacted representation safe for logs and diagnostics.
    pub fn redacted(&self) -> String {
        let mut sanitized = self.parsed.clone();
        if !sanitized.username().is_empty() || sanitized.password().is_some() {
            let user_ok = sanitized.set_username("redacted").is_ok();
            let pass_ok = sanitized.set_password(Some("redacted")).is_ok();
            if !(user_ok && pass_ok) {
                return format!("{}://<redacted>", self.parsed.scheme());
            }
        }
        sanitized.to_string()
    }
}

impl TryFrom<String> for ProxyUrl {
    type Error = ProxyError;

    fn try_from(value: String) -> Result<Self, Self::Error> {
        Self::parse(&value)
    }
}

impl From<ProxyUrl> for String {
    fn from(value: ProxyUrl) -> Self {
        value.raw
    }
}

impl fmt::Display for ProxyUrl {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.redacted())
    }
}

impl fmt::Debug for ProxyUrl {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_tuple("ProxyUrl").field(&self.redacted()).finish()
    }
}

fn validate_no_proxy_entry(entry: &str) -> Result<String, ProxyError> {
    let trimmed = entry.trim();
    if trimmed.is_empty() {
        return Err(ProxyError::InvalidNoProxyEntry {
            reason: "entry must not be empty".to_owned(),
        });
    }
    if trimmed.contains('/') {
        return Err(ProxyError::InvalidNoProxyEntry {
            reason: "CIDR notation is forbidden in NO_PROXY; use literal hostnames or suffixes"
                .to_owned(),
        });
    }
    if trimmed
        .chars()
        .any(|c| c.is_control() || c.is_whitespace() || c == ',')
    {
        return Err(ProxyError::InvalidNoProxyEntry {
            reason: "entry must not contain commas, whitespace, or control characters".to_owned(),
        });
    }
    Ok(trimmed.to_owned())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawProxyConfig {
    http_proxy: Option<ProxyUrl>,
    https_proxy: Option<ProxyUrl>,
    all_proxy: Option<ProxyUrl>,
    #[serde(default)]
    extra_no_proxy: Vec<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", try_from = "RawProxyConfig")]
pub struct ProxyConfig {
    http_proxy: Option<ProxyUrl>,
    https_proxy: Option<ProxyUrl>,
    all_proxy: Option<ProxyUrl>,
    #[serde(default)]
    extra_no_proxy: Vec<String>,
}

impl TryFrom<RawProxyConfig> for ProxyConfig {
    type Error = ProxyError;

    fn try_from(raw: RawProxyConfig) -> Result<Self, Self::Error> {
        let extra_no_proxy = raw
            .extra_no_proxy
            .iter()
            .map(|entry| validate_no_proxy_entry(entry))
            .collect::<Result<Vec<_>, _>>()?;

        Ok(Self {
            http_proxy: raw.http_proxy,
            https_proxy: raw.https_proxy,
            all_proxy: raw.all_proxy,
            extra_no_proxy,
        })
    }
}

impl ProxyConfig {
    pub fn new(
        http_proxy: Option<&str>,
        https_proxy: Option<&str>,
        all_proxy: Option<&str>,
        extra_no_proxy: Vec<String>,
    ) -> Result<Self, ProxyError> {
        let http_proxy = http_proxy.map(ProxyUrl::parse).transpose()?;
        let https_proxy = https_proxy.map(ProxyUrl::parse).transpose()?;
        let all_proxy = all_proxy.map(ProxyUrl::parse).transpose()?;
        let validated_extra = extra_no_proxy
            .iter()
            .map(|entry| validate_no_proxy_entry(entry))
            .collect::<Result<Vec<_>, _>>()?;

        Ok(Self {
            http_proxy,
            https_proxy,
            all_proxy,
            extra_no_proxy: validated_extra,
        })
    }

    pub fn http_proxy(&self) -> Option<&ProxyUrl> {
        self.http_proxy.as_ref()
    }

    pub fn https_proxy(&self) -> Option<&ProxyUrl> {
        self.https_proxy.as_ref()
    }

    pub fn all_proxy(&self) -> Option<&ProxyUrl> {
        self.all_proxy.as_ref()
    }

    pub fn extra_no_proxy(&self) -> &[String] {
        &self.extra_no_proxy
    }

    /// Inject configured proxy variables and merge `NO_PROXY`/`no_proxy` with mandatory
    /// loopback and Tailscale literal entries.
    pub fn apply_to_env(&self, env: &mut BTreeMap<String, String>) {
        if let Some(url) = &self.http_proxy {
            env.insert("HTTP_PROXY".to_owned(), url.expose_url().to_owned());
            env.insert("http_proxy".to_owned(), url.expose_url().to_owned());
        }
        if let Some(url) = &self.https_proxy {
            env.insert("HTTPS_PROXY".to_owned(), url.expose_url().to_owned());
            env.insert("https_proxy".to_owned(), url.expose_url().to_owned());
        }
        if let Some(url) = &self.all_proxy {
            env.insert("ALL_PROXY".to_owned(), url.expose_url().to_owned());
            env.insert("all_proxy".to_owned(), url.expose_url().to_owned());
        }

        let merged_no_proxy = self.merge_no_proxy(
            env.get("NO_PROXY").map(String::as_str),
            env.get("no_proxy").map(String::as_str),
        );
        env.insert("NO_PROXY".to_owned(), merged_no_proxy.clone());
        env.insert("no_proxy".to_owned(), merged_no_proxy);
    }

    pub fn build_env(&self, base_env: &BTreeMap<String, String>) -> BTreeMap<String, String> {
        let mut merged = base_env.clone();
        self.apply_to_env(&mut merged);
        merged
    }

    fn merge_no_proxy(&self, existing_upper: Option<&str>, existing_lower: Option<&str>) -> String {
        let mut extra: Vec<&str> = Vec::with_capacity(self.extra_no_proxy.len() + 1);
        if let Some(lower) = existing_lower {
            extra.push(lower);
        }
        extra.extend(self.extra_no_proxy.iter().map(String::as_str));
        maltor_agents::merge_no_proxy_values(existing_upper, &extra)
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn accepts_http_https_socks5_socks5h_and_redacts_credentials() {
        let cases = [
            ("http://127.0.0.1:7890", "http"),
            ("https://proxy.example.com:8443", "https"),
            ("socks5://10.0.0.5:1080", "socks5"),
            ("socks5h://user:super-secret@proxy.corp:1080", "socks5h"),
            ("http://alice:p%40ss@proxy.corp:8080/path", "http"),
        ];

        for (raw, expected_scheme) in cases {
            let parsed = ProxyUrl::parse(raw).expect("valid proxy URL should parse");
            assert_eq!(parsed.scheme(), expected_scheme);
            assert_eq!(parsed.expose_url(), raw);
            let display = parsed.to_string();
            let debug = format!("{parsed:?}");
            assert!(
                !display.contains("super-secret"),
                "Display leaked secret: {display}"
            );
            assert!(
                !debug.contains("super-secret"),
                "Debug leaked secret: {debug}"
            );
            assert!(!display.contains("alice"), "Display leaked user: {display}");
            assert!(!debug.contains("alice"), "Debug leaked user: {debug}");
        }
    }

    #[test]
    fn rejects_unsupported_schemes_malformed_urls_and_cidr_no_proxy() {
        let invalid_urls = [
            "",
            "   ",
            "ftp://proxy.example.com:21",
            "socks4://127.0.0.1:1080",
            "file:///etc/passwd",
            "http://",
            "http://proxy.example.com:99999",
            "http://proxy.example.com:8080\nX-Inject: 1",
            "not a url",
        ];
        for raw in invalid_urls {
            assert!(
                ProxyUrl::parse(raw).is_err(),
                "expected ProxyUrl::parse rejection for {raw:?}"
            );
        }

        let invalid_no_proxy = ["", "   ", "127.0.0.0/8", "10.0.0.0/8", "bad\nentry"];
        for entry in invalid_no_proxy {
            assert!(
                ProxyConfig::new(None, None, None, vec![entry.to_owned()]).is_err(),
                "expected NO_PROXY validation rejection for {entry:?}"
            );
        }
    }

    #[test]
    fn apply_to_env_sets_proxy_vars_and_merges_no_proxy_without_cidr() {
        let cfg = ProxyConfig::new(
            Some("http://user:pw@proxy.local:8080"),
            Some("https://proxy.local:8443"),
            Some("socks5h://proxy.local:1080"),
            vec![".internal.corp".to_owned(), "localhost".to_owned()],
        )
        .expect("valid config");

        let mut env = BTreeMap::new();
        env.insert(
            "NO_PROXY".to_owned(),
            "example.org, 127.0.0.0/8, 127.0.0.1, bad\nentry".to_owned(),
        );
        env.insert(
            "no_proxy".to_owned(),
            "api.dev,10.0.0.0/8,example.org".to_owned(),
        );

        cfg.apply_to_env(&mut env);

        assert_eq!(
            env.get("HTTP_PROXY").map(String::as_str),
            Some("http://user:pw@proxy.local:8080")
        );
        assert_eq!(
            env.get("http_proxy").map(String::as_str),
            Some("http://user:pw@proxy.local:8080")
        );
        assert_eq!(
            env.get("HTTPS_PROXY").map(String::as_str),
            Some("https://proxy.local:8443")
        );
        assert_eq!(
            env.get("https_proxy").map(String::as_str),
            Some("https://proxy.local:8443")
        );
        assert_eq!(
            env.get("ALL_PROXY").map(String::as_str),
            Some("socks5h://proxy.local:1080")
        );
        assert_eq!(
            env.get("all_proxy").map(String::as_str),
            Some("socks5h://proxy.local:1080")
        );

        let expected_no_proxy =
            "example.org,127.0.0.1,api.dev,.internal.corp,localhost,::1,.ts.net";
        assert_eq!(
            env.get("NO_PROXY").map(String::as_str),
            Some(expected_no_proxy)
        );
        assert_eq!(
            env.get("no_proxy").map(String::as_str),
            Some(expected_no_proxy)
        );
        assert!(!expected_no_proxy.contains('/'));
        assert!(!expected_no_proxy.contains('\n'));
    }

    #[test]
    fn json_deserialize_rejects_cidr_and_exposes_getters() {
        let invalid_cases = [
            r#"{"extraNoProxy":["127.0.0.0/8"]}"#,
            r#"{"extraNoProxy":["10.0.0.0/8"]}"#,
            r#"{"extraNoProxy":["a,b"]}"#,
            r#"{"extraNoProxy":["bad\nentry"]}"#,
            r#"{"extraNoProxy":[""]}"#,
        ];
        for json in invalid_cases {
            assert!(
                serde_json::from_str::<ProxyConfig>(json).is_err(),
                "expected serde deserialize rejection for {json}"
            );
        }

        let valid: ProxyConfig = serde_json::from_str(
            r#"{
                "httpProxy":"http://user:pw@proxy.local:8080",
                "httpsProxy":"https://proxy.local:8443",
                "allProxy":"socks5h://proxy.local:1080",
                "extraNoProxy":[" .internal.corp "]
            }"#,
        )
        .expect("valid JSON ProxyConfig should deserialize");
        assert_eq!(valid.http_proxy().map(ProxyUrl::scheme), Some("http"));
        assert_eq!(valid.https_proxy().map(ProxyUrl::scheme), Some("https"));
        assert_eq!(valid.all_proxy().map(ProxyUrl::scheme), Some("socks5h"));
        assert_eq!(valid.extra_no_proxy(), &[".internal.corp".to_owned()]);
    }

    mod prop_tests {
        use super::*;
        use proptest::prelude::*;

        proptest! {
            #![proptest_config(ProptestConfig::with_cases(64))]

            #[test]
            fn prop_merge_no_proxy_never_emits_cidr_or_whitespace_and_keeps_required_literals(
                existing in proptest::option::of("[a-zA-Z0-9.,/\\s:-]{0,80}"),
                extras in proptest::collection::vec("[a-zA-Z0-9.,/\\s:-]{0,40}", 0..6),
            ) {
                let extra_refs: Vec<&str> = extras.iter().map(String::as_str).collect();
                let merged = maltor_agents::merge_no_proxy_values(existing.as_deref(), &extra_refs);

                let tokens: Vec<&str> = merged.split(',').collect();
                for token in &tokens {
                    prop_assert!(!token.contains('/'), "CIDR token leaked: {token:?} in {merged:?}");
                    prop_assert!(
                        !token.chars().any(|c| c.is_whitespace() || c.is_control()),
                        "whitespace/control leaked: {token:?} in {merged:?}"
                    );
                }
                for required in REQUIRED_NO_PROXY_ENTRIES {
                    prop_assert!(
                        tokens.contains(&required),
                        "missing required literal {required:?} in {merged:?}"
                    );
                }
            }
        }
    }
}
