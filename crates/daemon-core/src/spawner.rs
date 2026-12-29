//! Bridges `maltor-process` (`ProcessRegistry`) to `maltor-agents` (`ProcessSpawner`).

use std::future::Future;
use std::pin::Pin;
use std::sync::Arc;
use std::time::Duration;

use maltor_agents::{
    AgentError, ProcessExitStatus, ProcessSpawner as AgentProcessSpawner, SpawnRequest,
    SpawnedChild, SpawnedProcess,
};
use maltor_process::{ManagedSpawnSpec, ProcessRegistry, StdioConfig};

use crate::storage::StorageClient;
use crate::time::now_utc_iso8601;

/// Adapts a [`ProcessRegistry`] into a [`maltor_agents::ProcessSpawner`] so agent CLI
/// subprocesses inherit detached POSIX process-group / Win32 Job-Object reaping and
/// persist their PID incarnation across daemon crashes when storage is attached.
#[derive(Clone, Default)]
pub struct RegistryAgentSpawner {
    registry: ProcessRegistry,
    storage: Option<StorageClient>,
}

impl std::fmt::Debug for RegistryAgentSpawner {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("RegistryAgentSpawner")
            .field("registry", &self.registry)
            .field("has_storage", &self.storage.is_some())
            .finish()
    }
}

impl RegistryAgentSpawner {
    #[must_use]
    pub const fn new(registry: ProcessRegistry) -> Self {
        Self {
            registry,
            storage: None,
        }
    }

    #[must_use]
    pub const fn with_storage(registry: ProcessRegistry, storage: StorageClient) -> Self {
        Self {
            registry,
            storage: Some(storage),
        }
    }

    #[must_use]
    pub const fn registry(&self) -> &ProcessRegistry {
        &self.registry
    }
}

struct ManagedAgentProcess {
    registry: ProcessRegistry,
    child: maltor_process::ManagedChild,
    storage: Option<StorageClient>,
    spawn_token: String,
}

impl ManagedAgentProcess {
    async fn clear_persisted_incarnation(&self) {
        if let Some(storage) = &self.storage
            && let Err(err) = storage.delete_managed_process(&self.spawn_token).await
        {
            tracing::warn!(
                pid = self.child.pid(),
                spawn_token = %self.spawn_token,
                error = %err,
                "failed to remove exited agent process incarnation from storage"
            );
        }
    }
}

impl SpawnedProcess for ManagedAgentProcess {
    fn pid(&self) -> Option<u32> {
        Some(self.child.pid())
    }

    fn wait(
        &self,
    ) -> Pin<Box<dyn Future<Output = Result<ProcessExitStatus, AgentError>> + Send + '_>> {
        Box::pin(async move {
            let status = self
                .child
                .wait()
                .await
                .map_err(|err| AgentError::Io(std::io::Error::other(err.to_string())))?;
            self.clear_persisted_incarnation().await;
            Ok(ProcessExitStatus {
                code: status.code(),
                success: status.success(),
            })
        })
    }

    fn kill(
        &self,
        grace: Duration,
    ) -> Pin<Box<dyn Future<Output = Result<(), AgentError>> + Send + '_>> {
        Box::pin(async move {
            // Use handle-based `registry.kill(&self.child, ...)` rather than numeric `kill_by_pid`
            // so `spawn_token` prevents signaling a recycled PID after natural exit.
            let res = self
                .registry
                .kill(&self.child, Some(grace))
                .await
                .map_err(|err| AgentError::Io(std::io::Error::other(err.to_string())));
            self.clear_persisted_incarnation().await;
            res
        })
    }
}

impl AgentProcessSpawner for RegistryAgentSpawner {
    fn spawn(
        &self,
        request: SpawnRequest,
    ) -> Pin<Box<dyn Future<Output = Result<SpawnedChild, AgentError>> + Send + '_>> {
        Box::pin(async move {
            // `maltor-agents` constructs the complete sanitized environment via `build_child_env`,
            // so pass it with `clear_env = true` and `non_interactive = true`.
            let mut spec = ManagedSpawnSpec::new(request.command, request.args)
                .with_clear_env(true)
                .with_non_interactive(true)
                .with_envs(request.env)
                .with_stdio(StdioConfig::piped());
            if let Some(cwd) = request.cwd {
                spec = spec.with_cwd(cwd);
            }

            let mut child = self
                .registry
                .spawn_async(spec)
                .await
                .map_err(|err| AgentError::ProcessSpawnFailed(err.to_string()))?;

            let incarnation = child.incarnation().clone();
            let spawn_token = incarnation.spawn_token.clone();
            if let Some(storage) = &self.storage
                && let Err(err) = storage
                    .record_managed_process(incarnation, &now_utc_iso8601())
                    .await
            {
                tracing::warn!(
                    pid = child.pid(),
                    spawn_token = %spawn_token,
                    error = %err,
                    "failed to persist agent process incarnation for crash-orphan recovery"
                );
            }

            let stdin = child.take_stdin().ok_or_else(|| {
                AgentError::ProcessSpawnFailed("missing piped child stdin".to_owned())
            })?;
            let stdout = child.take_stdout().ok_or_else(|| {
                AgentError::ProcessSpawnFailed("missing piped child stdout".to_owned())
            })?;
            let stderr = child.take_stderr().ok_or_else(|| {
                AgentError::ProcessSpawnFailed("missing piped child stderr".to_owned())
            })?;

            let handle = Arc::new(ManagedAgentProcess {
                registry: self.registry.clone(),
                child,
                storage: self.storage.clone(),
                spawn_token,
            });

            Ok(SpawnedChild {
                process: handle,
                stdin: Box::pin(stdin),
                stdout: Box::pin(stdout),
                stderr: Box::pin(stderr),
            })
        })
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use std::collections::BTreeMap;

    use super::*;

    #[tokio::test]
    async fn registry_agent_spawner_spawns_and_reaps_child_tree() {
        let registry = ProcessRegistry::new();
        let spawner = RegistryAgentSpawner::new(registry.clone());
        let (command, args) = if cfg!(windows) {
            (
                "cmd".to_owned(),
                vec!["/C".to_owned(), "ping -n 10 127.0.0.1".to_owned()],
            )
        } else {
            (
                "/bin/sh".to_owned(),
                vec!["-c".to_owned(), "sleep 30".to_owned()],
            )
        };

        let spawned = spawner
            .spawn(SpawnRequest {
                command,
                args,
                cwd: None,
                env: std::env::vars().collect::<BTreeMap<_, _>>(),
            })
            .await
            .expect("spawn child via registry bridge");

        assert!(spawned.process.pid().is_some());
        assert_eq!(registry.active_count(), 1);

        spawned
            .process
            .kill(Duration::from_millis(100))
            .await
            .expect("reap process tree");
        assert_eq!(registry.active_count(), 0);
        assert_eq!(registry.tracked_pgid_count(), 0);
    }
}
