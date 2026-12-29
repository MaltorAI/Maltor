//! Antigravity (`agy`) ACP v1 dialect validation, env injection, and `_meta.antigravity` helpers.

use std::collections::BTreeMap;
use std::path::Path;

use serde_json::{Map, Value};

use crate::error::AgentError;
use crate::security::env::expand_home_tilde;

/// Env var disabling macOS Keychain in favor of isolated file token storage for `agy`.
pub const AGY_CLI_FORCE_FILE_TOKEN_STORAGE_ENV: &str = "AGY_CLI_FORCE_FILE_TOKEN_STORAGE";

/// Env var disabling background auto-updates for `agy`.
pub const AGY_CLI_DISABLE_AUTO_UPDATE_ENV: &str = "AGY_CLI_DISABLE_AUTO_UPDATE";

/// Configuration for `agy` ACP dialect hooks.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct AgyDialectConfig {
    /// `--gemini-dir` path (leading `~` expanded); MUST be absolute.
    pub gemini_dir: Option<String>,
    /// `--app-data-dir` path; MUST be relative (absolute paths fail with `-32603` in `agy`).
    pub app_data_dir: Option<String>,
    /// Whether to append `--process-per-session` for worker isolation.
    pub process_per_session: bool,
    /// Optional `_meta.antigravity` session extension payload.
    pub meta: Option<AgyMetaExtension>,
}

/// Typed `_meta.antigravity` extension fields supported by `agy`.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct AgyMetaExtension {
    /// Appended system prompt (`_meta.antigravity.systemPrompt.append`).
    pub system_prompt_append: Option<String>,
    /// MCP server names to load eagerly (`_meta.antigravity.eagerMcpServers`).
    pub eager_mcp_servers: Vec<String>,
    /// Force eager loading of all MCP tools (`_meta.antigravity.forceAllToolsEager`).
    pub force_all_tools_eager: Option<bool>,
}

/// Normalized per-turn token usage extracted from `_meta.antigravity.turnUsage`.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct AgyTurnUsage {
    /// Input tokens billed for the turn.
    pub input_tokens: Option<u64>,
    /// Output tokens generated for the turn.
    pub output_tokens: Option<u64>,
    /// Cached input tokens read during the turn.
    pub cached_input_tokens: Option<u64>,
    /// Reasoning/thought tokens generated for the turn.
    pub thought_tokens: Option<u64>,
    /// Total tokens reported for the turn.
    pub total_tokens: Option<u64>,
}

/// Validate `agy` CLI flags & config, inject isolation env vars, and append validated flags.
pub fn apply_agy_dialect(
    config: &AgyDialectConfig,
    args: &mut Vec<String>,
    env_overrides: &mut BTreeMap<String, Option<String>>,
    home_dir: Option<&Path>,
) -> Result<(), AgentError> {
    validate_existing_agy_args(args)?;

    if let Some(raw_gemini) = &config.gemini_dir {
        let expanded = expand_home_tilde(raw_gemini, home_dir)?;
        if !expanded.is_absolute() {
            return Err(AgentError::InvalidConfig(format!(
                "agy --gemini-dir must be an absolute path, got `{}`",
                expanded.display()
            )));
        }
        args.push("--gemini-dir".to_owned());
        args.push(expanded.to_string_lossy().into_owned());
    }

    if let Some(raw_app_data) = &config.app_data_dir {
        validate_relative_app_data_dir(raw_app_data)?;
        args.push("--app-data-dir".to_owned());
        args.push(raw_app_data.clone());
    }

    if config.process_per_session && !args.iter().any(|a| a == "--process-per-session") {
        args.push("--process-per-session".to_owned());
    }

    env_overrides.insert(
        AGY_CLI_FORCE_FILE_TOKEN_STORAGE_ENV.to_owned(),
        Some("1".to_owned()),
    );
    env_overrides.insert(
        AGY_CLI_DISABLE_AUTO_UPDATE_ENV.to_owned(),
        Some("1".to_owned()),
    );

    Ok(())
}

