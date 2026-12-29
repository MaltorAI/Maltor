//! Daemon liveness, runtime info, and bounded idempotent echo domain service.

use std::collections::{HashMap, VecDeque};
use std::sync::{Arc, Mutex};

use maltor_contract::errors::DomainError;
use maltor_contract::ids::{DaemonInstanceId, IdempotencyKey};
use maltor_contract::rpc::system::{
    SystemCapabilities, SystemEchoInput, SystemEchoOutput, SystemHealthOutput, SystemInfoOutput,
};

use crate::domains::{idempotency_conflict, internal_error, invalid_input};
use crate::time::now_utc_iso8601;

/// Default maximum number of idempotent echo responses retained in memory.
pub const DEFAULT_ECHO_CACHE_CAPACITY: usize = 1024;

/// Protocol version advertised by Maltor daemon RPC/WS.
pub const DAEMON_PROTOCOL_VERSION: &str = "1";

/// Configuration for [`SystemService`].
#[derive(Debug, Clone)]
pub struct SystemServiceConfig {
    pub daemon_instance_id: DaemonInstanceId,
    pub version: String,
    pub runtime_version: String,
    pub echo_cache_capacity: usize,
}

impl SystemServiceConfig {
    #[must_use]
    pub fn new(daemon_instance_id: DaemonInstanceId) -> Self {
        Self {
            daemon_instance_id,
            version: env!("CARGO_PKG_VERSION").to_owned(),
            runtime_version: format!("rust {}", env!("CARGO_PKG_VERSION")),
            echo_cache_capacity: DEFAULT_ECHO_CACHE_CAPACITY,
        }
    }
}

#[derive(Default)]
struct EchoCache {
    entries: HashMap<IdempotencyKey, SystemEchoOutput>,
    order: VecDeque<IdempotencyKey>,
}

/// Normalizes OS identifiers to canonical Maltor platform names (`macos`, `windows`, `linux`).
#[must_use]
pub fn normalize_platform(os: &str) -> &str {
    match os {
        "darwin" | "macos" => "macos",
        "win32" | "windows" => "windows",
        "linux" => "linux",
        other => other,
    }
}

/// System health, metadata, and bounded idempotent echo service.
#[derive(Clone)]
pub struct SystemService {
    config: SystemServiceConfig,
    echo_cache: Arc<Mutex<EchoCache>>,
}

impl SystemService {
    #[must_use]
    pub fn new(config: SystemServiceConfig) -> Self {
        Self {
            config,
            echo_cache: Arc::new(Mutex::new(EchoCache::default())),
        }
    }

    #[must_use]
    pub fn daemon_instance_id(&self) -> &DaemonInstanceId {
        &self.config.daemon_instance_id
    }

    #[must_use]
    pub fn health(&self) -> SystemHealthOutput {
        SystemHealthOutput {
            ok: true,
            timestamp: now_utc_iso8601(),
        }
    }

    #[must_use]
    pub fn info(&self, capabilities: SystemCapabilities) -> SystemInfoOutput {
        SystemInfoOutput {
            daemon_instance_id: self.config.daemon_instance_id.clone(),
            protocol_version: DAEMON_PROTOCOL_VERSION.to_owned(),
            version: self.config.version.clone(),
            platform: normalize_platform(std::env::consts::OS).to_owned(),
            arch: std::env::consts::ARCH.to_owned(),
            runtime_version: self.config.runtime_version.clone(),
            capabilities,
        }
    }

