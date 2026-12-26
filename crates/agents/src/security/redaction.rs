//! Unified secret redaction pipeline applied to both wire traces and stderr.

/// Standard replacement token for redacted secrets.
pub const REDACTED_PLACEHOLDER: &str = "[REDACTED]";

/// Stateful redactor combining built-in credential detectors with caller-registered literals.
#[derive(Debug, Clone, Default)]
pub struct SecretRedactor {
    dynamic_literals: Vec<String>,
}

impl SecretRedactor {
    /// Create a redactor with built-in patterns only.
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Create a redactor seeded with dynamic secret literals (e.g. per-session tokens).
    #[must_use]
    pub fn with_dynamic_secrets<I, S>(secrets: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        let mut redactor = Self::new();
        for secret in secrets {
            redactor.register_secret(secret);
        }
        redactor
    }

    /// Register a dynamic secret literal to be scrubbed before pattern redaction.
    pub fn register_secret(&mut self, secret: impl Into<String>) {
        let s = secret.into();
        if !s.is_empty() && !self.dynamic_literals.contains(&s) {
            self.dynamic_literals.push(s);
            // Longest first prevents shorter substrings from leaving fragments behind.
            self.dynamic_literals
                .sort_by_key(|a| std::cmp::Reverse(a.len()));
        }
    }

    /// Scrub registered literals and built-in credential patterns from `input`.
    #[must_use]
    pub fn redact(&self, input: &str) -> String {
        let mut text = input.to_owned();
        for secret in &self.dynamic_literals {
            if text.contains(secret.as_str()) {
                text = text.replace(secret.as_str(), REDACTED_PLACEHOLDER);
            }
        }
        text = redact_url_credentials(&text);
        text = redact_bearer_tokens(&text);
        text = redact_prefixed_tokens(&text);
        text = redact_key_value_secrets(&text);
        text
    }
}

/// Stateless helper applying the default built-in secret redaction pipeline.
#[must_use]
pub fn redact_secrets(input: &str) -> String {
    SecretRedactor::new().redact(input)
}

fn is_token_char(b: u8) -> bool {
    b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'.' | b'+' | b'/' | b'=' | b'~')
}

fn is_key_char(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_' || b == b'-'
}

fn is_url_authority_stop(b: u8) -> bool {
    b.is_ascii_whitespace()
        || matches!(
            b,
            b'/' | b'?' | b'#' | b'"' | b'\'' | b')' | b'>' | b']' | b'}' | b','
        )
}

fn redact_url_credentials(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;

    while i < bytes.len() {
        if let Some(rel) = input[i..].find("://") {
            let scheme_end = i + rel;
            let auth_start = scheme_end + 3;
            out.push_str(&input[i..auth_start]);

            let mut auth_end = auth_start;
            while auth_end < bytes.len() && !is_url_authority_stop(bytes[auth_end]) {
                auth_end += 1;
            }
            let authority = &input[auth_start..auth_end];
            if let Some(at_pos) = authority.rfind('@') {
                let userinfo = &authority[..at_pos];
                if userinfo.contains(':') {
                    out.push_str(REDACTED_PLACEHOLDER);
                    out.push_str(&authority[at_pos..]);
                } else {
                    out.push_str(authority);
                }
            } else {
                out.push_str(authority);
            }
            i = auth_end;
        } else {
            out.push_str(&input[i..]);
            break;
        }
    }

    out
}

fn redact_bearer_tokens(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;

    while i < bytes.len() {
        if i + 7 <= bytes.len()
            && bytes[i..i + 6].eq_ignore_ascii_case(b"bearer")
            && (i == 0 || !is_key_char(bytes[i - 1]))
            && matches!(bytes[i + 6], b' ' | b'\t')
        {
            let mut ws_end = i + 6;
            while ws_end < bytes.len() && matches!(bytes[ws_end], b' ' | b'\t') {
                ws_end += 1;
            }
            if input[ws_end..].starts_with(REDACTED_PLACEHOLDER) {
                out.push_str(&input[i..ws_end + REDACTED_PLACEHOLDER.len()]);
                i = ws_end + REDACTED_PLACEHOLDER.len();
                continue;
            }
            let mut tok_end = ws_end;
            while tok_end < bytes.len() && is_token_char(bytes[tok_end]) {
                tok_end += 1;
            }
            if tok_end > ws_end {
                out.push_str(&input[i..ws_end]);
                out.push_str(REDACTED_PLACEHOLDER);
                i = tok_end;
                continue;
            }
        }
        let ch = match input[i..].chars().next() {
            Some(c) => c,
            None => break,
        };
        out.push(ch);
        i += ch.len_utf8();
    }

    out
}

