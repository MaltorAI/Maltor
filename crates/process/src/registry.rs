use std::collections::{BTreeMap, BTreeSet};
use std::future::Future;
use std::io;
use std::path::PathBuf;
use std::pin::Pin;
use std::process::{ExitStatus, Stdio};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use tokio::io::{AsyncRead, AsyncReadExt};
use tokio::process::{ChildStderr, ChildStdin, ChildStdout, Command};
use tokio::sync::watch;
use tokio::task::{JoinHandle, JoinSet};
use tokio::time::Instant;
use uuid::Uuid;

use crate::env::non_interactive_env;
use crate::error::ProcessError;
use crate::incarnation::ProcessIncarnation;
use crate::sys;

/// Default graceful termination window (`SIGTERM` before `SIGKILL` escalation on POSIX).
pub const DEFAULT_KILL_GRACE: Duration = Duration::from_millis(2_000);
/// Minimum post-exit pipe drain timeout (`100 ms`).
pub const MIN_PIPE_DRAIN_TIMEOUT: Duration = Duration::from_millis(100);
/// Maximum post-exit pipe drain timeout (`500 ms`).
pub const MAX_PIPE_DRAIN_TIMEOUT: Duration = Duration::from_millis(500);
/// Default post-exit pipe drain timeout (`250 ms`).
pub const DEFAULT_PIPE_DRAIN_TIMEOUT: Duration = Duration::from_millis(250);
/// Hard per-stream output capture ceiling (`16 MiB`) preventing unbounded memory growth.
pub const MAX_CAPTURED_STREAM_BYTES: usize = 16 * 1024 * 1024;

/// Boxed `Send` future alias used by the object-safe [`ProcessSpawner`] trait.
pub type BoxFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

type ExitOutcome = Result<ExitStatus, String>;
type ExitReceiver = watch::Receiver<Option<ExitOutcome>>;

/// Configuration for a single child standard I/O stream.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum StdioStream {
    #[default]
    Piped,
    Null,
    Inherit,
}

impl From<StdioStream> for Stdio {
    fn from(stream: StdioStream) -> Self {
        match stream {
            StdioStream::Piped => Self::piped(),
            StdioStream::Null => Self::null(),
            StdioStream::Inherit => Self::inherit(),
        }
    }
}

/// Configuration for `stdin`, `stdout`, and `stderr` of a spawned child process.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct StdioConfig {
    pub stdin: StdioStream,
    pub stdout: StdioStream,
    pub stderr: StdioStream,
}

impl Default for StdioConfig {
    fn default() -> Self {
        Self::piped()
    }
}

impl StdioConfig {
    #[must_use]
    pub const fn piped() -> Self {
        Self {
            stdin: StdioStream::Piped,
            stdout: StdioStream::Piped,
            stderr: StdioStream::Piped,
        }
    }

    #[must_use]
    pub const fn null() -> Self {
        Self {
            stdin: StdioStream::Null,
            stdout: StdioStream::Null,
            stderr: StdioStream::Null,
        }
    }
}

/// Specification for spawning a managed child process with `shell: false`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ManagedSpawnSpec {
    pub command: String,
    pub args: Vec<String>,
    pub cwd: Option<PathBuf>,
    pub env: BTreeMap<String, String>,
    pub clear_env: bool,
    pub non_interactive: bool,
    pub stdio: StdioConfig,
}

impl ManagedSpawnSpec {
    #[must_use]
    pub fn new<C, I, A>(command: C, args: I) -> Self
    where
        C: Into<String>,
        I: IntoIterator<Item = A>,
        A: Into<String>,
    {
        Self {
            command: command.into(),
            args: args.into_iter().map(Into::into).collect(),
            cwd: None,
            env: BTreeMap::new(),
            clear_env: false,
            non_interactive: true,
            stdio: StdioConfig::piped(),
        }
    }

    #[must_use]
    pub fn with_cwd(mut self, cwd: impl Into<PathBuf>) -> Self {
        self.cwd = Some(cwd.into());
        self
    }

    #[must_use]
    pub fn with_env(mut self, key: impl Into<String>, value: impl Into<String>) -> Self {
        self.env.insert(key.into(), value.into());
        self
    }

    #[must_use]
    pub fn with_envs<I, K, V>(mut self, envs: I) -> Self
    where
        I: IntoIterator<Item = (K, V)>,
        K: Into<String>,
        V: Into<String>,
    {
        for (k, v) in envs {
            self.env.insert(k.into(), v.into());
        }
        self
    }

    #[must_use]
    pub const fn with_clear_env(mut self, clear_env: bool) -> Self {
        self.clear_env = clear_env;
        self
    }

