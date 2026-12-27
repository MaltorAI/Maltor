use std::fmt;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

use maltor_contract::ids::DaemonInstanceId;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::runtime::errors::RuntimeError;

pub const DEFAULT_HOST: &str = "127.0.0.1";
pub const DEFAULT_DEV_PORT: u16 = 14_310;
pub const DEFAULT_PROD_PORT: u16 = 4_310;
pub const DEFAULT_TEST_PORT: u16 = 0;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DaemonEnvMode {
    Development,
    Production,
    Test,
}

impl DaemonEnvMode {
    #[must_use]
    pub const fn default_host(self) -> &'static str {
        let _ = self;
        DEFAULT_HOST
    }

    #[must_use]
    pub const fn default_port(self) -> u16 {
        match self {
            Self::Development => DEFAULT_DEV_PORT,
            Self::Production => DEFAULT_PROD_PORT,
            Self::Test => DEFAULT_TEST_PORT,
        }
    }

    pub fn from_env_str(raw: &str) -> Result<Self, RuntimeError> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "development" => Ok(Self::Development),
            "production" => Ok(Self::Production),
            "test" => Ok(Self::Test),
            other => Err(RuntimeError::InvalidConfig {
                reason: format!(
                    "invalid daemon environment mode '{other}' (expected development, production, or test)"
                ),
            }),
        }
    }
}

#[derive(Clone, PartialEq, Eq)]
pub struct DaemonRuntimeConfig {
    pub mode: DaemonEnvMode,
    pub host: String,
    pub port: u16,
    pub data_dir: PathBuf,
    pub db_path: PathBuf,
    pub backups_dir: PathBuf,
    pub lock_path: PathBuf,
    pub runtime_json_path: PathBuf,
    pub secrets_dir: PathBuf,
    pub auth_token: Option<String>,
    pub extra_allowed_origins: Vec<String>,
}

impl fmt::Debug for DaemonRuntimeConfig {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let redacted_token = self.auth_token.as_ref().map(|_| "[REDACTED]");
        f.debug_struct("DaemonRuntimeConfig")
            .field("mode", &self.mode)
            .field("host", &self.host)
            .field("port", &self.port)
            .field("data_dir", &self.data_dir)
            .field("db_path", &self.db_path)
            .field("backups_dir", &self.backups_dir)
            .field("lock_path", &self.lock_path)
            .field("runtime_json_path", &self.runtime_json_path)
            .field("secrets_dir", &self.secrets_dir)
            .field("auth_token", &redacted_token)
            .field("extra_allowed_origins", &self.extra_allowed_origins)
            .finish()
    }
}

impl DaemonRuntimeConfig {
    #[must_use]
    pub fn from_data_dir(mode: DaemonEnvMode, data_dir: impl Into<PathBuf>) -> Self {
        let data_dir = data_dir.into();
        let db_path = data_dir.join("maltor.sqlite");
        let backups_dir = data_dir.join("backups");
        let lock_path = data_dir.join("maltord.lock");
        let runtime_json_path = data_dir.join("runtime.json");
        let secrets_dir = data_dir.join("secrets");

        Self {
            mode,
            host: mode.default_host().to_owned(),
            port: mode.default_port(),
            data_dir,
            db_path,
            backups_dir,
            lock_path,
            runtime_json_path,
            secrets_dir,
            auth_token: None,
            extra_allowed_origins: Vec::new(),
        }
    }

    #[must_use]
    pub fn with_bind(mut self, host: impl Into<String>, port: u16) -> Self {
        self.host = host.into();
        self.port = port;
        self
    }

    #[must_use]
    pub fn with_auth_token(mut self, token: impl Into<String>) -> Self {
        self.auth_token = Some(token.into());
        self
    }

    #[must_use]
    pub fn with_extra_allowed_origins(mut self, origins: Vec<String>) -> Self {
        self.extra_allowed_origins = origins;
        self
    }

    #[must_use]
    pub fn build_runtime_metadata(
        &self,
        bound_port: u16,
        daemon_instance_id: DaemonInstanceId,
        token: String,
        started_at: String,
    ) -> RuntimeMetadata {
        RuntimeMetadata::new(
            std::process::id(),
            self.host.clone(),
            bound_port,
            daemon_instance_id,
            token,
            started_at,
        )
    }
}

