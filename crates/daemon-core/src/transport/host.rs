//! Headless daemon lifecycle runner (`start_maltord`) and attach-or-embed host coordinator.

use std::collections::BTreeMap;
use std::fmt;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::Router;
use maltor_contract::desktop::LocalDaemonCredentials;
use maltor_contract::errors::{DomainError, DomainErrorEnvelope, ErrorCode};
use maltor_contract::ids::DaemonInstanceId;
use maltor_contract::rpc::projects::Project;
use maltor_contract::rpc::system::{SystemCapabilities, SystemInfoOutput};
use maltor_contract::rpc::threads::Thread;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::oneshot;
use tokio::task::JoinHandle;
use uuid::Uuid;

use crate::ProcessRegistry;
use crate::domains::{AgentLaunchResolver, AgentLaunchSpec, DomainServices, DomainServicesConfig};
use crate::pty::{PtyPool, PtyPoolOptions};
use crate::runtime::{
    DaemonEnvMode, DaemonLock, DaemonRuntimeConfig, OriginHostPolicy, RuntimeError,
    RuntimeMetadata, ShutdownCoordinator, ShutdownReport, TokenStore,
    remove_runtime_metadata_if_owned, run_startup_recovery, write_runtime_metadata_0600,
};
use crate::spawner::RegistryAgentSpawner;
use crate::storage::{StorageClient, StorageError, StorageOpenOptions};
use crate::time::now_utc_iso8601;
use crate::transport::build_transport_router_with_ws_hub;
use crate::transport::error::TransportError;
use crate::transport::mcp::numeric_loopback_mcp_url;
use crate::transport::state::{MaltordState, WebServeOption};
use crate::transport::ws::{DEFAULT_HOST_STATUS_HEARTBEAT_INTERVAL, WsHub};

const DEFAULT_KILL_GRACE: Duration = Duration::from_millis(2_000);
const HTTP_SHUTDOWN_GRACE: Duration = Duration::from_secs(5);
const DOMAIN_SHUTDOWN_GRACE: Duration = Duration::from_secs(3);
const MAX_PROBE_RUNTIME_JSON_BYTES: usize = 64 * 1024;
const MAX_PROBE_RESPONSE_BYTES: usize = 64 * 1024;
const MAX_PROBE_TOKEN_BYTES: usize = 4_096;

/// Default timeout for probing an existing loopback `maltord` instance before booting in-process.
pub const DEFAULT_EXTERNAL_PROBE_TIMEOUT: Duration = Duration::from_millis(1_500);

/// Programmatic launch options for [`start_maltord`].
#[derive(Clone, Default)]
pub struct MaltordLaunchOptions {
    pub mode: Option<DaemonEnvMode>,
    pub host: Option<String>,
    pub port: Option<u16>,
    pub data_dir: Option<PathBuf>,
    pub auth_token: Option<String>,
    pub extra_allowed_origins: Vec<String>,
    pub fallback_ephemeral_port: bool,
    pub web: WebServeOption,
    pub fallback_router: Option<Router>,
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
            .field("fallback_ephemeral_port", &self.fallback_ephemeral_port)
            .field("web", &self.web)
            .field("has_fallback_router", &self.fallback_router.is_some())
            .field(
                "has_custom_launch_resolver",
                &self.launch_resolver.is_some(),
            )
            .finish()
    }
}

/// Typed error returned by [`start_maltord`] and [`attach_or_start_local_daemon`].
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
    #[error("daemon shutdown completed with errors: {0}")]
    Shutdown(String),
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

/// Live handle to a running headless `maltord` daemon instance.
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

/// Options for [`attach_or_start_local_daemon`].
#[derive(Debug, Clone)]
pub struct LocalDaemonAttachOptions {
    pub runtime_file_override: Option<PathBuf>,
    pub launch: MaltordLaunchOptions,
    pub probe_timeout: Duration,
    pub allow_ephemeral_port_fallback: bool,
}