    #[must_use]
    pub const fn with_non_interactive(mut self, non_interactive: bool) -> Self {
        self.non_interactive = non_interactive;
        self
    }

    #[must_use]
    pub const fn with_stdio(mut self, stdio: StdioConfig) -> Self {
        self.stdio = stdio;
        self
    }
}

/// Output collected by [`ManagedChild::wait_with_bounded_output`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BoundedOutput {
    pub status: ExitStatus,
    pub stdout: Vec<u8>,
    pub stderr: Vec<u8>,
    pub output_truncated: bool,
}

/// Handle to a child process spawned through [`ProcessRegistry`].
#[derive(Debug)]
pub struct ManagedChild {
    pid: u32,
    pgid: Option<u32>,
    incarnation: ProcessIncarnation,
    exit_rx: ExitReceiver,
    stdin: Option<ChildStdin>,
    stdout: Option<ChildStdout>,
    stderr: Option<ChildStderr>,
}

impl ManagedChild {
    #[must_use]
    pub const fn pid(&self) -> u32 {
        self.pid
    }

    #[must_use]
    pub const fn pgid(&self) -> Option<u32> {
        self.pgid
    }

    #[must_use]
    pub const fn incarnation(&self) -> &ProcessIncarnation {
        &self.incarnation
    }

    #[must_use]
    pub fn try_exit_status(&self) -> Option<ExitStatus> {
        self.exit_rx
            .borrow()
            .as_ref()
            .and_then(|res| res.as_ref().ok().copied())
    }

    pub fn stdin(&mut self) -> Option<&mut ChildStdin> {
        self.stdin.as_mut()
    }

    pub fn take_stdin(&mut self) -> Option<ChildStdin> {
        self.stdin.take()
    }

    pub fn stdout(&mut self) -> Option<&mut ChildStdout> {
        self.stdout.as_mut()
    }

    pub fn take_stdout(&mut self) -> Option<ChildStdout> {
        self.stdout.take()
    }

    pub fn stderr(&mut self) -> Option<&mut ChildStderr> {
        self.stderr.as_mut()
    }

    pub fn take_stderr(&mut self) -> Option<ChildStderr> {
        self.stderr.take()
    }

    /// Waits for the managed leader process to exit and returns its [`ExitStatus`].
    pub async fn wait(&self) -> Result<ExitStatus, ProcessError> {
        let mut rx = self.exit_rx.clone();
        let outcome = rx
            .wait_for(Option::is_some)
            .await
            .map_err(|_| ProcessError::WaitFailed {
                pid: self.pid,
                message: "process reaper channel closed before reporting exit status".to_string(),
            })?
            .clone();

        match outcome {
            Some(Ok(status)) => Ok(status),
            Some(Err(message)) => Err(ProcessError::WaitFailed {
                pid: self.pid,
                message,
            }),
            None => Err(ProcessError::WaitFailed {
                pid: self.pid,
                message: "exit status missing after wait completion".to_string(),
            }),
        }
    }

    /// Waits for the leader process to exit while concurrently draining `stdout`/`stderr`,
    /// then bounds post-exit pipe draining to `drain_timeout.clamp(100ms, 500ms)`.
    ///
    /// Prevents daemonized descendants that inherited stdout/stderr file descriptors from
    /// hanging the caller indefinitely.
    pub async fn wait_with_bounded_output(
        mut self,
        drain_timeout: Duration,
    ) -> Result<BoundedOutput, ProcessError> {
        let bounded_drain = drain_timeout.clamp(MIN_PIPE_DRAIN_TIMEOUT, MAX_PIPE_DRAIN_TIMEOUT);
        // Close stdin first so children reading until EOF do not block waiting on parent input.
        drop(self.stdin.take());

        let stdout_buf = Arc::new(Mutex::new((Vec::new(), false)));
        let stderr_buf = Arc::new(Mutex::new((Vec::new(), false)));
        let stdout_task = self
            .stdout
            .take()
            .map(|pipe| spawn_pipe_reader(pipe, Arc::clone(&stdout_buf)));
        let stderr_task = self
            .stderr
            .take()
            .map(|pipe| spawn_pipe_reader(pipe, Arc::clone(&stderr_buf)));

        let status = self.wait().await?;
        let deadline = Instant::now() + bounded_drain;

        let (stdout_res, stderr_res) = tokio::join!(
            finish_pipe_drain(stdout_task, stdout_buf, deadline, self.pid, "stdout"),
            finish_pipe_drain(stderr_task, stderr_buf, deadline, self.pid, "stderr"),
        );

        let (stdout, stdout_truncated) = stdout_res?;
        let (stderr, stderr_truncated) = stderr_res?;

        Ok(BoundedOutput {
            status,
            stdout,
            stderr,
            output_truncated: stdout_truncated || stderr_truncated,
        })
    }
}