#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeMetadata {
    pub pid: u32,
    pub host: String,
    pub port: u16,
    pub base_url: String,
    pub ws_url: String,
    pub mcp_url: String,
    pub daemon_instance_id: DaemonInstanceId,
    pub token: String,
    pub started_at: String,
}

impl fmt::Debug for RuntimeMetadata {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("RuntimeMetadata")
            .field("pid", &self.pid)
            .field("host", &self.host)
            .field("port", &self.port)
            .field("base_url", &self.base_url)
            .field("ws_url", &self.ws_url)
            .field("mcp_url", &self.mcp_url)
            .field("daemon_instance_id", &self.daemon_instance_id)
            .field("token", &"[REDACTED]")
            .field("started_at", &self.started_at)
            .finish()
    }
}

impl RuntimeMetadata {
    #[must_use]
    pub fn new(
        pid: u32,
        host: String,
        port: u16,
        daemon_instance_id: DaemonInstanceId,
        token: String,
        started_at: String,
    ) -> Self {
        let formatted_host = format_url_host(&host);
        let base_url = format!("http://{formatted_host}:{port}");
        let ws_url = format!("ws://{formatted_host}:{port}/ws");

        // Advertise MCP strictly on numeric loopback IP when bound to 127.0.0.1/localhost
        // so subprocesses never suffer DNS/IPv6 localhost resolution mismatches.
        let lower_host = host.trim().to_ascii_lowercase();
        let mcp_host = if lower_host == "127.0.0.1" || lower_host == "localhost" {
            "127.0.0.1"
        } else {
            formatted_host.as_str()
        };
        let mcp_url = format!("http://{mcp_host}:{port}/mcp");

        Self {
            pid,
            host,
            port,
            base_url,
            ws_url,
            mcp_url,
            daemon_instance_id,
            token,
            started_at,
        }
    }
}

pub(crate) fn format_url_host(host: &str) -> String {
    let trimmed = host.trim();
    if trimmed.contains(':') && !trimmed.starts_with('[') {
        format!("[{trimmed}]")
    } else {
        trimmed.to_owned()
    }
}

pub(crate) fn ensure_dir_0700(dir: &Path) -> Result<(), RuntimeError> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
        if !dir.exists() {
            let mut builder = fs::DirBuilder::new();
            builder.recursive(true).mode(0o700);
            builder.create(dir).map_err(|err| {
                RuntimeError::io("create 0700 directory", Some(dir.to_path_buf()), err)
            })?;
        }
        fs::set_permissions(dir, fs::Permissions::from_mode(0o700)).map_err(|err| {
            RuntimeError::io("chmod 0700 directory", Some(dir.to_path_buf()), err)
        })?;
    }
    #[cfg(not(unix))]
    {
        if !dir.exists() {
            fs::create_dir_all(dir).map_err(|err| {
                RuntimeError::io("create directory", Some(dir.to_path_buf()), err)
            })?;
        }
    }
    Ok(())
}

pub async fn write_runtime_metadata_0600(
    path: impl AsRef<Path>,
    metadata: &RuntimeMetadata,
) -> Result<(), RuntimeError> {
    let target_path = path.as_ref().to_path_buf();
    let mut serialized = serde_json::to_string_pretty(metadata)?;
    serialized.push('\n');

    tokio::task::spawn_blocking(move || -> Result<(), RuntimeError> {
        let parent = target_path
            .parent()
            .filter(|p| !p.as_os_str().is_empty())
            .unwrap_or_else(|| Path::new("."));
        ensure_dir_0700(parent)?;

        let suffix = Uuid::new_v4().simple().to_string();
        let temp_name = format!(".runtime.{}.{}.tmp", std::process::id(), &suffix[..8]);
        let temp_path = parent.join(temp_name);

        let write_result = (|| -> Result<(), RuntimeError> {
            let mut opts = OpenOptions::new();
            opts.write(true).create_new(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                opts.mode(0o600);
            }

            let mut file = opts.open(&temp_path).map_err(|err| {
                RuntimeError::io(
                    "create temporary runtime metadata file",
                    Some(temp_path.clone()),
                    err,
                )
            })?;
            file.write_all(serialized.as_bytes()).map_err(|err| {
                RuntimeError::io(
                    "write temporary runtime metadata file",
                    Some(temp_path.clone()),
                    err,
                )
            })?;
            file.sync_all().map_err(|err| {
                RuntimeError::io(
                    "fsync temporary runtime metadata file",
                    Some(temp_path.clone()),
                    err,
                )
            })?;
            drop(file);

            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                fs::set_permissions(&temp_path, fs::Permissions::from_mode(0o600)).map_err(
                    |err| {
                        RuntimeError::io(
                            "chmod 0600 runtime metadata file",
                            Some(temp_path.clone()),
                            err,
                        )
                    },
                )?;
            }

            fs::rename(&temp_path, &target_path).map_err(|err| {
                RuntimeError::io(
                    "atomically replace runtime metadata file",
                    Some(target_path.clone()),
                    err,
                )
            })?;
            Ok(())
        })();

        if write_result.is_err() {
            let _ = fs::remove_file(&temp_path);
        }
        write_result
    })
    .await
    .map_err(|err| RuntimeError::TaskJoin(err.to_string()))?
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct MetadataOwnerCheck {
    daemon_instance_id: Option<String>,
}