/// Build an ACP `_meta` map containing `antigravity` dialect extensions.
#[must_use]
pub fn build_agy_meta(ext: &AgyMetaExtension) -> Option<Map<String, Value>> {
    let mut agy = Map::new();

    if let Some(append) = &ext.system_prompt_append
        && !append.is_empty()
    {
        let mut sp = Map::new();
        sp.insert("append".to_owned(), Value::String(append.clone()));
        agy.insert("systemPrompt".to_owned(), Value::Object(sp));
    }

    if !ext.eager_mcp_servers.is_empty() {
        let servers = ext
            .eager_mcp_servers
            .iter()
            .cloned()
            .map(Value::String)
            .collect();
        agy.insert("eagerMcpServers".to_owned(), Value::Array(servers));
    }

    if let Some(force) = ext.force_all_tools_eager {
        agy.insert("forceAllToolsEager".to_owned(), Value::Bool(force));
    }

    if agy.is_empty() {
        return None;
    }

    let mut root = Map::new();
    root.insert("antigravity".to_owned(), Value::Object(agy));
    Some(root)
}

/// Parse `_meta.antigravity.turnUsage` from an ACP response/notification `_meta` object.
#[must_use]
pub fn parse_agy_turn_usage(meta: &Map<String, Value>) -> Option<AgyTurnUsage> {
    let turn_usage = meta
        .get("antigravity")
        .and_then(Value::as_object)
        .and_then(|agy| agy.get("turnUsage"))
        .and_then(Value::as_object)?;

    let usage = AgyTurnUsage {
        input_tokens: turn_usage.get("inputTokens").and_then(Value::as_u64),
        output_tokens: turn_usage.get("outputTokens").and_then(Value::as_u64),
        cached_input_tokens: turn_usage.get("cachedInputTokens").and_then(Value::as_u64),
        thought_tokens: turn_usage.get("thoughtTokens").and_then(Value::as_u64),
        total_tokens: turn_usage.get("totalTokens").and_then(Value::as_u64),
    };

    if usage.input_tokens.is_none()
        && usage.output_tokens.is_none()
        && usage.cached_input_tokens.is_none()
        && usage.thought_tokens.is_none()
        && usage.total_tokens.is_none()
    {
        return None;
    }

    Some(usage)
}

fn validate_existing_agy_args(args: &[String]) -> Result<(), AgentError> {
    let mut i = 0;
    while i < args.len() {
        let arg = &args[i];
        let matched = [("--gemini-dir", true), ("--app-data-dir", false)]
            .into_iter()
            .find_map(|(flag, must_be_absolute)| {
                if arg == flag {
                    Some((flag, must_be_absolute, None, 2))
                } else {
                    arg.strip_prefix(flag)
                        .and_then(|rest| rest.strip_prefix('='))
                        .map(|val| (flag, must_be_absolute, Some(val), 1))
                }
            });

        if let Some((flag, must_be_absolute, inline_val, step)) = matched {
            let val = match inline_val {
                Some(v) => v,
                None => args.get(i + 1).map(String::as_str).ok_or_else(|| {
                    AgentError::InvalidConfig(format!("agy {flag} requires a path argument"))
                })?,
            };
            if must_be_absolute {
                if !Path::new(val).is_absolute() {
                    return Err(AgentError::InvalidConfig(format!(
                        "agy --gemini-dir must be an absolute path, got `{val}`"
                    )));
                }
            } else {
                validate_relative_app_data_dir(val)?;
            }
            i += step;
        } else {
            i += 1;
        }
    }
    Ok(())
}

