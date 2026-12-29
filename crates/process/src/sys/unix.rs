use std::io;
use std::process::ExitStatus;
use std::time::Duration;

use tokio::sync::watch;
use tokio::time::{Instant, sleep};

use crate::error::ProcessError;
use crate::incarnation::ProcessIdentity;
use crate::sys::{KILL_POLL_INTERVAL, bounded_force_kill_wait};

pub(crate) fn install_parent_death_signal() -> io::Result<()> {
    #[cfg(target_os = "linux")]
    {
        // SAFETY: `prctl(PR_SET_PDEATHSIG, SIGTERM)` instructs the Linux kernel to deliver
        // `SIGTERM` to the calling process if its parent exits, with no pointer arguments.
        #[allow(unsafe_code)]
        let rc = unsafe { libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGTERM) };
        if rc != 0 {
            return Err(io::Error::last_os_error());
        }
    }
    Ok(())
}

pub(crate) fn validate_pid(pid: u32) -> Result<libc::pid_t, ProcessError> {
    // Reject PID 0 (caller's group), PID 1 (init/launchd), and i32-overflowing values so
    // negating a PID for `kill(-pgid, sig)` can never target all processes (`-1`) or wrap.
    if pid == 0 || pid == 1 || pid > i32::MAX as u32 {
        return Err(ProcessError::InvalidPid { pid });
    }
    Ok(pid as libc::pid_t)
}

fn validate_probe_pid(pid: u32) -> Option<libc::pid_t> {
    if pid == 0 || pid > i32::MAX as u32 {
        return None;
    }
    Some(pid as libc::pid_t)
}

fn check_kill_probe(target: libc::pid_t) -> bool {
    // SAFETY: Signal `0` probes process or process-group existence without delivering a signal.
    #[allow(unsafe_code)]
    let rc = unsafe { libc::kill(target, 0) };
    if rc == 0 {
        return true;
    }
    // Treat ONLY `ESRCH` as definitively dead; `EPERM` means at least one member still exists.
    io::Error::last_os_error().raw_os_error() != Some(libc::ESRCH)
}

pub(crate) fn is_process_alive(pid: u32) -> bool {
    let Some(pid_t) = validate_probe_pid(pid) else {
        return false;
    };
    check_kill_probe(pid_t)
}

pub(crate) fn is_process_group_alive(pgid: u32) -> bool {
    let Ok(pgid_t) = validate_pid(pgid) else {
        return false;
    };
    check_kill_probe(-pgid_t)
}

fn send_signal(target: libc::pid_t, sig: libc::c_int) -> Result<(), ProcessError> {
    // SAFETY: Caller has validated `target` is non-zero and not `-1`, and `sig` is a standard POSIX signal constant.
    #[allow(unsafe_code)]
    let rc = unsafe { libc::kill(target, sig) };
    if rc == 0 {
        return Ok(());
    }
    let err = io::Error::last_os_error();
    if err.raw_os_error() == Some(libc::ESRCH) {
        return Ok(());
    }
    Err(ProcessError::SignalFailed {
        target: i64::from(target),
        source: err,
    })
}

fn signal_process_group(
    pgid: u32,
    leader_pid: Option<u32>,
    sig: libc::c_int,
) -> Result<(), ProcessError> {
    let pgid_t = validate_pid(pgid)?;
    // SAFETY: `pgid_t >= 2`, so `-pgid_t <= -2` targets exclusively that detached POSIX process group.
    #[allow(unsafe_code)]
    let rc = unsafe { libc::kill(-pgid_t, sig) };
    if rc == 0 {
        return Ok(());
    }
    let err = io::Error::last_os_error();
    if err.raw_os_error() == Some(libc::ESRCH) {
        return Ok(());
    }
    // Fallback to the leader PID only when caller verified the leader is still active.
    if let Some(fallback_pid) = leader_pid {
        let fallback_t = validate_pid(fallback_pid)?;
        send_signal(fallback_t, sig)
    } else {
        Err(ProcessError::SignalFailed {
            target: -i64::from(pgid_t),
            source: err,
        })
    }
}

async fn poll_until(timeout: Duration, mut predicate: impl FnMut() -> bool) -> bool {
    if predicate() {
        return true;
    }
    let deadline = Instant::now() + timeout;
    loop {
        if predicate() {
            return true;
        }
        let now = Instant::now();
        if now >= deadline {
            return predicate();
        }
        let remaining = deadline.saturating_duration_since(now);
        sleep(KILL_POLL_INTERVAL.min(remaining)).await;
    }
}

