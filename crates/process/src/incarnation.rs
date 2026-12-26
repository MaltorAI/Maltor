use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::error::ProcessError;
use crate::sys;

/// Maximum clock/resolution tolerance (`2_000 ms`) allowed when comparing persisted
/// `ProcessIncarnation::started_at_unix_ms` against the OS process start timestamp.
pub const START_TIME_TOLERANCE_MS: u64 = 2_000;

/// Serializable process-incarnation record persisted across daemon restarts so orphan
/// sweeping never signals a reused PID belonging to an unrelated process.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ProcessIncarnation {
    pub pid: u32,
    pub pgid: Option<u32>,
    pub executable: PathBuf,
    pub started_at_unix_ms: u64,
    pub spawn_token: String,
}

/// Live OS process identity observed from the host kernel (`proc_pidpath`/`proc_bsdinfo`,
/// `/proc/<pid>/{exe,stat}`, or `QueryFullProcessImageNameW`/`GetProcessTimes`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProcessIdentity {
    pub pid: u32,
    pub executable: PathBuf,
    pub started_at_unix_ms: u64,
}

/// Outcome of an anti-reuse orphan sweep against a persisted [`ProcessIncarnation`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OrphanSweepOutcome {
    AlreadyDead,
    IdentityMismatch {
        observed_executable: PathBuf,
        observed_started_at_unix_ms: u64,
    },
    Reaped,
}

/// Returns true if the process with `pid` currently exists (POSIX: only `ESRCH` means dead).
#[must_use]
pub fn is_process_alive(pid: u32) -> bool {
    sys::is_process_alive(pid)
}

/// Returns true if the process group `pgid` has at least one member alive (POSIX: only `ESRCH` means dead).
#[must_use]
pub fn is_process_group_alive(pgid: u32) -> bool {
    sys::is_process_group_alive(pgid)
}

/// Probes the OS for a live process's canonical executable path and start timestamp.
/// Returns `Ok(None)` when the PID does not exist (`ESRCH`).
pub fn probe_process_identity(pid: u32) -> Result<Option<ProcessIdentity>, ProcessError> {
    sys::probe_process_identity(pid)
}

fn canonical_or_raw(path: &Path) -> PathBuf {
    std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
}

/// Returns true iff the observed OS identity matches `expected` within [`START_TIME_TOLERANCE_MS`].
#[must_use]
pub fn incarnation_matches(expected: &ProcessIncarnation, observed: &ProcessIdentity) -> bool {
    if expected.pid != observed.pid {
        return false;
    }
    if expected
        .started_at_unix_ms
        .abs_diff(observed.started_at_unix_ms)
        > START_TIME_TOLERANCE_MS
    {
        return false;
    }
    canonical_or_raw(&expected.executable) == canonical_or_raw(&observed.executable)
}

enum OrphanSweepDecision {
    AlreadyDead,
    IdentityMismatch {
        observed_executable: PathBuf,
        observed_started_at_unix_ms: u64,
    },
    KillProcessGroup {
        #[cfg(unix)]
        pgid: u32,
        #[cfg(unix)]
        leader_pid: Option<u32>,
    },
    KillSingleProcess {
        pid: u32,
    },
}