fn validate_relative_app_data_dir(raw: &str) -> Result<(), AgentError> {
    // Reject `/` and `\` prefixes explicitly too because `Path::new("/abs").is_absolute()`
    // is false on Windows when no drive prefix is present.
    if raw.is_empty()
        || raw.starts_with('~')
        || raw.starts_with('/')
        || raw.starts_with('\\')
        || Path::new(raw).is_absolute()
    {
        return Err(AgentError::InvalidConfig(format!(
            "agy --app-data-dir must be a non-empty relative path, got `{raw}`"
        )));
    }
    Ok(())
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn enforces_absolute_gemini_dir_relative_app_data_dir_and_injects_isolation_env() {
        let home = tempfile::tempdir().expect("tempdir");
        let cfg = AgyDialectConfig {
            gemini_dir: Some("~/.agy-gemini".to_owned()),
            app_data_dir: Some("profiles/work".to_owned()),
            process_per_session: true,
            meta: None,
        };
        let mut args = vec!["acp".to_owned()];
        let mut env = BTreeMap::new();

        apply_agy_dialect(&cfg, &mut args, &mut env, Some(home.path())).expect("valid agy config");
        assert_eq!(
            env.get(AGY_CLI_FORCE_FILE_TOKEN_STORAGE_ENV)
                .and_then(|v| v.as_deref()),
            Some("1")
        );
        assert_eq!(
            env.get(AGY_CLI_DISABLE_AUTO_UPDATE_ENV)
                .and_then(|v| v.as_deref()),
            Some("1")
        );
        let expected_gemini = home
            .path()
            .join(".agy-gemini")
            .to_string_lossy()
            .to_string();
        assert_eq!(
            args,
            vec![
                "acp",
                "--gemini-dir",
                expected_gemini.as_str(),
                "--app-data-dir",
                "profiles/work",
                "--process-per-session",
            ]
        );
    }

    #[test]
    fn table_rejects_invalid_agy_directory_flags_fail_closed() {
        let cases = [
            (
                "relative gemini-dir in config",
                AgyDialectConfig {
                    gemini_dir: Some("relative/gemini".to_owned()),
                    ..AgyDialectConfig::default()
                },
                vec!["acp".to_owned()],
            ),
            (
                "absolute app-data-dir in config",
                AgyDialectConfig {
                    app_data_dir: Some("/tmp/abs-app-data".to_owned()),
                    ..AgyDialectConfig::default()
                },
                vec!["acp".to_owned()],
            ),
            (
                "relative --gemini-dir in raw args",
                AgyDialectConfig::default(),
                vec![
                    "acp".to_owned(),
                    "--gemini-dir".to_owned(),
                    "rel/dir".to_owned(),
                ],
            ),
            (
                "absolute --app-data-dir= in raw args",
                AgyDialectConfig::default(),
                vec!["acp".to_owned(), "--app-data-dir=/abs/path".to_owned()],
            ),
        ];

        for (name, cfg, mut args) in cases {
            let mut env = BTreeMap::new();
            let err = apply_agy_dialect(&cfg, &mut args, &mut env, None)
                .expect_err(&format!("case `{name}` must fail closed"));
            assert!(matches!(err, AgentError::InvalidConfig(_)));
        }
    }

    #[test]
    fn builds_and_parses_antigravity_meta_extensions_and_turn_usage() {
        let ext = AgyMetaExtension {
            system_prompt_append: Some("Be concise.".to_owned()),
            eager_mcp_servers: vec!["maltor".to_owned()],
            force_all_tools_eager: Some(true),
        };
        let meta = build_agy_meta(&ext).expect("meta built");
        assert_eq!(
            Value::Object(meta),
            json!({
                "antigravity": {
                    "systemPrompt": { "append": "Be concise." },
                    "eagerMcpServers": ["maltor"],
                    "forceAllToolsEager": true
                }
            })
        );

        let raw_response_meta = json!({
            "antigravity": {
                "turnUsage": {
                    "inputTokens": 120,
                    "outputTokens": 45,
                    "cachedInputTokens": 30,
                    "thoughtTokens": 12,
                    "totalTokens": 177
                }
            }
        });
        let usage = parse_agy_turn_usage(raw_response_meta.as_object().expect("obj"))
            .expect("parsed turnUsage");
        assert_eq!(
            usage,
            AgyTurnUsage {
                input_tokens: Some(120),
                output_tokens: Some(45),
                cached_input_tokens: Some(30),
                thought_tokens: Some(12),
                total_tokens: Some(177),
            }
        );
    }
}
