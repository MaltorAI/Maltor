//! `clap` CLI argument grammar and full `maltord` daemon lifecycle composition.

use std::collections::BTreeMap;
use std::ffi::OsString;
use std::fmt;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use clap::{Args, Parser, Subcommand};
use maltor_contract::errors::{DomainError, DomainErrorEnvelope, ErrorCode};
use maltor_contract::ids::DaemonInstanceId;
use maltor_contract::rpc::projects::Project;
use maltor_contract::rpc::system::SystemCapabilities;
use maltor_contract::rpc::threads::Thread;
use maltor_daemon_core::ProcessRegistry;
use maltor_daemon_core::domains::{
    AgentLaunchResolver, AgentLaunchSpec, DomainServices, DomainServicesConfig,
};
use maltor_daemon_core::pty::{PtyPool, PtyPoolOptions};
use maltor_daemon_core::runtime::{
    DaemonEnvMode, DaemonLock, DaemonRuntimeConfig, OriginHostPolicy, RuntimeError,
    ShutdownCoordinator, ShutdownReport, TokenStore, remove_runtime_metadata_if_owned,
    run_startup_recovery, write_runtime_metadata_0600,
};
use maltor_daemon_core::spawner::RegistryAgentSpawner;
use maltor_daemon_core::storage::{StorageClient, StorageError, StorageOpenOptions};
use maltor_daemon_core::time::now_utc_iso8601;
use tokio::net::TcpListener;
use tokio::sync::oneshot;
use tokio::task::JoinHandle;
use uuid::Uuid;

use crate::error::TransportError;
use crate::mcp::{numeric_loopback_mcp_url, validate_loopback_mcp_url};
use crate::state::{MaltordState, WebServeOption};
use crate::ws::WsHub;

const DEFAULT_KILL_GRACE: Duration = Duration::from_millis(2_000);
const HTTP_SHUTDOWN_GRACE: Duration = Duration::from_secs(5);
const DOMAIN_SHUTDOWN_GRACE: Duration = Duration::from_secs(3);

/// Returns the crate version string for `maltord`.
#[must_use]
pub fn cli_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

#[derive(Debug, Parser)]
#[command(
    name = "maltord",
    version,
    about = "Maltor local-first multi-agent orchestration daemon",
    args_conflicts_with_subcommands = true
)]
struct CliArgs {
    #[command(subcommand)]
    command: Option<CliSubcommand>,
    #[command(flatten)]
    start: StartArgs,
}

#[derive(Debug, Subcommand)]
enum CliSubcommand {
    /// Start the maltord HTTP/WS/MCP daemon (default when no subcommand is specified)
    Start(StartArgs),
    /// Bridge stdio newline-delimited JSON-RPC to a loopback Streamable HTTP /mcp endpoint
    #[command(name = "mcp-bridge")]
    McpBridge(McpBridgeArgs),
}

#[derive(Debug, Clone, Args, Default)]
struct StartArgs {
    /// Bind host address (defaults to 127.0.0.1)
    #[arg(long)]
    host: Option<String>,
    /// Bind TCP port (defaults: dev 14310, prod 4310, test 0)
    #[arg(long)]
    port: Option<u16>,
    /// Daemon state directory containing maltor.sqlite, maltord.lock, and runtime.json
    #[arg(long = "data-dir")]
    data_dir: Option<PathBuf>,
    /// Runtime environment mode (development, production, or test)
    #[arg(long = "env", value_parser = parse_env_mode_arg)]
    env: Option<DaemonEnvMode>,
    /// Serve the web workbench from embedded assets/default dist or an explicit directory path
    #[arg(
        long = "web",
        value_name = "PATH",
        num_args = 0..=1,
        default_missing_value = "",
        require_equals = false
    )]
    web: Option<String>,
}

#[derive(Debug, Clone, Args)]
struct McpBridgeArgs {
    /// Loopback HTTP MCP endpoint URL (e.g. http://127.0.0.1:4310/mcp)
    #[arg(long, value_parser = parse_loopback_mcp_url_arg)]
    url: String,
    /// Optional Bearer token for authenticating to /mcp
    #[arg(long)]
    token: Option<String>,
}

