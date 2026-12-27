//! 5-class real-OS integration test suite for `maltor_daemon_core::runtime`.
//!
//! Failure classes verified against real OS primitives (temp filesystems, SQLite WAL, PTYs,
//! real spawned subprocesses, and concurrent Tokio tasks):
//! 1. Malformed/hostile Host & Origin headers, query-token rejection, and corrupt lockfiles.
//! 2. Live-PID lock collision fail-closed (`AlreadyRunning`) and Unix `0700`/`0600` permissions.
//! 3. Concurrent fresh-lock & stale-lock reclaim races (<= 1 winner across 8 tasks) and
//!    concurrent idempotent `ShutdownCoordinator::shutdown()`.
//! 4. Startup orphan state + dead-PID stale lock + persisted `ProcessIncarnation` sweep +
//!    owner-checked preservation of foreign `DaemonLock` and `runtime.json`.
//! 5. Warm-pool LRU eviction & tier TTL expiration protecting active leases, plus deterministic
//!    FIFO shutdown resource cleanup across warm pool, PTYs, child processes, SQLite, metadata,
//!    and exclusive lock.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use maltor_contract::errors::ErrorCode;
use maltor_contract::events::thread::{
    ApprovalRequest, ApprovalRisk, ApprovalStatus, ThreadStatus, TurnRole, TurnStatus,
};
use maltor_contract::ids::{ApprovalId, DaemonInstanceId, IdempotencyKey, RunId, ThreadId, TurnId};
use maltor_contract::rpc::threads::{Thread, Turn};
use maltor_daemon_core::pty::{PtyCreateOptions, PtyPool, PtyPoolOptions};
use maltor_daemon_core::runtime::{
    CloseBoxFuture, CloseableConnection, DaemonEnvMode, DaemonLock, DaemonLockOptions,
    DaemonLockPayload, DaemonRuntimeConfig, ORPHAN_RECOVERY_DENIAL_REASON, OriginHostPolicy,
    ReleaseOutcome, RuntimeError, RuntimeMetadata, ShutdownCoordinator, TokenStore,
    WarmConnectionPool, WarmPoolPolicy, WarmTier, remove_runtime_metadata_if_owned,
    run_startup_recovery, write_runtime_metadata_0600,
};
use maltor_daemon_core::storage::{
    CreateTurnPairInput, OrphanRecoveryReport, StorageClient, StorageOpenOptions,
};
use maltor_daemon_core::time::now_utc_iso8601;
use maltor_process::{
    ManagedSpawnSpec, OrphanSweepOutcome, ProcessIncarnation, ProcessRegistry, StdioConfig,
    is_process_alive, probe_process_identity,
};
use serde_json::json;
use tokio::sync::Barrier;

#[derive(Clone)]
struct TrackedWarmConnection {
    close_calls: Arc<AtomicUsize>,
}

impl TrackedWarmConnection {
    fn new() -> Self {
        Self {
            close_calls: Arc::new(AtomicUsize::new(0)),
        }
    }

    fn close_calls(&self) -> usize {
        self.close_calls.load(Ordering::Acquire)
    }
}

impl CloseableConnection for TrackedWarmConnection {
    fn close_connection(&self, _grace: Option<Duration>) -> CloseBoxFuture<'_> {
        let counter = Arc::clone(&self.close_calls);
        Box::pin(async move {
            counter.fetch_add(1, Ordering::AcqRel);
            Ok(())
        })
    }
}

fn spawn_sleeper_spec() -> ManagedSpawnSpec {
    #[cfg(windows)]
    let (command, args) = (
        "cmd.exe".to_owned(),
        vec![
            "/C".to_owned(),
            "ping".to_owned(),
            "-n".to_owned(),
            "30".to_owned(),
            "127.0.0.1".to_owned(),
        ],
    );
    #[cfg(not(windows))]
    let (command, args) = ("/bin/sleep".to_owned(), vec!["30".to_owned()]);

    ManagedSpawnSpec {
        command,
        args,
        cwd: None,
        env: BTreeMap::new(),
        clear_env: false,
        non_interactive: true,
        stdio: StdioConfig::null(),
    }
}

