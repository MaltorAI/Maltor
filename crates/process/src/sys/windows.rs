use std::io;
use std::os::windows::ffi::OsStringExt;
use std::path::PathBuf;
use std::time::Duration;

use windows_sys::Win32::Foundation::{
    CloseHandle, ERROR_ACCESS_DENIED, ERROR_INVALID_PARAMETER, FILETIME, GetLastError, HANDLE,
    STILL_ACTIVE,
};
use windows_sys::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    JOBOBJECT_BASIC_ACCOUNTING_INFORMATION, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
    JobObjectBasicAccountingInformation, JobObjectExtendedLimitInformation,
    QueryInformationJobObject, SetInformationJobObject, TerminateJobObject,
};
use windows_sys::Win32::System::Threading::{
    CREATE_NO_WINDOW, GetExitCodeProcess, GetProcessTimes, OpenProcess,
    PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE, PROCESS_TERMINATE,
    QueryFullProcessImageNameW, TerminateProcess, WaitForSingleObject,
};

use crate::error::ProcessError;
use crate::incarnation::ProcessIdentity;
use crate::sys::bounded_force_kill_wait;

pub(crate) fn install_parent_death_signal() -> io::Result<()> {
    // Windows relies on parent stdin pipe EOF and Win32 Job Object `KILL_ON_JOB_CLOSE`.
    Ok(())
}

/// Windows creation flag keeping spawned child processes hidden without console flicker.
pub(crate) const WINDOWS_CREATION_FLAGS: u32 = CREATE_NO_WINDOW;

/// 100-nanosecond intervals between 1601-01-01 (Windows FILETIME epoch) and 1970-01-01 (Unix epoch).
const WINDOWS_TO_UNIX_EPOCH_100NS: u64 = 116_444_736_000_000_000;

/// RAII wrapper around a Win32 Job Object configured with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`.
///
/// Closing the final handle automatically terminates all processes assigned to the job,
/// preventing orphan descendant leaks if the host daemon crashes.
#[derive(Debug)]
pub(crate) struct JobObject {
    handle: HANDLE,
}

// SAFETY: Win32 kernel Job Object handles are process-wide kernel objects safe to transfer
// and share across threads; all operations on the handle are OS-synchronized kernel calls.
#[allow(unsafe_code)]
unsafe impl Send for JobObject {}
// SAFETY: Same invariant as `Send`: kernel calls on `HANDLE` are thread-safe, and `Drop`
// executes only once when the final owning `Arc<JobObject>` is dropped.
#[allow(unsafe_code)]
unsafe impl Sync for JobObject {}

impl JobObject {
    /// Creates an anonymous Win32 Job Object with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`.
    pub(crate) fn new_kill_on_close() -> Result<Self, ProcessError> {
        // SAFETY: Passing null security attributes and null name creates an unnamed Job Object
        // owned by the current process; null return is checked immediately via `GetLastError`.
        #[allow(unsafe_code)]
        let handle = unsafe { CreateJobObjectW(std::ptr::null(), std::ptr::null()) };
        if handle.is_null() {
            return Err(ProcessError::IsolationFailed {
                operation: "CreateJobObjectW",
                source: io::Error::last_os_error(),
            });
        }

        let job = Self { handle };
        // SAFETY: `JOBOBJECT_EXTENDED_LIMIT_INFORMATION` is a plain C POD struct where all-zero is valid.
        #[allow(unsafe_code)]
        let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = unsafe { std::mem::zeroed() };
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;

        // SAFETY: `job.handle` is a valid non-null Job Object handle and `info` is a properly
        // sized `JOBOBJECT_EXTENDED_LIMIT_INFORMATION` struct matching `JobObjectExtendedLimitInformation`.
        #[allow(unsafe_code)]
        let ok = unsafe {
            SetInformationJobObject(
                job.handle,
                JobObjectExtendedLimitInformation,
                std::ptr::from_ref(&info).cast(),
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            )
        };
        if ok == 0 {
            return Err(ProcessError::IsolationFailed {
                operation: "SetInformationJobObject",
                source: io::Error::last_os_error(),
            });
        }

        Ok(job)
    }

    /// Assigns a spawned child process handle to this Job Object so descendants inherit job membership.
    pub(crate) fn assign_process(&self, process_handle: HANDLE) -> Result<(), ProcessError> {
        if process_handle.is_null() {
            return Err(ProcessError::IsolationFailed {
                operation: "AssignProcessToJobObject",
                source: io::Error::new(io::ErrorKind::InvalidInput, "null process handle"),
            });
        }
        // SAFETY: `self.handle` is a live Job Object handle and `process_handle` is a live
        // process handle borrowed from the spawned `Child`.
        #[allow(unsafe_code)]
        let ok = unsafe { AssignProcessToJobObject(self.handle, process_handle) };
        if ok == 0 {
            return Err(ProcessError::IsolationFailed {
                operation: "AssignProcessToJobObject",
                source: io::Error::last_os_error(),
            });
        }
        Ok(())
    }