pub async fn remove_runtime_metadata_if_owned(
    path: impl AsRef<Path>,
    daemon_instance_id: &DaemonInstanceId,
) -> Result<bool, RuntimeError> {
    let target_path = path.as_ref().to_path_buf();
    let expected_id = daemon_instance_id.as_str().to_owned();

    tokio::task::spawn_blocking(move || -> Result<bool, RuntimeError> {
        let raw = match fs::read_to_string(&target_path) {
            Ok(raw) => raw,
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(false),
            Err(err) => {
                return Err(RuntimeError::io(
                    "read runtime metadata for ownership check",
                    Some(target_path),
                    err,
                ));
            }
        };

        let Ok(parsed) = serde_json::from_str::<MetadataOwnerCheck>(&raw) else {
            return Ok(false);
        };
        if parsed.daemon_instance_id.as_deref() != Some(expected_id.as_str()) {
            return Ok(false);
        }

        match fs::remove_file(&target_path) {
            Ok(()) => Ok(true),
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(false),
            Err(err) => Err(RuntimeError::io(
                "remove owned runtime metadata",
                Some(target_path),
                err,
            )),
        }
    })
    .await
    .map_err(|err| RuntimeError::TaskJoin(err.to_string()))?
}

/// Strips Win32 extended-length verbatim prefixes (`\\?\C:\...` / `\\?\UNC\...`) produced by
/// `std::fs::canonicalize` on Windows so callers keep normal Win32 path semantics.
#[must_use]
pub fn normalize_canonical_path(path: PathBuf) -> PathBuf {
    #[cfg(windows)]
    {
        strip_windows_verbatim_prefix(path)
    }
    #[cfg(not(windows))]
    {
        path
    }
}