#[tokio::test]
async fn class1_rejects_hostile_host_origin_query_tokens_and_corrupt_lockfile_within_grace() {
    let policy = OriginHostPolicy::for_bind(
        "127.0.0.1",
        14_310,
        DaemonEnvMode::Production,
        vec!["https://app.maltor.local:9443".to_owned()],
    )
    .expect("policy builds cleanly");

    // Hostile Host / Origin matrix
    let hostile_matrix = [
        (None, None),
        (Some(""), None),
        (Some("127.0.0.1:4310"), None),
        (Some("localhost.attacker.example:14310"), None),
        (Some("127.0.0.1:14310"), Some("null")),
        (Some("127.0.0.1:14310"), Some("NULL")),
        (Some("127.0.0.1:14310"), Some("not://[valid")),
        (
            Some("127.0.0.1:14310"),
            Some("http://127.0.0.1.evil.test:14310"),
        ),
        (Some("127.0.0.1:14310"), Some("http://localhost:5173")),
        (
            Some("127.0.0.1:14310"),
            Some("http://127.0.0.1:14310/extra"),
        ),
        (
            Some("127.0.0.1:14310"),
            Some("http://user:pass@127.0.0.1:14310"),
        ),
    ];
    for (host, origin) in hostile_matrix {
        let err = policy.validate(host, origin).expect_err(&format!(
            "hostile header pair must fail closed: host={host:?}, origin={origin:?}"
        ));
        assert_eq!(err.envelope.code, ErrorCode::ForbiddenOrigin);
    }

    // Valid Tauri WebView and extra allowed origins succeed
    assert_eq!(
        policy
            .validate(Some("127.0.0.1:14310"), Some("tauri://localhost"))
            .unwrap(),
        Some("tauri://localhost".to_owned())
    );
    assert_eq!(
        policy
            .validate(
                Some("localhost:14310"),
                Some("https://app.maltor.local:9443")
            )
            .unwrap(),
        Some("https://app.maltor.local:9443".to_owned())
    );

    // Bearer header parser strictly rejects URL query tokens and non-Bearer schemes
    let tokens = TokenStore::generate().expect("token store initializes");
    let query_attempt = format!("?token={}", tokens.primary_token());
    assert_eq!(
        TokenStore::extract_bearer_header(Some(&query_attempt)),
        None
    );
    assert_eq!(
        TokenStore::extract_bearer_header(Some(&format!("Token {}", tokens.primary_token()))),
        None
    );
    let valid_header = format!("Bearer {}", tokens.primary_token());
    let extracted =
        TokenStore::extract_bearer_header(Some(&valid_header)).expect("valid Bearer header parses");
    assert!(tokens.verify_bearer(extracted));

    // Corrupt lockfile fails closed within grace window, then reclaims after grace expires
    let temp = tempfile::tempdir().unwrap();
    let cfg = DaemonRuntimeConfig::from_data_dir(DaemonEnvMode::Test, temp.path());
    std::fs::write(&cfg.lock_path, "<<<corrupt-bytes>>>").unwrap();

    let id = DaemonInstanceId::new("inst-corrupt-test").unwrap();
    let err = DaemonLock::acquire_with_options(
        &cfg.lock_path,
        id.clone(),
        DaemonLockOptions {
            corrupt_grace: Duration::from_secs(30),
            ..Default::default()
        },
    )
    .await
    .expect_err("corrupt lock inside grace must not be clobbered");
    assert!(matches!(err, RuntimeError::CorruptLockWithinGrace { .. }));

    tokio::time::sleep(Duration::from_millis(25)).await;
    let reclaimed = DaemonLock::acquire_with_options(
        &cfg.lock_path,
        id,
        DaemonLockOptions {
            corrupt_grace: Duration::from_millis(10),
            ..Default::default()
        },
    )
    .await
    .expect("corrupt lock older than grace must be reclaimed");
    assert!(reclaimed.release().await.unwrap());
}

