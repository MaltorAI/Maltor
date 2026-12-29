//! Environment-driven daemon runtime configuration and default agent command resolution.

use std::collections::BTreeMap;
use std::path::PathBuf;

use maltor_contract::errors::{DomainError, DomainErrorEnvelope, ErrorCode};
use maltor_contract::rpc::projects::Project;
use maltor_contract::rpc::threads::Thread;

use crate::domains::{AgentLaunchResolver, AgentLaunchSpec};
use crate::runtime::{DaemonEnvMode, DaemonRuntimeConfig, OriginHostPolicy};
use crate::transport::loopback_http1::is_loopback_host;

use super::{MaltordError, MaltordLaunchOptions};

/// Default environment-driven agent launch resolver supporting `MALTOR_ACP_AGENT_CMD` /
/// `MALTOR_ACP_COMMAND` and driver-specific env overrides (`MALTOR_AGY_CMD`, `MALTOR_ACP_CMD`).
#[derive(Debug, Clone, Default)]
pub struct EnvAgentLaunchResolver;

impl AgentLaunchResolver for EnvAgentLaunchResolver {
    fn resolve(
        &self,
        thread: &Thread,
        project: Option<&Project>,
    ) -> Result<AgentLaunchSpec, DomainError> {
        let driver = thread.agent_driver.trim();
        let command = resolve_env_agent_command(driver).ok_or_else(|| {
            DomainError::new(DomainErrorEnvelope {
                code: ErrorCode::DaemonUnavailable,
                message: format!(
                    "No ACP agent command configured for driver '{driver}'. Set MALTOR_ACP_AGENT_CMD or inject a custom AgentLaunchResolver."
                ),
                retryable: false,
                details: None,
            })
        })?;

        let args = resolve_env_agent_args();
        let cwd = project
            .and_then(|p| p.directories.first())
            .map(PathBuf::from);

        Ok(AgentLaunchSpec {
            driver: thread.agent_driver.clone(),
            command,
            args,
            cwd,
            env: BTreeMap::new(),
        })
    }
}

fn resolve_env_agent_command(driver: &str) -> Option<String> {
    let mut candidates = vec!["MALTOR_ACP_AGENT_CMD", "MALTOR_ACP_COMMAND"];
    match driver.to_ascii_lowercase().as_str() {
        "agy" => candidates.insert(0, "MALTOR_AGY_CMD"),
        "acp" | "acp-v1" => candidates.push("MALTOR_ACP_CMD"),
        _ => {}
    }
    for key in candidates {
        if let Ok(val) = std::env::var(key) {
            let trimmed = val.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_owned());
            }
        }
    }
    None
}

fn resolve_env_agent_args() -> Vec<String> {
    let raw = std::env::var("MALTOR_ACP_AGENT_ARGS")
        .ok()
        .filter(|v| !v.trim().is_empty())
        .or_else(|| {
            std::env::var("MALTOR_ACP_ARGS")
                .ok()
                .filter(|v| !v.trim().is_empty())
        });

    let Some(raw) = raw else {
        return Vec::new();
    };
    let trimmed = raw.trim();
    if trimmed.starts_with('[')
        && let Ok(parsed) = serde_json::from_str::<Vec<String>>(trimmed)
    {
        return parsed;
    }
    trimmed.split_whitespace().map(ToOwned::to_owned).collect()
}

pub(super) fn resolve_runtime_config(
    options: &MaltordLaunchOptions,
) -> Result<DaemonRuntimeConfig, MaltordError> {
    resolve_runtime_config_with_env(options, |key| std::env::var(key).ok())
}

