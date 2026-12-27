use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use maltor_contract::ids::DaemonInstanceId;
use maltor_contract::rpc::system::SystemCapabilities;
use maltor_daemon_core::ProcessRegistry;
use maltor_daemon_core::domains::DomainServices;
use maltor_daemon_core::pty::PtyPool;
use maltor_daemon_core::runtime::{OriginHostPolicy, TokenStore};
use maltor_daemon_core::time::now_unix_ms;

pub const DEFAULT_WS_AUTH_TIMEOUT: Duration = Duration::from_millis(5_000);
pub const DEFAULT_WS_RING_CAPACITY: usize = 512;
pub const DEFAULT_PTY_COALESCE_WINDOW: Duration = Duration::from_millis(32);

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub enum WebServeOption {
    #[default]
    Disabled,
    EmbeddedOrDefault,
    Directory(PathBuf),
}

#[derive(Clone)]
pub struct MaltordState {
    pub daemon_instance_id: DaemonInstanceId,
    pub domains: DomainServices,
    pub pty_pool: PtyPool,
    pub process_registry: ProcessRegistry,
    pub token_store: Arc<TokenStore>,
    pub origin_host_policy: Arc<OriginHostPolicy>,
    pub capabilities: SystemCapabilities,
    pub ready: Arc<AtomicBool>,
    pub started_at_ms: u64,
    pub ws_auth_timeout: Duration,
    pub ws_ring_capacity: usize,
    pub pty_coalesce_window: Duration,
    pub web: WebServeOption,
}

impl MaltordState {
    #[must_use]
    pub fn new(
        daemon_instance_id: DaemonInstanceId,
        domains: DomainServices,
        pty_pool: PtyPool,
        process_registry: ProcessRegistry,
        token_store: Arc<TokenStore>,
        origin_host_policy: Arc<OriginHostPolicy>,
        capabilities: SystemCapabilities,
    ) -> Self {
        Self {
            daemon_instance_id,
            domains,
            pty_pool,
            process_registry,
            token_store,
            origin_host_policy,
            capabilities,
            ready: Arc::new(AtomicBool::new(true)),
            started_at_ms: now_unix_ms(),
            ws_auth_timeout: DEFAULT_WS_AUTH_TIMEOUT,
            ws_ring_capacity: DEFAULT_WS_RING_CAPACITY,
            pty_coalesce_window: DEFAULT_PTY_COALESCE_WINDOW,
            web: WebServeOption::Disabled,
        }
    }

    #[must_use]
    pub fn is_ready(&self) -> bool {
        self.ready.load(Ordering::Acquire)
    }

    pub fn set_ready(&self, ready: bool) {
        self.ready.store(ready, Ordering::Release);
    }
}