#[tokio::test]
async fn class2_live_pid_lock_collision_fails_closed_and_enforces_unix_0700_0600_permissions() {
    let temp = tempfile::tempdir().unwrap();
    let data_dir = temp.path().join("host-data");
    let cfg = DaemonRuntimeConfig::from_data_dir(DaemonEnvMode::Development, &data_dir);
    let owner_id = DaemonInstanceId::new("inst-live-owner").unwrap();
    let rival_id = DaemonInstanceId::new("inst-live-rival").unwrap();

    let lock = DaemonLock::acquire(&cfg.lock_path, owner_id.clone())
        .await
        .expect("initial lock succeeds");

    let tokens = TokenStore::generate().unwrap();
    let metadata = cfg.build_runtime_metadata(
        14_310,
        owner_id.clone(),
        tokens.primary_token().to_owned(),
        now_utc_iso8601(),
    );
    assert_eq!(metadata.mcp_url, "http://127.0.0.1:14310/mcp");
    write_runtime_metadata_0600(&cfg.runtime_json_path, &metadata)
        .await
        .expect("runtime.json writes atomically");

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let dir_mode = std::fs::metadata(&data_dir).unwrap().permissions().mode() & 0o777;
        let lock_mode = std::fs::metadata(&cfg.lock_path)
            .unwrap()
            .permissions()
            .mode()
            & 0o777;
        let meta_mode = std::fs::metadata(&cfg.runtime_json_path)
            .unwrap()
            .permissions()
            .mode()
            & 0o777;
        assert_eq!(dir_mode, 0o700, "data_dir must be 0700");
        assert_eq!(lock_mode, 0o600, "maltord.lock must be 0600");
        assert_eq!(meta_mode, 0o600, "runtime.json must be 0600");
    }

    // Rival startup against live PID must fail closed with AlreadyRunning
    let collision = DaemonLock::acquire(&cfg.lock_path, rival_id)
        .await
        .expect_err("live PID collision must fail closed");
    assert!(matches!(
        collision,
        RuntimeError::AlreadyRunning {
            pid,
            daemon_instance_id: Some(ref id)
        } if pid == std::process::id() && id == &owner_id
    ));

    // Secret redaction invariant across Debug formatters
    assert!(!format!("{tokens:?}").contains(tokens.primary_token()));
    assert!(!format!("{metadata:?}").contains(tokens.primary_token()));

    assert!(
        remove_runtime_metadata_if_owned(&cfg.runtime_json_path, &owner_id)
            .await
            .unwrap()
    );
    assert!(lock.release().await.unwrap());
}

#[tokio::test]
async fn class3_concurrent_fresh_and_stale_lock_races_and_concurrent_idempotent_shutdown() {
    // Part A: 8 racing tasks on a fresh data_dir -> exactly 1 winner
    let fresh_temp = tempfile::tempdir().unwrap();
    let fresh_lock_path = fresh_temp.path().join("maltord.lock");
    let fresh_barrier = Arc::new(Barrier::new(8));
    let mut fresh_tasks = Vec::new();
    for i in 0..8 {
        let path = fresh_lock_path.clone();
        let barrier = Arc::clone(&fresh_barrier);
        fresh_tasks.push(tokio::spawn(async move {
            let id = DaemonInstanceId::new(format!("fresh-{i}")).unwrap();
            barrier.wait().await;
            DaemonLock::acquire(&path, id).await
        }));
    }
    let mut fresh_winners = Vec::new();
    let mut fresh_losers = Vec::new();
    for task in fresh_tasks {
        match task.await.unwrap() {
            Ok(lock) => fresh_winners.push(lock),
            Err(err) => fresh_losers.push(err),
        }
    }
    assert_eq!(fresh_winners.len(), 1);
    assert_eq!(fresh_losers.len(), 7);
    assert!(
        fresh_losers
            .iter()
            .all(|e| matches!(e, RuntimeError::AlreadyRunning { .. }))
    );
    assert!(fresh_winners[0].release().await.unwrap());

    // Part B: 8 racing tasks reclaiming a dead-PID stale lock -> exactly 1 winner
    let stale_temp = tempfile::tempdir().unwrap();
    let stale_lock_path = stale_temp.path().join("maltord.lock");
    std::fs::write(
        &stale_lock_path,
        json!({
            "pid": 999_999_999u32,
            "startedAt": "2020-01-01T00:00:00.000Z",
            "daemonInstanceId": "dead-prev-instance",
        })
        .to_string(),
    )
    .unwrap();

    let stale_barrier = Arc::new(Barrier::new(8));
    let mut stale_tasks = Vec::new();
    for i in 0..8 {
        let path = stale_lock_path.clone();
        let barrier = Arc::clone(&stale_barrier);
        stale_tasks.push(tokio::spawn(async move {
            let id = DaemonInstanceId::new(format!("reclaim-{i}")).unwrap();
            barrier.wait().await;
            DaemonLock::acquire(&path, id).await
        }));
    }
    let mut stale_winners = Vec::new();
    let mut stale_losers = Vec::new();
    for task in stale_tasks {
        match task.await.unwrap() {
            Ok(lock) => stale_winners.push(lock),
            Err(err) => stale_losers.push(err),
        }
    }
    assert_eq!(stale_winners.len(), 1);
    assert_eq!(stale_losers.len(), 7);
    let winner_payload: DaemonLockPayload =
        serde_json::from_str(&std::fs::read_to_string(&stale_lock_path).unwrap()).unwrap();
    assert_eq!(
        winner_payload.daemon_instance_id,
        *stale_winners[0].daemon_instance_id()
    );
    assert!(stale_winners[0].release().await.unwrap());

    // Part C: 8 concurrent ShutdownCoordinator::shutdown() callers execute steps exactly once
    let coordinator = ShutdownCoordinator::new();
    let step_runs = Arc::new(AtomicUsize::new(0));
    for step_idx in 0..3 {
        let counter = Arc::clone(&step_runs);
        coordinator.register_step(format!("step-{step_idx}"), move || async move {
            tokio::time::sleep(Duration::from_millis(10)).await;
            counter.fetch_add(1, Ordering::AcqRel);
            Ok(())
        });
    }

    let shutdown_barrier = Arc::new(Barrier::new(8));
    let mut shutdown_tasks = Vec::new();
    for _ in 0..8 {
        let coord = coordinator.clone();
        let barrier = Arc::clone(&shutdown_barrier);
        shutdown_tasks.push(tokio::spawn(async move {
            barrier.wait().await;
            coord.shutdown().await
        }));
    }
    for task in shutdown_tasks {
        let report = task.await.unwrap();
        assert!(report.all_succeeded());
        assert_eq!(report.steps.len(), 3);
    }
    assert_eq!(step_runs.load(Ordering::Acquire), 3);
}