fn match_prefixed_token_len(rest: &str) -> Option<usize> {
    let bytes = rest.as_bytes();

    // AWS Access Key ID: AKIA / ASIA + 16 uppercase alphanumeric characters.
    if (rest.starts_with("AKIA") || rest.starts_with("ASIA")) && bytes.len() >= 20 {
        let mut end = 4;
        while end < bytes.len() && (bytes[end].is_ascii_uppercase() || bytes[end].is_ascii_digit())
        {
            end += 1;
        }
        if end - 4 >= 16 {
            return Some(end);
        }
    }

    type PrefixRule = (&'static str, usize, fn(u8) -> bool);
    let prefix_rules: &[PrefixRule] = &[
        ("github_pat_", 8, |b| {
            b.is_ascii_alphanumeric() || b == b'_' || b == b'-'
        }),
        ("ghp_", 8, |b| b.is_ascii_alphanumeric() || b == b'_'),
        ("gho_", 8, |b| b.is_ascii_alphanumeric() || b == b'_'),
        ("ghu_", 8, |b| b.is_ascii_alphanumeric() || b == b'_'),
        ("ghs_", 8, |b| b.is_ascii_alphanumeric() || b == b'_'),
        ("ghr_", 8, |b| b.is_ascii_alphanumeric() || b == b'_'),
        ("sk-", 8, |b| {
            b.is_ascii_alphanumeric() || b == b'_' || b == b'-'
        }),
        ("AIza", 12, |b| {
            b.is_ascii_alphanumeric() || b == b'_' || b == b'-'
        }),
        ("xoxb-", 8, |b| {
            b.is_ascii_alphanumeric() || b == b'_' || b == b'-'
        }),
        ("xoxp-", 8, |b| {
            b.is_ascii_alphanumeric() || b == b'_' || b == b'-'
        }),
        ("xoxa-", 8, |b| {
            b.is_ascii_alphanumeric() || b == b'_' || b == b'-'
        }),
        ("xoxr-", 8, |b| {
            b.is_ascii_alphanumeric() || b == b'_' || b == b'-'
        }),
        ("xoxs-", 8, |b| {
            b.is_ascii_alphanumeric() || b == b'_' || b == b'-'
        }),
    ];

    for (prefix, min_tail, pred) in prefix_rules {
        if rest.starts_with(prefix) {
            let mut end = prefix.len();
            while end < bytes.len() && pred(bytes[end]) {
                end += 1;
            }
            if end - prefix.len() >= *min_tail {
                return Some(end);
            }
        }
    }

    None
}

fn redact_prefixed_tokens(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;

    while i < bytes.len() {
        let at_boundary = i == 0 || !(bytes[i - 1].is_ascii_alphanumeric() || bytes[i - 1] == b'_');
        if at_boundary && let Some(len) = match_prefixed_token_len(&input[i..]) {
            out.push_str(REDACTED_PLACEHOLDER);
            i += len;
            continue;
        }
        let ch = match input[i..].chars().next() {
            Some(c) => c,
            None => break,
        };
        out.push(ch);
        i += ch.len_utf8();
    }

    out
}

fn normalize_key_to_snake(raw_key: &str) -> String {
    let mut out = String::with_capacity(raw_key.len() + 4);
    let mut prev_is_lower_or_digit = false;
    for ch in raw_key.chars() {
        if ch == '-' || ch == '_' {
            if !out.ends_with('_') {
                out.push('_');
            }
            prev_is_lower_or_digit = false;
        } else if ch.is_ascii_uppercase() {
            if prev_is_lower_or_digit && !out.ends_with('_') {
                out.push('_');
            }
            out.push(ch.to_ascii_lowercase());
            prev_is_lower_or_digit = false;
        } else {
            out.push(ch.to_ascii_lowercase());
            prev_is_lower_or_digit = ch.is_ascii_lowercase() || ch.is_ascii_digit();
        }
    }
    out
}

fn is_sensitive_key_name(raw_key: &str) -> bool {
    let normalized = normalize_key_to_snake(raw_key);
    let exact = [
        "api_key",
        "apikey",
        "token",
        "secret",
        "password",
        "passwd",
        "private_key",
        "access_key",
        "secret_key",
        "client_secret",
        "authorization",
    ];
    if exact.contains(&normalized.as_str()) {
        return true;
    }
    let suffixes = [
        "_api_key",
        "_apikey",
        "_token",
        "_secret",
        "_password",
        "_passwd",
        "_private_key",
        "_access_key",
        "_secret_key",
    ];
    suffixes.iter().any(|suffix| normalized.ends_with(suffix))
}

fn is_non_secret_literal(val: &str) -> bool {
    val.is_empty()
        || val == REDACTED_PLACEHOLDER
        || matches!(val, "true" | "false" | "null")
        || val.bytes().all(|b| b.is_ascii_digit())
}

fn redact_key_value_secrets(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;

    while i < bytes.len() {
        // Case A: JSON-quoted key `"api_key": "value"`
        if bytes[i] == b'"' {
            let mut key_end = i + 1;
            while key_end < bytes.len() && is_key_char(bytes[key_end]) {
                key_end += 1;
            }
            if key_end > i + 1
                && key_end < bytes.len()
                && bytes[key_end] == b'"'
                && is_sensitive_key_name(&input[i + 1..key_end])
            {
                let mut sep = key_end + 1;
                while sep < bytes.len() && matches!(bytes[sep], b' ' | b'\t') {
                    sep += 1;
                }
                if sep < bytes.len() && (bytes[sep] == b':' || bytes[sep] == b'=') {
                    sep += 1;
                    while sep < bytes.len() && matches!(bytes[sep], b' ' | b'\t') {
                        sep += 1;
                    }
                    if sep < bytes.len() && bytes[sep] == b'"' {
                        let val_start = sep + 1;
                        let mut val_end = val_start;
                        let mut escaped = false;
                        while val_end < bytes.len() {
                            let b = bytes[val_end];
                            if escaped {
                                escaped = false;
                            } else if b == b'\\' {
                                escaped = true;
                            } else if b == b'"' {
                                break;
                            }
                            val_end += 1;
                        }
                        if val_end < bytes.len() && bytes[val_end] == b'"' {
                            let val = &input[val_start..val_end];
                            out.push_str(&input[i..val_start]);
                            if is_non_secret_literal(val) {
                                out.push_str(val);
                            } else {
                                out.push_str(REDACTED_PLACEHOLDER);
                            }
                            out.push('"');
                            i = val_end + 1;
                            continue;
                        }
                    }
                }
            }
        }

        // Case B: Unquoted key `API_KEY=value` or `password: value`
        let at_key_start = i == 0 || !is_key_char(bytes[i - 1]);
        if at_key_start && is_key_char(bytes[i]) {
            let mut key_end = i;
            while key_end < bytes.len() && is_key_char(bytes[key_end]) {
                key_end += 1;
            }
            let key = &input[i..key_end];
            if is_sensitive_key_name(key)
                && key_end < bytes.len()
                && (bytes[key_end] == b'=' || bytes[key_end] == b':')
            {
                let mut val_start = key_end + 1;
                while val_start < bytes.len() && matches!(bytes[val_start], b' ' | b'\t') {
                    val_start += 1;
                }
                if val_start < bytes.len() && matches!(bytes[val_start], b'"' | b'\'') {
                    let quote = bytes[val_start];
                    let content_start = val_start + 1;
                    let mut val_end = content_start;
                    while val_end < bytes.len() && bytes[val_end] != quote {
                        val_end += 1;
                    }
                    if val_end < bytes.len() {
                        let val = &input[content_start..val_end];
                        out.push_str(&input[i..content_start]);
                        if is_non_secret_literal(val) {
                            out.push_str(val);
                        } else {
                            out.push_str(REDACTED_PLACEHOLDER);
                        }
                        out.push(quote as char);
                        i = val_end + 1;
                        continue;
                    }
                } else {
                    let mut val_end = val_start;
                    while val_end < bytes.len()
                        && !bytes[val_end].is_ascii_whitespace()
                        && !matches!(
                            bytes[val_end],
                            b',' | b'}' | b']' | b'&' | b';' | b'"' | b'\''
                        )
                    {
                        val_end += 1;
                    }
                    if val_end > val_start {
                        let val = &input[val_start..val_end];
                        // Preserve `Bearer [REDACTED]` already produced by the Bearer pass.
                        if val.eq_ignore_ascii_case("bearer")
                            && input[val_end..]
                                .trim_start_matches([' ', '\t'])
                                .starts_with(REDACTED_PLACEHOLDER)
                        {
                            out.push_str(&input[i..val_end]);
                            i = val_end;
                            continue;
                        }
                        out.push_str(&input[i..val_start]);
                        if is_non_secret_literal(val) {
                            out.push_str(val);
                        } else {
                            out.push_str(REDACTED_PLACEHOLDER);
                        }
                        i = val_end;
                        continue;
                    }
                }
            }
        }

        let ch = match input[i..].chars().next() {
            Some(c) => c,
            None => break,
        };
        out.push(ch);
        i += ch.len_utf8();
    }

    out
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn table_redacts_all_supported_credential_formats_and_dynamic_literals() {
        let redactor = SecretRedactor::with_dynamic_secrets(["maltor-session-secret-xyz987"]);

        let cases = [
            (
                "bearer header",
                "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig",
                "eyJhbGciOiJIUzI1NiJ9",
                "Bearer [REDACTED]",
            ),
            (
                "openai/anthropic sk key",
                "using key sk-ant-api03-abcdef1234567890XYZ in request",
                "abcdef1234567890XYZ",
                "[REDACTED]",
            ),
            (
                "github classic token",
                "token=ghp_1234567890abcdefghijklmnop",
                "1234567890abcdefghijklmnop",
                "[REDACTED]",
            ),
            (
                "github fine-grained pat",
                "github_pat_11ABCDEF0123456789_xyz987654321",
                "11ABCDEF0123456789",
                "[REDACTED]",
            ),
            (
                "google api key",
                "key AIzaSyA1234567890abcdefghijklmnop",
                "AIzaSyA1234567890",
                "[REDACTED]",
            ),
            (
                "aws access key id",
                "aws AKIAIOSFODNN7EXAMPLE here",
                "AKIAIOSFODNN7EXAMPLE",
                "[REDACTED]",
            ),
            (
                "slack token",
                "slack xoxb-1234567890-abcdef123456",
                "1234567890-abcdef123456",
                "[REDACTED]",
            ),
            (
                "url embedded credentials",
                "proxy https://alice:superSecretPass@proxy.internal:8080/api",
                "superSecretPass",
                "https://[REDACTED]@proxy.internal:8080/api",
            ),
            (
                "json kv secret preserves structure",
                r#"{"api_key": "raw-secret-val", "ok": true}"#,
                "raw-secret-val",
                r#"{"api_key": "[REDACTED]", "ok": true}"#,
            ),
            (
                "camelCase json keys are redacted",
                r#"{"accessToken":"tok-abc-123","refreshToken":"ref-xyz-456","clientSecret":"sec-789","privateKey":"pk-000","maxTokens":4096}"#,
                "tok-abc-123",
                r#""accessToken":"[REDACTED]","refreshToken":"[REDACTED]","clientSecret":"[REDACTED]","privateKey":"[REDACTED]","maxTokens":4096"#,
            ),
            (
                "env kv password",
                "DB_PASSWORD=hunter2-secret next=1",
                "hunter2-secret",
                "DB_PASSWORD=[REDACTED] next=1",
            ),
            (
                "dynamic registered secret",
                "leaked maltor-session-secret-xyz987 on wire",
                "maltor-session-secret-xyz987",
                "leaked [REDACTED] on wire",
            ),
        ];

        for (name, input, forbidden, expected_fragment) in cases {
            let output = redactor.redact(input);
            assert!(
                !output.contains(forbidden),
                "case `{name}` leaked secret in `{output}`"
            );
            assert!(
                output.contains(expected_fragment),
                "case `{name}` expected `{expected_fragment}` in `{output}`"
            );
        }
    }
}