fn evaluate_orphan_sweep(
    incarnation: &ProcessIncarnation,
) -> Result<OrphanSweepDecision, ProcessError> {
    let _ = sys::validate_pid(incarnation.pid)?;
    if let Some(pgid) = incarnation.pgid {
        let _ = sys::validate_pid(pgid)?;
    }

    if let Some(observed) = probe_process_identity(incarnation.pid)? {
        if !incarnation_matches(incarnation, &observed) {
            return Ok(OrphanSweepDecision::IdentityMismatch {
                observed_executable: observed.executable,
                observed_started_at_unix_ms: observed.started_at_unix_ms,
            });
        }

        #[cfg(unix)]
        if let Some(pgid) = incarnation.pgid {
            return match sys::process_group_id(incarnation.pid)? {
                Some(actual_pgid) if actual_pgid == pgid => {
                    Ok(OrphanSweepDecision::KillProcessGroup {
                        pgid,
                        leader_pid: Some(incarnation.pid),
                    })
                }
                Some(_) => Ok(OrphanSweepDecision::KillSingleProcess {
                    pid: incarnation.pid,
                }),
                None => Ok(OrphanSweepDecision::AlreadyDead),
            };
        }

        return Ok(OrphanSweepDecision::KillSingleProcess {
            pid: incarnation.pid,
        });
    }

    // Leader PID is already dead (`ESRCH`). On POSIX, if this incarnation led its own detached
    // process group (`pgid == Some(pid)`) and orphaned grandchildren are still alive in `-pgid`,
    // verify host boot time and live group member start times before signaling `-pgid`.
    //
    // Residual limit: a post-leader-exit recycled PID forming a brand-new group `-pgid` keeps
    // `leader_pid == pgid` alive and is caught by the branch above; only if that second leader
    // ALSO exits within the same boot leaving a second-generation orphan could its members pass
    // the boot-time and start-time lower-bound checks.
    #[cfg(unix)]
    if let Some(pgid) = incarnation.pgid
        && pgid == incarnation.pid
        && sys::is_process_group_alive(pgid)
    {
        let boot_time_ms = sys::host_boot_time_unix_ms()?;
        if boot_time_ms
            > incarnation
                .started_at_unix_ms
                .saturating_add(START_TIME_TOLERANCE_MS)
        {
            return Ok(OrphanSweepDecision::AlreadyDead);
        }

        let members = sys::list_process_group_members(pgid)?;
        if members.is_empty() {
            return Ok(OrphanSweepDecision::AlreadyDead);
        }

        let mut saw_live_member = false;
        for member_pid in members {
            match probe_process_identity(member_pid) {
                Ok(Some(member)) => {
                    saw_live_member = true;
                    if member
                        .started_at_unix_ms
                        .saturating_add(START_TIME_TOLERANCE_MS)
                        < incarnation.started_at_unix_ms
                    {
                        return Ok(OrphanSweepDecision::IdentityMismatch {
                            observed_executable: member.executable,
                            observed_started_at_unix_ms: member.started_at_unix_ms,
                        });
                    }
                }
                Ok(None) => {}
                Err(err) => {
                    // Fail closed: never signal `-pgid` when a group member cannot be probed
                    // (e.g., EPERM on another user's process or EACCES on PR_SET_DUMPABLE=0).
                    return Err(err);
                }
            }
        }

        if !saw_live_member {
            return Ok(OrphanSweepDecision::AlreadyDead);
        }

        return Ok(OrphanSweepDecision::KillProcessGroup {
            pgid,
            leader_pid: None,
        });
    }

    Ok(OrphanSweepDecision::AlreadyDead)
}

/// Verifies OS process identity before signaling an orphan process or detached process group.
///
/// Runs all synchronous OS/filesystem probes inside `tokio::task::spawn_blocking` and never
/// delivers any signal when a live PID's executable path or start timestamp disagrees with
/// `incarnation` beyond [`START_TIME_TOLERANCE_MS`], when the host rebooted after
/// `incarnation.started_at_unix_ms`, or when a dead leader's live PGID contains any member
/// older than `incarnation`.
pub async fn sweep_orphan(
    incarnation: &ProcessIncarnation,
    grace: Duration,
) -> Result<OrphanSweepOutcome, ProcessError> {
    let owned = incarnation.clone();
    let pid = owned.pid;
    let decision = tokio::task::spawn_blocking(move || evaluate_orphan_sweep(&owned))
        .await
        .map_err(|err| ProcessError::WaitFailed {
            pid,
            message: err.to_string(),
        })??;

    match decision {
        OrphanSweepDecision::AlreadyDead => Ok(OrphanSweepOutcome::AlreadyDead),
        OrphanSweepDecision::IdentityMismatch {
            observed_executable,
            observed_started_at_unix_ms,
        } => Ok(OrphanSweepOutcome::IdentityMismatch {
            observed_executable,
            observed_started_at_unix_ms,
        }),
        #[cfg(unix)]
        OrphanSweepDecision::KillProcessGroup { pgid, leader_pid } => {
            sys::kill_process_group(pgid, leader_pid, grace, None).await?;
            Ok(OrphanSweepOutcome::Reaped)
        }
        #[cfg(not(unix))]
        OrphanSweepDecision::KillProcessGroup { .. } => Ok(OrphanSweepOutcome::AlreadyDead),
        OrphanSweepDecision::KillSingleProcess { pid } => {
            sys::kill_single_process(pid, grace).await?;
            Ok(OrphanSweepOutcome::Reaped)
        }
    }
}

