#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use maltor_contract::errors::ErrorCode;
use maltor_contract::events::thread::{
    ApprovalDecision, ApprovalStatus, ThreadEvent, ThreadStatus, TurnStatus,
};
use maltor_contract::ids::{ApprovalId, DaemonInstanceId, IdempotencyKey, ProjectId, ThreadId};
use maltor_contract::rpc::approvals::{ApprovalListPendingQuery, ApprovalResolveInput};
use maltor_contract::rpc::projects::{ProjectCreateInput, ProjectUpdateInput};
use maltor_contract::rpc::system::SystemEchoInput;
use maltor_contract::rpc::threads::{
    ThreadCreateInput, ThreadListEventsQuery, ThreadListQuery, ThreadSendMessageInput,
};
use maltor_daemon_core::domains::{
    DomainBroadcastEvent, DomainServices, DomainServicesConfig, StaticCommandLaunchResolver,
};
use maltor_daemon_core::spawner::RegistryAgentSpawner;
use maltor_daemon_core::storage::{StorageClient, StorageOpenOptions};
use maltor_process::ProcessRegistry;
use tokio::sync::broadcast;

fn fake_acp_agent_path() -> PathBuf {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../packages/agents/test/conformance/fake-acp-agent.mjs");
    assert!(
        path.exists(),
        "fake-acp-agent.mjs fixture missing at {}",
        path.display()
    );
    path
}

fn node_command() -> String {
    std::env::var("NODE_BINARY").unwrap_or_else(|_| "node".to_owned())
}

struct TestHarness {
    services: DomainServices,
    registry: ProcessRegistry,
    _temp_dir: tempfile::TempDir,
    workspace_dir: PathBuf,
}

async fn create_harness(
    command: String,
    args: Vec<String>,
    approval_lease_timeout: Duration,
) -> TestHarness {
    let temp_dir = tempfile::tempdir().expect("create temp dir");
    let db_path = temp_dir.path().join("data").join("maltor.sqlite");
    let workspace_dir = temp_dir.path().join("workspace");
    std::fs::create_dir_all(&workspace_dir).expect("create workspace dir");

    let (storage, _) = StorageClient::open(StorageOpenOptions::file(&db_path))
        .await
        .expect("open real sqlite WAL storage");

    let registry = ProcessRegistry::new();
    let spawner = Arc::new(RegistryAgentSpawner::new(registry.clone()));
    let resolver = Arc::new(StaticCommandLaunchResolver::new(command, args));

    let config = DomainServicesConfig::new(
        DaemonInstanceId::new("daemon-e2e-1").unwrap(),
        storage,
        spawner,
        resolver,
    )
    .with_approval_lease_timeout(approval_lease_timeout);

    let services = DomainServices::new(config);
    TestHarness {
        services,
        registry,
        _temp_dir: temp_dir,
        workspace_dir,
    }
}

async fn create_fake_acp_harness(approval_lease_timeout: Duration) -> TestHarness {
    let fixture = fake_acp_agent_path().to_string_lossy().into_owned();
    create_harness(node_command(), vec![fixture], approval_lease_timeout).await
}

async fn create_thread(
    svc: &DomainServices,
    project_id: Option<ProjectId>,
    title: &str,
) -> maltor_contract::rpc::threads::Thread {
    svc.threads
        .create(ThreadCreateInput {
            project_id,
            title: title.to_owned(),
            agent_driver: None,
            model: None,
        })
        .await
        .unwrap()
}

async fn send_msg(
    svc: &DomainServices,
    thread_id: &ThreadId,
    idem_key: &str,
    content: &str,
) -> maltor_contract::rpc::threads::ThreadSendMessageOutput {
    svc.threads
        .send_message(
            thread_id,
            ThreadSendMessageInput {
                idempotency_key: IdempotencyKey::new(idem_key).unwrap(),
                content: content.to_owned(),
            },
        )
        .await
        .unwrap()
}

async fn wait_for_thread_event<F>(
    rx: &mut broadcast::Receiver<DomainBroadcastEvent>,
    timeout: Duration,
    mut predicate: F,
) -> ThreadEvent
where
    F: FnMut(&ThreadEvent) -> bool,
{
    tokio::time::timeout(timeout, async {
        loop {
            match rx.recv().await {
                Ok(DomainBroadcastEvent::ThreadEvent(ev)) if predicate(&ev) => return ev,
                Ok(_) => continue,
                Err(broadcast::error::RecvError::Lagged(_)) => continue,
                Err(broadcast::error::RecvError::Closed) => {
                    panic!("domain event bus closed while waiting for event");
                }
            }
        }
    })
    .await
    .expect("timed out waiting for matching thread event")
}

