use std::ffi::OsString;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, SystemTime};

use maltor_contract::ids::DaemonInstanceId;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::runtime::config::ensure_dir_0700;
use crate::runtime::errors::RuntimeError;
use crate::time::now_utc_iso8601;

pub const DEFAULT_CORRUPT_GRACE: Duration = Duration::from_secs(2);
pub const DEFAULT_RECLAIM_LOCK_STALE_AFTER: Duration = Duration::from_secs(5);
pub const DEFAULT_MAX_LOCK_ATTEMPTS: usize = 6;

const MAX_RECLAIM_WAIT_ATTEMPTS: usize = 40;
const RECLAIM_WAIT_INTERVAL: Duration = Duration::from_millis(15);
const EMPTY_LOCK_RETRY_ATTEMPTS: usize = 8;
const EMPTY_LOCK_RETRY_INTERVAL: Duration = Duration::from_millis(10);

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DaemonLockPayload {
    pub pid: u32,
    pub started_at: String,
    pub daemon_instance_id: DaemonInstanceId,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DaemonLockOptions {
    pub corrupt_grace: Duration,
    pub reclaim_lock_stale_after: Duration,
    pub max_attempts: usize,
}

impl Default for DaemonLockOptions {
    fn default() -> Self {
        Self {
            corrupt_grace: DEFAULT_CORRUPT_GRACE,
            reclaim_lock_stale_after: DEFAULT_RECLAIM_LOCK_STALE_AFTER,
            max_attempts: DEFAULT_MAX_LOCK_ATTEMPTS,
        }
    }
}

#[derive(Debug)]
pub struct DaemonLock {
    lock_path: PathBuf,
    daemon_instance_id: DaemonInstanceId,
    payload: DaemonLockPayload,
    released: Arc<AtomicBool>,
}

impl DaemonLock {
    pub async fn acquire(
        lock_path: impl Into<PathBuf>,
        daemon_instance_id: DaemonInstanceId,
    ) -> Result<Self, RuntimeError> {
        Self::acquire_with_options(lock_path, daemon_instance_id, DaemonLockOptions::default())
            .await
    }

    pub async fn acquire_with_options(
        lock_path: impl Into<PathBuf>,
        daemon_instance_id: DaemonInstanceId,
        options: DaemonLockOptions,
    ) -> Result<Self, RuntimeError> {
        let lock_path = lock_path.into();
        let payload = DaemonLockPayload {
            pid: std::process::id(),
            started_at: now_utc_iso8601(),
            daemon_instance_id: daemon_instance_id.clone(),
        };

        let lock_path_clone = lock_path.clone();
        let payload_clone = payload.clone();
        tokio::task::spawn_blocking(move || {
            acquire_lock_blocking(&lock_path_clone, &payload_clone, options)
        })
        .await
        .map_err(|err| RuntimeError::TaskJoin(err.to_string()))??;

        Ok(Self {
            lock_path,
            daemon_instance_id,
            payload,
            released: Arc::new(AtomicBool::new(false)),
        })
    }

    #[must_use]
    pub fn lock_path(&self) -> &Path {
        &self.lock_path
    }

    #[must_use]
    pub fn daemon_instance_id(&self) -> &DaemonInstanceId {
        &self.daemon_instance_id
    }

    #[must_use]
    pub fn payload(&self) -> &DaemonLockPayload {
        &self.payload
    }

    pub async fn release(&self) -> Result<bool, RuntimeError> {
        if self.released.swap(true, Ordering::AcqRel) {
            return Ok(false);
        }
        let lock_path = self.lock_path.clone();
        let expected_id = self.daemon_instance_id.as_str().to_owned();
        tokio::task::spawn_blocking(move || release_lock_file_if_owned(&lock_path, &expected_id))
            .await
            .map_err(|err| RuntimeError::TaskJoin(err.to_string()))?
    }
}

impl Drop for DaemonLock {
    fn drop(&mut self) {
        if !self.released.swap(true, Ordering::AcqRel) {
            let _ = release_lock_file_if_owned(&self.lock_path, self.daemon_instance_id.as_str());
        }
    }
}

struct TempFileGuard {
    path: PathBuf,
}

impl Drop for TempFileGuard {
    fn drop(&mut self) {
        let _ = remove_file_ignoring_not_found(&self.path);
    }
}

fn acquire_lock_blocking(
    lock_path: &Path,
    payload: &DaemonLockPayload,
    options: DaemonLockOptions,
) -> Result<(), RuntimeError> {
    let parent = lock_path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    ensure_dir_0700(parent).map_err(|err| {
        RuntimeError::io("ensure 0700 directory", Some(parent.to_path_buf()), err)
    })?;

    let mut serialized = serde_json::to_string_pretty(payload)?;
    serialized.push('\n');

    let max_attempts = options.max_attempts.max(1);

    let suffix = Uuid::new_v4().simple().to_string();
    let temp_path = parent.join(format!(
        ".maltord.lock.{}.{}.tmp",
        std::process::id(),
        &suffix[..8]
    ));
    write_fsynced_exclusive_file(&temp_path, serialized.as_bytes())?;
    let _temp_guard = TempFileGuard { path: temp_path };

    for _attempt in 0..max_attempts {
        // Hard-link publishes the fully written, fsynced payload atomically on POSIX and Windows
        // NTFS; fall back to direct `create_new` only on filesystems lacking hard-link support.
        let publish_result = match fs::hard_link(&_temp_guard.path, lock_path) {
            Err(err) if err.kind() == std::io::ErrorKind::Unsupported => {
                write_fsynced_exclusive_file_raw(lock_path, serialized.as_bytes())
            }
            other => other,
        };

        match publish_result {
            Ok(()) => return Ok(()),
            Err(err) if is_lock_exists_or_contention(&err) => {
                try_reclaim_stale_lock(lock_path, options)?;
            }
            Err(err) => {
                return Err(RuntimeError::io(
                    "publish daemon lock file",
                    Some(lock_path.to_path_buf()),
                    err,
                ));
            }
        }
    }

    Err(RuntimeError::LockContention {
        lock_path: lock_path.to_path_buf(),
        attempts: max_attempts,
    })
}

fn try_reclaim_stale_lock(
    lock_path: &Path,
    options: DaemonLockOptions,
) -> Result<(), RuntimeError> {
    let mut reclaim_os = OsString::from(lock_path.as_os_str());
    reclaim_os.push(".reclaim");
    let reclaim_path = PathBuf::from(reclaim_os);

    for _ in 0..MAX_RECLAIM_WAIT_ATTEMPTS {
        let mut opts = OpenOptions::new();
        opts.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }

        match opts.open(&reclaim_path) {
            Ok(mut file) => {
                let _ = writeln!(file, "{}", std::process::id());
                drop(file);
                let _reclaim_guard = TempFileGuard { path: reclaim_path };
                inspect_and_reclaim_lock(lock_path, options)?;
                return Ok(());
            }
            Err(err) if is_lock_exists_or_contention(&err) => {
                let metadata = match fs::metadata(&reclaim_path) {
                    Ok(meta) => meta,
                    Err(stat_err) if stat_err.kind() == std::io::ErrorKind::NotFound => {
                        std::thread::sleep(RECLAIM_WAIT_INTERVAL);
                        continue;
                    }
                    Err(stat_err) if is_windows_contention(&stat_err) => {
                        std::thread::sleep(RECLAIM_WAIT_INTERVAL);
                        continue;
                    }
                    Err(stat_err) => {
                        return Err(RuntimeError::io(
                            "stat reclaim guard file",
                            Some(reclaim_path),
                            stat_err,
                        ));
                    }
                };

                if modified_age(&metadata) >= options.reclaim_lock_stale_after {
                    let _ = remove_file_ignoring_not_found(&reclaim_path);
                    continue;
                }
                std::thread::sleep(RECLAIM_WAIT_INTERVAL);
            }
            Err(err) => {
                return Err(RuntimeError::io(
                    "create reclaim guard file",
                    Some(reclaim_path),
                    err,
                ));
            }
        }
    }

    Ok(())
}