#[tokio::test]
async fn class4_startup_recovery_reaps_real_orphan_process_reconciles_db_and_preserves_newer_owner()
{
    let temp = tempfile::tempdir().unwrap();
    let cfg = DaemonRuntimeConfig::from_data_dir(DaemonEnvMode::Test, temp.path());

    // 1. Seed a real SQLite WAL database with orphaned running thread, streaming turn, pending approval
    let (storage, _) = StorageClient::open(StorageOpenOptions::file(&cfg.db_path))
        .await
        .expect("SQLite WAL opens");
    let seeded_at = "2026-12-26T00:00:00.000Z";
    let thread_id = ThreadId::new("thr-crash-1").unwrap();
    let user_turn_id = TurnId::new("turn-u-crash").unwrap();
    let asst_turn_id = TurnId::new("turn-a-crash").unwrap();
    let approval_id = ApprovalId::new("apr-crash-1").unwrap();

    storage
        .create_thread(Thread {
            id: thread_id.clone(),
            project_id: None,
            title: "Crashed Run".to_owned(),
            agent_driver: "acp-v1".to_owned(),
            model: None,
            status: ThreadStatus::WaitingApproval,
            created_at: seeded_at.to_owned(),
            updated_at: seeded_at.to_owned(),
        })
        .await
        .unwrap();
    storage
        .create_turn_pair(CreateTurnPairInput {
            user_turn: Turn {
                id: user_turn_id,
                thread_id: thread_id.clone(),
                role: TurnRole::User,
                content: "deploy".to_owned(),
                status: TurnStatus::Completed,
                created_at: seeded_at.to_owned(),
                completed_at: Some(seeded_at.to_owned()),
            },
            assistant_turn: Turn {
                id: asst_turn_id.clone(),
                thread_id: thread_id.clone(),
                role: TurnRole::Assistant,
                content: String::new(),
                status: TurnStatus::WaitingApproval,
                created_at: seeded_at.to_owned(),
                completed_at: None,
            },
            run_id: RunId::new("run-crash-1").unwrap(),
            idempotency_key: IdempotencyKey::new("idem-crash-1").unwrap(),
        })
        .await
        .unwrap();
    storage
        .create_approval(ApprovalRequest {
            id: approval_id.clone(),
            thread_id: thread_id.clone(),
            turn_id: asst_turn_id,
            tool_name: "shell.exec".to_owned(),
            summary: "Pending before crash".to_owned(),
            risk: ApprovalRisk::High,
            payload: json!({"cmd": "rm -rf /tmp/demo"}),
            status: ApprovalStatus::Pending,
            decision_reason: None,
            created_at: seeded_at.to_owned(),
            resolved_at: None,
        })
        .await
        .unwrap();

    // 2. Spawn a real detached orphan child process and capture its real OS incarnation
    let registry = ProcessRegistry::new();
    let orphan_child = registry
        .spawn(spawn_sleeper_spec())
        .expect("orphan child spawns");
    let orphan_pid = orphan_child.pid();
    assert!(is_process_alive(orphan_pid));
    let observed = probe_process_identity(orphan_pid)
        .expect("probe orphan child succeeds")
        .expect("orphan child is alive");
    let real_orphan_incarnation = ProcessIncarnation {
        pid: orphan_pid,
        pgid: orphan_child.pgid(),
        executable: observed.executable,
        started_at_unix_ms: observed.started_at_unix_ms,
        spawn_token: "orphan-sleeper-1".to_owned(),
    };
    let forged_self_incarnation = ProcessIncarnation {
        pid: std::process::id(),
        pgid: Some(std::process::id()),
        executable: PathBuf::from("/nonexistent/forged-binary"),
        started_at_unix_ms: 1_700_000_000_000,
        spawn_token: "forged-self".to_owned(),
    };

    // 3. Reclaim a dead-PID stale lock and run startup recovery
    let old_owner = DaemonInstanceId::new("inst-old-crashed").unwrap();
    let new_owner = DaemonInstanceId::new("inst-new-recovered").unwrap();
    std::fs::write(
        &cfg.lock_path,
        json!({
            "pid": 999_999_999u32,
            "startedAt": seeded_at,
            "daemonInstanceId": old_owner.as_str(),
        })
        .to_string(),
    )
    .unwrap();

    let new_lock = DaemonLock::acquire(&cfg.lock_path, new_owner.clone())
        .await
        .expect("stale lock reclaimed on boot");

    let recovery = run_startup_recovery(
        &storage,
        &[real_orphan_incarnation, forged_self_incarnation],
        Duration::from_millis(300),
        &new_owner,
    )
    .await
    .expect("startup recovery succeeds");

    // Reap the killed child handle so it does not linger as a zombie in this test process
    let _ = tokio::time::timeout(Duration::from_secs(2), orphan_child.wait()).await;

    assert_eq!(
        recovery.orphan_state,
        OrphanRecoveryReport {
            interrupted_threads: 1,
            interrupted_turns: 1,
            denied_approvals: 1,
        }
    );
    assert_eq!(
        recovery.swept_processes[0].outcome,
        Ok(OrphanSweepOutcome::Reaped)
    );
    assert!(matches!(
        recovery.swept_processes[1].outcome,
        Ok(OrphanSweepOutcome::IdentityMismatch { .. })
    ));
    assert!(
        !is_process_alive(orphan_pid),
        "swept orphan child must be terminated"
    );
    assert!(
        is_process_alive(std::process::id()),
        "mismatched PID must never be signaled"
    );

    let recovered_approval = storage.get_approval(&approval_id).await.unwrap().unwrap();
    assert_eq!(recovered_approval.status, ApprovalStatus::Denied);
    assert_eq!(
        recovered_approval.decision_reason.as_deref(),
        Some(ORPHAN_RECOVERY_DENIAL_REASON)
    );
    assert_eq!(
        storage
            .get_system_meta("last_daemon_instance_id")
            .await
            .unwrap()
            .unwrap()
            .value,
        new_owner.as_str()
    );

    // 4. Owner-checked preservation: stale instance attempting cleanup must NOT delete new_owner's
    //    runtime.json or maltord.lock
    let new_meta = RuntimeMetadata::new(
        std::process::id(),
        "127.0.0.1".to_owned(),
        14_310,
        new_owner.clone(),
        "new-secret-token".to_owned(),
        now_utc_iso8601(),
    );
    write_runtime_metadata_0600(&cfg.runtime_json_path, &new_meta)
        .await
        .unwrap();
    assert!(
        !remove_runtime_metadata_if_owned(&cfg.runtime_json_path, &old_owner)
            .await
            .unwrap(),
        "old instance must not delete new instance's runtime.json"
    );
    assert!(cfg.runtime_json_path.exists());

    // Simulate a late release from an older owner handle after a newer owner took over lock_path
    let fake_newer_id = DaemonInstanceId::new("inst-even-newer").unwrap();
    std::fs::write(
        &cfg.lock_path,
        json!({
            "pid": std::process::id(),
            "startedAt": now_utc_iso8601(),
            "daemonInstanceId": fake_newer_id.as_str(),
        })
        .to_string(),
    )
    .unwrap();
    assert!(
        !new_lock.release().await.unwrap(),
        "outdated lock handle must not unlink newer owner's lock"
    );
    assert!(cfg.lock_path.exists());
    drop(new_lock);
    assert!(cfg.lock_path.exists());

    // Clean up test resources
    let _ = std::fs::remove_file(&cfg.lock_path);
    assert!(
        remove_runtime_metadata_if_owned(&cfg.runtime_json_path, &new_owner)
            .await
            .unwrap()
    );
    storage.close().await.unwrap();
}