impl Default for LocalDaemonAttachOptions {
    fn default() -> Self {
        Self {
            runtime_file_override: None,
            launch: MaltordLaunchOptions::default(),
            probe_timeout: DEFAULT_EXTERNAL_PROBE_TIMEOUT,
            allow_ephemeral_port_fallback: true,
        }
    }
}

/// Ownership mode of a [`ManagedLocalDaemon`] handle.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ManagedDaemonOwnership {
    AttachedExternal,
    EmbeddedInProcess,
}

/// Handle to either an externally running `maltord` (attached read-only) or an in-process
/// embedded `daemon-core` server owned by this host.
pub struct ManagedLocalDaemon {
    ownership: ManagedDaemonOwnership,
    credentials: LocalDaemonCredentials,
    embedded: Option<RunningMaltord>,
}

impl fmt::Debug for ManagedLocalDaemon {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ManagedLocalDaemon")
            .field("ownership", &self.ownership)
            .field("base_url", &self.credentials.base_url)
            .field("token", &"[REDACTED]")
            .field("daemon_instance_id", &self.credentials.daemon_instance_id)
            .field("has_embedded", &self.embedded.is_some())
            .finish()
    }
}

impl ManagedLocalDaemon {
    fn from_attached(credentials: LocalDaemonCredentials) -> Self {
        Self {
            ownership: ManagedDaemonOwnership::AttachedExternal,
            credentials,
            embedded: None,
        }
    }

    fn from_embedded(running: RunningMaltord) -> Self {
        let base_url = normalize_loopback_target(running.host(), running.port())
            .map_or_else(|| running.base_url().to_owned(), |(_, _, url)| url);
        let credentials = LocalDaemonCredentials {
            base_url,
            token: running.token().to_owned(),
            daemon_instance_id: Some(running.daemon_instance_id().clone()),
        };
        Self {
            ownership: ManagedDaemonOwnership::EmbeddedInProcess,
            credentials,
            embedded: Some(running),
        }
    }

    #[must_use]
    pub fn ownership(&self) -> ManagedDaemonOwnership {
        self.ownership
    }

    #[must_use]
    pub fn credentials(&self) -> &LocalDaemonCredentials {
        &self.credentials
    }

    #[must_use]
    pub fn embedded(&self) -> Option<&RunningMaltord> {
        self.embedded.as_ref()
    }

    /// Stops an in-process embedded daemon; idempotent no-op when attached to an external daemon.
    pub async fn stop(&self) -> Result<(), MaltordError> {
        let Some(embedded) = &self.embedded else {
            return Ok(());
        };
        let report = embedded.stop().await;
        if report.all_succeeded() {
            Ok(())
        } else {
            let summary = report
                .steps
                .into_iter()
                .filter_map(|step| step.error.map(|err| format!("{}: {err}", step.name)))
                .collect::<Vec<_>>()
                .join("; ");
            Err(MaltordError::Shutdown(summary))
        }
    }
}

/// Probes an existing `runtime.json` on loopback (`GET /api/v1/system/info`) and verifies both
/// Bearer auth and `daemonInstanceId` parity before returning normalized loopback credentials.
pub async fn probe_external_daemon(
    runtime_json_path: &Path,
    probe_timeout: Duration,
) -> Option<LocalDaemonCredentials> {
    let path = runtime_json_path.to_path_buf();
    let metadata = tokio::task::spawn_blocking(move || read_bounded_runtime_metadata(&path))
        .await
        .ok()??;

    if metadata.port == 0 {
        return None;
    }
    if metadata.token.trim().is_empty()
        || metadata.token.len() > MAX_PROBE_TOKEN_BYTES
        || metadata
            .token
            .bytes()
            .any(|b| b == b'\r' || b == b'\n' || b == 0)
    {
        return None;
    }

    let (connect_host, host_header, base_url) =
        normalize_loopback_target(&metadata.host, metadata.port)?;

    let info = tokio::time::timeout(
        probe_timeout,
        probe_system_info_http1(connect_host, metadata.port, &host_header, &metadata.token),
    )
    .await
    .ok()??;

    if info.daemon_instance_id != metadata.daemon_instance_id {
        return None;
    }

    Some(LocalDaemonCredentials {
        base_url,
        token: metadata.token,
        daemon_instance_id: Some(info.daemon_instance_id),
    })
}