/// Converts `\\?\C:\...` to `C:\...` and `\\?\UNC\srv\share\...` to `\\srv\share\...`,
/// leaving non-verbatim and POSIX paths unchanged.
#[must_use]
pub fn strip_windows_verbatim_prefix(path: PathBuf) -> PathBuf {
    let Some(s) = path.to_str() else {
        return path;
    };
    if let Some(unc_rest) = s.strip_prefix(r"\\?\UNC\") {
        return PathBuf::from(format!(r"\\{unc_rest}"));
    }
    if let Some(drive_rest) = s.strip_prefix(r"\\?\")
        && drive_rest.as_bytes().get(1) == Some(&b':')
    {
        return PathBuf::from(drive_rest);
    }
    path
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn strips_windows_verbatim_drive_and_unc_prefixes() {
        assert_eq!(
            strip_windows_verbatim_prefix(PathBuf::from(r"\\?\C:\Users\runner\worktrees\wt1")),
            PathBuf::from(r"C:\Users\runner\worktrees\wt1")
        );
        assert_eq!(
            strip_windows_verbatim_prefix(PathBuf::from(r"\\?\UNC\srv\share\wt1")),
            PathBuf::from(r"\\srv\share\wt1")
        );
        assert_eq!(
            strip_windows_verbatim_prefix(PathBuf::from("/tmp/worktrees/wt1")),
            PathBuf::from("/tmp/worktrees/wt1")
        );
    }

    #[test]
    fn resolves_default_ports_paths_and_loopback_numeric_mcp_url() {
        let cases = [
            (DaemonEnvMode::Development, "127.0.0.1", 14_310),
            (DaemonEnvMode::Production, "127.0.0.1", 4_310),
            (DaemonEnvMode::Test, "127.0.0.1", 0),
        ];
        for (mode, expected_host, expected_port) in cases {
            let cfg = DaemonRuntimeConfig::from_data_dir(mode, "/tmp/maltor-data");
            assert_eq!(cfg.host, expected_host);
            assert_eq!(cfg.port, expected_port);
            assert_eq!(cfg.db_path, PathBuf::from("/tmp/maltor-data/maltor.sqlite"));
            assert_eq!(cfg.backups_dir, PathBuf::from("/tmp/maltor-data/backups"));
            assert_eq!(
                cfg.lock_path,
                PathBuf::from("/tmp/maltor-data/maltord.lock")
            );
            assert_eq!(
                cfg.runtime_json_path,
                PathBuf::from("/tmp/maltor-data/runtime.json")
            );
            assert_eq!(cfg.secrets_dir, PathBuf::from("/tmp/maltor-data/secrets"));
        }

        let id = DaemonInstanceId::new("inst-1").unwrap();
        let localhost_meta = RuntimeMetadata::new(
            42,
            "localhost".to_owned(),
            14_310,
            id.clone(),
            "secret-raw-token".to_owned(),
            "2026-12-26T00:00:00.000Z".to_owned(),
        );
        assert_eq!(localhost_meta.base_url, "http://localhost:14310");
        assert_eq!(localhost_meta.ws_url, "ws://localhost:14310/ws");
        assert_eq!(localhost_meta.mcp_url, "http://127.0.0.1:14310/mcp");

        let debug_str = format!("{localhost_meta:?}");
        assert!(!debug_str.contains("secret-raw-token"));
        assert!(debug_str.contains("[REDACTED]"));

        let cfg_with_secret = DaemonRuntimeConfig::from_data_dir(DaemonEnvMode::Test, "/tmp/x")
            .with_auth_token("top-secret-cfg-token");
        let cfg_debug = format!("{cfg_with_secret:?}");
        assert!(!cfg_debug.contains("top-secret-cfg-token"));
        assert!(cfg_debug.contains("[REDACTED]"));
    }

    #[tokio::test]
    async fn writes_0600_runtime_json_atomically_and_removes_only_when_owned() {
        let temp = tempfile::tempdir().unwrap();
        let data_dir = temp.path().join("nested-data");
        let cfg = DaemonRuntimeConfig::from_data_dir(DaemonEnvMode::Development, &data_dir);
        let owner_a = DaemonInstanceId::new("inst-owner-a").unwrap();
        let owner_b = DaemonInstanceId::new("inst-owner-b").unwrap();

        let meta = cfg.build_runtime_metadata(
            14_310,
            owner_a.clone(),
            "token-abc".to_owned(),
            "2026-12-26T00:00:00.000Z".to_owned(),
        );
        write_runtime_metadata_0600(&cfg.runtime_json_path, &meta)
            .await
            .expect("atomic 0600 write should succeed");

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let dir_mode = std::fs::metadata(&data_dir).unwrap().permissions().mode() & 0o777;
            let file_mode = std::fs::metadata(&cfg.runtime_json_path)
                .unwrap()
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(dir_mode, 0o700);
            assert_eq!(file_mode, 0o600);
        }

        let raw = std::fs::read_to_string(&cfg.runtime_json_path).unwrap();
        let decoded: RuntimeMetadata = serde_json::from_str(&raw).unwrap();
        assert_eq!(decoded, meta);

        // Foreign owner must NOT remove runtime.json
        assert!(
            !remove_runtime_metadata_if_owned(&cfg.runtime_json_path, &owner_b)
                .await
                .unwrap()
        );
        assert!(cfg.runtime_json_path.exists());

        // True owner removes runtime.json cleanly
        assert!(
            remove_runtime_metadata_if_owned(&cfg.runtime_json_path, &owner_a)
                .await
                .unwrap()
        );
        assert!(!cfg.runtime_json_path.exists());

        // Second removal is idempotent Ok(false)
        assert!(
            !remove_runtime_metadata_if_owned(&cfg.runtime_json_path, &owner_a)
                .await
                .unwrap()
        );
    }
}