    /// Returns true if at least one process currently belongs to this Job Object.
    pub(crate) fn has_active_processes(&self) -> bool {
        // SAFETY: `JOBOBJECT_BASIC_ACCOUNTING_INFORMATION` is a plain C POD struct where all-zero is valid.
        #[allow(unsafe_code)]
        let mut info: JOBOBJECT_BASIC_ACCOUNTING_INFORMATION = unsafe { std::mem::zeroed() };
        let mut return_len: u32 = 0;
        // SAFETY: `self.handle` is a valid Job Object handle and `info` is a properly sized
        // `JOBOBJECT_BASIC_ACCOUNTING_INFORMATION` struct matching `JobObjectBasicAccountingInformation`.
        #[allow(unsafe_code)]
        let ok = unsafe {
            QueryInformationJobObject(
                self.handle,
                JobObjectBasicAccountingInformation,
                std::ptr::from_mut(&mut info).cast(),
                std::mem::size_of::<JOBOBJECT_BASIC_ACCOUNTING_INFORMATION>() as u32,
                &mut return_len,
            )
        };
        if ok == 0 {
            // Fail safe: keep the Job Object handle tracked if accounting state cannot be queried.
            return true;
        }
        info.ActiveProcesses > 0
    }

    /// Terminates every process currently belonging to the Job Object.
    pub(crate) fn terminate(&self, exit_code: u32) -> Result<(), ProcessError> {
        // SAFETY: `self.handle` is a valid Job Object handle owned by `self`.
        #[allow(unsafe_code)]
        let ok = unsafe { TerminateJobObject(self.handle, exit_code) };
        if ok == 0 {
            return Err(ProcessError::SignalFailed {
                target: 0,
                source: io::Error::last_os_error(),
            });
        }
        Ok(())
    }
}

impl Drop for JobObject {
    fn drop(&mut self) {
        if !self.handle.is_null() {
            // SAFETY: `self.handle` was returned by `CreateJobObjectW` and is closed exactly once on drop.
            #[allow(unsafe_code)]
            unsafe {
                let _ = CloseHandle(self.handle);
            }
            self.handle = std::ptr::null_mut();
        }
    }
}

struct OwnedHandle(HANDLE);

impl Drop for OwnedHandle {
    fn drop(&mut self) {
        if !self.0.is_null() {
            // SAFETY: `self.0` was opened by `OpenProcess` and is closed exactly once on drop.
            #[allow(unsafe_code)]
            unsafe {
                let _ = CloseHandle(self.0);
            }
            self.0 = std::ptr::null_mut();
        }
    }
}

pub(crate) fn validate_pid(pid: u32) -> Result<u32, ProcessError> {
    // Reject System Idle (0), impossible/reserved kernel PIDs (1..=4, where 4 is System),
    // and values exceeding signed 32-bit handle/PID bounds (e.g. `u32::MAX`).
    if pid <= 4 || i32::try_from(pid).is_err() {
        return Err(ProcessError::InvalidPid { pid });
    }
    Ok(pid)
}

pub(crate) fn is_process_alive(pid: u32) -> bool {
    if pid == 0 {
        return false;
    }
    // SAFETY: `OpenProcess` with `PROCESS_QUERY_LIMITED_INFORMATION` is read-only; handle is wrapped in `OwnedHandle`.
    #[allow(unsafe_code)]
    let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
    if handle.is_null() {
        // SAFETY: `GetLastError` reads the thread-local Win32 error code immediately after failure.
        #[allow(unsafe_code)]
        let err = unsafe { GetLastError() };
        return err == ERROR_ACCESS_DENIED;
    }
    let owned = OwnedHandle(handle);
    let mut exit_code: u32 = 0;
    // SAFETY: `owned.0` is a valid process handle and `exit_code` is a writable stack `u32`.
    #[allow(unsafe_code)]
    let ok = unsafe { GetExitCodeProcess(owned.0, &mut exit_code) };
    ok != 0 && exit_code == STILL_ACTIVE as u32
}

pub(crate) fn is_process_group_alive(pgid: u32) -> bool {
    is_process_alive(pgid)
}