async fn try_start_or_reprobe(
    launch: MaltordLaunchOptions,
    data_dir_runtime_json: &Path,
    probe_timeout: Duration,
) -> Result<ManagedLocalDaemon, MaltordError> {
    match start_maltord(launch).await {
        Ok(running) => Ok(ManagedLocalDaemon::from_embedded(running)),
        Err(MaltordError::Runtime(RuntimeError::AlreadyRunning {
            pid,
            daemon_instance_id,
        })) => {
            if let Some(credentials) =
                probe_external_daemon(data_dir_runtime_json, probe_timeout).await
            {
                return Ok(ManagedLocalDaemon::from_attached(credentials));
            }
            Err(MaltordError::Runtime(RuntimeError::AlreadyRunning {
                pid,
                daemon_instance_id,
            }))
        }
        Err(err) => Err(err),
    }
}

/// Attaches to an already-running loopback `maltord` if verified alive, otherwise boots an
/// in-process `daemon-core` instance with race re-probe and optional ephemeral port fallback.
pub async fn attach_or_start_local_daemon(
    options: LocalDaemonAttachOptions,
) -> Result<ManagedLocalDaemon, MaltordError> {
    let resolved_data_dir = options
        .launch
        .data_dir
        .clone()
        .unwrap_or_else(resolve_default_data_dir);
    let data_dir_runtime_json = resolved_data_dir.join("runtime.json");

    let initial_probe_path = options
        .runtime_file_override
        .clone()
        .or_else(|| non_empty_env("MALTOR_DEV_RUNTIME_FILE").map(PathBuf::from))
        .unwrap_or_else(|| data_dir_runtime_json.clone());

    if let Some(credentials) =
        probe_external_daemon(&initial_probe_path, options.probe_timeout).await
    {
        return Ok(ManagedLocalDaemon::from_attached(credentials));
    }

    match try_start_or_reprobe(
        options.launch.clone(),
        &data_dir_runtime_json,
        options.probe_timeout,
    )
    .await
    {
        Err(MaltordError::Io(io_err))
            if io_err.kind() == std::io::ErrorKind::AddrInUse
                && options.allow_ephemeral_port_fallback
                && options.launch.port != Some(0) =>
        {
            let mut fallback_launch = options.launch;
            fallback_launch.port = Some(0);
            try_start_or_reprobe(
                fallback_launch,
                &data_dir_runtime_json,
                options.probe_timeout,
            )
            .await
        }
        result => result,
    }
}

fn non_empty_env(key: &str) -> Option<String> {
    std::env::var(key)
        .ok()
        .map(|val| val.trim().to_owned())
        .filter(|val| !val.is_empty())
}

fn read_bounded_runtime_metadata(path: &Path) -> Option<RuntimeMetadata> {
    let meta = std::fs::metadata(path).ok()?;
    if !meta.is_file() || meta.len() > MAX_PROBE_RUNTIME_JSON_BYTES as u64 {
        return None;
    }
    let bytes = std::fs::read(path).ok()?;
    if bytes.len() > MAX_PROBE_RUNTIME_JSON_BYTES {
        return None;
    }
    serde_json::from_slice::<RuntimeMetadata>(&bytes).ok()
}

fn normalize_loopback_target(host: &str, port: u16) -> Option<(&'static str, String, String)> {
    match host.trim().to_ascii_lowercase().as_str() {
        "127.0.0.1" | "localhost" => Some((
            "127.0.0.1",
            format!("127.0.0.1:{port}"),
            format!("http://127.0.0.1:{port}"),
        )),
        "::1" | "[::1]" => Some((
            "::1",
            format!("[::1]:{port}"),
            format!("http://[::1]:{port}"),
        )),
        _ => None,
    }
}

