use std::path::PathBuf;

use maltor_contract::events::thread::{ApprovalRequest, ThreadEvent, ThreadStatus};
use maltor_contract::ids::{ApprovalId, IdempotencyKey, ProjectId, ThreadId, TurnId};
use maltor_contract::rpc::projects::Project;
use maltor_contract::rpc::threads::{Thread, Turn};
use rusqlite::Connection;
use tokio::sync::{mpsc, oneshot};

use crate::runtime::config::ensure_dir_0700;
use crate::storage::errors::StorageError;
use crate::storage::migrations::{MigrationReport, backup_connection, run_migrations_with_backup};
use crate::storage::records::{
    self, AppendThreadEventInput, AssistantTurnPatch, CreateTurnPairInput, IdempotentTurnPair,
    OrphanRecoveryReport, ProjectPatch, ResolveApprovalInput, SystemMetaRecord,
};

const WORKER_QUEUE_CAPACITY: usize = 256;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StorageTarget {
    InMemory,
    File(PathBuf),
}

#[derive(Debug, Clone)]
pub struct StorageOpenOptions {
    pub target: StorageTarget,
    pub backups_dir: Option<PathBuf>,
    pub target_version: Option<usize>,
}

impl StorageOpenOptions {
    pub fn file(path: impl Into<PathBuf>) -> Self {
        Self {
            target: StorageTarget::File(path.into()),
            backups_dir: None,
            target_version: None,
        }
    }

    pub fn in_memory() -> Self {
        Self {
            target: StorageTarget::InMemory,
            backups_dir: None,
            target_version: None,
        }
    }

    pub fn with_backups_dir(mut self, dir: impl Into<PathBuf>) -> Self {
        self.backups_dir = Some(dir.into());
        self
    }

