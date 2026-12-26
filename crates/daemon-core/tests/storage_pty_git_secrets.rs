#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use maltor_contract::errors::ErrorCode;
use maltor_contract::events::thread::{
    ApprovalDecision, ApprovalRequest, ApprovalRisk, ApprovalStatus, TextDeltaEventPayload,
    ThreadStatus, TurnRole, TurnStartedEventPayload, TurnStatus,
};
use maltor_contract::ids::{
    ApprovalId, EventId, IdempotencyKey, ProjectId, RunId, ThreadId, TurnId,
};
use maltor_contract::rpc::projects::Project;
use maltor_contract::rpc::threads::{Thread, Turn};
use maltor_contract::validation::MAX_SAFE_INTEGER;
use maltor_daemon_core::git::{
    CreateWorktreeRequest, GitAdapter, GitCommandRunner, GitCommandSpec, GitError,
    ManagedProcessGitRunner, MergeCheckOutcome, RemoveWorktreeRequest,
};
use maltor_daemon_core::proxy::{ProxyConfig, ProxyUrl, REQUIRED_NO_PROXY_ENTRIES};
use maltor_daemon_core::pty::{PtyCreateOptions, PtyError, PtyPool, PtyPoolOptions};
use maltor_daemon_core::secrets::{
    EncryptedFileSecretStore, KeyringBackend, SecretBackendKind, SecretBackendPolicy, SecretError,
    SecretStore, SecretValue,
};
use maltor_daemon_core::storage::{
    AppendThreadEventInput, CreateTurnPairInput, OrphanRecoveryReport, ResolveApprovalInput,
    StorageClient, StorageOpenOptions, ThreadEventPayload,
};