#[cfg(test)]
#[allow(clippy::expect_used, clippy::unwrap_used)]
mod tests {
    use std::path::PathBuf;
    use std::time::{Duration, SystemTime, UNIX_EPOCH};

    use crate::error::ProcessError;

    use super::{
        OrphanSweepOutcome, ProcessIncarnation, incarnation_matches, is_process_alive,
        probe_process_identity, sweep_orphan,
    };

    #[test]
    fn incarnation_roundtrips_via_serde_json() {
        let original = ProcessIncarnation {
            pid: 4242,
            pgid: Some(4242),
            executable: PathBuf::from("/usr/bin/env"),
            started_at_unix_ms: 1_760_000_000_123,
            spawn_token: "token-abc".to_string(),
        };

        let json = serde_json::to_string(&original).expect("serialize incarnation");
        let decoded: ProcessIncarnation =
            serde_json::from_str(&json).expect("deserialize incarnation");
        assert_eq!(decoded, original);
    }

    #[test]
    fn probe_current_process_identity_returns_executable_and_start_time() {
        let pid = std::process::id();
        assert!(is_process_alive(pid));
        #[cfg(unix)]
        {
            // PID 1 (init/launchd) returns EPERM for unprivileged kill(1, 0), proving ONLY ESRCH means dead.
            assert!(is_process_alive(1));
        }
        assert!(!is_process_alive(0));

        let observed = probe_process_identity(pid)
            .expect("probing current process must succeed")
            .expect("current process must be alive");
        assert_eq!(observed.pid, pid);

        let current_exe = std::env::current_exe().expect("current_exe");
        let expected_canonical =
            std::fs::canonicalize(&current_exe).unwrap_or_else(|_| current_exe.clone());
        let observed_canonical = std::fs::canonicalize(&observed.executable)
            .unwrap_or_else(|_| observed.executable.clone());
        assert_eq!(observed_canonical, expected_canonical);

        let now_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system time after epoch")
            .as_millis() as u64;
        assert!(
            observed.started_at_unix_ms > 1_000_000_000_000
                && observed.started_at_unix_ms <= now_ms.saturating_add(5_000),
            "unexpected start timestamp: {}",
            observed.started_at_unix_ms
        );

        let matching = ProcessIncarnation {
            pid,
            pgid: Some(pid),
            executable: current_exe,
            started_at_unix_ms: observed.started_at_unix_ms,
            spawn_token: "self-check".to_string(),
        };
        assert!(incarnation_matches(&matching, &observed));
    }

    #[tokio::test]
    async fn sweep_orphan_rejects_invalid_pids_and_forged_identities_without_signaling() {
        for bad_pid in [0u32, 1u32, u32::MAX] {
            let bad = ProcessIncarnation {
                pid: bad_pid,
                pgid: Some(bad_pid),
                executable: PathBuf::from("/bin/sleep"),
                started_at_unix_ms: 1_700_000_000_000,
                spawn_token: "bad".to_string(),
            };
            let err = sweep_orphan(&bad, Duration::from_millis(100))
                .await
                .expect_err("invalid pid must be rejected");
            assert!(matches!(err, ProcessError::InvalidPid { pid } if pid == bad_pid));
        }

        let pid = std::process::id();
        let observed = probe_process_identity(pid)
            .expect("probe self")
            .expect("self alive");

        let mismatch_cases = [
            (
                "wrong_executable",
                PathBuf::from("/nonexistent/different-binary"),
                observed.started_at_unix_ms,
            ),
            (
                "wrong_start_time",
                observed.executable.clone(),
                observed.started_at_unix_ms.saturating_sub(60_000),
            ),
        ];

        for (case, exe, started_at) in mismatch_cases {
            let forged = ProcessIncarnation {
                pid,
                pgid: Some(pid),
                executable: exe,
                started_at_unix_ms: started_at,
                spawn_token: format!("forged-{case}"),
            };
            let outcome = sweep_orphan(&forged, Duration::from_millis(100))
                .await
                .expect("mismatch must return Ok(IdentityMismatch) without error");
            assert!(
                matches!(outcome, OrphanSweepOutcome::IdentityMismatch { .. }),
                "case `{case}` must return IdentityMismatch, got {outcome:?}"
            );
            assert!(is_process_alive(pid), "live process must remain untouched");
        }
    }
}