fn parse_env_mode_arg(raw: &str) -> Result<DaemonEnvMode, String> {
    DaemonEnvMode::from_env_str(raw).map_err(|err| err.to_string())
}

fn parse_loopback_mcp_url_arg(raw: &str) -> Result<String, String> {
    validate_loopback_mcp_url(raw).map_err(|err| err.to_string())?;
    Ok(raw.trim().to_owned())
}

fn map_web_arg(web: Option<String>) -> WebServeOption {
    match web {
        None => WebServeOption::Disabled,
        Some(path) if path.trim().is_empty() => WebServeOption::EmbeddedOrDefault,
        Some(path) => WebServeOption::Directory(PathBuf::from(path)),
    }
}

/// Parsed top-level CLI command for `maltord`.
#[derive(Debug)]
pub enum CliCommand {
    Start(MaltordLaunchOptions),
    McpBridge { url: String, token: Option<String> },
}

/// Programmatic launch options for [`start_maltord`].
#[derive(Clone, Default)]
pub struct MaltordLaunchOptions {
    pub mode: Option<DaemonEnvMode>,
    pub host: Option<String>,
    pub port: Option<u16>,
    pub data_dir: Option<PathBuf>,
    pub auth_token: Option<String>,
    pub extra_allowed_origins: Vec<String>,
    pub web: WebServeOption,
    pub launch_resolver: Option<Arc<dyn AgentLaunchResolver>>,
}

impl fmt::Debug for MaltordLaunchOptions {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let redacted_token = self.auth_token.as_ref().map(|_| "[REDACTED]");
        f.debug_struct("MaltordLaunchOptions")
            .field("mode", &self.mode)
            .field("host", &self.host)
            .field("port", &self.port)
            .field("data_dir", &self.data_dir)
            .field("auth_token", &redacted_token)
            .field("extra_allowed_origins", &self.extra_allowed_origins)
            .field("web", &self.web)
            .field(
                "has_custom_launch_resolver",
                &self.launch_resolver.is_some(),
            )
            .finish()
    }
}

impl From<StartArgs> for MaltordLaunchOptions {
    fn from(args: StartArgs) -> Self {
        Self {
            mode: args.env,
            host: args.host,
            port: args.port,
            data_dir: args.data_dir,
            auth_token: None,
            extra_allowed_origins: Vec::new(),
            web: map_web_arg(args.web),
            launch_resolver: None,
        }
    }
}

/// Parses an explicit argument vector (including argv[0]) into a [`CliCommand`].
pub fn parse_cli_args<I, T>(args: I) -> Result<CliCommand, clap::Error>
where
    I: IntoIterator<Item = T>,
    T: Into<OsString> + Clone,
{
    let parsed = CliArgs::try_parse_from(args)?;
    let command = match parsed.command {
        Some(CliSubcommand::Start(start_args)) => CliCommand::Start(start_args.into()),
        Some(CliSubcommand::McpBridge(bridge_args)) => CliCommand::McpBridge {
            url: bridge_args.url,
            token: bridge_args.token,
        },
        None => CliCommand::Start(parsed.start.into()),
    };
    Ok(command)
}

/// Parses `std::env::args_os()` into a [`CliCommand`].
pub fn parse_cli_from_env() -> Result<CliCommand, clap::Error> {
    parse_cli_args(std::env::args_os())
}