fn run_git_helper(dir: &Path, args: &[&str]) -> String {
    let out = std::process::Command::new("git")
        .args(args)
        .current_dir(dir)
        .env("GIT_AUTHOR_NAME", "Maltor Test")
        .env("GIT_AUTHOR_EMAIL", "test@maltor.local")
        .env("GIT_COMMITTER_NAME", "Maltor Test")
        .env("GIT_COMMITTER_EMAIL", "test@maltor.local")
        .output()
        .expect("git CLI must be installed for integration tests");
    assert!(
        out.status.success(),
        "git {:?} failed: {}",
        args,
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8_lossy(&out.stdout).trim().to_owned()
}

fn init_temp_repo(repo_dir: &Path) -> String {
    std::fs::create_dir_all(repo_dir).unwrap();
    run_git_helper(repo_dir, &["init", "-b", "main"]);
    std::fs::write(repo_dir.join("README.md"), "base line\n").unwrap();
    run_git_helper(repo_dir, &["add", "README.md"]);
    run_git_helper(repo_dir, &["commit", "-m", "initial"]);
    run_git_helper(repo_dir, &["rev-parse", "HEAD"])
}

#[cfg(unix)]
fn is_pid_alive(pid: u32) -> bool {
    let status = std::process::Command::new("kill")
        .args(["-0", &pid.to_string()])
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status();
    matches!(status, Ok(s) if s.success())
}

struct UnavailableKeyring;

impl KeyringBackend for UnavailableKeyring {
    fn get(&self, _service: &str, _key: &str) -> Result<Option<SecretValue>, SecretError> {
        Err(SecretError::KeyringUnavailable {
            reason: "simulated headless keyring failure".to_owned(),
        })
    }

    fn set(&self, _service: &str, _key: &str, _value: &str) -> Result<(), SecretError> {
        Err(SecretError::KeyringUnavailable {
            reason: "simulated headless keyring failure".to_owned(),
        })
    }

    fn delete(&self, _service: &str, _key: &str) -> Result<bool, SecretError> {
        Err(SecretError::KeyringUnavailable {
            reason: "simulated headless keyring failure".to_owned(),
        })
    }
}

// =============================================================================
// Failure Class 1: Malformed / hostile inputs
// =============================================================================

#[tokio::test]
async fn class1_malformed_and_hostile_inputs_are_rejected_across_all_subsystems() {
    // 1a. Contract IDs: empty, whitespace, oversized (>128)
    for bad_id in ["", "   ", &"x".repeat(129)] {
        assert!(ProjectId::new(bad_id).is_err());
        assert!(ThreadId::new(bad_id).is_err());
        assert!(TurnId::new(bad_id).is_err());
        assert!(IdempotencyKey::new(bad_id).is_err());
    }

    // 1b. Storage: out-of-range last_seq (> MAX_SAFE_INTEGER) and zero limit
    let db = StorageClient::open_in_memory().await.unwrap();
    let tid = ThreadId::new("thr-bounds").unwrap();
    let seq_err = db
        .list_events_after_seq(&tid, MAX_SAFE_INTEGER + 1, Some(10))
        .await
        .expect_err("last_seq > MAX_SAFE_INTEGER must fail");
    assert_eq!(seq_err.error_code(), ErrorCode::InvalidInput);

    let limit_err = db
        .list_events_after_seq(&tid, 0, Some(0))
        .await
        .expect_err("limit == 0 must fail");
    assert_eq!(limit_err.error_code(), ErrorCode::InvalidInput);
    db.close().await.unwrap();

    // 1c. PTY: out-of-range dimensions & capacity overflow
    let pool = PtyPool::new(PtyPoolOptions { max_ptys: 1 });
    for (cols, rows) in [(0, 24), (1, 24), (501, 24), (80, 0), (80, 201)] {
        let err = pool
            .create(PtyCreateOptions {
                cols: Some(cols),
                rows: Some(rows),
                ..Default::default()
            })
            .await
            .expect_err("invalid PTY dims must fail");
        assert!(matches!(err, PtyError::InvalidDimensions { .. }));
    }

    let shell = if cfg!(windows) { "cmd.exe" } else { "/bin/sh" };
    let active = pool
        .create(PtyCreateOptions {
            shell: Some(shell.to_owned()),
            ..Default::default()
        })
        .await
        .unwrap();

    let resize_err = pool
        .resize(&active.pty_id, 501, 24)
        .await
        .expect_err("invalid resize dims must fail");
    assert!(matches!(resize_err, PtyError::InvalidDimensions { .. }));

    let cap_err = pool
        .create(PtyCreateOptions {
            shell: Some(shell.to_owned()),
            ..Default::default()
        })
        .await
        .expect_err("exceeding max_ptys must fail");
    assert!(matches!(cap_err, PtyError::CapacityReached { max_ptys: 1 }));
    pool.destroy_all().await;

    // 1d. Git: leading-'-' option injection and worktree path traversal
    let temp = tempfile::tempdir().unwrap();
    let repo_dir = temp.path().join("repo");
    let wt_root = temp.path().join("worktrees");
    let base_sha = init_temp_repo(&repo_dir);
    std::fs::create_dir_all(&wt_root).unwrap();

    let git = GitAdapter::with_default_runner();
    let inject_branch = git
        .create_worktree(CreateWorktreeRequest {
            repo_dir: repo_dir.clone(),
            worktree_root: wt_root.clone(),
            worktree_path: wt_root.join("safe-wt"),
            branch: "--upload-pack=sh".to_owned(),
            base_commit: base_sha.clone(),
        })
        .await
        .expect_err("leading '-' branch must be rejected");
    assert!(matches!(inject_branch, GitError::InvalidRef { .. }));

    let escape_path = git
        .create_worktree(CreateWorktreeRequest {
            repo_dir: repo_dir.clone(),
            worktree_root: wt_root.clone(),
            worktree_path: wt_root.join("../escaped-wt"),
            branch: "feat/safe".to_owned(),
            base_commit: base_sha.clone(),
        })
        .await
        .expect_err("path traversal must be rejected");
    assert!(matches!(escape_path, GitError::InvalidPath { .. }));

    let inject_merge = git
        .check_merge_tree(&repo_dir, "--all", "main")
        .await
        .expect_err("leading '-' merge ref must be rejected");
    assert!(matches!(inject_merge, GitError::InvalidRef { .. }));

    // 1e. Proxy: unsupported schemes, malformed URLs, newline injection, CIDR in extra_no_proxy
    for bad_proxy in [
        "ftp://proxy.local:21",
        "socks4://127.0.0.1:1080",
        "file:///etc/passwd",
        "http://",
        "http://proxy.local:8080\r\nEvil: 1",
    ] {
        assert!(ProxyUrl::parse(bad_proxy).is_err());
    }
    assert!(ProxyConfig::new(None, None, None, vec!["127.0.0.0/8".to_owned()]).is_err());
}

// =============================================================================
// Failure Class 2: Timeout / corruption / constraint fail-closed
// =============================================================================

#[tokio::test]
async fn class2_timeout_corruption_and_fk_violations_fail_closed() {
    let temp = tempfile::tempdir().unwrap();

    // 2a. Hung subprocess killed on timeout
    let runner = ManagedProcessGitRunner::default();
    let (prog, args) = if cfg!(windows) {
        (
            "cmd".to_owned(),
            vec!["/C".to_owned(), "ping -n 10 127.0.0.1".to_owned()],
        )
    } else {
        (
            "/bin/sh".to_owned(),
            vec!["-c".to_owned(), "sleep 15".to_owned()],
        )
    };
    let timeout_err = runner
        .run(GitCommandSpec {
            program: prog,
            args,
            cwd: temp.path().to_path_buf(),
            env: BTreeMap::new(),
            timeout: Duration::from_millis(120),
        })
        .await
        .expect_err("hung subprocess must time out");
    assert!(matches!(timeout_err, GitError::Timeout { .. }));

    // 2b. Tampered encrypted secret file rejected fail-closed with zero secret leakage
    let secrets_dir = temp.path().join("secrets");
    let store = EncryptedFileSecretStore::new(&secrets_dir);
    let sensitive = "sk-antigravity-super-secret-value";
    store.set("anthropic_key", sensitive).unwrap();

    let mut raw_bytes = std::fs::read(store.vault_path()).unwrap();
    let mid = raw_bytes.len() / 2;
    raw_bytes[mid] ^= 0xFF;
    std::fs::write(store.vault_path(), raw_bytes).unwrap();

    let tamper_err = store
        .get("anthropic_key")
        .expect_err("tampered ciphertext must fail closed");
    assert!(matches!(tamper_err, SecretError::CorruptedVault { .. }));
    assert!(!tamper_err.to_string().contains(sensitive));
    assert!(!format!("{tamper_err:?}").contains(sensitive));

    // 2c. SQLite FK violations rejected with ErrorCode::Conflict
    let db = StorageClient::open_in_memory().await.unwrap();
    let fk_err = db
        .create_thread(Thread {
            id: ThreadId::new("thr-orphan-fk").unwrap(),
            project_id: Some(ProjectId::new("missing-project").unwrap()),
            title: "Orphan".to_owned(),
            agent_driver: "acp-v1".to_owned(),
            model: None,
            status: ThreadStatus::Idle,
            created_at: "2026-12-26T00:00:00Z".to_owned(),
            updated_at: "2026-12-26T00:00:00Z".to_owned(),
        })
        .await
        .expect_err("FK violation must fail");
    assert_eq!(fk_err.error_code(), ErrorCode::Conflict);
    assert!(!fk_err.is_retryable());
    db.close().await.unwrap();
}

// =============================================================================
// Failure Class 3: Concurrency & idempotency
// =============================================================================

#[tokio::test]
async fn class3_idempotency_conflict_rollback_and_concurrent_wal_and_pty_sessions() {
    let temp = tempfile::tempdir().unwrap();
    let db_path = temp.path().join("wal-concurrent").join("maltor.sqlite");
    let (db, _) = StorageClient::open(StorageOpenOptions::file(&db_path))
        .await
        .unwrap();

    let now = "2026-12-26T10:00:00Z";
    let thread_id = ThreadId::new("thr-concurrent").unwrap();
    let user_turn_id = TurnId::new("turn-u1").unwrap();
    let assistant_turn_id = TurnId::new("turn-a1").unwrap();
    let run_id = RunId::new("run-1").unwrap();
    let idem_key = IdempotencyKey::new("idem-shared").unwrap();

    db.create_thread(Thread {
        id: thread_id.clone(),
        project_id: None,
        title: "Concurrent".to_owned(),
        agent_driver: "acp-v1".to_owned(),
        model: None,
        status: ThreadStatus::Running,
        created_at: now.to_owned(),
        updated_at: now.to_owned(),
    })
    .await
    .unwrap();

    db.create_turn_pair(CreateTurnPairInput {
        user_turn: Turn {
            id: user_turn_id.clone(),
            thread_id: thread_id.clone(),
            role: TurnRole::User,
            content: "first".to_owned(),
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

    // Duplicate (thread_id, idempotency_key) must fail with Conflict & leave turn count at 2
    let dup = db
        .create_turn_pair(CreateTurnPairInput {
            user_turn: Turn {
                id: TurnId::new("turn-u2").unwrap(),
                thread_id: thread_id.clone(),
                role: TurnRole::User,
                content: "duplicate".to_owned(),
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
        .expect_err("duplicate idempotency key must conflict");
    assert_eq!(dup.error_code(), ErrorCode::Conflict);
    assert_eq!(db.list_turns_by_thread(&thread_id).await.unwrap().len(), 2);

    // Concurrent WAL writes: 20 parallel event appends must produce strictly sequential 1..=20
    let mut handles = Vec::new();
    for idx in 0..20_u32 {
        let db_clone = db.clone();
        let tid = thread_id.clone();
        let turn_id = assistant_turn_id.clone();
        let rid = run_id.clone();
        handles.push(tokio::spawn(async move {
            db_clone
                .append_event(AppendThreadEventInput {
                    id: EventId::new(format!("evt-par-{idx}")).unwrap(),
                    thread_id: tid,
                    turn_id,
                    run_id: Some(rid),
                    occurred_at: now.to_owned(),
                    payload: ThreadEventPayload::TextDelta(TextDeltaEventPayload {
                        delta: format!("chunk-{idx}"),
                        message_id: None,
                    }),
                })
                .await
        }));
    }

    let mut seqs = Vec::new();
    for handle in handles {
        let ev = handle.await.unwrap().unwrap();
        seqs.push(ev.seq());
    }
    seqs.sort_unstable();
    assert_eq!(seqs, (1..=20).collect::<Vec<u64>>());
    assert_eq!(db.get_latest_event_seq(&thread_id).await.unwrap(), 20);
    db.close().await.unwrap();

    // Concurrent PTY sessions up to max_ptys=3
    let pool = PtyPool::new(PtyPoolOptions { max_ptys: 3 });
    let shell = if cfg!(windows) { "cmd.exe" } else { "/bin/sh" };
    let mut pty_tasks = Vec::new();
    for _ in 0..3 {
        let pool_ref = pool.clone();
        let sh = shell.to_owned();
        pty_tasks.push(tokio::spawn(async move {
            pool_ref
                .create(PtyCreateOptions {
                    shell: Some(sh),
                    ..Default::default()
                })
                .await
        }));
    }
    for task in pty_tasks {
        assert!(task.await.unwrap().is_ok());
    }
    assert_eq!(pool.list().len(), 3);
    pool.destroy_all().await;
    assert!(pool.list().is_empty());
}

// =============================================================================
// Failure Class 4: Restart & migration recovery
// =============================================================================

#[tokio::test]
async fn class4_migration_backup_wal_reopen_orphan_recovery_and_secret_reopen() {
    let temp = tempfile::tempdir().unwrap();
    let db_path = temp.path().join("state").join("maltor.sqlite");
    let backups_dir = temp.path().join("backups");

    // 4a. Populate v1 DB, close, upgrade to v2 -> backup created & v1 row preserved
    let (v1, v1_report) = StorageClient::open(
        StorageOpenOptions::file(&db_path)
            .with_backups_dir(&backups_dir)
            .with_target_version(1),
    )
    .await
    .unwrap();
    assert_eq!(v1_report.current_version, 1);
    v1.set_system_meta("daemon_instance_id", "inst-001", "2026-12-26T00:00:00Z")
        .await
        .unwrap();
    v1.close().await.unwrap();

    let (v2, v2_report) =
        StorageClient::open(StorageOpenOptions::file(&db_path).with_backups_dir(&backups_dir))
            .await
            .unwrap();
    assert!(v2_report.applied);
    assert_eq!(v2_report.previous_version, 1);
    assert_eq!(v2_report.current_version, 2);
    let backup = v2_report.backup_path.expect("pre-migration backup created");
    assert!(backup.exists());

    // Seed active project, running thread, in-flight turn, events, and pending approval
    let now = "2026-12-26T12:00:00Z";
    let pid = ProjectId::new("proj-restart").unwrap();
    let tid = ThreadId::new("thr-restart").unwrap();
    let u_turn = TurnId::new("turn-u-r").unwrap();
    let a_turn = TurnId::new("turn-a-r").unwrap();
    let rid = RunId::new("run-r").unwrap();
    let aid = ApprovalId::new("apr-r").unwrap();

    v2.create_project(Project {
        id: pid.clone(),
        name: "RestartProj".to_owned(),
        directories: vec!["/tmp/proj".to_owned()],
        created_at: now.to_owned(),
        updated_at: now.to_owned(),
    })
    .await
    .unwrap();
    v2.create_thread(Thread {
        id: tid.clone(),
        project_id: Some(pid),
        title: "In-flight thread".to_owned(),
        agent_driver: "acp-v1".to_owned(),
        model: Some("claude-sonnet".to_owned()),
        status: ThreadStatus::WaitingApproval,
        created_at: now.to_owned(),
        updated_at: now.to_owned(),
    })
    .await
    .unwrap();
    v2.create_turn_pair(CreateTurnPairInput {
        user_turn: Turn {
            id: u_turn,
            thread_id: tid.clone(),
            role: TurnRole::User,
            content: "deploy".to_owned(),
            status: TurnStatus::Completed,
            created_at: now.to_owned(),
            completed_at: Some(now.to_owned()),
        },
        assistant_turn: Turn {
            id: a_turn.clone(),
            thread_id: tid.clone(),
            role: TurnRole::Assistant,
            content: "working...".to_owned(),
            status: TurnStatus::WaitingApproval,
            created_at: now.to_owned(),
            completed_at: None,
        },
        run_id: rid.clone(),
        idempotency_key: IdempotencyKey::new("idem-restart").unwrap(),
    })
    .await
    .unwrap();
    v2.append_event(AppendThreadEventInput {
        id: EventId::new("evt-r-1").unwrap(),
        thread_id: tid.clone(),
        turn_id: a_turn.clone(),
        run_id: Some(rid.clone()),
        occurred_at: now.to_owned(),
        payload: ThreadEventPayload::TurnStarted(TurnStartedEventPayload {
            role: TurnRole::Assistant,
            content: None,
        }),
    })
    .await
    .unwrap();
    v2.append_event(AppendThreadEventInput {
        id: EventId::new("evt-r-2").unwrap(),
        thread_id: tid.clone(),
        turn_id: a_turn.clone(),
        run_id: Some(rid),
        occurred_at: now.to_owned(),
        payload: ThreadEventPayload::TextDelta(TextDeltaEventPayload {
            delta: "persisted across restart".to_owned(),
            message_id: None,
        }),
    })
    .await
    .unwrap();
    v2.create_approval(ApprovalRequest {
        id: aid.clone(),
        thread_id: tid.clone(),
        turn_id: a_turn.clone(),
        tool_name: "shell.exec".to_owned(),
        summary: "Run deploy".to_owned(),
        risk: ApprovalRisk::High,
        payload: serde_json::json!({"cmd": "deploy"}),
        status: ApprovalStatus::Pending,
        decision_reason: None,
        created_at: now.to_owned(),
        resolved_at: None,
    })
    .await
    .unwrap();
    v2.close().await.unwrap();

    // 4b. Reopen after simulated restart -> no migration re-run, WAL events replay, orphans reconciled
    let (reopened, reopen_report) =
        StorageClient::open(StorageOpenOptions::file(&db_path).with_backups_dir(&backups_dir))
            .await
            .unwrap();
    assert!(!reopen_report.applied);
    assert!(reopen_report.backup_path.is_none());

    let replayed = reopened
        .list_events_after_seq(&tid, 1, Some(50))
        .await
        .unwrap();
    assert_eq!(replayed.len(), 1);
    assert_eq!(replayed[0].seq(), 2);

    let recovery = reopened
        .recover_orphaned_state("2026-12-26T12:10:00Z", "daemon restarted")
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
    assert_eq!(
        reopened.get_thread(&tid).await.unwrap().unwrap().status,
        ThreadStatus::Interrupted
    );
    assert_eq!(reopened.count_pending_approvals().await.unwrap(), 0);
    assert!(
        reopened
            .resolve_approval(ResolveApprovalInput {
                id: aid,
                decision: ApprovalDecision::ApprovedOnce,
                resolved_at: "2026-12-26T12:11:00Z".to_owned(),
                reason: None,
            })
            .await
            .unwrap()
            .is_none()
    );
    reopened.close().await.unwrap();

    // 4c. SecretStore automatic keyring fallback + reopen persistence
    let secret_dir = temp.path().join("secret-vault");
    let store_a = SecretStore::with_keyring_backend(
        "maltor-integration",
        &secret_dir,
        SecretBackendPolicy::Auto,
        Arc::new(UnavailableKeyring),
    );
    store_a
        .set("api_token", "tok-survives-restart")
        .await
        .unwrap();
    assert_eq!(store_a.active_backend(), SecretBackendKind::EncryptedFile);

    let store_b = SecretStore::new(
        "maltor-integration",
        &secret_dir,
        SecretBackendPolicy::ForceFile,
    );
    let recovered_secret = store_b
        .get("api_token")
        .await
        .unwrap()
        .expect("secret present");
    assert_eq!(recovered_secret.expose_secret(), "tok-survives-restart");
}

// =============================================================================
// Failure Class 5: Resource cleanup & proxy + git integration
// =============================================================================

#[tokio::test]
async fn class5_pty_pid_reaping_worktree_cleanup_and_proxy_no_proxy_merge() {
    // 5a. PtyPool::destroy_all reaps spawned shell PIDs
    let pool = PtyPool::new(PtyPoolOptions { max_ptys: 4 });
    let shell = if cfg!(windows) { "cmd.exe" } else { "/bin/sh" };
    let s1 = pool
        .create(PtyCreateOptions {
            shell: Some(shell.to_owned()),
            ..Default::default()
        })
        .await
        .unwrap();
    let s2 = pool
        .create(PtyCreateOptions {
            shell: Some(shell.to_owned()),
            ..Default::default()
        })
        .await
        .unwrap();

    pool.destroy_all().await;
    assert!(pool.list().is_empty());

    #[cfg(unix)]
    {
        for pid in [s1.pid, s2.pid].into_iter().flatten() {
            let mut dead = false;
            for _ in 0..30 {
                if !is_pid_alive(pid) {
                    dead = true;
                    break;
                }
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
            assert!(dead, "PTY child PID {pid} must be reaped after destroy_all");
        }
    }

    // 5b. ProxyConfig env injection + GitAdapter worktree cleanup + zero-dirty-tree merge-tree
    let proxy = ProxyConfig::new(
        Some("http://user:hidden@proxy.internal:8080"),
        Some("https://proxy.internal:8443"),
        Some("socks5h://proxy.internal:1080"),
        vec![".corp.local".to_owned()],
    )
    .unwrap();
    let mut base_env = BTreeMap::new();
    base_env.insert("NO_PROXY".to_owned(), "custom.local".to_owned());
    let injected_env = proxy.build_env(&base_env);
    let no_proxy = injected_env.get("NO_PROXY").unwrap();
    for required in REQUIRED_NO_PROXY_ENTRIES {
        assert!(
            no_proxy.split(',').any(|item| item == required),
            "NO_PROXY missing literal {required}: {no_proxy}"
        );
    }
    assert!(!no_proxy.contains('/'), "NO_PROXY must not contain CIDR");

    let temp = tempfile::tempdir().unwrap();
    let repo_dir = temp.path().join("repo");
    let wt_root = temp.path().join("worktrees");
    let base_sha = init_temp_repo(&repo_dir);
    std::fs::create_dir_all(&wt_root).unwrap();

    let git = GitAdapter::with_default_runner().with_extra_env(injected_env);
    let wt_path = wt_root.join("cleanup-wt");
    let created = git
        .create_worktree(CreateWorktreeRequest {
            repo_dir: repo_dir.clone(),
            worktree_root: wt_root.clone(),
            worktree_path: wt_path.clone(),
            branch: "feat/cleanup-check".to_owned(),
            base_commit: base_sha,
        })
        .await
        .unwrap();

    std::fs::write(created.path.join("feature.txt"), "clean merge\n").unwrap();
    run_git_helper(&created.path, &["add", "feature.txt"]);
    run_git_helper(&created.path, &["commit", "-m", "add feature"]);

    let outcome = git
        .check_merge_tree(&repo_dir, "main", "feat/cleanup-check")
        .await
        .unwrap();
    assert!(matches!(outcome, MergeCheckOutcome::Clean { .. }));

    // Parent working tree untouched
    let parent_status = git.worktree_status(&repo_dir, None).await.unwrap();
    assert!(parent_status.is_clean);

    // Remove worktree cleans filesystem, git metadata, and branch
    git.remove_worktree(RemoveWorktreeRequest {
        repo_dir: repo_dir.clone(),
        worktree_root: wt_root,
        worktree_path: created.path.clone(),
        branch: Some("feat/cleanup-check".to_owned()),
        force: true,
    })
    .await
    .unwrap();

    assert!(!created.path.exists());
    let worktree_list = run_git_helper(&repo_dir, &["worktree", "list", "--porcelain"]);
    assert!(
        !worktree_list.contains("cleanup-wt"),
        "git worktree metadata must be cleaned: {worktree_list}"
    );
}