async fn wait_for_turn_completed(
    rx: &mut broadcast::Receiver<DomainBroadcastEvent>,
    run_id: &maltor_contract::ids::RunId,
) -> String {
    match wait_for_thread_event(rx, Duration::from_secs(10), |ev| {
        matches!(ev, ThreadEvent::TurnCompleted { run_id: rid, .. } if rid.as_ref() == Some(run_id))
    })
    .await
    {
        ThreadEvent::TurnCompleted { payload, .. } => {
            assert_eq!(payload.stop_reason, "end_turn");
            payload.content
        }
        other => panic!("expected TurnCompleted, got {other:?}"),
    }
}

async fn wait_for_approval_requested(
    rx: &mut broadcast::Receiver<DomainBroadcastEvent>,
    run_id: &maltor_contract::ids::RunId,
) -> ApprovalId {
    match wait_for_thread_event(rx, Duration::from_secs(10), |ev| {
        matches!(ev, ThreadEvent::ApprovalRequested { run_id: rid, .. } if rid.as_ref() == Some(run_id))
    })
    .await
    {
        ThreadEvent::ApprovalRequested { payload, .. } => {
            assert_eq!(payload.approval.status, ApprovalStatus::Pending);
            payload.approval.id
        }
        other => panic!("expected ApprovalRequested, got {other:?}"),
    }
}

#[tokio::test]
async fn happy_path_streaming_approval_loop_session_grant_and_cursor_pagination() {
    let harness = create_fake_acp_harness(Duration::from_secs(10)).await;
    let svc = &harness.services;

    // 1. Project CRUD + Thread creation.
    let project = svc
        .projects
        .create(ProjectCreateInput {
            name: "  Maltor Core  ".to_owned(),
            directories: Some(vec![harness.workspace_dir.to_string_lossy().into_owned()]),
        })
        .await
        .unwrap();
    let updated = svc
        .projects
        .update(
            &project.id,
            ProjectUpdateInput {
                name: Some("Maltor Engine".to_owned()),
                directories: None,
            },
        )
        .await
        .unwrap();
    assert_eq!(updated.name, "Maltor Engine");

    let thread = create_thread(svc, Some(project.id.clone()), "Agent E2E Loop").await;
    assert_eq!(thread.agent_driver, "acp-v1");
    assert_eq!(thread.status, ThreadStatus::Idle);
    assert_eq!(
        svc.threads
            .list(ThreadListQuery {
                project_id: Some(project.id.clone())
            })
            .await
            .unwrap()
            .threads
            .len(),
        1
    );

    let mut rx = svc.subscribe_events();

    // 2. Turn 1: normal streaming turn (thinking + tool call + text deltas + completion).
    let turn1 = send_msg(svc, &thread.id, "idem-happy-1", "ping").await;
    assert_eq!(
        wait_for_turn_completed(&mut rx, &turn1.run_id).await,
        "Hello echo:ping"
    );

    // 3. Turn 2: NEED_PERMISSION -> WaitingApproval -> resolve ApprovedOnce.
    let turn2 = send_msg(svc, &thread.id, "idem-perm-once", "NEED_PERMISSION").await;
    let approval_id = wait_for_approval_requested(&mut rx, &turn2.run_id).await;

    let detail_waiting = svc.threads.get(&thread.id).await.unwrap();
    assert_eq!(detail_waiting.thread.status, ThreadStatus::WaitingApproval);
    assert_eq!(detail_waiting.pending_approvals.len(), 1);

    let resolved = svc
        .approvals
        .resolve(
            &approval_id,
            ApprovalResolveInput {
                decision: ApprovalDecision::ApprovedOnce,
                reason: Some("Allow diagnostic".to_owned()),
            },
        )
        .await
        .unwrap();
    assert_eq!(resolved.status, ApprovalStatus::ApprovedOnce);

    assert_eq!(
        wait_for_turn_completed(&mut rx, &turn2.run_id).await,
        "permission:selected:allow_once"
    );

    // 4. Turn 3: resolve with ApprovedSession, then Turn 4 skips prompting automatically.
    let turn3 = send_msg(svc, &thread.id, "idem-perm-session-1", "NEED_PERMISSION").await;
    let approval_id3 = wait_for_approval_requested(&mut rx, &turn3.run_id).await;
    svc.approvals
        .resolve(
            &approval_id3,
            ApprovalResolveInput {
                decision: ApprovalDecision::ApprovedSession,
                reason: Some("Remember for thread".to_owned()),
            },
        )
        .await
        .unwrap();
    let _ = wait_for_turn_completed(&mut rx, &turn3.run_id).await;

    let turn4 = send_msg(svc, &thread.id, "idem-perm-session-2", "NEED_PERMISSION").await;
    assert_eq!(
        wait_for_turn_completed(&mut rx, &turn4.run_id).await,
        "permission:selected:allow_once"
    );

    // Verify Turn 4 produced zero ApprovalRequested events in SQLite.
    let all_events = svc
        .threads
        .list_events(&thread.id, ThreadListEventsQuery::default())
        .await
        .unwrap();
    assert!(
        !all_events.events.iter().any(|ev| matches!(
            ev,
            ThreadEvent::ApprovalRequested { run_id, .. } if run_id.as_ref() == Some(&turn4.run_id)
        )),
        "ApprovedSession must skip creating pending approval rows on repeat tool calls"
    );

    // 5. Cursor pagination (`last_seq` + `limit`) yields zero duplicates and exact sequence parity.
    let mut paginated = Vec::new();
    let mut cursor = 0u64;
    loop {
        let page = svc
            .threads
            .list_events(
                &thread.id,
                ThreadListEventsQuery {
                    last_seq: Some(cursor),
                    limit: Some(3),
                },
            )
            .await
            .unwrap();
        assert_eq!(page.latest_seq, all_events.latest_seq);
        if page.events.is_empty() {
            break;
        }
        for ev in page.events {
            assert!(ev.seq() > cursor, "event seq must strictly advance");
            cursor = ev.seq();
            paginated.push(ev);
        }
    }
    assert_eq!(paginated, all_events.events);
    assert_eq!(cursor, all_events.latest_seq);

    svc.shutdown(Duration::from_secs(3)).await;
    svc.storage.close().await.unwrap();
    assert_eq!(harness.registry.active_count(), 0);
    assert_eq!(harness.registry.tracked_pgid_count(), 0);
}