fn inspect_and_reclaim_lock(
    lock_path: &Path,
    options: DaemonLockOptions,
) -> Result<(), RuntimeError> {
    let mut metadata_opt = None;

    for empty_attempt in 0..=EMPTY_LOCK_RETRY_ATTEMPTS {
        let metadata = match fs::metadata(lock_path) {
            Ok(meta) => meta,
            Err(err)
                if err.kind() == std::io::ErrorKind::NotFound || is_windows_contention(&err) =>
            {
                return Ok(());
            }
            Err(err) => {
                return Err(RuntimeError::io(
                    "stat daemon lock file",
                    Some(lock_path.to_path_buf()),
                    err,
                ));
            }
        };

        let raw = match fs::read_to_string(lock_path) {
            Ok(raw) => raw,
            Err(err)
                if err.kind() == std::io::ErrorKind::NotFound || is_windows_contention(&err) =>
            {
                return Ok(());
            }
            Err(err) => {
                return Err(RuntimeError::io(
                    "read daemon lock file",
                    Some(lock_path.to_path_buf()),
                    err,
                ));
            }
        };

        if let Some((holder_pid, holder_instance_id)) = parse_lock_holder(&raw) {
            if maltor_process::is_process_alive(holder_pid) {
                return Err(RuntimeError::AlreadyRunning {
                    pid: holder_pid,
                    daemon_instance_id: holder_instance_id,
                });
            }
            remove_file_ignoring_not_found(lock_path)?;
            return Ok(());
        }

        // On filesystems without hard links, a fresh `create_new` lockfile is briefly 0 bytes
        // between file creation and `write_all`; retry briefly so contenders observe the holder.
        if raw.trim().is_empty()
            && modified_age(&metadata) < options.corrupt_grace
            && empty_attempt < EMPTY_LOCK_RETRY_ATTEMPTS
        {
            std::thread::sleep(EMPTY_LOCK_RETRY_INTERVAL);
            continue;
        }

        metadata_opt = Some(metadata);
        break;
    }

    let Some(metadata) = metadata_opt else {
        return Ok(());
    };

    // Corrupt or unparseable lockfile: refuse to clobber within grace window so transient FS
    // anomalies or concurrent writers cannot be torn out from under a live startup.
    if modified_age(&metadata) < options.corrupt_grace {
        return Err(RuntimeError::CorruptLockWithinGrace {
            lock_path: lock_path.to_path_buf(),
        });
    }

    remove_file_ignoring_not_found(lock_path)?;
    Ok(())
}

