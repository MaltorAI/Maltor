use std::path::PathBuf;
use std::sync::Arc;

use maltor_contract::desktop::LocalDaemonCredentials;
use maltor_daemon_core::runtime::DaemonEnvMode;
use maltor_daemon_core::transport::host::{
    DEFAULT_EXTERNAL_PROBE_TIMEOUT, LocalDaemonAttachOptions, MaltordError, MaltordLaunchOptions,
    ManagedDaemonOwnership, ManagedLocalDaemon, attach_or_start_local_daemon,
};
use tokio::sync::Mutex;

/// Thin lifecycle owner wrapping `maltor-daemon-core`'s attach-or-embed loopback host.
#[derive(Debug, Clone)]
pub struct DesktopDaemonManager {
    managed: Arc<ManagedLocalDaemon>,
    shutdown_lock: Arc<Mutex<bool>>,
}

impl DesktopDaemonManager {
    /// Resolves default desktop attach/embed options based on release vs debug build mode.
    #[must_use]
    pub fn resolve_default_attach_options(is_packaged: bool) -> LocalDaemonAttachOptions {
        let mode = if is_packaged {
            DaemonEnvMode::Production
        } else {
            DaemonEnvMode::Development
        };
        let data_dir = resolve_desktop_daemon_data_dir(is_packaged);
        let runtime_file_override = std::env::var("MALTOR_DEV_RUNTIME_FILE")
            .ok()
            .map(|val| val.trim().to_owned())
            .filter(|val| !val.is_empty())
            .map(PathBuf::from);

        // Leave dev bind unset so `resolve_runtime_config` honors MALTOR_HOST/MALTOR_PORT
        // (falling back to 127.0.0.1:14310); keep packaged release builds pinned.
        let (host, port) = if is_packaged {
            (
                Some(mode.default_host().to_owned()),
                Some(mode.default_port()),
            )
        } else {
            (None, None)
        };

        LocalDaemonAttachOptions {
            runtime_file_override,
            launch: MaltordLaunchOptions {
                mode: Some(mode),
                host,
                port,
                data_dir: Some(data_dir),
                ..Default::default()
            },
            probe_timeout: DEFAULT_EXTERNAL_PROBE_TIMEOUT,
            allow_ephemeral_port_fallback: true,
        }
    }

    /// Attaches to an active external `maltord` or boots an in-process loopback daemon using defaults.
    pub async fn start_default() -> Result<Self, MaltordError> {
        let options = Self::resolve_default_attach_options(!cfg!(debug_assertions));
        Self::start_with_options(options).await
    }

    /// Attaches to or boots a local daemon with explicit options (used by integration tests).
    pub async fn start_with_options(
        options: LocalDaemonAttachOptions,
    ) -> Result<Self, MaltordError> {
        let managed = attach_or_start_local_daemon(options).await?;
        Ok(Self {
            managed: Arc::new(managed),
            shutdown_lock: Arc::new(Mutex::new(false)),
        })
    }

    #[must_use]
    pub fn credentials(&self) -> LocalDaemonCredentials {
        self.managed.credentials().clone()
    }

    #[must_use]
    pub fn ownership(&self) -> ManagedDaemonOwnership {
        self.managed.ownership()
    }

    /// Idempotent graceful shutdown: leaves external `maltord` untouched in `AttachedExternal`
    /// mode, and stops HTTP/WS, SQLite, PTYs, child agents, and lock files in `EmbeddedInProcess`.
    pub async fn shutdown(&self) -> Result<(), MaltordError> {
        let mut completed = self.shutdown_lock.lock().await;
        if *completed {
            return Ok(());
        }
        let result = self.managed.stop().await;
        *completed = true;
        result
    }
}

fn resolve_desktop_daemon_data_dir(is_packaged: bool) -> PathBuf {
    if let Ok(raw) = std::env::var("MALTOR_DATA_DIR") {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }

    let folder_name = if is_packaged {
        ".maltor"
    } else {
        ".maltor-dev"
    };

    #[cfg(windows)]
    {
        if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
            let trimmed = local_app_data.trim();
            if !trimmed.is_empty() {
                let win_dir = if is_packaged { "maltor" } else { "maltor-dev" };
                return PathBuf::from(trimmed).join(win_dir);
            }
        }
    }

    #[cfg(not(windows))]
    {
        if let Ok(home) = std::env::var("HOME") {
            let trimmed = home.trim();
            if !trimmed.is_empty() {
                return PathBuf::from(trimmed).join(folder_name);
            }
        }
    }

    PathBuf::from(folder_name)
}
