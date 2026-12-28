//! Child environment sanitization, literal `NO_PROXY` merging, and `~` expansion.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use crate::error::AgentError;

/// Required loopback and Tailscale literal entries appended to `NO_PROXY` / `no_proxy`.
/// Never uses CIDR notation (e.g. `127.0.0.0/8`), which several HTTP/Node/Go clients ignore.
pub const LOOPBACK_NO_PROXY_ENTRIES: [&str; 4] = ["127.0.0.1", "localhost", "::1", ".ts.net"];

/// Build a sanitized child process environment:
/// 1. Strips inherited parent host pollution (`ELECTRON_RUN_AS_NODE`, `CLAUDE_*`, `CLAUDECODE`).
/// 2. Applies explicit overrides (`Some(v)` sets, `None` unsets) without mutating `HOME`.
/// 3. Merges existing `NO_PROXY` and `no_proxy` preserving existing entries (deduped) and
///    appending literal `127.0.0.1,localhost,::1,.ts.net`.
pub fn build_child_env<I, K, V>(
    base_env: I,
    overrides: &BTreeMap<String, Option<String>>,
) -> Result<BTreeMap<String, String>, AgentError>
where
    I: IntoIterator<Item = (K, V)>,
    K: Into<String>,
    V: Into<String>,
{
    let mut env = BTreeMap::new();
    for (k, v) in base_env {
        let key = k.into();
        if is_inherited_host_pollution(&key) {
            continue;
        }
        env.insert(key, v.into());
    }

    for (key, value) in overrides {
        if key == "HOME" {
            return Err(AgentError::InvalidConfig(
                "mutating HOME is forbidden; use driver-specific config dir env vars instead"
                    .to_owned(),
            ));
        }
        match value {
            Some(v) => {
                env.insert(key.clone(), v.clone());
            }
            None => {
                env.remove(key);
            }
        }
    }

    let lower = env.get("no_proxy").map(String::as_str);
    let extra: Vec<&str> = lower.into_iter().collect();
    let merged_no_proxy = merge_no_proxy_values(env.get("NO_PROXY").map(String::as_str), &extra);
    env.insert("NO_PROXY".to_owned(), merged_no_proxy.clone());
    env.insert("no_proxy".to_owned(), merged_no_proxy);

    Ok(env)
}

/// Expand a leading `~` or `~/` using an explicit `home_dir` without invoking a shell
/// and without calling `std::fs::canonicalize` (preserving literal symlink paths for Keychain).
pub fn expand_home_tilde(raw: &str, home_dir: Option<&Path>) -> Result<PathBuf, AgentError> {
    if raw == "~" {
        let home = home_dir.ok_or_else(|| {
            AgentError::InvalidConfig("cannot expand `~`: home directory is unavailable".to_owned())
        })?;
        return Ok(home.to_path_buf());
    }
    if let Some(rest) = raw.strip_prefix("~/").or_else(|| raw.strip_prefix("~\\")) {
        let home = home_dir.ok_or_else(|| {
            AgentError::InvalidConfig(format!(
                "cannot expand `{raw}`: home directory is unavailable"
            ))
        })?;
        return Ok(home.join(rest));
    }
    Ok(PathBuf::from(raw))
}

fn is_inherited_host_pollution(key: &str) -> bool {
    key.eq_ignore_ascii_case("ELECTRON_RUN_AS_NODE")
        || key.eq_ignore_ascii_case("CLAUDECODE")
        || key.to_ascii_uppercase().starts_with("CLAUDE_")
}

