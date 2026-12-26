//! Multi-profile environment isolation preserving macOS Keychain literal symlink paths.

use std::collections::BTreeMap;
use std::path::Path;

use crate::error::AgentError;
use crate::security::env::expand_home_tilde;

/// Honest profile isolation tier declared for an agent profile.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProfileIsolationTier {
    /// Reuses host user's default CLI config directory (deletion forbidden).
    SharedUserEnv,
    /// Same OS user with isolated config directory (never mutates `HOME`).
    IsolatedConfigDir,
    /// OS-level sandbox (Seatbelt / Bubblewrap / container).
    OsSandbox,
}

/// Declarative per-profile environment overrides.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ProfileEnvSpec {
    /// Isolation tier for this profile.
    pub tier: Option<ProfileIsolationTier>,
    /// Literal (symlink-preserving) `CLAUDE_CONFIG_DIR` path; leading `~` is expanded.
    pub claude_config_dir: Option<String>,
    /// Optional `CODEX_HOME` directory; leading `~` is expanded.
    pub codex_home: Option<String>,
    /// Optional `PI_CODING_AGENT_DIR` directory; leading `~` is expanded.
    pub pi_agent_dir: Option<String>,
    /// Explicit API Base URL overrides (e.g. `ANTHROPIC_BASE_URL`, `OPENAI_BASE_URL`).
    pub base_url_overrides: BTreeMap<String, String>,
    /// Additional explicit environment overrides (`None` unsets).
    pub extra_env: BTreeMap<String, Option<String>>,
}

/// Materialize profile env overrides into an override map suitable for `build_child_env`.
///
/// Expands leading `~` using `home_dir` without calling `canonicalize` and rejects `HOME` mutations.
pub fn apply_profile_env(
    spec: &ProfileEnvSpec,
    home_dir: Option<&Path>,
) -> Result<BTreeMap<String, Option<String>>, AgentError> {
    let mut overrides = BTreeMap::new();

    // Preserve literal expanded symlink path (never `canonicalize`) for macOS Keychain keying.
    for (env_key, raw_opt) in [
        ("CLAUDE_CONFIG_DIR", &spec.claude_config_dir),
        ("CODEX_HOME", &spec.codex_home),
        ("PI_CODING_AGENT_DIR", &spec.pi_agent_dir),
    ] {
        if let Some(raw) = raw_opt {
            let expanded = expand_home_tilde(raw, home_dir)?;
            overrides.insert(
                env_key.to_owned(),
                Some(expanded.to_string_lossy().into_owned()),
            );
        }
    }

    for (source, key, value) in spec
        .base_url_overrides
        .iter()
        .map(|(k, v)| ("base_url_overrides", k, Some(v.clone())))
        .chain(
            spec.extra_env
                .iter()
                .map(|(k, v)| ("profile extra_env", k, v.clone())),
        )
    {
        if key == "HOME" {
            return Err(AgentError::InvalidConfig(format!(
                "mutating HOME via {source} is forbidden"
            )));
        }
        overrides.insert(key.clone(), value);
    }

    Ok(overrides)
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn expands_tilde_on_claude_config_dir_without_resolving_symlink_or_mutating_home() {
        let home = tempfile::tempdir().expect("tempdir");
        let target = home.path().join("actual-claude-dir");
        std::fs::create_dir_all(&target).expect("mkdir");
        let link = home.path().join("profile-a");
        #[cfg(unix)]
        std::os::unix::fs::symlink(&target, &link).expect("symlink");

        let mut base_urls = BTreeMap::new();
        base_urls.insert(
            "ANTHROPIC_BASE_URL".to_owned(),
            "https://proxy.local".to_owned(),
        );

        let spec = ProfileEnvSpec {
            tier: Some(ProfileIsolationTier::IsolatedConfigDir),
            claude_config_dir: Some("~/profile-a".to_owned()),
            base_url_overrides: base_urls,
            ..ProfileEnvSpec::default()
        };

        let overrides = apply_profile_env(&spec, Some(home.path())).expect("apply profile");
        assert!(!overrides.contains_key("HOME"));
        assert_eq!(
            overrides
                .get("CLAUDE_CONFIG_DIR")
                .and_then(|v| v.as_deref()),
            Some(link.to_string_lossy().as_ref())
        );
        assert_eq!(
            overrides
                .get("ANTHROPIC_BASE_URL")
                .and_then(|v| v.as_deref()),
            Some("https://proxy.local")
        );
    }
}