fn parse_lock_holder(raw: &str) -> Option<(u32, Option<DaemonInstanceId>)> {
    if let Ok(full) = serde_json::from_str::<DaemonLockPayload>(raw) {
        return Some((full.pid, Some(full.daemon_instance_id)));
    }
    let value = serde_json::from_str::<serde_json::Value>(raw).ok()?;
    let pid_u64 = value.get("pid")?.as_u64()?;
    let pid = u32::try_from(pid_u64).ok()?;
    let instance_id = value
        .get("daemonInstanceId")
        .and_then(|v| v.as_str())
        .and_then(|s| DaemonInstanceId::new(s).ok());
    Some((pid, instance_id))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LockOwnerCheck {
    daemon_instance_id: Option<String>,
}

fn release_lock_file_if_owned(lock_path: &Path, expected_id: &str) -> Result<bool, RuntimeError> {
    let raw = match fs::read_to_string(lock_path) {
        Ok(raw) => raw,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        Err(err) => {
            return Err(RuntimeError::io(
                "read daemon lock file for owner-checked release",
                Some(lock_path.to_path_buf()),
                err,
            ));
        }
    };

    let Ok(parsed) = serde_json::from_str::<LockOwnerCheck>(&raw) else {
        return Ok(false);
    };
    if parsed.daemon_instance_id.as_deref() != Some(expected_id) {
        return Ok(false);
    }

    match fs::remove_file(lock_path) {
        Ok(()) => Ok(true),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(err) => Err(RuntimeError::io(
            "remove owned daemon lock file",
            Some(lock_path.to_path_buf()),
            err,
        )),
    }
}

fn write_fsynced_exclusive_file(path: &Path, content: &[u8]) -> Result<(), RuntimeError> {
    let mut opts = OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let mut file = opts.open(path).map_err(|err| {
        RuntimeError::io(
            "create temporary daemon lock file",
            Some(path.to_path_buf()),
            err,
        )
    })?;
    file.write_all(content).map_err(|err| {
        RuntimeError::io(
            "write temporary daemon lock file",
            Some(path.to_path_buf()),
            err,
        )
    })?;
    file.sync_all().map_err(|err| {
        RuntimeError::io(
            "fsync temporary daemon lock file",
            Some(path.to_path_buf()),
            err,
        )
    })?;
    drop(file);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(0o600)).map_err(|err| {
            RuntimeError::io(
                "chmod 0600 temporary daemon lock file",
                Some(path.to_path_buf()),
                err,
            )
        })?;
    }
    Ok(())
}