fn spawn_pipe_reader<R>(
    mut reader: R,
    buffer: Arc<Mutex<(Vec<u8>, bool)>>,
) -> JoinHandle<Result<(), io::Error>>
where
    R: AsyncRead + Unpin + Send + 'static,
{
    tokio::spawn(async move {
        let mut chunk = [0u8; 4096];
        loop {
            let bytes_read = reader.read(&mut chunk).await?;
            if bytes_read == 0 {
                return Ok(());
            }
            let mut guard = buffer.lock().unwrap_or_else(PoisonError::into_inner);
            let remaining_cap = MAX_CAPTURED_STREAM_BYTES.saturating_sub(guard.0.len());
            if bytes_read <= remaining_cap {
                guard.0.extend_from_slice(&chunk[..bytes_read]);
            } else {
                if remaining_cap > 0 {
                    guard.0.extend_from_slice(&chunk[..remaining_cap]);
                }
                // Continue draining the OS pipe so the child never deadlocks on a full pipe buffer,
                // while discarding bytes past MAX_CAPTURED_STREAM_BYTES and marking truncated.
                guard.1 = true;
            }
        }
    })
}

async fn finish_pipe_drain(
    handle: Option<JoinHandle<Result<(), io::Error>>>,
    buffer: Arc<Mutex<(Vec<u8>, bool)>>,
    deadline: Instant,
    pid: u32,
    stream: &'static str,
) -> Result<(Vec<u8>, bool), ProcessError> {
    let Some(mut handle) = handle else {
        return Ok((Vec::new(), false));
    };

    let remaining = deadline.saturating_duration_since(Instant::now());
    let outcome = if remaining.is_zero() {
        if handle.is_finished() {
            Ok((&mut handle).await)
        } else {
            Err(())
        }
    } else {
        tokio::time::timeout(remaining, &mut handle)
            .await
            .map_err(|_| ())
    };

    let timed_out = match outcome {
        Ok(Ok(Ok(()))) => false,
        Ok(Ok(Err(source))) => {
            return Err(ProcessError::PipeReadFailed {
                pid,
                stream,
                source,
            });
        }
        Ok(Err(_)) => true,
        Err(()) => {
            handle.abort();
            let _ = handle.await;
            true
        }
    };

    let (bytes, cap_exceeded) = {
        let mut guard = buffer.lock().unwrap_or_else(PoisonError::into_inner);
        (std::mem::take(&mut guard.0), guard.1)
    };
    Ok((bytes, timed_out || cap_exceeded))
}

/// Injectable process lifecycle seam for downstream runtime crates.
pub trait ProcessSpawner: Send + Sync {
    fn spawn(&self, spec: ManagedSpawnSpec) -> Result<ManagedChild, ProcessError>;

    fn kill<'a>(
        &'a self,
        child: &'a ManagedChild,
        grace: Option<Duration>,
    ) -> BoxFuture<'a, Result<(), ProcessError>>;

    fn reap_all<'a>(&'a self, grace: Option<Duration>) -> BoxFuture<'a, Result<(), ProcessError>>;
}

#[derive(Debug, Clone)]
struct TrackedEntry {
    pid: u32,
    pgid: Option<u32>,
    spawn_token: String,
    exit_rx: ExitReceiver,
}

#[derive(Debug, Default)]
struct RegistryInner {
    active: BTreeMap<u32, TrackedEntry>,
    #[cfg(unix)]
    posix_pgids: BTreeMap<u32, String>,
    #[cfg(windows)]
    windows_jobs: BTreeMap<u32, (String, Arc<sys::JobObject>)>,
}

#[derive(Debug, Default)]
struct RegistryState {
    inner: Mutex<RegistryInner>,
}

