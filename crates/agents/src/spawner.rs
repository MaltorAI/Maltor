//! Injected subprocess spawning seam (`shell: false`).
//!
//! `maltor-agents` never imports `maltor-process` or spawns OS processes directly;
//! callers (such as `maltor-daemon-core`) inject a [`ProcessSpawner`] adapter.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::pin::Pin;
use std::sync::Arc;
use std::time::Duration;

use futures::future::BoxFuture;
use tokio::io::{AsyncRead, AsyncWrite};

use crate::error::AgentError;

/// Boxed async writable pipe (child `stdin`).
pub type BoxedAsyncWrite = Pin<Box<dyn AsyncWrite + Send + Unpin>>;

/// Boxed async readable pipe (child `stdout` / `stderr`).
pub type BoxedAsyncRead = Pin<Box<dyn AsyncRead + Send + Unpin>>;

/// Direct-exec (`shell: false`) spawn parameters constructed by an agent driver.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SpawnRequest {
    /// Executable path or command name (never interpreted by a shell).
    pub command: String,
    /// Explicit argument vector passed verbatim (`shell: false`).
    pub args: Vec<String>,
    /// Optional working directory.
    pub cwd: Option<PathBuf>,
    /// Complete sanitized environment map for the child process.
    pub env: BTreeMap<String, String>,
}

/// Exit outcome reported by a [`SpawnedProcess`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ProcessExitStatus {
    /// Numeric exit code if the process exited normally.
    pub code: Option<i32>,
    /// Whether the process terminated with a zero exit status.
    pub success: bool,
}

/// Lifecycle control handle for a running child process (`Send + Sync`).
pub trait SpawnedProcess: Send + Sync {
    /// OS process identifier, if still available.
    fn pid(&self) -> Option<u32>;

    /// Wait until the child process exits and return its exit status.
    fn wait(&self) -> BoxFuture<'_, Result<ProcessExitStatus, AgentError>>;

    /// Terminate the child process tree, escalating after `grace` if needed.
    fn kill(&self, grace: Duration) -> BoxFuture<'_, Result<(), AgentError>>;
}

/// Spawned child process control handle paired with its owned stdio pipes.
pub struct SpawnedChild {
    /// Lifecycle handle for observing exit status and terminating the process tree.
    pub process: Arc<dyn SpawnedProcess>,
    /// Owned child `stdin` pipe.
    pub stdin: BoxedAsyncWrite,
    /// Owned child `stdout` pipe.
    pub stdout: BoxedAsyncRead,
    /// Owned child `stderr` pipe.
    pub stderr: BoxedAsyncRead,
}

/// Abstract process spawning capability injected into protocol drivers.
pub trait ProcessSpawner: Send + Sync {
    /// Spawn a child process directly (`shell: false`) with piped stdio.
    fn spawn(&self, request: SpawnRequest) -> BoxFuture<'_, Result<SpawnedChild, AgentError>>;
}