async fn probe_system_info_http1(
    connect_host: &str,
    port: u16,
    host_header: &str,
    token: &str,
) -> Option<SystemInfoOutput> {
    let mut stream = TcpStream::connect((connect_host, port)).await.ok()?;
    let request = format!(
        "GET /api/v1/system/info HTTP/1.1\r\nHost: {host_header}\r\nAuthorization: Bearer {token}\r\nAccept: application/json\r\nConnection: close\r\n\r\n"
    );
    stream.write_all(request.as_bytes()).await.ok()?;
    stream.flush().await.ok()?;

    let mut raw = Vec::new();
    let mut chunk = [0u8; 4096];
    loop {
        match stream.read(&mut chunk).await {
            Ok(0) => break,
            Ok(n) => {
                if raw.len().saturating_add(n) > MAX_PROBE_RESPONSE_BYTES {
                    return None;
                }
                raw.extend_from_slice(&chunk[..n]);
                if probe_http1_response_complete(&raw) {
                    break;
                }
            }
            Err(err) if err.kind() == std::io::ErrorKind::ConnectionReset && !raw.is_empty() => {
                break;
            }
            Err(_) => return None,
        }
    }

    parse_probe_system_info_response(&raw)
}

fn parse_probe_framing(
    header_lines: impl Iterator<Item = impl AsRef<str>>,
) -> (Option<usize>, bool) {
    let mut content_length = None;
    let mut is_chunked = false;
    for line in header_lines {
        if let Some((name, val)) = line.as_ref().split_once(':') {
            let val = val.trim();
            if name.eq_ignore_ascii_case("content-length") {
                content_length = val.parse::<usize>().ok();
            } else if name.eq_ignore_ascii_case("transfer-encoding")
                && val.to_ascii_lowercase().contains("chunked")
            {
                is_chunked = true;
            }
        }
    }
    (content_length, is_chunked)
}

fn probe_http1_response_complete(raw: &[u8]) -> bool {
    let Some(header_end) = raw.windows(4).position(|w| w == b"\r\n\r\n") else {
        return false;
    };
    let Ok(head) = std::str::from_utf8(&raw[..header_end]) else {
        return false;
    };
    let body = &raw[header_end + 4..];
    let (content_length, is_chunked) = parse_probe_framing(head.split("\r\n").skip(1));
    if let Some(len) = content_length {
        return body.len() >= len;
    }
    is_chunked && decode_probe_chunked_body(body).is_some()
}

fn parse_probe_system_info_response(raw: &[u8]) -> Option<SystemInfoOutput> {
    let header_end = raw.windows(4).position(|w| w == b"\r\n\r\n")?;
    let head = std::str::from_utf8(&raw[..header_end]).ok()?;
    let mut lines = head.split("\r\n");
    let status = lines
        .next()?
        .split_whitespace()
        .nth(1)?
        .parse::<u16>()
        .ok()?;
    if status != 200 {
        return None;
    }

    let (content_length, is_chunked) = parse_probe_framing(lines);
    let raw_body = &raw[header_end + 4..];
    let body = if is_chunked {
        decode_probe_chunked_body(raw_body)?
    } else if let Some(len) = content_length {
        raw_body.get(..len)?.to_vec()
    } else {
        raw_body.to_vec()
    };

    serde_json::from_slice::<SystemInfoOutput>(&body).ok()
}