impl RegistryState {
    fn lock_inner(&self) -> MutexGuard<'_, RegistryInner> {
        self.inner.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// Tracks managed child processes and surviving orphan process groups / Win32 Job Objects.
///
/// Cloning shares the same underlying registry state. All async methods release internal
/// mutexes strictly before awaiting OS exit polling or process signaling.
#[derive(Debug, Clone, Default)]
pub struct ProcessRegistry {
    state: Arc<RegistryState>,
}

impl ProcessRegistry {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Spawns a child process directly (`shell: false`) in an isolated POSIX process group
    /// or Win32 Job Object and registers it for lifecycle supervision.
    pub fn spawn(&self, spec: ManagedSpawnSpec) -> Result<ManagedChild, ProcessError> {
        validate_spawn_spec(&spec)?;
        let runtime =
            tokio::runtime::Handle::try_current().map_err(|_| ProcessError::RuntimeUnavailable)?;

        #[cfg(windows)]
        let job = Arc::new(sys::JobObject::new_kill_on_close()?);

        let mut cmd = Command::new(&spec.command);
        cmd.args(&spec.args);

        if spec.clear_env {
            cmd.env_clear();
        }
        if spec.non_interactive {
            cmd.envs(non_interactive_env());
        }
        cmd.envs(&spec.env);

        if let Some(cwd) = &spec.cwd {
            cmd.current_dir(cwd);
        }

        cmd.stdin(Stdio::from(spec.stdio.stdin));
        cmd.stdout(Stdio::from(spec.stdio.stdout));
        cmd.stderr(Stdio::from(spec.stdio.stderr));

        #[cfg(unix)]
        {
            // Place each child in a detached process group (PGID == child PID) so descendants
            // can be signaled and reaped as a single tree even if the leader exits early.
            cmd.process_group(0);
        }

        #[cfg(windows)]
        {
            cmd.creation_flags(sys::WINDOWS_CREATION_FLAGS);
        }

        let mut child = cmd.spawn().map_err(|source| ProcessError::SpawnFailed {
            command: spec.command.clone(),
            source,
        })?;

        let pid = child.id().ok_or_else(|| ProcessError::MissingPid {
            command: spec.command.clone(),
        })?;

        #[cfg(windows)]
        if let Some(raw_handle) = child.raw_handle()
            && let Err(err) = job.assign_process(raw_handle.cast())
            && sys::is_process_alive(pid)
        {
            let _ = child.start_kill();
            return Err(err);
        }

        #[cfg(unix)]
        let pgid = Some(pid);
        #[cfg(windows)]
        let pgid = None;

        let stdin = child.stdin.take();
        let stdout = child.stdout.take();
        let stderr = child.stderr.take();

        let incarnation = capture_incarnation(pid, pgid, &spec.command);
        let spawn_token = incarnation.spawn_token.clone();
        let (exit_tx, exit_rx) = watch::channel(None);

        // Register BEFORE starting the reaper task so fast-exiting children always find their entry.
        {
            let mut inner = self.state.lock_inner();
            inner.active.insert(
                pid,
                TrackedEntry {
                    pid,
                    pgid,
                    spawn_token: spawn_token.clone(),
                    exit_rx: exit_rx.clone(),
                },
            );
            #[cfg(unix)]
            {
                inner.posix_pgids.insert(pid, spawn_token.clone());
            }
            #[cfg(windows)]
            {
                inner
                    .windows_jobs
                    .insert(pid, (spawn_token.clone(), Arc::clone(&job)));
            }
        }

        let weak_state = Arc::downgrade(&self.state);
        runtime.spawn(async move {
            let outcome = child.wait().await.map_err(|err| err.to_string());

            // Update registry BEFORE publishing exit status so callers awaiting `child.wait()`
            // immediately observe updated `active_count()` without a scheduling race.
            if let Some(state) = weak_state.upgrade() {
                let mut inner = state.lock_inner();
                let is_same_or_absent = match inner.active.get(&pid) {
                    Some(entry) if entry.spawn_token == spawn_token => {
                        inner.active.remove(&pid);
                        true
                    }
                    Some(_) => false,
                    None => true,
                };
                // Retain the PGID / Job Object when descendants outlive the leader so `reap_all` can still reap them.
                if is_same_or_absent {
                    #[cfg(unix)]
                    if inner
                        .posix_pgids
                        .get(&pid)
                        .is_some_and(|tok| tok == &spawn_token)
                        && !sys::is_process_group_alive(pid)
                    {
                        inner.posix_pgids.remove(&pid);
                    }
                    #[cfg(windows)]
                    if inner.windows_jobs.get(&pid).is_some_and(|(tok, tracked)| {
                        tok == &spawn_token && Arc::ptr_eq(tracked, &job)
                    }) && !job.has_active_processes()
                    {
                        inner.windows_jobs.remove(&pid);
                    }
                }
            }

            let _ = exit_tx.send(Some(outcome));
        });

        Ok(ManagedChild {
            pid,
            pgid,
            incarnation,
            exit_rx,
            stdin,
            stdout,
            stderr,
        })
    }