#[tokio::test]
async fn failure_class_1_not_found_and_idempotency_conflict_across_domains() {
    let harness = create_fake_acp_harness(Duration::from_secs(10)).await;
    let svc = &harness.services;

    // Missing project / thread / approval return NotFound.
    let missing_proj = ProjectId::new("proj-does-not-exist").unwrap();
    assert_eq!(
        svc.projects
            .get(&missing_proj)
            .await
            .unwrap_err()
            .envelope
            .code,
        ErrorCode::NotFound
    );
    assert_eq!(
        svc.threads
            .create(ThreadCreateInput {
                project_id: Some(missing_proj),
                title: "Orphan thread".to_owned(),
                agent_driver: None,
                model: None,
            })
            .await
            .unwrap_err()
            .envelope
            .code,
        ErrorCode::NotFound
    );

    let missing_thr = ThreadId::new("thd-does-not-exist").unwrap();
    assert_eq!(
        svc.threads
            .get(&missing_thr)
            .await
            .unwrap_err()
            .envelope
            .code,
        ErrorCode::NotFound
    );
    assert_eq!(
        svc.threads
            .interrupt(&missing_thr)
            .await
            .unwrap_err()
            .envelope
            .code,
        ErrorCode::NotFound
    );
    assert_eq!(
        svc.threads
            .list_events(&missing_thr, ThreadListEventsQuery::default())
            .await
            .unwrap_err()
            .envelope
            .code,
        ErrorCode::NotFound
    );

    let missing_apr = ApprovalId::new("apr-does-not-exist").unwrap();
    assert_eq!(
        svc.approvals
            .resolve(
                &missing_apr,
                ApprovalResolveInput {
                    decision: ApprovalDecision::Denied,
                    reason: None,
                },
            )
            .await
            .unwrap_err()
            .envelope
            .code,
        ErrorCode::NotFound
    );

    // System echo idempotency replay + conflict.
    let echo_key = IdempotencyKey::new("echo-idem-1").unwrap();
    let e1 = svc
        .system
        .echo(SystemEchoInput {
            idempotency_key: echo_key.clone(),
            message: "alpha".to_owned(),
        })
        .unwrap();
    let e2 = svc
        .system
        .echo(SystemEchoInput {
            idempotency_key: echo_key.clone(),
            message: "alpha".to_owned(),
        })
        .unwrap();
    assert_eq!(e1, e2);
    assert_eq!(
        svc.system
            .echo(SystemEchoInput {
                idempotency_key: echo_key,
                message: "beta".to_owned(),
            })
            .unwrap_err()
            .envelope
            .code,
        ErrorCode::IdempotencyConflict
    );

    // Thread send_message idempotency conflict.
    let thread = create_thread(svc, None, "Idempotency test").await;
    let mut rx = svc.subscribe_events();
    let sent = send_msg(svc, &thread.id, "msg-idem-1", "first payload").await;

    let conflict_err = svc
        .threads
        .send_message(
            &thread.id,
            ThreadSendMessageInput {
                idempotency_key: IdempotencyKey::new("msg-idem-1").unwrap(),
                content: "mutated payload".to_owned(),
            },
        )
        .await
        .unwrap_err();
    assert_eq!(conflict_err.envelope.code, ErrorCode::IdempotencyConflict);

    let _ = wait_for_turn_completed(&mut rx, &sent.run_id).await;

    svc.shutdown(Duration::from_secs(3)).await;
    svc.storage.close().await.unwrap();
}