#[tokio::test]
async fn class5_warm_pool_lru_and_ttl_protect_active_leases_and_fifo_shutdown_cleans_all_resources()
{
    let temp = tempfile::tempdir().unwrap();
    let cfg = DaemonRuntimeConfig::from_data_dir(DaemonEnvMode::Test, temp.path());
    let instance_id = DaemonInstanceId::new("inst-shutdown-e2e").unwrap();

    // Boot real runtime resources: exclusive lock, runtime.json, SQLite WAL, PTY, child process, warm pool
    let lock = Arc::new(
        DaemonLock::acquire(&cfg.lock_path, instance_id.clone())
            .await
            .unwrap(),
    );
    let tokens = TokenStore::generate().unwrap();
    let meta = cfg.build_runtime_metadata(
        14_310,
        instance_id.clone(),
        tokens.primary_token().to_owned(),
        now_utc_iso8601(),
    );
    write_runtime_metadata_0600(&cfg.runtime_json_path, &meta)
        .await
        .unwrap();
    let (storage, _) = StorageClient::open(StorageOpenOptions::file(&cfg.db_path))
        .await
        .unwrap();

    let pty_pool = PtyPool::new(PtyPoolOptions { max_ptys: 4 });
    let shell = if cfg!(windows) { "cmd.exe" } else { "/bin/sh" };
    let _pty_session = pty_pool
        .create(PtyCreateOptions {
            shell: Some(shell.to_owned()),
            ..Default::default()
        })
        .await
        .unwrap();
    assert_eq!(pty_pool.list().len(), 1);

    let process_registry = ProcessRegistry::new();
    let child = process_registry.spawn(spawn_sleeper_spec()).unwrap();
    let child_pid = child.pid();
    assert!(is_process_alive(child_pid));

    // Exercise WarmConnectionPool LRU cap & TTL expiration without evicting active leases
    let warm_pool = WarmConnectionPool::new(WarmPoolPolicy {
        standard_idle_ttl: Duration::from_secs(150),
        sticky_idle_ttl: Duration::from_secs(20 * 60),
        max_lifetime: Duration::from_secs(4 * 60 * 60),
        max_idle_connections: 2,
        close_grace: Duration::from_millis(100),
    });

    let active_conn = TrackedWarmConnection::new();
    let idle_a = TrackedWarmConnection::new();
    let idle_b = TrackedWarmConnection::new();
    let idle_c = TrackedWarmConnection::new();

    warm_pool
        .register_active("active-run", active_conn.clone(), WarmTier::Standard, 1_000)
        .await;
    warm_pool
        .register_active("idle-a", idle_a.clone(), WarmTier::Standard, 1_100)
        .await;
    warm_pool
        .register_active("idle-b", idle_b.clone(), WarmTier::Standard, 1_200)
        .await;
    warm_pool
        .register_active("idle-c", idle_c.clone(), WarmTier::Sticky, 1_300)
        .await;

    assert_eq!(
        warm_pool.release("idle-a", 2_000).await,
        ReleaseOutcome::PooledIdle {
            evicted_keys: vec![]
        }
    );
    assert_eq!(
        warm_pool.release("idle-b", 2_100).await,
        ReleaseOutcome::PooledIdle {
            evicted_keys: vec![]
        }
    );
    // Releasing idle-c overflows max_idle_connections=2 -> evicts LRU Standard idle-a, never active-run
    assert_eq!(
        warm_pool.release("idle-c", 2_200).await,
        ReleaseOutcome::PooledIdle {
            evicted_keys: vec!["idle-a".to_owned()]
        }
    );
    assert_eq!(idle_a.close_calls(), 1);
    assert_eq!(active_conn.close_calls(), 0);

    // Advance past Standard TTL (150s): idle-b expires, idle-c (Sticky) & active-run remain untouched
    let expired = warm_pool.evict_expired(152_200).await;
    assert_eq!(expired, vec!["idle-b".to_owned()]);
    assert_eq!(idle_b.close_calls(), 1);
    assert_eq!(idle_c.close_calls(), 0);
    assert_eq!(active_conn.close_calls(), 0);

    // Wire deterministic FIFO shutdown sequence matching AC-4
    let coordinator = ShutdownCoordinator::new();
    let execution_order = Arc::new(Mutex::new(Vec::<&'static str>::new()));

    {
        let order = Arc::clone(&execution_order);
        let pool = warm_pool.clone();
        coordinator.register_step("cancel-active-runs", move || async move {
            let _ = pool.release("active-run", 152_300).await;
            order.lock().unwrap().push("cancel-active-runs");
            Ok(())
        });
    }
    {
        let order = Arc::clone(&execution_order);
        let pool = warm_pool.clone();
        coordinator.register_step("close-warm-pool", move || async move {
            let closed = pool.close_all(Some(Duration::from_millis(100))).await;
            assert_eq!(closed, 2);
            order.lock().unwrap().push("close-warm-pool");
            Ok(())
        });
    }
    {
        let order = Arc::clone(&execution_order);
        let ptys = pty_pool.clone();
        coordinator.register_step("destroy-ptys", move || async move {
            ptys.destroy_all().await;
            order.lock().unwrap().push("destroy-ptys");
            Ok(())
        });
    }
    {
        let order = Arc::clone(&execution_order);
        let procs = process_registry.clone();
        coordinator.register_step("reap-processes", move || async move {
            let _ = procs.reap_all(Some(Duration::from_millis(200))).await;
            order.lock().unwrap().push("reap-processes");
            Ok(())
        });
    }
    {
        let order = Arc::clone(&execution_order);
        let db = storage.clone();
        coordinator.register_step("close-sqlite", move || async move {
            db.close().await.map_err(|err| err.to_string())?;
            order.lock().unwrap().push("close-sqlite");
            Ok(())
        });
    }
    {
        let order = Arc::clone(&execution_order);
        let meta_path = cfg.runtime_json_path.clone();
        let owner = instance_id.clone();
        coordinator.register_step("remove-runtime-metadata", move || async move {
            let removed = remove_runtime_metadata_if_owned(&meta_path, &owner)
                .await
                .map_err(|err| err.to_string())?;
            assert!(removed);
            order.lock().unwrap().push("remove-runtime-metadata");
            Ok(())
        });
    }
    {
        let order = Arc::clone(&execution_order);
        let lock_ref = Arc::clone(&lock);
        coordinator.register_step("release-daemon-lock", move || async move {
            let released = lock_ref.release().await.map_err(|err| err.to_string())?;
            assert!(released);
            order.lock().unwrap().push("release-daemon-lock");
            Ok(())
        });
    }

    let report = coordinator.shutdown().await;
    assert!(report.all_succeeded(), "shutdown failed: {report:?}");

    // Ensure child handle is reaped and confirm zero leaked resources
    let _ = tokio::time::timeout(Duration::from_secs(2), child.wait()).await;

    assert_eq!(
        *execution_order.lock().unwrap(),
        vec![
            "cancel-active-runs",
            "close-warm-pool",
            "destroy-ptys",
            "reap-processes",
            "close-sqlite",
            "remove-runtime-metadata",
            "release-daemon-lock",
        ]
    );
    assert_eq!(active_conn.close_calls(), 1);
    assert_eq!(idle_c.close_calls(), 1);
    assert_eq!(warm_pool.stats().total_count, 0);
    assert!(pty_pool.list().is_empty());
    assert!(!is_process_alive(child_pid));
    assert!(!cfg.runtime_json_path.exists());
    assert!(!cfg.lock_path.exists());
}