    /// Spawns a managed child process off Tokio worker threads so blocking path
    /// canonicalization and OS incarnation probing never stall the async runtime.
    pub async fn spawn_async(&self, spec: ManagedSpawnSpec) -> Result<ManagedChild, ProcessError> {
        let registry = self.clone();
        tokio::task::spawn_blocking(move || registry.spawn(spec))
            .await
            .map_err(|err| ProcessError::SpawnFailed {
                command: "spawn_blocking".to_owned(),
                source: io::Error::other(err.to_string()),
            })?
    }

    /// Number of tracked children whose leader process has not yet exited.
    #[must_use]
    pub fn active_count(&self) -> usize {
        self.state.lock_inner().active.len()
    }

    /// Number of tracked POSIX process groups (including surviving orphan groups after leader exit)
    /// or tracked Win32 Job Objects.
    #[must_use]
    pub fn tracked_pgid_count(&self) -> usize {
        #[cfg(unix)]
        {
            self.state.lock_inner().posix_pgids.len()
        }
        #[cfg(windows)]
        {
            self.state.lock_inner().windows_jobs.len()
        }
    }

    /// Terminates `child` and its entire descendant tree, escalating from `SIGTERM` to `SIGKILL`
    /// on POSIX after `grace` (default `2_000 ms`) or terminating the Win32 Job Object on Windows.
    ///
    /// Safe no-op if `child` was already reaped or if its PID is now occupied by a different
    /// `spawn_token`, preventing PID-reuse kills against unrelated processes.
    pub async fn kill(
        &self,
        child: &ManagedChild,
        grace: Option<Duration>,
    ) -> Result<(), ProcessError> {
        let grace = grace.unwrap_or(DEFAULT_KILL_GRACE);
        let pid = child.pid();
        let child_token = &child.incarnation().spawn_token;
        let target = {
            let inner = self.state.lock_inner();
            if let Some(entry) = inner.active.get(&pid) {
                if &entry.spawn_token != child_token {
                    return Ok(());
                }
                Some((
                    entry.pid,
                    entry.pgid,
                    Some(entry.exit_rx.clone()),
                    Some(entry.spawn_token.clone()),
                    true,
                ))
            } else {
                #[cfg(unix)]
                let is_matching_orphan = inner
                    .posix_pgids
                    .get(&child.pgid().unwrap_or(pid))
                    .is_some_and(|tok| tok == child_token);
                #[cfg(windows)]
                let is_matching_orphan = inner
                    .windows_jobs
                    .get(&pid)
                    .is_some_and(|(tok, _)| tok == child_token);

                if is_matching_orphan {
                    Some((
                        pid,
                        child.pgid(),
                        Some(child.exit_rx.clone()),
                        Some(child_token.clone()),
                        false,
                    ))
                } else {
                    None
                }
            }
        };

        let Some((target_pid, target_pgid, exit_rx, expected_token, allow_leader_fallback)) =
            target
        else {
            return Ok(());
        };

        self.kill_tracked(
            target_pid,
            target_pgid,
            exit_rx,
            expected_token,
            allow_leader_fallback,
            grace,
        )
        .await
    }

    /// Terminates a tracked child or tracked orphan process group / Win32 Job Object by PID.
    ///
    /// Untracked PIDs are ignored as a safe no-op and are never signaled.
    pub async fn kill_by_pid(&self, pid: u32, grace: Option<Duration>) -> Result<(), ProcessError> {
        let grace = grace.unwrap_or(DEFAULT_KILL_GRACE);
        let target = {
            let inner = self.state.lock_inner();
            if let Some(entry) = inner.active.get(&pid) {
                Some((
                    entry.pid,
                    entry.pgid,
                    Some(entry.exit_rx.clone()),
                    Some(entry.spawn_token.clone()),
                    true,
                ))
            } else {
                #[cfg(unix)]
                let orphan_token = inner.posix_pgids.get(&pid).cloned();
                #[cfg(windows)]
                let orphan_token = inner.windows_jobs.get(&pid).map(|(tok, _)| tok.clone());

                if let Some(tok) = orphan_token {
                    #[cfg(unix)]
                    let pgid = Some(pid);
                    #[cfg(windows)]
                    let pgid = None;
                    Some((pid, pgid, None, Some(tok), false))
                } else {
                    None
                }
            }
        };

        let Some((target_pid, pgid, exit_rx, expected_token, allow_leader_fallback)) = target
        else {
            return Ok(());
        };

        self.kill_tracked(
            target_pid,
            pgid,
            exit_rx,
            expected_token,
            allow_leader_fallback,
            grace,
        )
        .await
    }

