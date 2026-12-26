use std::collections::BTreeMap;

/// Non-interactive child environment overrides enforced so git/SSH/pagers never block on TTY prompts.
pub const NON_INTERACTIVE_ENV_OVERRIDES: &[(&str, &str)] = &[
    ("GIT_TERMINAL_PROMPT", "0"),
    ("GIT_ASKPASS", ""),
    ("SSH_ASKPASS", ""),
    ("GCM_INTERACTIVE", "never"),
    ("PAGER", "cat"),
    ("EDITOR", "true"),
];

/// Returns a deterministic map containing the mandatory non-interactive environment variables.
#[must_use]
pub fn non_interactive_env() -> BTreeMap<String, String> {
    let mut env = BTreeMap::new();
    apply_non_interactive_env(&mut env);
    env
}

/// Inserts or overwrites all mandatory non-interactive environment variables in `env`.
pub fn apply_non_interactive_env(env: &mut BTreeMap<String, String>) {
    for &(key, value) in NON_INTERACTIVE_ENV_OVERRIDES {
        env.insert(key.to_string(), value.to_string());
    }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use super::{NON_INTERACTIVE_ENV_OVERRIDES, apply_non_interactive_env, non_interactive_env};

    #[test]
    fn non_interactive_env_sets_and_overwrites_all_required_overrides() {
        let fresh = non_interactive_env();
        assert_eq!(fresh.len(), NON_INTERACTIVE_ENV_OVERRIDES.len());

        let mut merged = BTreeMap::from([
            ("GIT_TERMINAL_PROMPT".to_string(), "1".to_string()),
            ("PAGER".to_string(), "less".to_string()),
            ("EDITOR".to_string(), "vim".to_string()),
            ("CUSTOM_FLAG".to_string(), "keep-me".to_string()),
        ]);
        apply_non_interactive_env(&mut merged);

        for &(key, value) in NON_INTERACTIVE_ENV_OVERRIDES {
            assert_eq!(
                fresh.get(key).map(String::as_str),
                Some(value),
                "fresh env mismatch for {key}"
            );
            assert_eq!(
                merged.get(key).map(String::as_str),
                Some(value),
                "merged env mismatch for {key}"
            );
        }
        assert_eq!(
            merged.get("CUSTOM_FLAG").map(String::as_str),
            Some("keep-me")
        );
    }
}
