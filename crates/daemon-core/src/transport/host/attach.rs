//! External loopback `maltord` probing and attach-or-embed local host coordination.

use std::fmt;
use std::path::{Path, PathBuf};
use std::time::Duration;

use maltor_contract::desktop::LocalDaemonCredentials;
use maltor_contract::rpc::system::SystemInfoOutput;

use crate::runtime::{RuntimeError, RuntimeMetadata};
use crate::transport::loopback_http1::{
    LoopbackHttp1Request, normalize_loopback_target, send_loopback_http1,
};

use super::config::resolve_default_data_dir;
use super::{MaltordError, MaltordLaunchOptions, RunningMaltord, start_maltord};

const MAX_PROBE_RUNTIME_JSON_BYTES: usize = 64 * 1024;
const MAX_PROBE_RESPONSE_BYTES: usize = 64 * 1024;
const MAX_PROBE_TOKEN_BYTES: usize = 4_096;

/// Default timeout for probing an existing loopback `maltord` instance before booting in-process.
pub const DEFAULT_EXTERNAL_PROBE_TIMEOUT: Duration = Duration::from_millis(1_500);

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

    let info = probe_system_info_http1(
        connect_host,
        metadata.port,
        &host_header,
        &metadata.token,
        probe_timeout,
    )
    .await?;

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

async fn probe_system_info_http1(
    connect_host: &str,
    port: u16,
    host_header: &str,
    token: &str,
    timeout: Duration,
) -> Option<SystemInfoOutput> {
    let auth_header = format!("Bearer {token}");
    let headers = [
        ("Authorization", auth_header.as_str()),
        ("Accept", "application/json"),
    ];
    let req = LoopbackHttp1Request {
        connect_host,
        port,
        method: "GET",
        target: "/api/v1/system/info",
        host_header,
        headers: &headers,
        body: &[],
        max_header_bytes: MAX_PROBE_RESPONSE_BYTES,
        max_body_bytes: MAX_PROBE_RESPONSE_BYTES,
        timeout,
    };
    let resp = send_loopback_http1(&req).await.ok()?;
    if resp.status != 200 {
        return None;
    }
    serde_json::from_slice::<SystemInfoOutput>(&resp.body).ok()
}
