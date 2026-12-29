use std::future::Future;
use std::pin::Pin;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use maltor_contract::ids::DaemonInstanceId;
use maltor_process::{OrphanSweepOutcome, ProcessIncarnation, sweep_orphan};
use tokio::sync::OnceCell;

use crate::runtime::errors::RuntimeError;
use crate::storage::{OrphanRecoveryReport, StorageClient};
use crate::time::now_utc_iso8601;

pub const ORPHAN_RECOVERY_DENIAL_REASON: &str = "Daemon restarted before completion";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OrphanSweepRecord {
    pub pid: u32,
    pub spawn_token: String,
    pub outcome: Result<OrphanSweepOutcome, String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StartupRecoveryReport {
    pub recovered_at: String,
    pub daemon_instance_id: DaemonInstanceId,
    pub orphan_state: OrphanRecoveryReport,
    pub swept_processes: Vec<OrphanSweepRecord>,
}

/// Reconciles orphaned SQLite state (`Running`/`WaitingApproval` threads, `Pending`/`Streaming`
/// turns, `Pending` approvals), sweeps persisted OS process incarnations with anti-PID-reuse
/// identity verification, and records boot metadata in `system_meta`.
pub async fn run_startup_recovery(
    storage: &StorageClient,
    persisted_incarnations: &[ProcessIncarnation],
    sweep_grace: Duration,
    daemon_instance_id: &DaemonInstanceId,
) -> Result<StartupRecoveryReport, RuntimeError> {
    let recovered_at = now_utc_iso8601();
    let orphan_state = storage
        .recover_orphaned_state(&recovered_at, ORPHAN_RECOVERY_DENIAL_REASON)
        .await?;

    let mut swept_processes = Vec::with_capacity(persisted_incarnations.len());
    for incarnation in persisted_incarnations {
        let outcome = sweep_orphan(incarnation, sweep_grace)
            .await
            .map_err(|err| err.to_string());
        swept_processes.push(OrphanSweepRecord {
            pid: incarnation.pid,
            spawn_token: incarnation.spawn_token.clone(),
            outcome,
        });
    }

    storage
        .set_system_meta("last_boot_at", &recovered_at, &recovered_at)
        .await?;
    storage
        .set_system_meta(
            "last_daemon_instance_id",
            daemon_instance_id.as_str(),
            &recovered_at,
        )
        .await?;

    Ok(StartupRecoveryReport {
        recovered_at,
        daemon_instance_id: daemon_instance_id.clone(),
        orphan_state,
        swept_processes,
    })
}

pub type ShutdownStepFuture = Pin<Box<dyn Future<Output = Result<(), String>> + Send + 'static>>;
type ShutdownStepFn = Box<dyn FnOnce() -> ShutdownStepFuture + Send + 'static>;

struct RegisteredStep {
    name: String,
    action: ShutdownStepFn,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ShutdownStepOutcome {
    pub name: String,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ShutdownReport {
    pub steps: Vec<ShutdownStepOutcome>,
}

impl ShutdownReport {
    #[must_use]
    pub fn all_succeeded(&self) -> bool {
        self.steps.iter().all(|step| step.error.is_none())
    }
}

#[derive(Default)]
struct ShutdownCoordinatorInner {
    steps: Mutex<Vec<RegisteredStep>>,
    completed: OnceCell<ShutdownReport>,
}

/// Deterministic FIFO shutdown coordinator guaranteeing idempotent single execution even when
/// triggered concurrently by multiple tasks (e.g., SIGTERM + SIGINT + IPC shutdown).
#[derive(Clone, Default)]
pub struct ShutdownCoordinator {
    inner: Arc<ShutdownCoordinatorInner>,
}

impl ShutdownCoordinator {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    pub fn register_step<F, Fut>(&self, name: impl Into<String>, action: F)
    where
        F: FnOnce() -> Fut + Send + 'static,
        Fut: Future<Output = Result<(), String>> + Send + 'static,
    {
        let mut guard = self
            .inner
            .steps
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        guard.push(RegisteredStep {
            name: name.into(),
            action: Box::new(move || Box::pin(action())),
        });
    }

    pub async fn shutdown(&self) -> ShutdownReport {
        let inner = Arc::clone(&self.inner);
        self.inner
            .completed
            .get_or_init(move || async move {
                // Drain steps under a brief synchronous lock and drop the guard before any `.await`.
                let steps = {
                    let mut guard = inner
                        .steps
                        .lock()
                        .unwrap_or_else(std::sync::PoisonError::into_inner);
                    std::mem::take(&mut *guard)
                };

                let mut outcomes = Vec::with_capacity(steps.len());
                for step in steps {
                    let result = (step.action)().await;
                    outcomes.push(ShutdownStepOutcome {
                        name: step.name,
                        error: result.err(),
                    });
                }

                ShutdownReport { steps: outcomes }
            })
            .await
            .clone()
    }

    #[must_use]
    pub fn is_shut_down(&self) -> bool {
        self.inner.completed.initialized()
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::{Arc, Mutex};

    use maltor_contract::events::thread::{
        ApprovalRequest, ApprovalRisk, ApprovalStatus, ThreadStatus, TurnRole, TurnStatus,
    };
    use maltor_contract::ids::{ApprovalId, IdempotencyKey, RunId, ThreadId, TurnId};
    use maltor_contract::rpc::threads::{Thread, Turn};
    use serde_json::json;
    use tokio::sync::Barrier;

    use super::*;
    use crate::storage::CreateTurnPairInput;

    #[tokio::test]
    async fn startup_recovery_reconciles_orphan_db_state_sweeps_incarnations_and_updates_system_meta()
     {
        let storage = StorageClient::open_in_memory().await.unwrap();
        let now = "2026-12-26T00:00:00.000Z";
        let thread_id = ThreadId::new("thr-orphan").unwrap();
        let user_turn_id = TurnId::new("turn-u").unwrap();
        let asst_turn_id = TurnId::new("turn-a").unwrap();
        let run_id = RunId::new("run-orphan").unwrap();
        let approval_id = ApprovalId::new("apr-orphan").unwrap();

        storage
            .create_thread(Thread {
                id: thread_id.clone(),
                project_id: None,
                title: "Orphan".to_owned(),
                agent_driver: "acp-v1".to_owned(),
                model: None,
                status: ThreadStatus::Running,
                created_at: now.to_owned(),
                updated_at: now.to_owned(),
            })
            .await
            .unwrap();
        storage
            .create_turn_pair(CreateTurnPairInput {
                user_turn: Turn {
                    id: user_turn_id,
                    thread_id: thread_id.clone(),
                    role: TurnRole::User,
                    content: "run".to_owned(),
                    status: TurnStatus::Completed,
                    created_at: now.to_owned(),
                    completed_at: Some(now.to_owned()),
                },
                assistant_turn: Turn {
                    id: asst_turn_id.clone(),
                    thread_id: thread_id.clone(),
                    role: TurnRole::Assistant,
                    content: String::new(),
                    status: TurnStatus::Streaming,
                    created_at: now.to_owned(),
                    completed_at: None,
                },
                run_id,
                idempotency_key: IdempotencyKey::new("idem-orphan").unwrap(),
            })
            .await
            .unwrap();
        storage
            .create_approval(ApprovalRequest {
                id: approval_id.clone(),
                thread_id: thread_id.clone(),
                turn_id: asst_turn_id,
                tool_name: "shell.exec".to_owned(),
                summary: "pending".to_owned(),
                risk: ApprovalRisk::High,
                payload: json!({}),
                status: ApprovalStatus::Pending,
                decision_reason: None,
                created_at: now.to_owned(),
                resolved_at: None,
            })
            .await
            .unwrap();

        let dead_incarnation = ProcessIncarnation {
            pid: 999_999_999,
            pgid: Some(999_999_999),
            executable: PathBuf::from("/bin/sleep"),
            started_at_unix_ms: 1_700_000_000_000,
            spawn_token: "dead-proc".to_owned(),
        };
        let instance_id = DaemonInstanceId::new("inst-boot-1").unwrap();

        let report = run_startup_recovery(
            &storage,
            &[dead_incarnation],
            Duration::from_millis(200),
            &instance_id,
        )
        .await
        .expect("startup recovery succeeds");

        assert_eq!(
            report.orphan_state,
            OrphanRecoveryReport {
                interrupted_threads: 1,
                interrupted_turns: 1,
                denied_approvals: 1,
            }
        );
        assert_eq!(report.swept_processes.len(), 1);
        assert_eq!(
            report.swept_processes[0].outcome,
            Ok(OrphanSweepOutcome::AlreadyDead)
        );

        let approval = storage.get_approval(&approval_id).await.unwrap().unwrap();
        assert_eq!(approval.status, ApprovalStatus::Denied);
        assert_eq!(
            approval.decision_reason.as_deref(),
            Some(ORPHAN_RECOVERY_DENIAL_REASON)
        );

        let last_boot = storage
            .get_system_meta("last_boot_at")
            .await
            .unwrap()
            .unwrap();
        assert_eq!(last_boot.value, report.recovered_at);
        let last_inst = storage
            .get_system_meta("last_daemon_instance_id")
            .await
            .unwrap()
            .unwrap();
        assert_eq!(last_inst.value, "inst-boot-1");
    }

    #[tokio::test]
    async fn shutdown_coordinator_runs_fifo_isolates_step_errors_and_is_idempotent_under_concurrency()
     {
        let coordinator = ShutdownCoordinator::new();
        let order = Arc::new(Mutex::new(Vec::<String>::new()));
        let exec_count = Arc::new(AtomicUsize::new(0));

        let order1 = Arc::clone(&order);
        let count1 = Arc::clone(&exec_count);
        coordinator.register_step("step-1-cancel", move || async move {
            tokio::time::sleep(Duration::from_millis(15)).await;
            count1.fetch_add(1, Ordering::AcqRel);
            order1.lock().unwrap().push("step-1-cancel".to_owned());
            Ok(())
        });

        let order2 = Arc::clone(&order);
        let count2 = Arc::clone(&exec_count);
        coordinator.register_step("step-2-failing", move || async move {
            count2.fetch_add(1, Ordering::AcqRel);
            order2.lock().unwrap().push("step-2-failing".to_owned());
            Err("simulated non-fatal error".to_owned())
        });

        let order3 = Arc::clone(&order);
        let count3 = Arc::clone(&exec_count);
        coordinator.register_step("step-3-release-lock", move || async move {
            count3.fetch_add(1, Ordering::AcqRel);
            order3
                .lock()
                .unwrap()
                .push("step-3-release-lock".to_owned());
            Ok(())
        });

        let barrier = Arc::new(Barrier::new(8));
        let mut tasks = Vec::new();
        for _ in 0..8 {
            let coord = coordinator.clone();
            let barrier = Arc::clone(&barrier);
            tasks.push(tokio::spawn(async move {
                barrier.wait().await;
                coord.shutdown().await
            }));
        }

        let mut reports = Vec::new();
        for task in tasks {
            reports.push(task.await.unwrap());
        }

        assert!(coordinator.is_shut_down());
        assert_eq!(exec_count.load(Ordering::Acquire), 3);
        assert_eq!(
            *order.lock().unwrap(),
            vec!["step-1-cancel", "step-2-failing", "step-3-release-lock"]
        );

        for report in &reports {
            assert!(!report.all_succeeded());
            assert_eq!(report.steps.len(), 3);
            assert_eq!(report.steps[0].error, None);
            assert_eq!(
                report.steps[1].error.as_deref(),
                Some("simulated non-fatal error")
            );
            assert_eq!(report.steps[2].error, None);
        }

        // Subsequent call after completion returns cached report without re-executing
        let again = coordinator.shutdown().await;
        assert_eq!(again, reports[0]);
        assert_eq!(exec_count.load(Ordering::Acquire), 3);
    }
}