    /// Reaps every tracked active child AND every surviving orphan process group / Win32 Job Object.
    pub async fn reap_all(&self, grace: Option<Duration>) -> Result<(), ProcessError> {
        let grace = grace.unwrap_or(DEFAULT_KILL_GRACE);

        #[cfg(unix)]
        let (active_entries, orphan_pgids) = {
            let inner = self.state.lock_inner();
            let active_entries: Vec<TrackedEntry> = inner.active.values().cloned().collect();
            let active_pids: BTreeSet<u32> = active_entries.iter().map(|e| e.pid).collect();
            let orphan_pgids: Vec<(u32, String)> = inner
                .posix_pgids
                .iter()
                .filter(|(pgid, _)| !active_pids.contains(pgid))
                .map(|(pgid, tok)| (*pgid, tok.clone()))
                .collect();
            (active_entries, orphan_pgids)
        };

        #[cfg(windows)]
        let (active_entries, orphan_jobs) = {
            let inner = self.state.lock_inner();
            let active_entries: Vec<TrackedEntry> = inner.active.values().cloned().collect();
            let active_pids: BTreeSet<u32> = active_entries.iter().map(|e| e.pid).collect();
            let orphan_jobs: Vec<(u32, String, Arc<sys::JobObject>)> = inner
                .windows_jobs
                .iter()
                .filter(|(pid, _)| !active_pids.contains(pid))
                .map(|(pid, (tok, job))| (*pid, tok.clone(), Arc::clone(job)))
                .collect();
            (active_entries, orphan_jobs)
        };

        let mut tasks = JoinSet::new();
        for entry in active_entries {
            let registry = self.clone();
            tasks.spawn(async move {
                registry
                    .kill_tracked(
                        entry.pid,
                        entry.pgid,
                        Some(entry.exit_rx),
                        Some(entry.spawn_token),
                        true,
                        grace,
                    )
                    .await
            });
        }

        #[cfg(unix)]
        for (pgid, orphan_tok) in orphan_pgids {
            let state = Arc::clone(&self.state);
            tasks.spawn(async move {
                let res = if sys::is_process_group_alive(pgid) {
                    sys::kill_process_group(pgid, None, grace, None).await
                } else {
                    Ok(())
                };
                if !sys::is_process_group_alive(pgid) {
                    let mut inner = state.lock_inner();
                    if inner.posix_pgids.get(&pgid) == Some(&orphan_tok) {
                        inner.posix_pgids.remove(&pgid);
                    }
                }
                res
            });
        }

        #[cfg(windows)]
        for (pid, orphan_tok, job) in orphan_jobs {
            let state = Arc::clone(&self.state);
            tasks.spawn(async move {
                let res = job.terminate(1);
                let mut inner = state.lock_inner();
                if inner
                    .windows_jobs
                    .get(&pid)
                    .is_some_and(|(tok, _)| tok == &orphan_tok)
                {
                    inner.windows_jobs.remove(&pid);
                }
                res
            });
        }

        let mut first_err: Option<ProcessError> = None;
        while let Some(joined) = tasks.join_next().await {
            match joined {
                Ok(Ok(())) => {}
                Ok(Err(err)) => {
                    if first_err.is_none() {
                        first_err = Some(err);
                    }
                }
                Err(join_err) => {
                    if first_err.is_none() {
                        first_err = Some(ProcessError::WaitFailed {
                            pid: 0,
                            message: join_err.to_string(),
                        });
                    }
                }
            }
        }

        if let Some(err) = first_err {
            return Err(err);
        }
        Ok(())
    }