fn write_fsynced_exclusive_file_raw(path: &Path, content: &[u8]) -> Result<(), std::io::Error> {
    let mut opts = OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let mut file = opts.open(path)?;
    file.write_all(content)?;
    file.sync_all()?;
    Ok(())
}

fn modified_age(metadata: &fs::Metadata) -> Duration {
    metadata
        .modified()
        .ok()
        .and_then(|mtime| SystemTime::now().duration_since(mtime).ok())
        .unwrap_or(Duration::ZERO)
}

fn remove_file_ignoring_not_found(path: &Path) -> Result<(), RuntimeError> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(RuntimeError::io(
            "unlink stale lock file",
            Some(path.to_path_buf()),
            err,
        )),
    }
}

fn is_lock_exists_or_contention(err: &std::io::Error) -> bool {
    err.kind() == std::io::ErrorKind::AlreadyExists || is_windows_contention(err)
}

fn is_windows_contention(err: &std::io::Error) -> bool {
    cfg!(windows) && err.kind() == std::io::ErrorKind::PermissionDenied
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use std::sync::Arc;

    use tokio::sync::Barrier;

    use super::*;

    #[tokio::test]
    async fn prevents_double_acquire_on_live_pid_reclaims_dead_and_old_corrupt_and_checks_owner_on_release()
     {
        let temp = tempfile::tempdir().unwrap();
        let lock_path = temp.path().join("maltord.lock");
        let id1 = DaemonInstanceId::new("inst-1").unwrap();
        let id2 = DaemonInstanceId::new("inst-2").unwrap();

        let lock1 = DaemonLock::acquire(&lock_path, id1.clone())
            .await
            .expect("first lock acquire succeeds");
        assert_eq!(lock1.payload().pid, std::process::id());
        assert_eq!(lock1.daemon_instance_id(), &id1);

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(&lock_path).unwrap().permissions().mode() & 0o777;
            assert_eq!(mode, 0o600);
        }

        let collision = DaemonLock::acquire(&lock_path, id2.clone())
            .await
            .expect_err("second acquire must fail closed while live holder exists");
        assert!(matches!(
            collision,
            RuntimeError::AlreadyRunning {
                pid,
                daemon_instance_id: Some(ref holder_id)
            } if pid == std::process::id() && holder_id == &id1
        ));

        // Simulate another owner replacing lock file before lock1 releases: lock1 must NOT blind-unlink
        let foreign_payload = serde_json::json!({
            "pid": std::process::id(),
            "startedAt": "2026-12-26T00:00:00.000Z",
            "daemonInstanceId": id2.as_str(),
        });
        std::fs::write(&lock_path, foreign_payload.to_string()).unwrap();
        assert!(!lock1.release().await.unwrap());
        assert!(lock_path.exists());
        drop(lock1);
        assert!(lock_path.exists());

        // Write a dead-PID stale lock and verify reclaim succeeds
        let dead_payload = serde_json::json!({
            "pid": 999_999_999u32,
            "startedAt": "2020-01-01T00:00:00.000Z",
            "daemonInstanceId": id1.as_str(),
        });
        std::fs::write(&lock_path, dead_payload.to_string()).unwrap();
        let lock2 = DaemonLock::acquire(&lock_path, id2.clone())
            .await
            .expect("dead-PID stale lock must be reclaimed");
        assert_eq!(lock2.daemon_instance_id(), &id2);
        assert!(lock2.release().await.unwrap());
        assert!(!lock_path.exists());

        // Fresh corrupt lock within grace window must fail closed; after grace it is reclaimed
        std::fs::write(&lock_path, "{corrupt-json").unwrap();
        let fresh_corrupt_err = DaemonLock::acquire_with_options(
            &lock_path,
            id1.clone(),
            DaemonLockOptions {
                corrupt_grace: Duration::from_secs(60),
                ..Default::default()
            },
        )
        .await
        .expect_err("fresh corrupt lock within grace must fail closed");
        assert!(matches!(
            fresh_corrupt_err,
            RuntimeError::CorruptLockWithinGrace { .. }
        ));

        tokio::time::sleep(Duration::from_millis(30)).await;
        let lock3 = DaemonLock::acquire_with_options(
            &lock_path,
            id1.clone(),
            DaemonLockOptions {
                corrupt_grace: Duration::from_millis(10),
                ..Default::default()
            },
        )
        .await
        .expect("corrupt lock older than grace must be reclaimed");
        drop(lock3);
        assert!(
            !lock_path.exists(),
            "Drop fallback must clean up owned lock"
        );
    }

    #[tokio::test]
    async fn concurrent_stale_lock_reclaim_yields_exactly_one_winner_across_eight_tasks() {
        let temp = tempfile::tempdir().unwrap();
        let lock_path = temp.path().join("maltord.lock");
        let stale_payload = serde_json::json!({
            "pid": 999_999_999u32,
            "startedAt": "2020-01-01T00:00:00.000Z",
            "daemonInstanceId": "stale-owner",
        });
        std::fs::write(&lock_path, stale_payload.to_string()).unwrap();

        let barrier = Arc::new(Barrier::new(8));
        let mut handles = Vec::new();
        for idx in 0..8 {
            let lock_path = lock_path.clone();
            let barrier = Arc::clone(&barrier);
            handles.push(tokio::spawn(async move {
                let id = DaemonInstanceId::new(format!("racer-{idx}")).unwrap();
                barrier.wait().await;
                DaemonLock::acquire(&lock_path, id).await
            }));
        }

        // Hold winning lock(s) until all tasks finish so losers observe the live holder.
        let mut winners = Vec::new();
        let mut losers = Vec::new();
        for handle in handles {
            match handle.await.unwrap() {
                Ok(lock) => winners.push(lock),
                Err(err) => losers.push(err),
            }
        }

        assert_eq!(
            winners.len(),
            1,
            "expected exactly 1 winner, got {}",
            winners.len()
        );
        assert_eq!(losers.len(), 7);
        for err in &losers {
            assert!(
                matches!(err, RuntimeError::AlreadyRunning { .. }),
                "expected AlreadyRunning for loser, got {err:?}"
            );
        }

        let winner_id = winners[0].daemon_instance_id().clone();
        let on_disk: DaemonLockPayload =
            serde_json::from_str(&std::fs::read_to_string(&lock_path).unwrap()).unwrap();
        assert_eq!(on_disk.daemon_instance_id, winner_id);

        assert!(winners[0].release().await.unwrap());
        assert!(!lock_path.exists());
    }

    #[tokio::test]
    async fn fresh_empty_lockfile_being_populated_resolves_to_already_running() {
        let temp = tempfile::tempdir().unwrap();
        let lock_path = temp.path().join("maltord.lock");
        let holder_id = DaemonInstanceId::new("holder-live").unwrap();
        let contender_id = DaemonInstanceId::new("contender-2").unwrap();

        // Simulate the brief 0-byte window of a `create_new` fallback before `write_all` finishes.
        std::fs::write(&lock_path, "").unwrap();
        let writer_path = lock_path.clone();
        let writer_id = holder_id.clone();
        let writer = tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(25)).await;
            let payload = serde_json::json!({
                "pid": std::process::id(),
                "startedAt": "2026-12-26T00:00:00.000Z",
                "daemonInstanceId": writer_id.as_str(),
            });
            std::fs::write(&writer_path, payload.to_string()).unwrap();
        });

        let err = DaemonLock::acquire_with_options(
            &lock_path,
            contender_id,
            DaemonLockOptions {
                corrupt_grace: Duration::from_secs(60),
                ..Default::default()
            },
        )
        .await
        .expect_err("contender must fail closed against live holder");
        writer.await.unwrap();

        assert!(
            matches!(
                err,
                RuntimeError::AlreadyRunning {
                    pid,
                    daemon_instance_id: Some(ref id),
                } if pid == std::process::id() && id == &holder_id
            ),
            "expected AlreadyRunning after empty-file retry, got {err:?}"
        );
    }
}