    pub fn with_target_version(mut self, version: usize) -> Self {
        self.target_version = Some(version);
        self
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PragmaSnapshot {
    pub journal_mode: String,
    pub synchronous: i64,
    pub busy_timeout: i64,
    pub foreign_keys: i64,
}

type WorkerJob = Box<dyn FnOnce(&mut Connection) + Send + 'static>;

enum WorkerMessage {
    Job(WorkerJob),
    Shutdown(oneshot::Sender<()>),
}

/// Async handle to a dedicated OS worker thread that exclusively owns the `rusqlite::Connection`.
/// All SQLite queries, transactions, backups, and migrations execute off Tokio worker threads.
#[derive(Clone)]
pub struct StorageClient {
    tx: mpsc::Sender<WorkerMessage>,
}

macro_rules! storage_methods {
    (
        $(
            $(#[$meta:meta])*
            $vis:vis async fn $name:ident ( &self $(, $arg:ident : $ty:ty)* ) -> Result<$ret:ty, StorageError>
            $(where $(let $bind:ident = $init:expr;)+)?
            => |$conn:ident| $body:expr;
        )+
    ) => {
        $(
            $(#[$meta])*
            $vis async fn $name(&self $(, $arg: $ty)*) -> Result<$ret, StorageError> {
                $($(let $bind = $init;)+)?
                self.run(move |$conn| $body).await
            }
        )+
    };
}

impl StorageClient {
    pub async fn open(
        options: StorageOpenOptions,
    ) -> Result<(Self, MigrationReport), StorageError> {
        let (tx, mut rx) = mpsc::channel::<WorkerMessage>(WORKER_QUEUE_CAPACITY);
        let (init_tx, init_rx) = oneshot::channel::<Result<MigrationReport, StorageError>>();

        std::thread::Builder::new()
            .name("maltor-sqlite-worker".to_owned())
            .spawn(move || {
                let open_result = open_and_migrate(&options);
                let mut conn = match open_result {
                    Ok((conn, report)) => {
                        let _ = init_tx.send(Ok(report));
                        conn
                    }
                    Err(err) => {
                        let _ = init_tx.send(Err(err));
                        return;
                    }
                };

                while let Some(msg) = rx.blocking_recv() {
                    match msg {
                        WorkerMessage::Job(job) => job(&mut conn),
                        WorkerMessage::Shutdown(ack) => {
                            drop(conn);
                            let _ = ack.send(());
                            return;
                        }
                    }
                }
            })?;

        let report = init_rx.await.map_err(|_| StorageError::WorkerClosed)??;
        Ok((Self { tx }, report))
    }

    pub async fn open_in_memory() -> Result<Self, StorageError> {
        let (client, _) = Self::open(StorageOpenOptions::in_memory()).await?;
        Ok(client)
    }

    pub async fn close(&self) -> Result<(), StorageError> {
        let (ack_tx, ack_rx) = oneshot::channel();
        if self.tx.send(WorkerMessage::Shutdown(ack_tx)).await.is_err() {
            return Ok(());
        }
        let _ = ack_rx.await;
        Ok(())
    }

    storage_methods! {
        pub async fn backup_to(&self, dest_path: PathBuf) -> Result<(), StorageError>
            => |conn| backup_connection(conn, &dest_path);

        pub async fn pragma_snapshot(&self) -> Result<PragmaSnapshot, StorageError>
            => |conn| {
                let journal_mode: String =
                    conn.query_row("PRAGMA journal_mode;", [], |row| row.get(0))?;
                let synchronous: i64 = conn.query_row("PRAGMA synchronous;", [], |row| row.get(0))?;
                let busy_timeout: i64 = conn.query_row("PRAGMA busy_timeout;", [], |row| row.get(0))?;
                let foreign_keys: i64 = conn.query_row("PRAGMA foreign_keys;", [], |row| row.get(0))?;
                Ok(PragmaSnapshot { journal_mode, synchronous, busy_timeout, foreign_keys })
            };

        pub async fn get_system_meta(&self, key: &str) -> Result<Option<SystemMetaRecord>, StorageError>
            where let key = key.to_owned();
            => |conn| records::get_system_meta(conn, &key);

        pub async fn set_system_meta(&self, key: &str, value: &str, updated_at: &str) -> Result<(), StorageError>
            where let key = key.to_owned(); let value = value.to_owned(); let updated_at = updated_at.to_owned();
            => |conn| records::set_system_meta(conn, &key, &value, &updated_at);

        pub async fn list_system_meta(&self) -> Result<Vec<SystemMetaRecord>, StorageError>
            => |conn| records::list_system_meta(conn);

        pub async fn list_projects(&self) -> Result<Vec<Project>, StorageError>
            => |conn| records::list_projects(conn);

        pub async fn get_project(&self, id: &ProjectId) -> Result<Option<Project>, StorageError>
            where let id = id.clone();
            => |conn| records::get_project(conn, &id);

        pub async fn create_project(&self, project: Project) -> Result<Project, StorageError>
            => |conn| records::create_project(conn, project);

        pub async fn update_project(&self, id: &ProjectId, patch: ProjectPatch) -> Result<Option<Project>, StorageError>
            where let id = id.clone();
            => |conn| records::update_project(conn, &id, patch);

        pub async fn delete_project(&self, id: &ProjectId) -> Result<bool, StorageError>
            where let id = id.clone();
            => |conn| records::delete_project(conn, &id);

        pub async fn list_threads(&self, project_id: Option<ProjectId>) -> Result<Vec<Thread>, StorageError>
            => |conn| records::list_threads(conn, project_id.as_ref());

        pub async fn get_thread(&self, id: &ThreadId) -> Result<Option<Thread>, StorageError>
            where let id = id.clone();
            => |conn| records::get_thread(conn, &id);

        pub async fn create_thread(&self, thread: Thread) -> Result<Thread, StorageError>
            => |conn| records::create_thread(conn, thread);

        pub async fn update_thread_status(&self, id: &ThreadId, status: ThreadStatus, updated_at: &str) -> Result<Option<Thread>, StorageError>
            where let id = id.clone(); let updated_at = updated_at.to_owned();
            => |conn| records::update_thread_status(conn, &id, status, &updated_at);

        pub async fn delete_thread(&self, id: &ThreadId) -> Result<bool, StorageError>
            where let id = id.clone();
            => |conn| records::delete_thread(conn, &id);

        pub async fn create_turn_pair(&self, input: CreateTurnPairInput) -> Result<(), StorageError>
            => |conn| records::create_turn_pair(conn, input);

        pub async fn find_turn_pair_by_idempotency_key(&self, thread_id: &ThreadId, idempotency_key: &IdempotencyKey) -> Result<Option<IdempotentTurnPair>, StorageError>
            where let thread_id = thread_id.clone(); let idempotency_key = idempotency_key.clone();
            => |conn| records::find_turn_pair_by_idempotency_key(conn, &thread_id, &idempotency_key);

        pub async fn list_turns_by_thread(&self, thread_id: &ThreadId) -> Result<Vec<Turn>, StorageError>
            where let thread_id = thread_id.clone();
            => |conn| records::list_turns_by_thread(conn, &thread_id);

        pub async fn update_assistant_turn(&self, turn_id: &TurnId, patch: AssistantTurnPatch) -> Result<Option<Turn>, StorageError>
            where let turn_id = turn_id.clone();
            => |conn| records::update_assistant_turn(conn, &turn_id, patch);

        pub async fn append_event(&self, input: AppendThreadEventInput) -> Result<ThreadEvent, StorageError>
            => |conn| records::append_event(conn, input);

        pub async fn list_events_after_seq(&self, thread_id: &ThreadId, last_seq: u64, limit: Option<u32>) -> Result<Vec<ThreadEvent>, StorageError>
            where let thread_id = thread_id.clone();
            => |conn| records::list_events_after_seq(conn, &thread_id, last_seq, limit);

        pub async fn get_latest_event_seq(&self, thread_id: &ThreadId) -> Result<u64, StorageError>
            where let thread_id = thread_id.clone();
            => |conn| records::get_latest_event_seq(conn, &thread_id);

        pub async fn create_approval(&self, approval: ApprovalRequest) -> Result<ApprovalRequest, StorageError>
            => |conn| records::create_approval(conn, approval);

        pub async fn get_approval(&self, id: &ApprovalId) -> Result<Option<ApprovalRequest>, StorageError>
            where let id = id.clone();
            => |conn| records::get_approval(conn, &id);

        pub async fn list_pending_approvals(&self, thread_id: Option<ThreadId>) -> Result<Vec<ApprovalRequest>, StorageError>
            => |conn| records::list_pending_approvals(conn, thread_id.as_ref());

        pub async fn resolve_approval(&self, input: ResolveApprovalInput) -> Result<Option<ApprovalRequest>, StorageError>
            => |conn| records::resolve_approval(conn, input);

        pub async fn count_pending_approvals(&self) -> Result<u64, StorageError>
            => |conn| records::count_pending_approvals(conn);

        pub async fn recover_orphaned_state(&self, recovered_at: &str, denial_reason: &str) -> Result<OrphanRecoveryReport, StorageError>
            where let recovered_at = recovered_at.to_owned(); let denial_reason = denial_reason.to_owned();
            => |conn| records::recover_orphaned_state(conn, &recovered_at, &denial_reason);

        pub async fn record_managed_process(&self, incarnation: maltor_process::ProcessIncarnation, created_at: &str) -> Result<(), StorageError>
            where let created_at = created_at.to_owned();
            => |conn| records::record_managed_process(conn, &incarnation, &created_at);

        pub async fn list_managed_processes(&self) -> Result<Vec<maltor_process::ProcessIncarnation>, StorageError>
            => |conn| records::list_managed_processes(conn);

        pub async fn delete_managed_process(&self, spawn_token: &str) -> Result<bool, StorageError>
            where let spawn_token = spawn_token.to_owned();
            => |conn| records::delete_managed_process(conn, &spawn_token);
    }

    async fn run<T, F>(&self, op: F) -> Result<T, StorageError>
    where
        T: Send + 'static,
        F: FnOnce(&mut Connection) -> Result<T, StorageError> + Send + 'static,
    {
        let (reply_tx, reply_rx) = oneshot::channel();
        let job: WorkerJob = Box::new(move |conn| {
            let _ = reply_tx.send(op(conn));
        });
        self.tx
            .send(WorkerMessage::Job(job))
            .await
            .map_err(|_| StorageError::WorkerClosed)?;
        reply_rx.await.map_err(|_| StorageError::WorkerClosed)?
    }
}

fn open_and_migrate(
    options: &StorageOpenOptions,
) -> Result<(Connection, MigrationReport), StorageError> {
    let (mut conn, file_path) = match &options.target {
        StorageTarget::InMemory => (Connection::open_in_memory()?, None),
        StorageTarget::File(path) => {
            if let Some(parent) = path.parent()
                && !parent.as_os_str().is_empty()
            {
                ensure_dir_0700(parent)?;
            }
            (Connection::open(path)?, Some(path.as_path()))
        }
    };

    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         PRAGMA busy_timeout = 5000;
         PRAGMA foreign_keys = ON;",
    )?;

    let report = run_migrations_with_backup(
        &mut conn,
        file_path,
        options.backups_dir.as_deref(),
        options.target_version,
    )?;

    Ok((conn, report))
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use maltor_contract::errors::ErrorCode;
    use maltor_contract::events::thread::{
        ApprovalDecision, ApprovalRisk, ApprovalStatus, TextDeltaEventPayload, TurnRole,
        TurnStartedEventPayload, TurnStatus,
    };
    use maltor_contract::ids::{EventId, RunId};
    use serde_json::json;

    use super::*;
    use crate::storage::records::ThreadEventPayload;

    #[tokio::test]
    async fn enforces_0700_dir_wal_pragmas_and_pre_migration_backup_on_v1_upgrade() {
        let temp = tempfile::tempdir().unwrap();
        let data_dir = temp.path().join("data");
        let db_path = data_dir.join("maltor.sqlite");
        let backups_dir = temp.path().join("backups");

        let (v1_client, v1_report) = StorageClient::open(
            StorageOpenOptions::file(&db_path)
                .with_backups_dir(&backups_dir)
                .with_target_version(1),
        )
        .await
        .expect("v1 open succeeds");
        assert!(v1_report.applied);
        assert_eq!(v1_report.current_version, 1);
        assert!(v1_report.backup_path.is_none());

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(&data_dir).unwrap().permissions().mode() & 0o777;
            assert_eq!(mode, 0o700);
        }

        let pragmas = v1_client.pragma_snapshot().await.unwrap();
        assert_eq!(pragmas.journal_mode.to_ascii_lowercase(), "wal");
        assert_eq!(pragmas.synchronous, 1);
        assert_eq!(pragmas.busy_timeout, 5000);
        assert_eq!(pragmas.foreign_keys, 1);

        v1_client
            .set_system_meta("instance_id", "inst-v1", "2026-12-26T00:00:00Z")
            .await
            .unwrap();
        v1_client.close().await.unwrap();

        let (v2_client, v2_report) =
            StorageClient::open(StorageOpenOptions::file(&db_path).with_backups_dir(&backups_dir))
                .await
                .expect("v2 upgrade succeeds");
        assert!(v2_report.applied);
        assert_eq!(v2_report.previous_version, 1);
        assert_eq!(
            v2_report.current_version,
            crate::storage::LATEST_SCHEMA_VERSION
        );

        let backup_path = v2_report
            .backup_path
            .expect("upgrade of populated v1 DB must create backup");
        assert!(backup_path.exists());

        // Verify the backup file is a readable SQLite database containing the v1 row
        let backup_conn = Connection::open(&backup_path).unwrap();
        let backed_up: String = backup_conn
            .query_row(
                "SELECT value FROM system_meta WHERE key = 'instance_id'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(backed_up, "inst-v1");

        let preserved = v2_client
            .get_system_meta("instance_id")
            .await
            .unwrap()
            .expect("v1 system_meta row preserved");
        assert_eq!(preserved.value, "inst-v1");
        v2_client.close().await.unwrap();
    }

    #[tokio::test]
    async fn enforces_fk_idempotency_conflict_event_seq_and_orphan_recovery() {
        let client = StorageClient::open_in_memory().await.unwrap();
        let now = "2026-12-26T12:00:00Z";

        let project_id = ProjectId::new("proj-1").unwrap();
        let thread_id = ThreadId::new("thr-1").unwrap();
        let user_turn_id = TurnId::new("turn-u1").unwrap();
        let assistant_turn_id = TurnId::new("turn-a1").unwrap();
        let run_id = RunId::new("run-1").unwrap();
        let idem_key = IdempotencyKey::new("idem-1").unwrap();

        client
            .create_project(Project {
                id: project_id.clone(),
                name: "Maltor".to_owned(),
                directories: vec!["/repo/maltor".to_owned()],
                created_at: now.to_owned(),
                updated_at: now.to_owned(),
            })
            .await
            .unwrap();

        client
            .create_thread(Thread {
                id: thread_id.clone(),
                project_id: Some(project_id.clone()),
                title: "Loop".to_owned(),
                agent_driver: "acp-v1".to_owned(),
                model: None,
                status: ThreadStatus::Running,
                created_at: now.to_owned(),
                updated_at: now.to_owned(),
            })
            .await
            .unwrap();

        client
            .create_turn_pair(CreateTurnPairInput {
                user_turn: Turn {
                    id: user_turn_id.clone(),
                    thread_id: thread_id.clone(),
                    role: TurnRole::User,
                    content: "hi".to_owned(),
                    status: TurnStatus::Completed,
                    created_at: now.to_owned(),
                    completed_at: Some(now.to_owned()),
                },
                assistant_turn: Turn {
                    id: assistant_turn_id.clone(),
                    thread_id: thread_id.clone(),
                    role: TurnRole::Assistant,
                    content: String::new(),
                    status: TurnStatus::Streaming,
                    created_at: now.to_owned(),
                    completed_at: None,
                },
                run_id: run_id.clone(),
                idempotency_key: idem_key.clone(),
            })
            .await
            .unwrap();

        let dup_err = client
            .create_turn_pair(CreateTurnPairInput {
                user_turn: Turn {
                    id: TurnId::new("turn-u2").unwrap(),
                    thread_id: thread_id.clone(),
                    role: TurnRole::User,
                    content: "dup".to_owned(),
                    status: TurnStatus::Completed,
                    created_at: now.to_owned(),
                    completed_at: Some(now.to_owned()),
                },
                assistant_turn: Turn {
                    id: TurnId::new("turn-a2").unwrap(),
                    thread_id: thread_id.clone(),
                    role: TurnRole::Assistant,
                    content: String::new(),
                    status: TurnStatus::Pending,
                    created_at: now.to_owned(),
                    completed_at: None,
                },
                run_id: RunId::new("run-2").unwrap(),
                idempotency_key: idem_key.clone(),
            })
            .await
            .expect_err("duplicate idempotency key must fail");
        assert_eq!(dup_err.error_code(), ErrorCode::Conflict);
        assert_eq!(
            client.list_turns_by_thread(&thread_id).await.unwrap().len(),
            2
        );

        let ev1 = client
            .append_event(AppendThreadEventInput {
                id: EventId::new("evt-1").unwrap(),
                thread_id: thread_id.clone(),
                turn_id: assistant_turn_id.clone(),
                run_id: Some(run_id.clone()),
                occurred_at: now.to_owned(),
                payload: ThreadEventPayload::TurnStarted(TurnStartedEventPayload {
                    role: TurnRole::Assistant,
                    content: None,
                }),
            })
            .await
            .unwrap();
        let ev2 = client
            .append_event(AppendThreadEventInput {
                id: EventId::new("evt-2").unwrap(),
                thread_id: thread_id.clone(),
                turn_id: assistant_turn_id.clone(),
                run_id: Some(run_id.clone()),
                occurred_at: now.to_owned(),
                payload: ThreadEventPayload::TextDelta(TextDeltaEventPayload {
                    delta: "hello".to_owned(),
                    message_id: None,
                }),
            })
            .await
            .unwrap();
        assert_eq!(ev1.seq(), 1);
        assert_eq!(ev2.seq(), 2);

        let replayed = client
            .list_events_after_seq(&thread_id, 1, Some(10))
            .await
            .unwrap();
        assert_eq!(replayed.len(), 1);
        assert_eq!(replayed[0].id().as_str(), "evt-2");

        let approval_id = ApprovalId::new("apr-1").unwrap();
        client
            .create_approval(ApprovalRequest {
                id: approval_id.clone(),
                thread_id: thread_id.clone(),
                turn_id: assistant_turn_id.clone(),
                tool_name: "shell.exec".to_owned(),
                summary: "Run checks".to_owned(),
                risk: ApprovalRisk::Medium,
                payload: json!({"cmd": "cargo test"}),
                status: ApprovalStatus::Pending,
                decision_reason: None,
                created_at: now.to_owned(),
                resolved_at: None,
            })
            .await
            .unwrap();

        let recovery = client
            .recover_orphaned_state("2026-12-26T12:05:00Z", "daemon restarted")
            .await
            .unwrap();
        assert_eq!(
            recovery,
            OrphanRecoveryReport {
                interrupted_threads: 1,
                interrupted_turns: 1,
                denied_approvals: 1,
            }
        );

        let recovered_approval = client.get_approval(&approval_id).await.unwrap().unwrap();
        assert_eq!(recovered_approval.status, ApprovalStatus::Denied);

        assert!(
            client
                .resolve_approval(ResolveApprovalInput {
                    id: approval_id,
                    decision: ApprovalDecision::ApprovedOnce,
                    resolved_at: "2026-12-26T12:06:00Z".to_owned(),
                    reason: None,
                })
                .await
                .unwrap()
                .is_none()
        );

        assert!(client.delete_project(&project_id).await.unwrap());
        let detached = client.get_thread(&thread_id).await.unwrap().unwrap();
        assert!(detached.project_id.is_none());

        assert!(client.delete_thread(&thread_id).await.unwrap());
        assert_eq!(client.get_latest_event_seq(&thread_id).await.unwrap(), 0);
        assert!(
            client
                .list_turns_by_thread(&thread_id)
                .await
                .unwrap()
                .is_empty()
        );
    }

    #[tokio::test]
    async fn persists_and_clears_managed_process_incarnations_in_schema_v3() {
        let client = StorageClient::open_in_memory().await.unwrap();
        let inc = maltor_process::ProcessIncarnation {
            pid: 4242,
            pgid: Some(4242),
            executable: PathBuf::from("/usr/bin/env"),
            started_at_unix_ms: 1_700_000_000_123,
            spawn_token: "tok-orphan-1".to_owned(),
        };

        client
            .record_managed_process(inc.clone(), "2026-12-28T00:00:00Z")
            .await
            .unwrap();
        let listed = client.list_managed_processes().await.unwrap();
        assert_eq!(listed, vec![inc]);

        assert!(client.delete_managed_process("tok-orphan-1").await.unwrap());
        assert!(client.list_managed_processes().await.unwrap().is_empty());
    }
}