/// Typed error returned by [`start_maltord`].
#[derive(Debug, thiserror::Error)]
pub enum MaltordError {
    #[error("{0}")]
    Runtime(#[from] RuntimeError),
    #[error("{0}")]
    Storage(#[from] StorageError),
    #[error("{0}")]
    Transport(#[from] TransportError),
    #[error("daemon I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("invalid daemon configuration: {0}")]
    InvalidConfig(String),
}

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

/// Live handle to a running `maltord` daemon instance.
pub struct RunningMaltord {
    host: String,
    port: u16,
    base_url: String,
    ws_url: String,
    mcp_url: String,
    token: String,
    daemon_instance_id: DaemonInstanceId,
    runtime_json_path: PathBuf,
    lock_path: PathBuf,
    state: MaltordState,
    shutdown: ShutdownCoordinator,
    _lock: Arc<DaemonLock>,
}

impl fmt::Debug for RunningMaltord {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("RunningMaltord")
            .field("host", &self.host)
            .field("port", &self.port)
            .field("base_url", &self.base_url)
            .field("ws_url", &self.ws_url)
            .field("mcp_url", &self.mcp_url)
            .field("token", &"[REDACTED]")
            .field("daemon_instance_id", &self.daemon_instance_id)
            .field("runtime_json_path", &self.runtime_json_path)
            .field("lock_path", &self.lock_path)
            .finish()
    }
}

impl RunningMaltord {
    #[must_use]
    pub fn host(&self) -> &str {
        &self.host
    }

    #[must_use]
    pub const fn port(&self) -> u16 {
        self.port
    }

    #[must_use]
    pub fn base_url(&self) -> &str {
        &self.base_url
    }

    #[must_use]
    pub fn ws_url(&self) -> &str {
        &self.ws_url
    }

    #[must_use]
    pub fn mcp_url(&self) -> &str {
        &self.mcp_url
    }

    #[must_use]
    pub fn token(&self) -> &str {
        &self.token
    }

    #[must_use]
    pub fn daemon_instance_id(&self) -> &DaemonInstanceId {
        &self.daemon_instance_id
    }

    #[must_use]
    pub fn runtime_json_path(&self) -> &Path {
        &self.runtime_json_path
    }

    #[must_use]
    pub fn lock_path(&self) -> &Path {
        &self.lock_path
    }

    #[must_use]
    pub fn state(&self) -> &MaltordState {
        &self.state
    }

    /// Gracefully stops the daemon in deterministic FIFO order. Safe and idempotent to call
    /// concurrently from multiple tasks or signal handlers.
    pub async fn stop(&self) -> ShutdownReport {
        self.shutdown.shutdown().await
    }
}

/// Starts a full `maltord` instance (lock -> SQLite + startup recovery -> domains/PTY/auth ->
/// TCP bind -> router -> `0600` `runtime.json` -> Axum serve + ordered `ShutdownCoordinator`).
pub async fn start_maltord(options: MaltordLaunchOptions) -> Result<RunningMaltord, MaltordError> {
    let config = resolve_runtime_config(&options)?;
    let daemon_instance_id = DaemonInstanceId::new(format!("daemon-{}", Uuid::new_v4()))
        .map_err(|err| MaltordError::InvalidConfig(err.to_string()))?;

    let lock = Arc::new(DaemonLock::acquire(&config.lock_path, daemon_instance_id.clone()).await?);

    let (storage, _migration_report) = match StorageClient::open(
        StorageOpenOptions::file(&config.db_path).with_backups_dir(&config.backups_dir),
    )
    .await
    {
        Ok(opened) => opened,
        Err(err) => {
            let _ = lock.release().await;
            return Err(MaltordError::Storage(err));
        }
    };

    let startup_result = finish_startup_with_lock_and_storage(
        config.clone(),
        daemon_instance_id.clone(),
        Arc::clone(&lock),
        storage.clone(),
        options,
    )
    .await;

    match startup_result {
        Ok(running) => Ok(running),
        Err(err) => {
            let _ =
                remove_runtime_metadata_if_owned(&config.runtime_json_path, &daemon_instance_id)
                    .await;
            let _ = storage.close().await;
            let _ = lock.release().await;
            Err(err)
        }
    }
}

async fn finish_startup_with_lock_and_storage(
    config: DaemonRuntimeConfig,
    daemon_instance_id: DaemonInstanceId,
    lock: Arc<DaemonLock>,
    storage: StorageClient,
    options: MaltordLaunchOptions,
) -> Result<RunningMaltord, MaltordError> {
    let _recovery =
        run_startup_recovery(&storage, &[], DEFAULT_KILL_GRACE, &daemon_instance_id).await?;

    let process_registry = ProcessRegistry::new();
    let spawner = Arc::new(RegistryAgentSpawner::new(process_registry.clone()));
    let pty_pool = PtyPool::new(PtyPoolOptions::default());
    let token_store = Arc::new(TokenStore::new(config.auth_token.clone())?);
    let launch_resolver = options
        .launch_resolver
        .unwrap_or_else(|| Arc::new(EnvAgentLaunchResolver));

    let domains = DomainServices::new(DomainServicesConfig::new(
        daemon_instance_id.clone(),
        storage.clone(),
        spawner,
        launch_resolver,
    ));

    // Bind TCP listener before building OriginHostPolicy and runtime.json so ephemeral port `0`
    // resolves to the exact bound port.
    let listener = TcpListener::bind((config.host.as_str(), config.port)).await?;
    let actual_port = listener.local_addr()?.port();

    let origin_host_policy = Arc::new(OriginHostPolicy::for_bind(
        &config.host,
        actual_port,
        config.mode,
        config.extra_allowed_origins.clone(),
    )?);

    let capabilities = SystemCapabilities {
        acp_v1: true,
        mcp_streamable_http: true,
        pty: true,
        web_static: !matches!(options.web, WebServeOption::Disabled),
    };

    let mut state = MaltordState::new(
        daemon_instance_id.clone(),
        domains.clone(),
        pty_pool.clone(),
        process_registry.clone(),
        Arc::clone(&token_store),
        origin_host_policy,
        capabilities,
    );
    state.web = options.web;

    let (router, ws_hub) = crate::build_maltord_router_with_ws_hub(state.clone())?;

    let started_at = now_utc_iso8601();
    let mut metadata = config.build_runtime_metadata(
        actual_port,
        daemon_instance_id.clone(),
        token_store.primary_token().to_owned(),
        started_at,
    );
    if is_loopback_host(&config.host) {
        metadata.mcp_url = numeric_loopback_mcp_url(actual_port);
    }

    write_runtime_metadata_0600(&config.runtime_json_path, &metadata).await?;

    let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();
    let server_handle: JoinHandle<Result<(), std::io::Error>> = tokio::spawn(async move {
        axum::serve(listener, router)
            .with_graceful_shutdown(async move {
                let _ = shutdown_rx.await;
            })
            .await
    });

    let shutdown = build_shutdown_coordinator(
        state.clone(),
        ws_hub,
        shutdown_tx,
        server_handle,
        domains,
        pty_pool,
        process_registry,
        storage,
        config.runtime_json_path.clone(),
        daemon_instance_id.clone(),
        Arc::clone(&lock),
    );

    Ok(RunningMaltord {
        host: config.host,
        port: actual_port,
        base_url: metadata.base_url,
        ws_url: metadata.ws_url,
        mcp_url: metadata.mcp_url,
        token: metadata.token,
        daemon_instance_id,
        runtime_json_path: config.runtime_json_path,
        lock_path: config.lock_path,
        state,
        shutdown,
        _lock: lock,
    })
}

#[allow(clippy::too_many_arguments)]
fn build_shutdown_coordinator(
    state: MaltordState,
    ws_hub: Arc<WsHub>,
    shutdown_tx: oneshot::Sender<()>,
    server_handle: JoinHandle<Result<(), std::io::Error>>,
    domains: DomainServices,
    pty_pool: PtyPool,
    process_registry: ProcessRegistry,
    storage: StorageClient,
    runtime_json_path: PathBuf,
    daemon_instance_id: DaemonInstanceId,
    lock: Arc<DaemonLock>,
) -> ShutdownCoordinator {
    let coordinator = ShutdownCoordinator::new();

    let ready_state = state;
    coordinator.register_step("mark_not_ready", move || async move {
        ready_state.set_ready(false);
        Ok(())
    });

    coordinator.register_step("shutdown_ws_hub", move || async move {
        ws_hub.shutdown();
        Ok(())
    });

    let tx_slot = Arc::new(Mutex::new(Some(shutdown_tx)));
    let handle_slot = Arc::new(tokio::sync::Mutex::new(Some(server_handle)));
    coordinator.register_step("stop_http_server", move || async move {
        let tx = {
            let mut guard = tx_slot
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            guard.take()
        };
        if let Some(tx) = tx {
            let _ = tx.send(());
        }

        let handle = {
            let mut guard = handle_slot.lock().await;
            guard.take()
        };
        if let Some(mut handle) = handle {
            match tokio::time::timeout(HTTP_SHUTDOWN_GRACE, &mut handle).await {
                Ok(Ok(Ok(()))) => {}
                Ok(Ok(Err(err))) => return Err(format!("HTTP server exit error: {err}")),
                Ok(Err(join_err)) => {
                    return Err(format!("HTTP server task join error: {join_err}"));
                }
                Err(_) => {
                    handle.abort();
                }
            }
        }
        Ok(())
    });

    coordinator.register_step("shutdown_domains", move || async move {
        domains.shutdown(DOMAIN_SHUTDOWN_GRACE).await;
        Ok(())
    });

    coordinator.register_step("destroy_all_ptys", move || async move {
        pty_pool.destroy_all().await;
        Ok(())
    });

    coordinator.register_step("reap_processes", move || async move {
        process_registry
            .reap_all(Some(DEFAULT_KILL_GRACE))
            .await
            .map_err(|err| err.to_string())
    });

    coordinator.register_step("close_storage", move || async move {
        storage.close().await.map_err(|err| err.to_string())
    });

    coordinator.register_step("cleanup_runtime_json", move || async move {
        remove_runtime_metadata_if_owned(&runtime_json_path, &daemon_instance_id)
            .await
            .map(|_| ())
            .map_err(|err| err.to_string())
    });

    coordinator.register_step("release_daemon_lock", move || async move {
        lock.release()
            .await
            .map(|_| ())
            .map_err(|err| err.to_string())
    });

    coordinator
}

fn resolve_runtime_config(
    options: &MaltordLaunchOptions,
) -> Result<DaemonRuntimeConfig, MaltordError> {
    let mode = match options.mode {
        Some(mode) => mode,
        None => resolve_env_mode_from_process_env()?,
    };
    let data_dir = match &options.data_dir {
        Some(dir) => dir.clone(),
        None => resolve_default_data_dir(),
    };

    let mut cfg = DaemonRuntimeConfig::from_data_dir(mode, data_dir);
    let host = options
        .host
        .clone()
        .unwrap_or_else(|| mode.default_host().to_owned());
    let port = options.port.unwrap_or_else(|| mode.default_port());
    cfg = cfg.with_bind(host, port);

    if let Some(token) = &options.auth_token {
        cfg = cfg.with_auth_token(token.clone());
    } else if let Ok(env_token) = std::env::var("MALTOR_AUTH_TOKEN")
        && !env_token.trim().is_empty()
    {
        cfg = cfg.with_auth_token(env_token);
    }

    if !options.extra_allowed_origins.is_empty() {
        cfg = cfg.with_extra_allowed_origins(options.extra_allowed_origins.clone());
    }

    Ok(cfg)
}

fn resolve_env_mode_from_process_env() -> Result<DaemonEnvMode, MaltordError> {
    if let Ok(raw) = std::env::var("MALTOR_ENV")
        && !raw.trim().is_empty()
    {
        return DaemonEnvMode::from_env_str(&raw).map_err(MaltordError::Runtime);
    }
    Ok(DaemonEnvMode::Development)
}

fn resolve_default_data_dir() -> PathBuf {
    if let Ok(raw) = std::env::var("MALTOR_DATA_DIR")
        && !raw.trim().is_empty()
    {
        return PathBuf::from(raw);
    }
    #[cfg(windows)]
    {
        if let Ok(local_app_data) = std::env::var("LOCALAPPDATA")
            && !local_app_data.trim().is_empty()
        {
            return PathBuf::from(local_app_data).join("maltor");
        }
    }
    #[cfg(not(windows))]
    {
        if let Ok(home) = std::env::var("HOME")
            && !home.trim().is_empty()
        {
            return PathBuf::from(home).join(".maltor");
        }
    }
    PathBuf::from(".maltor-data")
}

fn is_loopback_host(host: &str) -> bool {
    matches!(
        host.trim().to_ascii_lowercase().as_str(),
        "127.0.0.1" | "localhost" | "::1" | "[::1]"
    )
}