pub(super) fn resolve_runtime_config_with_env<F>(
    options: &MaltordLaunchOptions,
    get_env: F,
) -> Result<DaemonRuntimeConfig, MaltordError>
where
    F: Fn(&str) -> Option<String>,
{
    let mode = match options.mode {
        Some(mode) => mode,
        None => resolve_env_mode_from_lookup(&get_env)?,
    };
    let data_dir = match &options.data_dir {
        Some(dir) => dir.clone(),
        None => resolve_default_data_dir_with_env(&get_env),
    };

    let mut cfg = DaemonRuntimeConfig::from_data_dir(mode, data_dir);
    let host = options
        .host
        .clone()
        .or_else(|| non_empty_env_with(&get_env, "MALTOR_HOST"))
        .unwrap_or_else(|| mode.default_host().to_owned());
    let port = match options.port {
        Some(port) => port,
        None => match non_empty_env_with(&get_env, "MALTOR_PORT") {
            Some(raw) => parse_port_env(&raw)?,
            None => mode.default_port(),
        },
    };
    cfg = cfg.with_bind(host, port);

    if let Some(token) = &options.auth_token {
        cfg = cfg.with_auth_token(token.clone());
    } else if let Some(env_token) = get_env("MALTOR_AUTH_TOKEN").filter(|t| !t.trim().is_empty()) {
        cfg = cfg.with_auth_token(env_token);
    }

    let env_origins = get_env("MALTOR_ALLOWED_ORIGINS");
    let merged_origins =
        merge_allowed_origins(&options.extra_allowed_origins, env_origins.as_deref());
    if !merged_origins.is_empty() {
        cfg = cfg.with_extra_allowed_origins(merged_origins);
    }

    // Validate bind host and extra allowed origins up front so malformed inputs fail closed
    // before acquiring maltord.lock, opening SQLite, or binding a listening socket.
    let _ = OriginHostPolicy::for_bind(
        &cfg.host,
        cfg.port,
        cfg.mode,
        cfg.extra_allowed_origins.clone(),
    )?;

    Ok(cfg)
}

fn parse_port_env(raw: &str) -> Result<u16, MaltordError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || !trimmed.bytes().all(|b| b.is_ascii_digit()) {
        return Err(MaltordError::InvalidConfig(format!(
            "invalid MALTOR_PORT '{trimmed}' (expected integer in 0..=65535)"
        )));
    }
    trimmed.parse::<u16>().map_err(|_| {
        MaltordError::InvalidConfig(format!(
            "invalid MALTOR_PORT '{trimmed}' (expected integer in 0..=65535)"
        ))
    })
}

fn merge_allowed_origins(explicit: &[String], env_raw: Option<&str>) -> Vec<String> {
    let mut seen = std::collections::HashSet::new();
    let mut merged = Vec::new();
    let mut push_unique = |raw: &str| {
        let trimmed = raw.trim();
        if !trimmed.is_empty() && seen.insert(trimmed.to_owned()) {
            merged.push(trimmed.to_owned());
        }
    };
    for origin in explicit {
        push_unique(origin);
    }
    if let Some(raw_list) = env_raw {
        for segment in raw_list.split(',') {
            push_unique(segment);
        }
    }
    merged
}

fn non_empty_env_with<F>(get_env: &F, key: &str) -> Option<String>
where
    F: Fn(&str) -> Option<String>,
{
    get_env(key)
        .map(|val| val.trim().to_owned())
        .filter(|val| !val.is_empty())
}

fn resolve_env_mode_from_lookup<F>(get_env: &F) -> Result<DaemonEnvMode, MaltordError>
where
    F: Fn(&str) -> Option<String>,
{
    if let Some(raw) = non_empty_env_with(get_env, "MALTOR_ENV") {
        return DaemonEnvMode::from_env_str(&raw).map_err(MaltordError::Runtime);
    }
    Ok(DaemonEnvMode::Development)
}

fn resolve_default_data_dir_with_env<F>(get_env: &F) -> PathBuf
where
    F: Fn(&str) -> Option<String>,
{
    if let Some(raw) = non_empty_env_with(get_env, "MALTOR_DATA_DIR") {
        return PathBuf::from(raw);
    }
    #[cfg(windows)]
    if let Some(local_app_data) = non_empty_env_with(get_env, "LOCALAPPDATA") {
        return PathBuf::from(local_app_data).join("maltor");
    }
    #[cfg(not(windows))]
    if let Some(home) = non_empty_env_with(get_env, "HOME") {
        return PathBuf::from(home).join(".maltor");
    }
    PathBuf::from(".maltor-data")
}

/// Resolves the default daemon state directory (`MALTOR_DATA_DIR`, platform home, or local fallback).
#[must_use]
pub fn resolve_default_data_dir() -> PathBuf {
    resolve_default_data_dir_with_env(&|key| std::env::var(key).ok())
}

pub(super) fn should_fallback_to_ephemeral_port(
    err: &std::io::Error,
    fallback_enabled: bool,
    host: &str,
    requested_port: u16,
) -> bool {
    err.kind() == std::io::ErrorKind::AddrInUse
        && fallback_enabled
        && is_loopback_host(host)
        && requested_port != 0
}