pub(crate) async fn kill_process_group(
    pgid: u32,
    leader_pid: Option<u32>,
    grace: Duration,
    exit_rx: Option<&watch::Receiver<Option<Result<ExitStatus, String>>>>,
) -> Result<(), ProcessError> {
    let _ = validate_pid(pgid)?;
    let is_done = || {
        let leader_done = exit_rx.is_none_or(|rx| rx.borrow().is_some());
        leader_done && !is_process_group_alive(pgid)
    };

    signal_process_group(pgid, leader_pid, libc::SIGTERM)?;
    if poll_until(grace, is_done).await {
        return Ok(());
    }

    signal_process_group(pgid, leader_pid, libc::SIGKILL)?;
    let force_wait = bounded_force_kill_wait(grace);
    let _ = poll_until(force_wait, is_done).await;
    Ok(())
}

pub(crate) async fn kill_single_process(pid: u32, grace: Duration) -> Result<(), ProcessError> {
    let pid_t = validate_pid(pid)?;
    send_signal(pid_t, libc::SIGTERM)?;
    if poll_until(grace, || !is_process_alive(pid)).await {
        return Ok(());
    }

    send_signal(pid_t, libc::SIGKILL)?;
    let force_wait = bounded_force_kill_wait(grace);
    let _ = poll_until(force_wait, || !is_process_alive(pid)).await;
    Ok(())
}

pub(crate) fn process_group_id(pid: u32) -> Result<Option<u32>, ProcessError> {
    let pid_t = validate_pid(pid)?;
    // SAFETY: `getpgid` is a read-only POSIX query for a validated positive PID.
    #[allow(unsafe_code)]
    let pgid = unsafe { libc::getpgid(pid_t) };
    if pgid < 0 {
        let err = io::Error::last_os_error();
        if err.raw_os_error() == Some(libc::ESRCH) {
            return Ok(None);
        }
        return Err(ProcessError::IdentityProbeFailed { pid, source: err });
    }
    Ok(u32::try_from(pgid).ok())
}

#[cfg(target_os = "macos")]
pub(crate) fn host_boot_time_unix_ms() -> Result<u64, ProcessError> {
    let mut mib = [libc::CTL_KERN, libc::KERN_BOOTTIME];
    // SAFETY: `libc::timeval` is a C POD struct where all-zero is a valid initial representation.
    #[allow(unsafe_code)]
    let mut boot_time: libc::timeval = unsafe { std::mem::zeroed() };
    let mut size = std::mem::size_of::<libc::timeval>();

    // SAFETY: `mib` has length 2 matching `namelen = 2`, and `boot_time` holds `size` writable bytes.
    #[allow(unsafe_code)]
    let rc = unsafe {
        libc::sysctl(
            mib.as_mut_ptr(),
            mib.len() as libc::c_uint,
            std::ptr::from_mut(&mut boot_time).cast::<libc::c_void>(),
            &mut size,
            std::ptr::null_mut(),
            0,
        )
    };
    if rc != 0 {
        return Err(ProcessError::IdentityProbeFailed {
            pid: 0,
            source: io::Error::last_os_error(),
        });
    }

    let secs = u64::try_from(boot_time.tv_sec).map_err(|_| ProcessError::IdentityProbeFailed {
        pid: 0,
        source: io::Error::new(io::ErrorKind::InvalidData, "negative KERN_BOOTTIME tv_sec"),
    })?;
    let usecs = u64::try_from(boot_time.tv_usec).unwrap_or(0);
    Ok(secs.saturating_mul(1_000).saturating_add(usecs / 1_000))
}

#[cfg(target_os = "macos")]
pub(crate) fn list_process_group_members(pgid: u32) -> Result<Vec<u32>, ProcessError> {
    // From macOS `<sys/proc_info.h>`: `#define PROC_PGRP_ONLY 2` (not re-exported by `libc`).
    const PROC_PGRP_ONLY: u32 = 2;

    let _ = validate_pid(pgid)?;
    // SAFETY: Passing a null buffer and zero size queries the required byte capacity.
    #[allow(unsafe_code)]
    let needed_bytes =
        unsafe { libc::proc_listpids(PROC_PGRP_ONLY, pgid, std::ptr::null_mut(), 0) };
    if needed_bytes <= 0 {
        return Ok(Vec::new());
    }

    let pid_size = std::mem::size_of::<libc::pid_t>();
    // Add headroom so members spawned between sizing and listing are captured in a single pass.
    let capacity = (needed_bytes as usize / pid_size).saturating_add(32);
    let mut buf = vec![0 as libc::pid_t; capacity];
    let buf_bytes = (buf.len().saturating_mul(pid_size)) as libc::c_int;

    // SAFETY: `buf` is a writable allocation of `buf_bytes` bytes matching `pid_t` alignment.
    #[allow(unsafe_code)]
    let returned_bytes = unsafe {
        libc::proc_listpids(
            PROC_PGRP_ONLY,
            pgid,
            buf.as_mut_ptr().cast::<libc::c_void>(),
            buf_bytes,
        )
    };
    if returned_bytes <= 0 {
        return Ok(Vec::new());
    }

    let count = (returned_bytes as usize / pid_size).min(buf.len());
    Ok(buf[..count]
        .iter()
        .copied()
        .filter_map(|pid| (pid > 0).then_some(pid as u32))
        .collect())
}

