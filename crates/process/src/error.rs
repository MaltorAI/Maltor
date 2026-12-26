use std::io;
use std::path::PathBuf;

use thiserror::Error;

/// Typed errors returned by `maltor-process` lifecycle, validation, and OS probe seams.
#[derive(Debug, Error)]
pub enum ProcessError {
    #[error("invalid command: {reason}")]
    InvalidCommand { reason: String },

    #[error("invalid argument at index {index}: {reason}")]
    InvalidArgument { index: usize, reason: String },

    #[error("invalid environment entry `{key}`: {reason}")]
    InvalidEnv { key: String, reason: String },

    #[error("invalid working directory: {reason}")]
    InvalidWorkingDir { reason: String },

    #[error("invalid process identifier: {pid}")]
    InvalidPid { pid: u32 },

    #[error("disallowed Windows batch script `{executable}`: {reason}")]
    DisallowedWindowsCmd { executable: PathBuf, reason: String },

    #[error(
        "unsafe Windows batch command token `{context}`: contains forbidden metacharacter `{character:?}`"
    )]
    UnsafeWindowsCmdMetacharacter { context: String, character: char },

    #[error("tokio runtime is required to spawn and supervise managed child processes")]
    RuntimeUnavailable,

    #[error("failed to spawn `{command}`: {source}")]
    SpawnFailed {
        command: String,
        #[source]
        source: io::Error,
    },

    #[error("spawned process `{command}` did not report an OS PID")]
    MissingPid { command: String },

    #[error("failed to signal process/group {target}: {source}")]
    SignalFailed {
        target: i64,
        #[source]
        source: io::Error,
    },

    #[error("failed to wait for process {pid}: {message}")]
    WaitFailed { pid: u32, message: String },

    #[error("failed to read child pipe `{stream}` for pid {pid}: {source}")]
    PipeReadFailed {
        pid: u32,
        stream: &'static str,
        #[source]
        source: io::Error,
    },

    #[error("failed to probe OS identity for pid {pid}: {source}")]
    IdentityProbeFailed {
        pid: u32,
        #[source]
        source: io::Error,
    },

    #[error("failed to configure OS process isolation ({operation}): {source}")]
    IsolationFailed {
        operation: &'static str,
        #[source]
        source: io::Error,
    },

    #[error("process identity probe is not supported on this platform: {platform}")]
    UnsupportedPlatform { platform: &'static str },
}