    async fn kill_tracked(
        &self,
        pid: u32,
        pgid: Option<u32>,
        exit_rx: Option<ExitReceiver>,
        expected_token: Option<String>,
        allow_leader_fallback: bool,
        grace: Duration,
    ) -> Result<(), ProcessError> {
        #[cfg(unix)]
        let result = {
            let target_pgid = pgid.unwrap_or(pid);
            let leader_pid = allow_leader_fallback.then_some(pid);
            sys::kill_process_group(target_pgid, leader_pid, grace, exit_rx.as_ref()).await
        };

        #[cfg(windows)]
        let result = {
            let _ = (pgid, allow_leader_fallback);
            let job = {
                let inner = self.state.lock_inner();
                inner.windows_jobs.get(&pid).and_then(|(tok, job)| {
                    if expected_token.as_deref().is_none_or(|exp| exp == tok) {
                        Some(Arc::clone(job))
                    } else {
                        None
                    }
                })
            };
            let term_res = if let Some(job) = job {
                job.terminate(1)
            } else {
                // Concurrent reap or token replacement already dropped the Job Object; never fall back to raw PID signaling.
                Ok(())
            };
            if let Some(mut rx) = exit_rx {
                let _ = tokio::time::timeout(
                    sys::bounded_force_kill_wait(grace),
                    rx.wait_for(Option::is_some),
                )
                .await;
            }
            term_res
        };

        {
            let mut inner = self.state.lock_inner();
            let is_same_or_absent = match inner.active.get(&pid) {
                Some(entry) => {
                    if expected_token.as_deref() == Some(entry.spawn_token.as_str()) {
                        inner.active.remove(&pid);
                        true
                    } else {
                        false
                    }
                }
                None => true,
            };
            if is_same_or_absent {
                #[cfg(unix)]
                {
                    let target_pgid = pgid.unwrap_or(pid);
                    let token_matches = inner
                        .posix_pgids
                        .get(&target_pgid)
                        .is_some_and(|tok| expected_token.as_deref().is_none_or(|exp| exp == tok));
                    if token_matches && !sys::is_process_group_alive(target_pgid) {
                        inner.posix_pgids.remove(&target_pgid);
                    }
                }
                #[cfg(windows)]
                {
                    let token_matches = inner.windows_jobs.get(&pid).is_some_and(|(tok, _)| {
                        expected_token.as_deref().is_none_or(|exp| exp == tok)
                    });
                    if token_matches {
                        inner.windows_jobs.remove(&pid);
                    }
                }
            }
        }

        result
    }

    /// Returns a [`RegistrySpawner`] adapter backed by this registry.
    #[must_use]
    pub fn spawner(&self) -> RegistrySpawner {
        RegistrySpawner(self.clone())
    }
}

impl ProcessSpawner for ProcessRegistry {
    fn spawn(&self, spec: ManagedSpawnSpec) -> Result<ManagedChild, ProcessError> {
        Self::spawn(self, spec)
    }

    fn kill<'a>(
        &'a self,
        child: &'a ManagedChild,
        grace: Option<Duration>,
    ) -> BoxFuture<'a, Result<(), ProcessError>> {
        Box::pin(Self::kill(self, child, grace))
    }

    fn reap_all<'a>(&'a self, grace: Option<Duration>) -> BoxFuture<'a, Result<(), ProcessError>> {
        Box::pin(Self::reap_all(self, grace))
    }
}

/// Thin adapter wrapping [`ProcessRegistry`] as a [`ProcessSpawner`].
#[derive(Debug, Clone)]
pub struct RegistrySpawner(ProcessRegistry);

impl ProcessSpawner for RegistrySpawner {
    fn spawn(&self, spec: ManagedSpawnSpec) -> Result<ManagedChild, ProcessError> {
        self.0.spawn(spec)
    }

    fn kill<'a>(
        &'a self,
        child: &'a ManagedChild,
        grace: Option<Duration>,
    ) -> BoxFuture<'a, Result<(), ProcessError>> {
        Box::pin(self.0.kill(child, grace))
    }

    fn reap_all<'a>(&'a self, grace: Option<Duration>) -> BoxFuture<'a, Result<(), ProcessError>> {
        Box::pin(self.0.reap_all(grace))
    }
}

/// Adapts a [`ProcessRegistry`] into a [`RegistrySpawner`] for injection into downstream crates.
#[must_use]
pub fn create_process_spawner(registry: &ProcessRegistry) -> RegistrySpawner {
    registry.spawner()
}

fn validate_spawn_spec(spec: &ManagedSpawnSpec) -> Result<(), ProcessError> {
    if spec.command.trim().is_empty() {
        return Err(ProcessError::InvalidCommand {
            reason: "command must not be empty".to_string(),
        });
    }
    if spec.command.contains('\0') {
        return Err(ProcessError::InvalidCommand {
            reason: "command must not contain NUL bytes".to_string(),
        });
    }

    for (index, arg) in spec.args.iter().enumerate() {
        if arg.contains('\0') {
            return Err(ProcessError::InvalidArgument {
                index,
                reason: "argument must not contain NUL bytes".to_string(),
            });
        }
    }

    if let Some(cwd) = &spec.cwd
        && cwd.as_os_str().as_encoded_bytes().contains(&0)
    {
        return Err(ProcessError::InvalidWorkingDir {
            reason: "working directory must not contain NUL bytes".to_string(),
        });
    }

    for (key, value) in &spec.env {
        if key.is_empty() || key.contains('\0') || key.contains('=') {
            return Err(ProcessError::InvalidEnv {
                key: key.clone(),
                reason: "environment variable name must be non-empty and free of NUL or `=`"
                    .to_string(),
            });
        }
        if value.contains('\0') {
            return Err(ProcessError::InvalidEnv {
                key: key.clone(),
                reason: "environment variable value must not contain NUL bytes".to_string(),
            });
        }
    }

    Ok(())
}