/// Merges an optional existing `NO_PROXY` list with additional entries and mandatory literal
/// loopback/Tailscale suffixes (`127.0.0.1,localhost,::1,.ts.net`).
///
/// Deduplicates case-insensitively while preserving first-seen order and silently drops empty,
/// CIDR (`/`), whitespace, or control-character tokens to prevent proxy bypass regressions.
#[must_use]
pub fn merge_no_proxy_values(existing: Option<&str>, extra: &[&str]) -> String {
    let mut entries: Vec<String> = Vec::new();
    let mut seen_lower: Vec<String> = Vec::new();

    let mut push_unique = |raw: &str| {
        let trimmed = raw.trim();
        // Skip CIDR tokens and control/whitespace characters even if inherited from host env.
        if trimmed.is_empty()
            || trimmed.contains('/')
            || trimmed.chars().any(|c| c.is_control() || c.is_whitespace())
        {
            return;
        }
        let key = trimmed.to_ascii_lowercase();
        if !seen_lower.contains(&key) {
            seen_lower.push(key);
            entries.push(trimmed.to_owned());
        }
    };

    if let Some(source) = existing {
        for raw_entry in source.split(',') {
            push_unique(raw_entry);
        }
    }
    for source in extra {
        for raw_entry in source.split(',') {
            push_unique(raw_entry);
        }
    }
    for required in LOOPBACK_NO_PROXY_ENTRIES {
        push_unique(required);
    }

    entries.join(",")
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn strips_host_pollution_overlays_explicit_overrides_and_merges_no_proxy_literals() {
        let base = vec![
            ("PATH", "/usr/bin:/bin"),
            ("HOME", "/Users/alice"),
            ("ELECTRON_RUN_AS_NODE", "1"),
            ("CLAUDECODE", "1"),
            ("CLAUDE_CODE_SESSION_ID", "parent-session"),
            ("CLAUDE_CONFIG_DIR", "/Users/alice/.claude-parent"),
            ("NO_PROXY", "corp.internal, localhost"),
            ("no_proxy", "corp.internal,*.lan"),
        ];

        let mut overrides = BTreeMap::new();
        overrides.insert(
            "CLAUDE_CONFIG_DIR".to_owned(),
            Some("/Users/alice/symlink-profile".to_owned()),
        );
        overrides.insert(
            "ANTHROPIC_BASE_URL".to_owned(),
            Some("https://gateway.example.com".to_owned()),
        );

        let env = build_child_env(base, &overrides).expect("build sanitized env");
        assert!(!env.contains_key("ELECTRON_RUN_AS_NODE"));
        assert!(!env.contains_key("CLAUDECODE"));
        assert!(!env.contains_key("CLAUDE_CODE_SESSION_ID"));
        assert_eq!(
            env.get("CLAUDE_CONFIG_DIR").map(String::as_str),
            Some("/Users/alice/symlink-profile")
        );
        assert_eq!(env.get("HOME").map(String::as_str), Some("/Users/alice"));
        assert_eq!(
            env.get("ANTHROPIC_BASE_URL").map(String::as_str),
            Some("https://gateway.example.com")
        );

        let no_proxy_upper = env.get("NO_PROXY").expect("NO_PROXY set");
        let no_proxy_lower = env.get("no_proxy").expect("no_proxy set");
        assert_eq!(no_proxy_upper, no_proxy_lower);
        assert_eq!(
            no_proxy_upper,
            "corp.internal,localhost,*.lan,127.0.0.1,::1,.ts.net"
        );
        assert!(!no_proxy_upper.contains('/'), "must not emit CIDR entries");
    }

    #[test]
    fn rejects_mutating_home_env_override() {
        let mut overrides = BTreeMap::new();
        overrides.insert("HOME".to_owned(), Some("/tmp/fake-home".to_owned()));
        let err = build_child_env([("HOME", "/Users/alice")], &overrides)
            .expect_err("HOME mutation must be rejected");
        assert!(matches!(err, AgentError::InvalidConfig(_)));
    }

    #[test]
    fn expand_home_tilde_preserves_literal_symlink_without_canonicalize() {
        let dir = tempfile::tempdir().expect("tempdir");
        let real_target = dir.path().join("real-config");
        std::fs::create_dir_all(&real_target).expect("create target");
        let link_path = dir.path().join("claude-link");
        #[cfg(unix)]
        std::os::unix::fs::symlink(&real_target, &link_path).expect("create symlink");

        let expanded = expand_home_tilde("~/claude-link", Some(dir.path())).expect("expand");
        assert_eq!(expanded, link_path);
        #[cfg(unix)]
        assert_ne!(expanded, real_target);

        let err = expand_home_tilde("~/claude-link", None).expect_err("missing home must fail");
        assert!(matches!(err, AgentError::InvalidConfig(_)));
    }
}
