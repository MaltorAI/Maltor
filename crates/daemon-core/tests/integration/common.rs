#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use maltor_contract::ids::DaemonInstanceId;
use maltor_daemon_core::domains::{
    DomainServices, DomainServicesConfig, StaticCommandLaunchResolver,
};
use maltor_daemon_core::spawner::RegistryAgentSpawner;
use maltor_daemon_core::storage::{StorageClient, StorageOpenOptions};
use maltor_process::ProcessRegistry;

pub fn fake_acp_agent_path() -> PathBuf {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../agents/tests/conformance/fake-acp-agent.mjs");
    assert!(
        path.exists(),
        "fake-acp-agent.mjs fixture missing at {}",
        path.display()
    );
    path
}

pub fn node_command() -> String {
    std::env::var("NODE_BINARY").unwrap_or_else(|_| "node".to_owned())
}

pub async fn open_temp_sqlite_storage(
    instance_name: &str,
    command: String,
    args: Vec<String>,
    approval_lease_timeout: Duration,
) -> (DomainServices, ProcessRegistry, tempfile::TempDir, PathBuf) {
    let temp_dir = tempfile::tempdir().expect("create temp dir");
    let db_path = temp_dir.path().join("data").join("maltor.sqlite");
    let workspace_dir = temp_dir.path().join("workspace");
    std::fs::create_dir_all(&workspace_dir).expect("create workspace dir");

    let (storage, _) = StorageClient::open(StorageOpenOptions::file(&db_path))
        .await
        .expect("open real sqlite WAL storage");

    let registry = ProcessRegistry::new();
    let spawner = Arc::new(RegistryAgentSpawner::new(registry.clone()));
    let resolver = Arc::new(StaticCommandLaunchResolver::new(command, args));

    let config = DomainServicesConfig::new(
        DaemonInstanceId::new(instance_name).unwrap(),
        storage,
        spawner,
        resolver,
    )
    .with_approval_lease_timeout(approval_lease_timeout);

    let services = DomainServices::new(config);
    (services, registry, temp_dir, workspace_dir)
}