pub(crate) fn probe_process_identity(pid: u32) -> Result<Option<ProcessIdentity>, ProcessError> {
    let pid = validate_pid(pid)?;
    // SAFETY: `OpenProcess` with `PROCESS_QUERY_LIMITED_INFORMATION` opens a read-only handle; null is checked below.
    #[allow(unsafe_code)]
    let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
    if handle.is_null() {
        // SAFETY: `GetLastError` immediately inspects why `OpenProcess` failed.
        #[allow(unsafe_code)]
        let err = unsafe { GetLastError() };
        if err == ERROR_INVALID_PARAMETER {
            return Ok(None);
        }
        return Err(ProcessError::IdentityProbeFailed {
            pid,
            source: io::Error::from_raw_os_error(err as i32),
        });
    }
    let owned = OwnedHandle(handle);

    let mut exit_code: u32 = 0;
    // SAFETY: `owned.0` is a valid process handle and `exit_code` is a valid writable `u32`.
    #[allow(unsafe_code)]
    let exit_ok = unsafe { GetExitCodeProcess(owned.0, &mut exit_code) };
    if exit_ok != 0 && exit_code != STILL_ACTIVE as u32 {
        return Ok(None);
    }

    let mut buf = vec![0u16; 1024];
    let mut len = buf.len() as u32;
    // SAFETY: `owned.0` is valid, `buf` has capacity `len` UTF-16 code units, and `len` is updated with chars written.
    #[allow(unsafe_code)]
    let name_ok = unsafe { QueryFullProcessImageNameW(owned.0, 0, buf.as_mut_ptr(), &mut len) };
    if name_ok == 0 {
        return Err(ProcessError::IdentityProbeFailed {
            pid,
            source: io::Error::last_os_error(),
        });
    }
    let executable = PathBuf::from(std::ffi::OsString::from_wide(&buf[..len as usize]));

    let mut creation = FILETIME {
        dwLowDateTime: 0,
        dwHighDateTime: 0,
    };
    let mut exit = creation;
    let mut kernel = creation;
    let mut user = creation;
    // SAFETY: `owned.0` is valid and all four `FILETIME` out-pointers point to stack-allocated structs.
    #[allow(unsafe_code)]
    let times_ok =
        unsafe { GetProcessTimes(owned.0, &mut creation, &mut exit, &mut kernel, &mut user) };
    if times_ok == 0 {
        return Err(ProcessError::IdentityProbeFailed {
            pid,
            source: io::Error::last_os_error(),
        });
    }

    let ticks_100ns =
        (u64::from(creation.dwHighDateTime) << 32) | u64::from(creation.dwLowDateTime);
    let started_at_unix_ms = ticks_100ns.saturating_sub(WINDOWS_TO_UNIX_EPOCH_100NS) / 10_000;

    Ok(Some(ProcessIdentity {
        pid,
        executable,
        started_at_unix_ms,
    }))
}

pub(crate) async fn kill_single_process(pid: u32, grace: Duration) -> Result<(), ProcessError> {
    let pid = validate_pid(pid)?;
    let wait_ms = bounded_force_kill_wait(grace)
        .as_millis()
        .min(u128::from(u32::MAX)) as u32;

    tokio::task::spawn_blocking(move || {
        // SAFETY: `OpenProcess` with terminate+synchronize rights is checked for null and wrapped in `OwnedHandle`.
        #[allow(unsafe_code)]
        let handle = unsafe { OpenProcess(PROCESS_TERMINATE | PROCESS_SYNCHRONIZE, 0, pid) };
        if handle.is_null() {
            // SAFETY: `GetLastError` immediately inspects why `OpenProcess` failed.
            #[allow(unsafe_code)]
            let err = unsafe { GetLastError() };
            if err == ERROR_INVALID_PARAMETER {
                return Ok(());
            }
            return Err(ProcessError::SignalFailed {
                target: i64::from(pid),
                source: io::Error::from_raw_os_error(err as i32),
            });
        }
        let owned = OwnedHandle(handle);
        // SAFETY: `owned.0` is a valid handle opened with `PROCESS_TERMINATE`.
        #[allow(unsafe_code)]
        let term_ok = unsafe { TerminateProcess(owned.0, 1) };
        if term_ok == 0 && is_process_alive(pid) {
            return Err(ProcessError::SignalFailed {
                target: i64::from(pid),
                source: io::Error::last_os_error(),
            });
        }
        // SAFETY: `owned.0` is a valid handle opened with `PROCESS_SYNCHRONIZE`.
        #[allow(unsafe_code)]
        unsafe {
            let _ = WaitForSingleObject(owned.0, wait_ms);
        }
        Ok(())
    })
    .await
    .map_err(|err| ProcessError::WaitFailed {
        pid,
        message: err.to_string(),
    })?
}
