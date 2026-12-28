#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::sync::Arc;

use maltor_contract::ids::DaemonInstanceId;
use maltor_contract::rpc::system::SystemCapabilities;
use maltor_daemon_core::domains::{
    DomainServices, DomainServicesConfig, StaticCommandLaunchResolver,
};
use maltor_daemon_core::pty::{PtyPool, PtyPoolOptions};
use maltor_daemon_core::runtime::{DaemonEnvMode, OriginHostPolicy, TokenStore};
use maltor_daemon_core::spawner::RegistryAgentSpawner;
use maltor_daemon_core::storage::StorageClient;
use maltor_process::ProcessRegistry;
use maltord::MaltordState;

pub struct TestMaltordStateConfig {
    pub instance_name: String,
    pub port: u16,
    pub mode: DaemonEnvMode,
    pub token: String,
    pub extra_allowed_origins: Vec<String>,
    pub storage: StorageClient,
    pub command: String,
    pub args: Vec<String>,
}

pub fn build_test_maltord_state(cfg: TestMaltordStateConfig) -> MaltordState {
    let daemon_instance_id = DaemonInstanceId::new(&cfg.instance_name).unwrap();
    let registry = ProcessRegistry::new();
    let spawner = Arc::new(RegistryAgentSpawner::new(registry.clone()));
    let resolver = Arc::new(StaticCommandLaunchResolver::new(cfg.command, cfg.args));

    let domains = DomainServices::new(DomainServicesConfig::new(
        daemon_instance_id.clone(),
        cfg.storage,
        spawner,
        resolver,
    ));
    let pty_pool = PtyPool::new(PtyPoolOptions::default());
    let token_store = Arc::new(TokenStore::new(Some(cfg.token)).unwrap());
    let origin_host_policy = Arc::new(
        OriginHostPolicy::for_bind("127.0.0.1", cfg.port, cfg.mode, cfg.extra_allowed_origins)
            .unwrap(),
    );
    let capabilities = SystemCapabilities {
        acp_v1: true,
        mcp_streamable_http: true,
        pty: true,
        web_static: false,
    };

    MaltordState::new(
        daemon_instance_id,
        domains,
        pty_pool,
        registry,
        token_store,
        origin_host_policy,
        capabilities,
    )
}