#[tokio::test]
async fn failure_class_2_approval_lease_timeout_fail_closed_and_crashed_agent_binary() {
    // Part A: Approval lease timeout (120ms) auto-denies in SQLite and sends cancelled to agent.
    let harness = create_fake_acp_harness(Duration::from_millis(120)).await;
    let svc = &harness.services;

    let thread = create_thread(svc, None, "Lease timeout test").await;
    let mut rx = svc.subscribe_events();
    let sent = send_msg(svc, &thread.id, "idem-timeout-1", "NEED_PERMISSION").await;

    let resolved_ev = wait_for_thread_event(&mut rx, Duration::from_secs(10), |ev| {
        matches!(ev, ThreadEvent::ApprovalResolved { run_id, .. } if run_id.as_ref() == Some(&sent.run_id))
    })
    .await;
    match resolved_ev {
        ThreadEvent::ApprovalResolved { payload, .. } => {
            assert_eq!(payload.decision, ApprovalDecision::Denied);
            assert_eq!(payload.approval.status, ApprovalStatus::Denied);
            assert_eq!(payload.reason.as_deref(), Some("Approval lease timed out"));
        }
        other => panic!("expected ApprovalResolved, got {other:?}"),
    }

    assert_eq!(
        wait_for_turn_completed(&mut rx, &sent.run_id).await,
        "permission:cancelled"
    );
    assert_eq!(svc.approvals.count_pending().await.unwrap(), 0);
    svc.shutdown(Duration::from_secs(3)).await;
    svc.storage.close().await.unwrap();

    // Part B: Crashed / invalid executable settles thread to Error and turn to Failed.
    let broken_harness = create_harness(
        "/nonexistent-maltor-agent-executable-404".to_owned(),
        vec![],
        Duration::from_secs(10),
    )
    .await;
    let broken_svc = &broken_harness.services;

    let broken_thread = create_thread(broken_svc, None, "Broken agent test").await;
    let mut broken_rx = broken_svc.subscribe_events();
    let broken_sent = send_msg(broken_svc, &broken_thread.id, "idem-broken-1", "hello").await;

    let failed_ev = wait_for_thread_event(&mut broken_rx, Duration::from_secs(10), |ev| {
        matches!(ev, ThreadEvent::TurnFailed { run_id, .. } if run_id.as_ref() == Some(&broken_sent.run_id))
    })
    .await;
    match failed_ev {
        ThreadEvent::TurnFailed { payload, .. } => {
            assert_eq!(payload.code.as_deref(), Some("AGENT_RUNTIME_ERROR"));
            assert!(!payload.message.is_empty());
        }
        other => panic!("expected TurnFailed, got {other:?}"),
    }

    let detail = broken_svc.threads.get(&broken_thread.id).await.unwrap();
    assert_eq!(detail.thread.status, ThreadStatus::Error);
    let assistant_turn = detail
        .turns
        .iter()
        .find(|t| t.id == broken_sent.assistant_turn.id)
        .unwrap();
    assert_eq!(assistant_turn.status, TurnStatus::Failed);
    assert_eq!(broken_svc.runs.active_run_count(), 0);

    broken_svc.shutdown(Duration::from_secs(3)).await;
    broken_svc.storage.close().await.unwrap();
}

