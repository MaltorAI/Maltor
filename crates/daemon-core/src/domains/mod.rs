//! Business domain services and state machines (`system`, `projects`, `threads`, `approvals`, `runs`).

pub mod approvals;
pub mod projects;
pub mod runs;
pub mod system;
pub mod threads;

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use maltor_agents::{AcpV1Driver, AcpV1DriverConfig, AgentDriver, ProcessSpawner};
use maltor_contract::errors::{ContractError, DomainError, DomainErrorEnvelope, ErrorCode};
use maltor_contract::events::thread::{ApprovalRequest, ThreadEvent};
use maltor_contract::ids::DaemonInstanceId;
use tokio::sync::broadcast;

pub use crate::runtime::warm_pool::{
    DEFAULT_MAX_IDLE_CONNECTIONS, WarmConnectionPool, WarmPoolPolicy, WarmPoolStats, WarmTier,
};
use crate::storage::{StorageClient, StorageError};

pub use approvals::{
    ApprovalsGate, DEFAULT_APPROVAL_LEASE_TIMEOUT, classify_permission_risk,
    select_permission_decision,
};
pub use projects::ProjectsService;
pub use runs::{
    AgentLaunchResolver, AgentLaunchSpec, FnLaunchResolver, RunsCoordinator, RunsCoordinatorConfig,
    StartRunInput, StaticCommandLaunchResolver, ThreadRunReservation, map_canonical_event,
};
pub use system::{
    DAEMON_PROTOCOL_VERSION, DEFAULT_ECHO_CACHE_CAPACITY, SystemService, SystemServiceConfig,
    normalize_platform,
};
pub use threads::{DEFAULT_AGENT_DRIVER, ThreadsService};

/// Default broadcast channel capacity for live domain event subscribers.
pub const DEFAULT_EVENT_BUS_CAPACITY: usize = 1024;

/// Domain-level broadcast events fanned out to live subscribers (WS/UI).
#[derive(Debug, Clone, PartialEq)]
pub enum DomainBroadcastEvent {
    ThreadEvent(ThreadEvent),
    ApprovalUpdated(ApprovalRequest),
}

/// Composition configuration for [`DomainServices`].
pub struct DomainServicesConfig {
    pub daemon_instance_id: DaemonInstanceId,
    pub storage: StorageClient,
    pub spawner: Arc<dyn ProcessSpawner>,
    pub launch_resolver: Arc<dyn AgentLaunchResolver>,
    pub version: String,
    pub runtime_version: String,
    pub echo_cache_capacity: usize,
    pub approval_lease_timeout: Duration,
    pub warm_pool_policy: WarmPoolPolicy,
    pub default_agent_driver: String,
    pub event_bus_capacity: usize,
    pub extra_drivers: HashMap<String, Arc<dyn AgentDriver>>,
}

impl DomainServicesConfig {
    #[must_use]
    pub fn new(
        daemon_instance_id: DaemonInstanceId,
        storage: StorageClient,
        spawner: Arc<dyn ProcessSpawner>,
        launch_resolver: Arc<dyn AgentLaunchResolver>,
    ) -> Self {
        Self {
            daemon_instance_id,
            storage,
            spawner,
            launch_resolver,
            version: env!("CARGO_PKG_VERSION").to_owned(),
            runtime_version: format!("rust {}", env!("CARGO_PKG_VERSION")),
            echo_cache_capacity: DEFAULT_ECHO_CACHE_CAPACITY,
            approval_lease_timeout: DEFAULT_APPROVAL_LEASE_TIMEOUT,
            warm_pool_policy: WarmPoolPolicy::default(),
            default_agent_driver: DEFAULT_AGENT_DRIVER.to_owned(),
            event_bus_capacity: DEFAULT_EVENT_BUS_CAPACITY,
            extra_drivers: HashMap::new(),
        }
    }

    #[must_use]
    pub const fn with_approval_lease_timeout(mut self, timeout: Duration) -> Self {
        self.approval_lease_timeout = timeout;
        self
    }