    pub fn echo(&self, input: SystemEchoInput) -> Result<SystemEchoOutput, DomainError> {
        if input.message.is_empty() || input.message.len() > 4096 {
            return Err(invalid_input(
                "echo message length must be between 1 and 4096 bytes",
            ));
        }

        let capacity = self.config.echo_cache_capacity.max(1);
        let mut cache = self
            .echo_cache
            .lock()
            .map_err(|_| internal_error("system echo cache lock poisoned"))?;

        if let Some(existing) = cache.entries.get(&input.idempotency_key) {
            if existing.message != input.message {
                return Err(idempotency_conflict(
                    "Idempotency key already used with different echo message",
                ));
            }
            return Ok(existing.clone());
        }

        let output = SystemEchoOutput {
            idempotency_key: input.idempotency_key.clone(),
            message: input.message,
            echoed_at: now_utc_iso8601(),
            daemon_instance_id: self.config.daemon_instance_id.clone(),
        };

        while cache.entries.len() >= capacity {
            if let Some(oldest) = cache.order.pop_front() {
                cache.entries.remove(&oldest);
            } else {
                break;
            }
        }
        cache
            .entries
            .insert(input.idempotency_key.clone(), output.clone());
        cache.order.push_back(input.idempotency_key);

        Ok(output)
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use maltor_contract::errors::ErrorCode;

    use super::*;

    fn make_service(cache_cap: usize) -> SystemService {
        let mut cfg = SystemServiceConfig::new(DaemonInstanceId::new("daemon-test-1").unwrap());
        cfg.version = "0.2.0".to_owned();
        cfg.runtime_version = "rustc 1.93.0".to_owned();
        cfg.echo_cache_capacity = cache_cap;
        SystemService::new(cfg)
    }

    #[test]
    fn health_and_info_report_runtime_metadata_and_normalized_platform() {
        let svc = make_service(16);
        let health = svc.health();
        assert!(health.ok);
        assert!(health.timestamp.ends_with('Z'));

        let caps = SystemCapabilities {
            acp_v1: true,
            mcp_streamable_http: true,
            pty: true,
            web_static: false,
        };
        let info = svc.info(caps);
        assert_eq!(info.daemon_instance_id.as_str(), "daemon-test-1");
        assert_eq!(info.protocol_version, "1");
        assert_eq!(info.version, "0.2.0");
        assert_eq!(info.runtime_version, "rustc 1.93.0");
        assert_eq!(info.arch, std::env::consts::ARCH);
        assert_eq!(normalize_platform("darwin"), "macos");
        assert_eq!(normalize_platform("win32"), "windows");
        assert_eq!(normalize_platform("linux"), "linux");
        assert!(!info.platform.is_empty());
        assert_eq!(info.capabilities, caps);
    }

    #[test]
    fn echo_replays_identical_payload_rejects_mismatch_and_evicts_past_capacity() {
        let svc = make_service(2);
        let k1 = IdempotencyKey::new("echo-1").unwrap();
        let k2 = IdempotencyKey::new("echo-2").unwrap();
        let k3 = IdempotencyKey::new("echo-3").unwrap();

        let first = svc
            .echo(SystemEchoInput {
                idempotency_key: k1.clone(),
                message: "hello".to_owned(),
            })
            .unwrap();
        let replay = svc
            .echo(SystemEchoInput {
                idempotency_key: k1.clone(),
                message: "hello".to_owned(),
            })
            .unwrap();
        assert_eq!(replay, first);

        let mismatch = svc
            .echo(SystemEchoInput {
                idempotency_key: k1.clone(),
                message: "different".to_owned(),
            })
            .expect_err("different message with same key must conflict");
        assert_eq!(mismatch.envelope.code, ErrorCode::IdempotencyConflict);

        // Fill capacity (2) and insert a 3rd key to evict k1.
        svc.echo(SystemEchoInput {
            idempotency_key: k2,
            message: "two".to_owned(),
        })
        .unwrap();
        svc.echo(SystemEchoInput {
            idempotency_key: k3,
            message: "three".to_owned(),
        })
        .unwrap();

        // k1 was evicted, so reusing it with a new message now succeeds.
        let after_eviction = svc
            .echo(SystemEchoInput {
                idempotency_key: k1,
                message: "fresh".to_owned(),
            })
            .unwrap();
        assert_eq!(after_eviction.message, "fresh");
    }
}