#[tokio::test]
async fn failure_class_3_concurrent_replay_active_conflict_and_double_resolve_conflict() {
    let harness = create_fake_acp_harness(Duration::from_secs(10)).await;
    let svc = &harness.services;

    let thread = create_thread(svc, None, "Concurrency test").await;
    let mut rx = svc.subscribe_events();
    let sent1 = send_msg(svc, &thread.id, "idem-active-1", "CANCEL_ME").await;

    // Wait until the subprocess is definitely live and streaming.
    wait_for_thread_event(&mut rx, Duration::from_secs(10), |ev| {
        matches!(ev, ThreadEvent::TextDelta { run_id, .. } if run_id.as_ref() == Some(&sent1.run_id))
    })
    .await;
    assert_eq!(harness.registry.active_count(), 1);

    // Same idempotency key + same content while active replays identically without spawning a 2nd child.
    let replay = send_msg(svc, &thread.id, "idem-active-1", "CANCEL_ME").await;
    assert_eq!(replay.run_id, sent1.run_id);
    assert_eq!(replay.user_turn.id, sent1.user_turn.id);
    assert_eq!(replay.assistant_turn.id, sent1.assistant_turn.id);
    assert_eq!(harness.registry.active_count(), 1);

    // Different idempotency key while active fails with Conflict.
    let active_conflict = svc
        .threads
        .send_message(
            &thread.id,
            ThreadSendMessageInput {
                idempotency_key: IdempotencyKey::new("idem-active-2").unwrap(),
                content: "another message".to_owned(),
            },
        )
        .await
        .unwrap_err();
    assert_eq!(active_conflict.envelope.code, ErrorCode::Conflict);

    // Interrupt so we can test double-resolving an approval cleanly.
    let interrupted = svc.threads.interrupt(&thread.id).await.unwrap();
    assert!(interrupted.interrupted);

    let sent2 = send_msg(svc, &thread.id, "idem-double-resolve", "NEED_PERMISSION").await;
    let approval_id = wait_for_approval_requested(&mut rx, &sent2.run_id).await;

    svc.approvals
        .resolve(
            &approval_id,
            ApprovalResolveInput {
                decision: ApprovalDecision::ApprovedOnce,
                reason: None,
            },
        )
        .await
        .unwrap();
    let dup_resolve = svc
        .approvals
        .resolve(
            &approval_id,
            ApprovalResolveInput {
                decision: ApprovalDecision::Denied,
                reason: None,
            },
        )
        .await
        .unwrap_err();
    assert_eq!(dup_resolve.envelope.code, ErrorCode::Conflict);

    let _ = wait_for_turn_completed(&mut rx, &sent2.run_id).await;

    svc.shutdown(Duration::from_secs(3)).await;
    svc.storage.close().await.unwrap();
}

#[tokio::test]
async fn failure_class_4_interrupt_stops_streaming_turn_and_unblocks_pending_approval() {
    let harness = create_fake_acp_harness(Duration::from_secs(10)).await;
    let svc = &harness.services;

    let thread = create_thread(svc, None, "Interrupt test").await;
    let mut rx = svc.subscribe_events();

    // Case A: Interrupt active streaming turn (`CANCEL_ME`).
    let turn_cancel = send_msg(svc, &thread.id, "idem-interrupt-stream", "CANCEL_ME").await;

    wait_for_thread_event(&mut rx, Duration::from_secs(10), |ev| {
        matches!(ev, ThreadEvent::TextDelta { run_id, .. } if run_id.as_ref() == Some(&turn_cancel.run_id))
    })
    .await;

    let int_out = svc.threads.interrupt(&thread.id).await.unwrap();
    assert!(int_out.interrupted);
    assert_eq!(int_out.status, ThreadStatus::Interrupted);

    let after_a = svc.threads.get(&thread.id).await.unwrap();
    assert_eq!(after_a.thread.status, ThreadStatus::Interrupted);
    let asst_a = after_a
        .turns
        .iter()
        .find(|t| t.id == turn_cancel.assistant_turn.id)
        .unwrap();
    assert_eq!(asst_a.status, TurnStatus::Interrupted);

    // Case B: Interrupt while suspended on `NEED_PERMISSION`.
    let turn_perm = send_msg(svc, &thread.id, "idem-interrupt-perm", "NEED_PERMISSION").await;
    let _ = wait_for_approval_requested(&mut rx, &turn_perm.run_id).await;

    let int_perm = svc.threads.interrupt(&thread.id).await.unwrap();
    assert!(int_perm.interrupted);
    assert_eq!(int_perm.status, ThreadStatus::Interrupted);

    let pending = svc
        .approvals
        .list_pending(ApprovalListPendingQuery {
            thread_id: Some(thread.id.clone()),
        })
        .await
        .unwrap();
    assert!(pending.approvals.is_empty());

    let after_b = svc.threads.get(&thread.id).await.unwrap();
    assert_eq!(after_b.thread.status, ThreadStatus::Interrupted);
    let asst_b = after_b
        .turns
        .iter()
        .find(|t| t.id == turn_perm.assistant_turn.id)
        .unwrap();
    assert_eq!(asst_b.status, TurnStatus::Interrupted);

    svc.shutdown(Duration::from_secs(3)).await;
    svc.storage.close().await.unwrap();
}