    #[must_use]
    pub const fn with_warm_pool_policy(mut self, policy: WarmPoolPolicy) -> Self {
        self.warm_pool_policy = policy;
        self
    }

    #[must_use]
    pub fn with_driver(mut self, name: impl Into<String>, driver: Arc<dyn AgentDriver>) -> Self {
        self.extra_drivers.insert(name.into(), driver);
        self
    }
}

/// Top-level composition root for Maltor daemon business domains.
#[derive(Clone)]
pub struct DomainServices {
    pub system: SystemService,
    pub projects: ProjectsService,
    pub threads: ThreadsService,
    pub approvals: ApprovalsGate,
    pub runs: RunsCoordinator,
    pub storage: StorageClient,
    event_bus: broadcast::Sender<DomainBroadcastEvent>,
}

impl DomainServices {
    #[must_use]
    pub fn new(config: DomainServicesConfig) -> Self {
        let (event_bus, _) = broadcast::channel(config.event_bus_capacity.max(16));

        let system = SystemService::new(SystemServiceConfig {
            daemon_instance_id: config.daemon_instance_id.clone(),
            version: config.version,
            runtime_version: config.runtime_version,
            echo_cache_capacity: config.echo_cache_capacity,
        });

        let projects = ProjectsService::new(config.storage.clone());
        let approvals = ApprovalsGate::new(config.storage.clone(), event_bus.clone())
            .with_lease_timeout(config.approval_lease_timeout);

        let mut drivers = config.extra_drivers;
        let acp_driver = Arc::new(AcpV1Driver::new(AcpV1DriverConfig::new(
            config.daemon_instance_id.as_str(),
            config.spawner,
        )));
        drivers
            .entry(DEFAULT_AGENT_DRIVER.to_owned())
            .or_insert(acp_driver);

        let runs = RunsCoordinator::new(RunsCoordinatorConfig {
            storage: config.storage.clone(),
            approvals: approvals.clone(),
            event_bus: event_bus.clone(),
            launch_resolver: config.launch_resolver,
            drivers,
            warm_pool_policy: config.warm_pool_policy,
        });

        let threads = ThreadsService::new(
            config.storage.clone(),
            runs.clone(),
            config.default_agent_driver,
        );

        Self {
            system,
            projects,
            threads,
            approvals,
            runs,
            storage: config.storage,
            event_bus,
        }
    }

    #[must_use]
    pub fn subscribe_events(&self) -> broadcast::Receiver<DomainBroadcastEvent> {
        self.event_bus.subscribe()
    }

    pub async fn shutdown(&self, grace: Duration) {
        self.runs.shutdown(grace).await;
    }
}

pub(crate) fn domain_error(
    code: ErrorCode,
    message: impl Into<String>,
    retryable: bool,
) -> DomainError {
    DomainError::new(DomainErrorEnvelope {
        code,
        message: message.into(),
        retryable,
        details: None,
    })
}

pub(crate) fn not_found(message: impl Into<String>) -> DomainError {
    domain_error(ErrorCode::NotFound, message, false)
}

pub(crate) fn conflict(message: impl Into<String>) -> DomainError {
    domain_error(ErrorCode::Conflict, message, false)
}

pub(crate) fn idempotency_conflict(message: impl Into<String>) -> DomainError {
    domain_error(ErrorCode::IdempotencyConflict, message, false)
}

pub(crate) fn invalid_input(message: impl Into<String>) -> DomainError {
    domain_error(ErrorCode::InvalidInput, message, false)
}

pub(crate) fn internal_error(message: impl Into<String>) -> DomainError {
    domain_error(ErrorCode::InternalError, message, false)
}

pub(crate) fn storage_err(err: StorageError) -> DomainError {
    err.to_domain_error()
}

pub(crate) fn contract_err(err: ContractError) -> DomainError {
    invalid_input(err.to_string())
}