#[cfg(target_os = "macos")]
pub(crate) fn probe_process_identity(pid: u32) -> Result<Option<ProcessIdentity>, ProcessError> {
    use std::ffi::OsStr;
    use std::os::unix::ffi::OsStrExt;
    use std::path::PathBuf;

    let pid_t = validate_pid(pid)?;
    let mut path_buf = vec![0u8; libc::PROC_PIDPATHINFO_MAXSIZE as usize];

    // SAFETY: `path_buf` is a writable heap allocation of `PROC_PIDPATHINFO_MAXSIZE` bytes.
    #[allow(unsafe_code)]
    let path_len = unsafe {
        libc::proc_pidpath(
            pid_t,
            path_buf.as_mut_ptr().cast::<libc::c_void>(),
            path_buf.len() as u32,
        )
    };
    if path_len <= 0 {
        let err = io::Error::last_os_error();
        if err.raw_os_error() == Some(libc::ESRCH) || !is_process_alive(pid) {
            return Ok(None);
        }
        return Err(ProcessError::IdentityProbeFailed { pid, source: err });
    }
    let executable = PathBuf::from(OsStr::from_bytes(&path_buf[..path_len as usize]));

    // SAFETY: `proc_bsdinfo` is a C POD struct where all-zero is a valid initial representation.
    #[allow(unsafe_code)]
    let mut bsd_info: libc::proc_bsdinfo = unsafe { std::mem::zeroed() };
    let info_size = std::mem::size_of::<libc::proc_bsdinfo>() as libc::c_int;

    // SAFETY: `bsd_info` is a stack-allocated `proc_bsdinfo` matching `PROC_PIDTBSDINFO` and `info_size`.
    #[allow(unsafe_code)]
    let info_ret = unsafe {
        libc::proc_pidinfo(
            pid_t,
            libc::PROC_PIDTBSDINFO,
            0,
            std::ptr::from_mut(&mut bsd_info).cast::<libc::c_void>(),
            info_size,
        )
    };
    if info_ret <= 0 {
        let err = io::Error::last_os_error();
        if err.raw_os_error() == Some(libc::ESRCH) || !is_process_alive(pid) {
            return Ok(None);
        }
        return Err(ProcessError::IdentityProbeFailed { pid, source: err });
    }

    let started_at_unix_ms = bsd_info
        .pbi_start_tvsec
        .saturating_mul(1_000)
        .saturating_add(bsd_info.pbi_start_tvusec / 1_000);

    Ok(Some(ProcessIdentity {
        pid,
        executable,
        started_at_unix_ms,
    }))
}

#[cfg(target_os = "linux")]
fn read_linux_btime_secs(pid: u32) -> Result<u64, ProcessError> {
    let proc_stat = std::fs::read_to_string("/proc/stat")
        .map_err(|err| ProcessError::IdentityProbeFailed { pid, source: err })?;
    proc_stat
        .lines()
        .find_map(|line| line.strip_prefix("btime "))
        .ok_or_else(|| ProcessError::IdentityProbeFailed {
            pid,
            source: io::Error::new(io::ErrorKind::InvalidData, "missing btime in /proc/stat"),
        })?
        .trim()
        .parse()
        .map_err(|err| ProcessError::IdentityProbeFailed {
            pid,
            source: io::Error::new(io::ErrorKind::InvalidData, err),
        })
}

#[cfg(target_os = "linux")]
pub(crate) fn host_boot_time_unix_ms() -> Result<u64, ProcessError> {
    Ok(read_linux_btime_secs(0)?.saturating_mul(1_000))
}