fn capture_incarnation(pid: u32, pgid: Option<u32>, command: &str) -> ProcessIncarnation {
    let fallback_executable =
        std::fs::canonicalize(command).unwrap_or_else(|_| PathBuf::from(command));
    let fallback_started_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis().min(u128::from(u64::MAX)) as u64)
        .unwrap_or(0);

    let (executable, started_at_unix_ms) = match sys::probe_process_identity(pid) {
        Ok(Some(identity)) => (identity.executable, identity.started_at_unix_ms),
        Ok(None) | Err(_) => (fallback_executable, fallback_started_at),
    };

    ProcessIncarnation {
        pid,
        pgid,
        executable,
        started_at_unix_ms,
        spawn_token: Uuid::new_v4().to_string(),
    }
}

#[cfg(all(test, unix))]
#[allow(clippy::expect_used, clippy::unwrap_used)]
mod tests {
    use std::time::Duration;

    use tokio::sync::watch;
    use tokio::time::sleep;

    use super::{ManagedChild, ManagedSpawnSpec, ProcessRegistry, StdioConfig};
    use crate::incarnation::is_process_alive;

    #[tokio::test]
    async fn stale_child_handle_with_mismatched_spawn_token_does_not_kill_current_occupant() {
        let registry = ProcessRegistry::new();
        let occupant = registry
            .spawn(ManagedSpawnSpec::new("/bin/sleep", ["30"]).with_stdio(StdioConfig::null()))
            .expect("spawn current occupant");
        let pid = occupant.pid();

        let mut stale_incarnation = occupant.incarnation().clone();
        stale_incarnation.spawn_token = "stale-previous-token".to_string();
        let (_stale_tx, stale_rx) = watch::channel(None);
        let stale_handle = ManagedChild {
            pid,
            pgid: occupant.pgid(),
            incarnation: stale_incarnation,
            exit_rx: stale_rx,
            stdin: None,
            stdout: None,
            stderr: None,
        };

        registry
            .kill(&stale_handle, Some(Duration::from_millis(100)))
            .await
            .expect("stale kill must be a safe no-op");
        sleep(Duration::from_millis(100)).await;

        assert!(
            is_process_alive(pid),
            "current occupant must remain alive when stale handle spawn_token mismatches"
        );
        assert_eq!(registry.active_count(), 1);

        registry
            .kill(&occupant, Some(Duration::from_millis(100)))
            .await
            .expect("kill real occupant");
        assert_eq!(registry.active_count(), 0);
        assert_eq!(registry.tracked_pgid_count(), 0);

        // Also verify orphan-table `spawn_token` guard: when occupant leader exits leaving an
        // orphan grandchild in `posix_pgids`, a stale handle with mismatched `spawn_token`
        // must NOT reap that orphan group.
        let orphan_owner = registry
            .spawn(
                ManagedSpawnSpec::new("/bin/sh", ["-c", "/bin/sleep 30 >/dev/null 2>&1 & exit 0"])
                    .with_stdio(StdioConfig::null()),
            )
            .expect("spawn orphan-producing leader");
        let orphan_pgid = orphan_owner.pid();
        let _ = orphan_owner.wait().await.expect("leader exits 0");
        sleep(Duration::from_millis(50)).await;
        assert_eq!(registry.active_count(), 0);
        assert_eq!(registry.tracked_pgid_count(), 1);

        let mut stale_orphan_inc = orphan_owner.incarnation().clone();
        stale_orphan_inc.spawn_token = "stale-orphan-token".to_string();
        let (_tx2, rx2) = watch::channel(None);
        let stale_orphan_handle = ManagedChild {
            pid: orphan_pgid,
            pgid: orphan_owner.pgid(),
            incarnation: stale_orphan_inc,
            exit_rx: rx2,
            stdin: None,
            stdout: None,
            stderr: None,
        };
        registry
            .kill(&stale_orphan_handle, Some(Duration::from_millis(100)))
            .await
            .expect("mismatched token orphan kill must be a no-op");
        assert_eq!(
            registry.tracked_pgid_count(),
            1,
            "orphan PGID must survive stale handle kill"
        );

        registry
            .kill(&orphan_owner, Some(Duration::from_millis(100)))
            .await
            .expect("matching handle reaps orphan group");
        assert_eq!(registry.tracked_pgid_count(), 0);
    }
}