fn decode_probe_chunked_body(raw: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    let mut pos = 0usize;
    while pos < raw.len() {
        let crlf_rel = raw[pos..].windows(2).position(|w| w == b"\r\n")?;
        let size_line = std::str::from_utf8(&raw[pos..pos + crlf_rel]).ok()?;
        let size_hex = size_line.split(';').next()?.trim();
        let size = usize::from_str_radix(size_hex, 16).ok()?;
        pos += crlf_rel + 2;
        if size == 0 {
            return Some(out);
        }
        if out.len().saturating_add(size) > MAX_PROBE_RESPONSE_BYTES {
            return None;
        }
        let end = pos.saturating_add(size);
        if end + 2 > raw.len() || &raw[end..end + 2] != b"\r\n" {
            return None;
        }
        out.extend_from_slice(&raw[pos..end]);
        pos = end + 2;
    }
    None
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
    // (or a loopback AddrInUse fallback) resolves to the exact bound port.
    let listener = match TcpListener::bind((config.host.as_str(), config.port)).await {
        Ok(listener) => listener,
        Err(err)
            if should_fallback_to_ephemeral_port(
                &err,
                options.fallback_ephemeral_port,
                &config.host,
                config.port,
            ) =>
        {
            tracing::warn!(
                host = %config.host,
                requested_port = config.port,
                "requested loopback port is already in use; falling back to ephemeral port 0"
            );
            TcpListener::bind((config.host.as_str(), 0)).await?
        }
        Err(err) => return Err(MaltordError::Io(err)),
    };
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
        web_static: options.fallback_router.is_some(),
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

    let (router, ws_hub) =
        build_transport_router_with_ws_hub(state.clone(), options.fallback_router)?;
    ws_hub.spawn_host_status_heartbeat(DEFAULT_HOST_STATUS_HEARTBEAT_INTERVAL);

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
    resolve_runtime_config_with_env(options, |key| std::env::var(key).ok())
}