#[cfg(target_os = "linux")]
pub(crate) fn list_process_group_members(pgid: u32) -> Result<Vec<u32>, ProcessError> {
    let _ = validate_pid(pgid)?;
    let entries = std::fs::read_dir("/proc").map_err(|err| ProcessError::IdentityProbeFailed {
        pid: pgid,
        source: err,
    })?;
    let mut members = Vec::new();
    for entry in entries.flatten() {
        let Some(name) = entry.file_name().to_str().map(str::to_owned) else {
            continue;
        };
        let Ok(pid) = name.parse::<u32>() else {
            continue;
        };
        if pid == 0 {
            continue;
        }
        let Ok(stat_content) = std::fs::read_to_string(format!("/proc/{pid}/stat")) else {
            continue;
        };
        // Field 2 (`comm`) is wrapped in parentheses and may contain spaces or `)`; locate the LAST `)`.
        let Some(after_comm) = stat_content
            .rfind(')')
            .and_then(|idx| stat_content.get(idx + 1..))
        else {
            continue;
        };
        // Field 3 (`state`) is index 0 after `)`; field 5 (`pgrp`) is index 2.
        if let Some(pgrp) = after_comm
            .split_whitespace()
            .nth(2)
            .and_then(|field| field.parse::<u32>().ok())
            && pgrp == pgid
        {
            members.push(pid);
        }
    }
    Ok(members)
}

#[cfg(target_os = "linux")]
pub(crate) fn probe_process_identity(pid: u32) -> Result<Option<ProcessIdentity>, ProcessError> {
    use std::fs;

    let _ = validate_pid(pid)?;

    let executable = match fs::read_link(format!("/proc/{pid}/exe")) {
        Ok(path) => path,
        Err(err) if err.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(err) => return Err(ProcessError::IdentityProbeFailed { pid, source: err }),
    };

    let stat_content = match fs::read_to_string(format!("/proc/{pid}/stat")) {
        Ok(content) => content,
        Err(err) if err.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(err) => return Err(ProcessError::IdentityProbeFailed { pid, source: err }),
    };

    // Field 2 (`comm`) is wrapped in parentheses and may contain spaces or `)`; locate the LAST `)`.
    let after_comm = stat_content
        .rfind(')')
        .and_then(|idx| stat_content.get(idx + 1..))
        .ok_or_else(|| ProcessError::IdentityProbeFailed {
            pid,
            source: io::Error::new(io::ErrorKind::InvalidData, "malformed /proc/<pid>/stat"),
        })?;
    // Field 3 (`state`) is index 0 after `)`; field 22 (`starttime` in clock ticks) is index 19.
    let start_ticks: u64 = after_comm
        .split_whitespace()
        .nth(19)
        .ok_or_else(|| ProcessError::IdentityProbeFailed {
            pid,
            source: io::Error::new(
                io::ErrorKind::InvalidData,
                "missing starttime in /proc/<pid>/stat",
            ),
        })?
        .parse()
        .map_err(|err| ProcessError::IdentityProbeFailed {
            pid,
            source: io::Error::new(io::ErrorKind::InvalidData, err),
        })?;

    let btime_secs = read_linux_btime_secs(pid)?;

    // SAFETY: `sysconf(_SC_CLK_TCK)` is a thread-safe read-only POSIX configuration query.
    #[allow(unsafe_code)]
    let clk_tck_raw = unsafe { libc::sysconf(libc::_SC_CLK_TCK) };
    if clk_tck_raw <= 0 {
        return Err(ProcessError::IdentityProbeFailed {
            pid,
            source: io::Error::other("invalid _SC_CLK_TCK"),
        });
    }
    let clk_tck = clk_tck_raw as u64;
    let offset_ms = start_ticks
        .saturating_mul(1_000)
        .checked_div(clk_tck)
        .unwrap_or(0);
    let started_at_unix_ms = btime_secs.saturating_mul(1_000).saturating_add(offset_ms);

    Ok(Some(ProcessIdentity {
        pid,
        executable,
        started_at_unix_ms,
    }))
}

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
pub(crate) fn host_boot_time_unix_ms() -> Result<u64, ProcessError> {
    Err(ProcessError::UnsupportedPlatform {
        platform: std::env::consts::OS,
    })
}

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
pub(crate) fn list_process_group_members(pgid: u32) -> Result<Vec<u32>, ProcessError> {
    let _ = validate_pid(pgid)?;
    Err(ProcessError::UnsupportedPlatform {
        platform: std::env::consts::OS,
    })
}

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
pub(crate) fn probe_process_identity(pid: u32) -> Result<Option<ProcessIdentity>, ProcessError> {
    let _ = validate_pid(pid)?;
    Err(ProcessError::UnsupportedPlatform {
        platform: std::env::consts::OS,
    })
}