#[tokio::test]
async fn failure_class_5_shutdown_reaps_all_spawned_agent_subprocesses() {
    let harness = create_fake_acp_harness(Duration::from_secs(10)).await;
    let svc = &harness.services;

    let thr1 = create_thread(svc, None, "Shutdown stream").await;
    let thr2 = create_thread(svc, None, "Shutdown approval").await;
    let mut rx = svc.subscribe_events();
    let run1 = send_msg(svc, &thr1.id, "idem-shutdown-1", "CANCEL_ME").await;
    let run2 = send_msg(svc, &thr2.id, "idem-shutdown-2", "NEED_PERMISSION").await;

    let mut saw_stream = false;
    let mut saw_approval = false;
    tokio::time::timeout(Duration::from_secs(10), async {
        while !(saw_stream && saw_approval) {
            if let Ok(DomainBroadcastEvent::ThreadEvent(ev)) = rx.recv().await {
                match ev {
                    ThreadEvent::TextDelta { run_id, .. }
                        if run_id.as_ref() == Some(&run1.run_id) =>
                    {
                        saw_stream = true;
                    }
                    ThreadEvent::ApprovalRequested { run_id, .. }
                        if run_id.as_ref() == Some(&run2.run_id) =>
                    {
                        saw_approval = true;
                    }
                    _ => {}
                }
            }
        }
    })
    .await
    .expect("both subprocess runs should become live before shutdown");

    assert_eq!(svc.runs.active_run_count(), 2);
    assert_eq!(harness.registry.active_count(), 2);

    svc.shutdown(Duration::from_secs(3)).await;

    assert_eq!(svc.runs.active_run_count(), 0);
    assert_eq!(svc.approvals.count_pending().await.unwrap(), 0);
    assert_eq!(harness.registry.active_count(), 0);
    assert_eq!(harness.registry.tracked_pgid_count(), 0);

    svc.storage.close().await.unwrap();
}

#[tokio::test]
async fn interrupt_during_permission_request_leaves_no_ghost_approvals_or_stale_status() {
    let harness = create_fake_acp_harness(Duration::from_secs(30)).await;
    let svc = &harness.services;

    let thread = create_thread(svc, None, "Interrupt permission race").await;

    // Case A: Repeatedly interrupt immediately after starting NEED_PERMISSION so cancellation
    // races directly against `on_permission_request` and approval persistence.
    for idx in 0..3 {
        let _sent = send_msg(
            svc,
            &thread.id,
            &format!("idem-race-{idx}"),
            "NEED_PERMISSION",
        )
        .await;

        tokio::time::sleep(Duration::from_millis(idx * 15)).await;
        let _ = svc.threads.interrupt(&thread.id).await.unwrap();

        assert_eq!(svc.runs.active_run_count(), 0, "iteration={idx}");
        assert_eq!(
            svc.approvals.count_pending().await.unwrap(),
            0,
            "ghost pending approval left on iteration={idx}"
        );
        let detail = svc.threads.get(&thread.id).await.unwrap();
        assert_ne!(
            detail.thread.status,
            ThreadStatus::WaitingApproval,
            "thread stuck in WaitingApproval on iteration={idx}"
        );
        assert!(detail.pending_approvals.is_empty(), "iteration={idx}");
    }

    // Case B: Calling interrupt when the thread has already settled Idle must not overwrite status.
    let mut rx = svc.subscribe_events();
    let fast = send_msg(svc, &thread.id, "idem-race-settled", "quick").await;
    let _ = wait_for_turn_completed(&mut rx, &fast.run_id).await;

    let idle_interrupt = svc.threads.interrupt(&thread.id).await.unwrap();
    assert!(!idle_interrupt.interrupted);
    assert_eq!(
        svc.threads.get(&thread.id).await.unwrap().thread.status,
        ThreadStatus::Idle
    );

    svc.shutdown(Duration::from_secs(3)).await;
    svc.storage.close().await.unwrap();
}
