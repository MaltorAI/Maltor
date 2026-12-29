use std::collections::BTreeMap;
use std::future::Future;
use std::path::PathBuf;
use std::pin::Pin;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

pub use maltor_process::NON_INTERACTIVE_ENV_OVERRIDES as NON_INTERACTIVE_GIT_ENV;
use maltor_process::{
    DEFAULT_PIPE_DRAIN_TIMEOUT, MAX_CAPTURED_STREAM_BYTES, ManagedSpawnSpec, ProcessRegistry,
    ProcessSpawner, StdioConfig, StdioStream,
};
use tokio::io::{AsyncRead, AsyncReadExt};
use tokio::task::JoinHandle;

use crate::git::errors::GitError;

pub const DEFAULT_GIT_TIMEOUT: Duration = Duration::from_secs(30);
pub const MAX_GIT_OUTPUT_BYTES: usize = MAX_CAPTURED_STREAM_BYTES;

#[derive(Debug, Clone)]
pub struct GitCommandSpec {
    pub program: String,
    pub args: Vec<String>,
    pub cwd: PathBuf,
    pub env: BTreeMap<String, String>,
    pub timeout: Duration,
}

impl GitCommandSpec {
    pub fn display_command(&self) -> String {
        if self.args.is_empty() {
            self.program.clone()
        } else {
            format!("{} {}", self.program, self.args.join(" "))
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GitCommandOutput {
    pub exit_code: i32,
    pub stdout: String,
    pub stderr: String,
}

/// Injectable subprocess seam allowing `maltor-daemon-core` to delegate process-group management
/// to `maltor-process` while remaining independently testable.
pub trait GitCommandRunner: Send + Sync {
    fn run<'a>(
        &'a self,
        spec: GitCommandSpec,
    ) -> Pin<Box<dyn Future<Output = Result<GitCommandOutput, GitError>> + Send + 'a>>;
}

/// Default production [`GitCommandRunner`] backed by [`maltor_process::ProcessSpawner`]
/// so timed-out `git` commands and any hook-spawned descendant trees are reaped via
/// POSIX process groups (`killpg`) or Win32 Job Objects, with bounded post-exit pipe drain.
#[derive(Clone)]
pub struct ManagedProcessGitRunner {
    spawner: Arc<dyn ProcessSpawner>,
    kill_grace: Duration,
}

impl Default for ManagedProcessGitRunner {
    fn default() -> Self {
        Self::new(Arc::new(ProcessRegistry::new()))
    }
}

impl ManagedProcessGitRunner {
    #[must_use]
    pub fn new(spawner: Arc<dyn ProcessSpawner>) -> Self {
        Self {
            spawner,
            kill_grace: Duration::from_millis(200),
        }
    }

    #[must_use]
    pub const fn with_kill_grace(mut self, kill_grace: Duration) -> Self {
        self.kill_grace = kill_grace;
        self
    }
}

#[derive(Default)]
struct BoundedStreamBuffer {
    bytes: Vec<u8>,
    truncated: bool,
}

fn spawn_bounded_reader<R>(
    pipe: Option<R>,
    max_bytes: usize,
) -> (
    JoinHandle<Result<(), std::io::Error>>,
    Arc<Mutex<BoundedStreamBuffer>>,
)
where
    R: AsyncRead + Unpin + Send + 'static,
{
    let buffer = Arc::new(Mutex::new(BoundedStreamBuffer::default()));
    let buffer_writer = Arc::clone(&buffer);
    let handle = tokio::spawn(async move {
        let Some(mut pipe) = pipe else {
            return Ok(());
        };
        let mut chunk = [0u8; 4096];
        loop {
            let bytes_read = pipe.read(&mut chunk).await?;
            if bytes_read == 0 {
                return Ok(());
            }
            let mut guard = buffer_writer.lock().unwrap_or_else(PoisonError::into_inner);
            let remaining_cap = max_bytes.saturating_sub(guard.bytes.len());
            if bytes_read <= remaining_cap {
                guard.bytes.extend_from_slice(&chunk[..bytes_read]);
            } else {
                if remaining_cap > 0 {
                    guard.bytes.extend_from_slice(&chunk[..remaining_cap]);
                }
                // Continue draining the OS pipe so the child never deadlocks on a full pipe buffer.
                guard.truncated = true;
            }
        }
    });
    (handle, buffer)
}

async fn abort_and_join(handle: JoinHandle<Result<(), std::io::Error>>) {
    handle.abort();
    let _ = handle.await;
}

async fn finish_bounded_reader(
    mut handle: JoinHandle<Result<(), std::io::Error>>,
    buffer: Arc<Mutex<BoundedStreamBuffer>>,
    stream: &'static str,
    drain_timeout: Duration,
    max_bytes: usize,
) -> Result<Vec<u8>, GitError> {
    match tokio::time::timeout(drain_timeout, &mut handle).await {
        Ok(Ok(Ok(()))) => {}
        Ok(Ok(Err(err))) => return Err(GitError::Io(err)),
        Ok(Err(err)) => {
            return Err(GitError::UnexpectedOutput {
                reason: format!("{stream} reader task panicked: {err}"),
            });
        }
        Err(_) => {
            // Abort and await so a stalled reader never outlives the call holding the pipe FD.
            handle.abort();
            let _ = handle.await;
        }
    }

    let mut guard = buffer.lock().unwrap_or_else(PoisonError::into_inner);
    if guard.truncated {
        return Err(GitError::UnexpectedOutput {
            reason: format!("{stream} output exceeded {max_bytes} byte limit"),
        });
    }
    Ok(std::mem::take(&mut guard.bytes))
}

impl GitCommandRunner for ManagedProcessGitRunner {
    fn run<'a>(
        &'a self,
        spec: GitCommandSpec,
    ) -> Pin<Box<dyn Future<Output = Result<GitCommandOutput, GitError>> + Send + 'a>> {
        Box::pin(async move {
            let display_cmd = spec.display_command();
            let spawn_spec = ManagedSpawnSpec::new(spec.program, spec.args)
                .with_cwd(spec.cwd)
                .with_non_interactive(true)
                .with_envs(spec.env)
                .with_stdio(StdioConfig {
                    stdin: StdioStream::Null,
                    stdout: StdioStream::Piped,
                    stderr: StdioStream::Piped,
                });

            let spawner = Arc::clone(&self.spawner);
            let mut child = tokio::task::spawn_blocking(move || spawner.spawn(spawn_spec))
                .await
                .map_err(|err| GitError::Io(std::io::Error::other(err.to_string())))?
                .map_err(|err| GitError::Io(std::io::Error::other(err.to_string())))?;

            let (stdout_task, stdout_buf) =
                spawn_bounded_reader(child.take_stdout(), MAX_GIT_OUTPUT_BYTES);
            let (stderr_task, stderr_buf) =
                spawn_bounded_reader(child.take_stderr(), MAX_GIT_OUTPUT_BYTES);

            let status = match tokio::time::timeout(spec.timeout, child.wait()).await {
                Ok(Ok(status)) => status,
                Ok(Err(err)) => {
                    let _ = self.spawner.kill(&child, Some(self.kill_grace)).await;
                    tokio::join!(abort_and_join(stdout_task), abort_and_join(stderr_task));
                    return Err(GitError::Io(std::io::Error::other(err.to_string())));
                }
                Err(_) => {
                    let _ = self.spawner.kill(&child, Some(self.kill_grace)).await;
                    tokio::join!(abort_and_join(stdout_task), abort_and_join(stderr_task));
                    return Err(GitError::Timeout {
                        command: display_cmd,
                        timeout: spec.timeout,
                    });
                }
            };

            let (stdout_res, stderr_res) = tokio::join!(
                finish_bounded_reader(
                    stdout_task,
                    stdout_buf,
                    "stdout",
                    DEFAULT_PIPE_DRAIN_TIMEOUT,
                    MAX_GIT_OUTPUT_BYTES,
                ),
                finish_bounded_reader(
                    stderr_task,
                    stderr_buf,
                    "stderr",
                    DEFAULT_PIPE_DRAIN_TIMEOUT,
                    MAX_GIT_OUTPUT_BYTES,
                ),
            );
            let stdout_bytes = stdout_res?;
            let stderr_bytes = stderr_res?;

            Ok(GitCommandOutput {
                exit_code: status.code().unwrap_or(-1),
                stdout: String::from_utf8_lossy(&stdout_bytes).into_owned(),
                stderr: String::from_utf8_lossy(&stderr_bytes).into_owned(),
            })
        })
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn managed_process_git_runner_reaps_timed_out_subprocess_tree() {
        let temp = tempfile::tempdir().unwrap();
        let registry = Arc::new(ProcessRegistry::new());
        let runner = ManagedProcessGitRunner::new(registry.clone())
            .with_kill_grace(Duration::from_millis(100));
        let (program, args) = if cfg!(windows) {
            (
                "cmd".to_owned(),
                vec!["/C".to_owned(), "ping -n 10 127.0.0.1".to_owned()],
            )
        } else {
            (
                "/bin/sh".to_owned(),
                vec!["-c".to_owned(), "sleep 30 & wait".to_owned()],
            )
        };

        let err = runner
            .run(GitCommandSpec {
                program,
                args,
                cwd: temp.path().to_path_buf(),
                env: BTreeMap::new(),
                timeout: Duration::from_millis(120),
            })
            .await
            .expect_err("hung command tree must time out and be reaped");

        assert!(matches!(err, GitError::Timeout { .. }));
        assert_eq!(registry.active_count(), 0);
        assert_eq!(registry.tracked_pgid_count(), 0);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn managed_runner_bounds_oversized_output_and_aborts_stalled_pipe_drains() {
        let temp = tempfile::tempdir().unwrap();
        let runner = ManagedProcessGitRunner::default();

        // Output exceeding MAX_GIT_OUTPUT_BYTES must drain without deadlock and fail closed.
        let err = runner
            .run(GitCommandSpec {
                program: "/bin/sh".to_owned(),
                args: vec![
                    "-c".to_owned(),
                    format!("head -c {} /dev/zero", MAX_GIT_OUTPUT_BYTES + 4096),
                ],
                cwd: temp.path().to_path_buf(),
                env: BTreeMap::new(),
                timeout: Duration::from_secs(5),
            })
            .await
            .expect_err("oversized stdout must fail closed");
        assert!(
            matches!(err, GitError::UnexpectedOutput { .. }),
            "expected GitError::UnexpectedOutput, got {err:?}"
        );

        // Post-exit lingering descendant holding stdout open must abort at DEFAULT_PIPE_DRAIN_TIMEOUT.
        let started = std::time::Instant::now();
        let out = runner
            .run(GitCommandSpec {
                program: "/bin/sh".to_owned(),
                args: vec![
                    "-c".to_owned(),
                    "printf 'PARTIAL_OK\\n'; (sleep 2) & exit 0".to_owned(),
                ],
                cwd: temp.path().to_path_buf(),
                env: BTreeMap::new(),
                timeout: Duration::from_secs(5),
            })
            .await
            .expect("drain test should return partial output");
        let elapsed = started.elapsed();
        assert_eq!(out.exit_code, 0);
        assert!(
            out.stdout.contains("PARTIAL_OK"),
            "expected captured partial stdout, got {:?}",
            out.stdout
        );
        assert!(
            elapsed < Duration::from_millis(1200),
            "drain hung past DEFAULT_PIPE_DRAIN_TIMEOUT ({elapsed:?})"
        );
    }
}