fn resolve_runtime_config_with_env<F>(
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

fn should_fallback_to_ephemeral_port(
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

fn is_loopback_host(host: &str) -> bool {
    matches!(
        host.trim().to_ascii_lowercase().as_str(),
        "127.0.0.1" | "localhost" | "::1" | "[::1]"
    )
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use std::collections::HashMap;

    use super::*;

    fn env_lookup(
        pairs: &[(&str, &str)],
    ) -> impl Fn(&str) -> Option<String> + Send + Sync + 'static {
        let map: HashMap<String, String> = pairs
            .iter()
            .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
            .collect();
        move |key| map.get(key).cloned()
    }

    #[test]
    fn resolve_runtime_config_applies_env_fallbacks_overrides_and_origin_dedup() {
        // Env fallbacks when options omit host, port, origins, env, data_dir, token.
        let opts = MaltordLaunchOptions::default();
        let env = env_lookup(&[
            ("MALTOR_ENV", "production"),
            ("MALTOR_HOST", "  localhost  "),
            ("MALTOR_PORT", " 4399 "),
            ("MALTOR_DATA_DIR", "/tmp/maltor-env-data"),
            ("MALTOR_AUTH_TOKEN", "env-token-secret"),
            (
                "MALTOR_ALLOWED_ORIGINS",
                " https://maltor.pages.dev , , https://preview.pages.dev , https://maltor.pages.dev ",
            ),
        ]);
        let cfg = resolve_runtime_config_with_env(&opts, env).expect("valid env config");
        assert_eq!(cfg.mode, DaemonEnvMode::Production);
        assert_eq!(cfg.host, "localhost");
        assert_eq!(cfg.port, 4399);
        assert_eq!(cfg.data_dir, PathBuf::from("/tmp/maltor-env-data"));
        assert_eq!(cfg.auth_token.as_deref(), Some("env-token-secret"));
        assert_eq!(
            cfg.extra_allowed_origins,
            vec![
                "https://maltor.pages.dev".to_owned(),
                "https://preview.pages.dev".to_owned(),
            ]
        );

        // Explicit options override host/port/token and merge+dedup origins preserving order.
        let override_opts = MaltordLaunchOptions {
            mode: Some(DaemonEnvMode::Test),
            host: Some("127.0.0.1".to_owned()),
            port: Some(0),
            data_dir: Some(PathBuf::from("/tmp/maltor-cli-data")),
            auth_token: Some("cli-token".to_owned()),
            extra_allowed_origins: vec![
                " https://cli.example ".to_owned(),
                "".to_owned(),
                "https://maltor.pages.dev".to_owned(),
                "https://cli.example".to_owned(),
            ],
            ..Default::default()
        };
        let env_merge = env_lookup(&[
            ("MALTOR_HOST", "0.0.0.0"),
            ("MALTOR_PORT", "not-parsed-when-overridden"),
            ("MALTOR_AUTH_TOKEN", "env-token"),
            (
                "MALTOR_ALLOWED_ORIGINS",
                "https://maltor.pages.dev, https://env-only.example,   ",
            ),
        ]);
        let merged = resolve_runtime_config_with_env(&override_opts, env_merge)
            .expect("CLI overrides should succeed");
        assert_eq!(merged.mode, DaemonEnvMode::Test);
        assert_eq!(merged.host, "127.0.0.1");
        assert_eq!(merged.port, 0);
        assert_eq!(merged.data_dir, PathBuf::from("/tmp/maltor-cli-data"));
        assert_eq!(merged.auth_token.as_deref(), Some("cli-token"));
        assert_eq!(
            merged.extra_allowed_origins,
            vec![
                "https://cli.example".to_owned(),
                "https://maltor.pages.dev".to_owned(),
                "https://env-only.example".to_owned(),
            ]
        );

        // Whitespace-only env vars fall back to defaults cleanly.
        let blank_env = env_lookup(&[
            ("MALTOR_HOST", "   "),
            ("MALTOR_PORT", "  "),
            ("MALTOR_ALLOWED_ORIGINS", " , ,   "),
        ]);
        let blank_cfg =
            resolve_runtime_config_with_env(&MaltordLaunchOptions::default(), blank_env)
                .expect("blank env vars should use defaults");
        assert_eq!(blank_cfg.host, "127.0.0.1");
        assert_eq!(blank_cfg.port, 14_310);
        assert!(blank_cfg.extra_allowed_origins.is_empty());
    }

    #[test]
    fn resolve_runtime_config_rejects_malformed_port_and_origins_fail_closed() {
        let bad_ports = ["abc", "70000", "-1", "+80", "12.3", "8080a", "80 80"];
        for bad in bad_ports {
            let err = resolve_runtime_config_with_env(
                &MaltordLaunchOptions::default(),
                env_lookup(&[("MALTOR_PORT", bad)]),
            )
            .expect_err(&format!("expected InvalidConfig for MALTOR_PORT={bad:?}"));
            assert!(
                matches!(err, MaltordError::InvalidConfig(_)),
                "MALTOR_PORT={bad:?} returned unexpected error: {err:?}"
            );
        }

        let bad_origins = [
            "not-a-url",
            "javascript:alert(1)",
            "*",
            "https://*.pages.dev",
            "null",
            "https://ok.example,javascript:alert(1)",
            "https://ok.example/path",
        ];
        for bad in bad_origins {
            let err = resolve_runtime_config_with_env(
                &MaltordLaunchOptions::default(),
                env_lookup(&[("MALTOR_ALLOWED_ORIGINS", bad)]),
            )
            .expect_err(&format!(
                "expected InvalidOriginPolicy for MALTOR_ALLOWED_ORIGINS={bad:?}"
            ));
            assert!(
                matches!(
                    err,
                    MaltordError::Runtime(RuntimeError::InvalidOriginPolicy { .. })
                ),
                "MALTOR_ALLOWED_ORIGINS={bad:?} returned unexpected error: {err:?}"
            );
        }

        let empty_host_err = resolve_runtime_config_with_env(
            &MaltordLaunchOptions {
                host: Some("   ".to_owned()),
                ..Default::default()
            },
            env_lookup(&[]),
        )
        .expect_err("whitespace host must fail closed");
        assert!(matches!(
            empty_host_err,
            MaltordError::Runtime(RuntimeError::InvalidOriginPolicy { .. })
        ));
    }

    #[test]
    fn resolve_runtime_config_with_env_is_parallel_safe() {
        let handles: Vec<_> = (0..8u16)
            .map(|idx| {
                std::thread::spawn(move || {
                    let port_str = (15_000 + idx).to_string();
                    let origin = format!("https://tenant-{idx}.pages.dev");
                    let env_map: HashMap<&'static str, String> = HashMap::from([
                        ("MALTOR_HOST", "127.0.0.1".to_owned()),
                        ("MALTOR_PORT", port_str),
                        ("MALTOR_ALLOWED_ORIGINS", origin.clone()),
                    ]);
                    let cfg = resolve_runtime_config_with_env(
                        &MaltordLaunchOptions::default(),
                        move |key| env_map.get(key).cloned(),
                    )
                    .expect("parallel resolve succeeds");
                    assert_eq!(cfg.port, 15_000 + idx);
                    assert_eq!(cfg.extra_allowed_origins, vec![origin]);
                })
            })
            .collect();
        for handle in handles {
            handle.join().expect("thread panicked");
        }
    }

    #[tokio::test]
    async fn start_maltord_rejects_invalid_origin_before_creating_lock_db_or_runtime_files() {
        let data_dir = tempfile::tempdir().unwrap();
        let err = start_maltord(MaltordLaunchOptions {
            mode: Some(DaemonEnvMode::Test),
            host: Some("127.0.0.1".to_owned()),
            port: Some(0),
            data_dir: Some(data_dir.path().to_path_buf()),
            extra_allowed_origins: vec!["not-a-url".to_owned()],
            ..Default::default()
        })
        .await
        .expect_err("invalid origin must fail closed at startup");

        assert!(
            matches!(
                err,
                MaltordError::Runtime(RuntimeError::InvalidOriginPolicy { .. })
            ),
            "unexpected error: {err:?}"
        );
        assert!(
            !data_dir.path().join("maltord.lock").exists(),
            "maltord.lock must not be created when origin policy is invalid"
        );
        assert!(
            !data_dir.path().join("runtime.json").exists(),
            "runtime.json must not be created when origin policy is invalid"
        );
        assert!(
            !data_dir.path().join("maltor.sqlite").exists(),
            "maltor.sqlite must not be created when origin policy is invalid"
        );
    }

    #[tokio::test]
    async fn start_maltord_allows_configured_external_origin_and_rejects_unlisted_origin() {
        let data_dir = tempfile::tempdir().unwrap();
        let allowed = "https://maltor.pages.dev";
        let daemon = start_maltord(MaltordLaunchOptions {
            mode: Some(DaemonEnvMode::Test),
            host: Some("127.0.0.1".to_owned()),
            port: Some(0),
            data_dir: Some(data_dir.path().to_path_buf()),
            extra_allowed_origins: vec![allowed.to_owned()],
            ..Default::default()
        })
        .await
        .expect("start_maltord with valid external origin succeeds");

        let host_header = format!("127.0.0.1:{}", daemon.port());
        let addr = ("127.0.0.1", daemon.port());

        let send_req = |method: &'static str, origin: &'static str| {
            let host_header = host_header.clone();
            async move {
                let mut stream = TcpStream::connect(addr).await.unwrap();
                let req = format!(
                    "{method} /healthz HTTP/1.1\r\nHost: {host_header}\r\nOrigin: {origin}\r\nConnection: close\r\n\r\n"
                );
                stream.write_all(req.as_bytes()).await.unwrap();
                stream.flush().await.unwrap();
                let mut buf = Vec::new();
                stream.read_to_end(&mut buf).await.unwrap();
                String::from_utf8(buf).unwrap()
            }
        };

        let ok_preflight = send_req("OPTIONS", allowed).await;
        assert!(
            ok_preflight.starts_with("HTTP/1.1 204"),
            "expected 204 preflight, got: {ok_preflight}"
        );
        assert!(
            ok_preflight
                .to_ascii_lowercase()
                .contains(&format!("access-control-allow-origin: {allowed}")),
            "missing ACAO header: {ok_preflight}"
        );

        let ok_get = send_req("GET", allowed).await;
        assert!(
            ok_get.starts_with("HTTP/1.1 200"),
            "expected 200 GET, got: {ok_get}"
        );
        assert!(
            ok_get
                .to_ascii_lowercase()
                .contains(&format!("access-control-allow-origin: {allowed}")),
            "missing ACAO header: {ok_get}"
        );

        let denied = send_req("GET", "https://evil.example").await;
        assert!(
            denied.starts_with("HTTP/1.1 403"),
            "expected 403 for unlisted origin, got: {denied}"
        );

        let report = daemon.stop().await;
        assert!(report.all_succeeded(), "shutdown errors: {report:?}");
    }

    #[tokio::test]
    async fn start_maltord_addr_in_use_falls_back_only_when_enabled_on_loopback() {
        let blocker = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let occupied_port = blocker.local_addr().unwrap().port();

        // Default (fallback_ephemeral_port = false) must fail closed and leave no lock/runtime.json.
        let fail_dir = tempfile::tempdir().unwrap();
        let fail_err = start_maltord(MaltordLaunchOptions {
            mode: Some(DaemonEnvMode::Test),
            host: Some("127.0.0.1".to_owned()),
            port: Some(occupied_port),
            data_dir: Some(fail_dir.path().to_path_buf()),
            ..Default::default()
        })
        .await
        .expect_err("AddrInUse without fallback_ephemeral_port must fail closed");
        assert!(
            matches!(fail_err, MaltordError::Io(ref e) if e.kind() == std::io::ErrorKind::AddrInUse),
            "expected AddrInUse, got {fail_err:?}"
        );
        assert!(!fail_dir.path().join("maltord.lock").exists());
        assert!(!fail_dir.path().join("runtime.json").exists());

        // Enabled on loopback must bind a different non-zero ephemeral port and write matching runtime.json.
        let ok_dir = tempfile::tempdir().unwrap();
        let daemon = start_maltord(MaltordLaunchOptions {
            mode: Some(DaemonEnvMode::Test),
            host: Some("127.0.0.1".to_owned()),
            port: Some(occupied_port),
            data_dir: Some(ok_dir.path().to_path_buf()),
            fallback_ephemeral_port: true,
            ..Default::default()
        })
        .await
        .expect("AddrInUse with fallback_ephemeral_port on loopback must fall back to port 0");
        assert_ne!(daemon.port(), occupied_port);
        assert!(daemon.port() > 0);
        let runtime_meta: RuntimeMetadata =
            serde_json::from_str(&std::fs::read_to_string(daemon.runtime_json_path()).unwrap())
                .unwrap();
        assert_eq!(runtime_meta.port, daemon.port());
        assert_eq!(
            runtime_meta.mcp_url,
            numeric_loopback_mcp_url(daemon.port())
        );
        let report = daemon.stop().await;
        assert!(report.all_succeeded(), "shutdown errors: {report:?}");

        // Non-loopback bind must NOT fall back to port 0 even when fallback_ephemeral_port is true.
        let non_loopback_blocker = TcpListener::bind(("0.0.0.0", 0)).await.unwrap();
        let non_loopback_port = non_loopback_blocker.local_addr().unwrap().port();
        let non_loopback_dir = tempfile::tempdir().unwrap();
        let non_loopback_err = start_maltord(MaltordLaunchOptions {
            mode: Some(DaemonEnvMode::Test),
            host: Some("0.0.0.0".to_owned()),
            port: Some(non_loopback_port),
            data_dir: Some(non_loopback_dir.path().to_path_buf()),
            fallback_ephemeral_port: true,
            ..Default::default()
        })
        .await
        .expect_err("AddrInUse on non-loopback must fail closed even with fallback enabled");
        assert!(
            matches!(non_loopback_err, MaltordError::Io(ref e) if e.kind() == std::io::ErrorKind::AddrInUse),
            "expected AddrInUse on non-loopback, got {non_loopback_err:?}"
        );
        assert!(!non_loopback_dir.path().join("maltord.lock").exists());
        assert!(!non_loopback_dir.path().join("runtime.json").exists());
    }
}
