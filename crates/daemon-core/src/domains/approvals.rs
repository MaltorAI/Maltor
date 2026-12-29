//! Interactive approval gate bridging suspended agent permission requests to SQLite and live subscribers.

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use maltor_agents::{AgentPermissionOption, AgentPermissionRequest, PermissionDecision};
use maltor_contract::errors::DomainError;
use maltor_contract::events::thread::{
    ApprovalDecision, ApprovalRequest, ApprovalRequestedEventPayload, ApprovalResolvedEventPayload,
    ApprovalRisk, ApprovalStatus,
};
use maltor_contract::ids::{ApprovalId, EventId, RunId, ThreadId, TurnId};
use maltor_contract::rpc::approvals::{
    ApprovalListPendingOutput, ApprovalListPendingQuery, ApprovalResolveInput,
};
use serde_json::json;
use tokio::sync::{broadcast, oneshot, watch};
use uuid::Uuid;

use crate::domains::{
    DomainBroadcastEvent, conflict, contract_err, internal_error, not_found, storage_err,
};
use crate::storage::{
    AppendThreadEventInput, ResolveApprovalInput, StorageClient, ThreadEventPayload,
};
use crate::time::now_utc_iso8601;

/// Default maximum time a pending approval may block an agent turn before fail-closed denial (30 min).
pub const DEFAULT_APPROVAL_LEASE_TIMEOUT: Duration = Duration::from_secs(30 * 60);

const APPROVAL_TIMEOUT_REASON: &str = "Approval lease timed out";
const APPROVAL_CANCELLED_REASON: &str = "Thread interrupted";

const HIGH_RISK_TOKENS: &[&str] = &[
    "rm", "delete", "drop", "push", "deploy", "sudo", "chmod", "chown", "kill", "write", "exec",
    "execute", "bash", "shell", "command",
];

const LOW_RISK_TOKENS: &[&str] = &[
    "read", "list", "inspect", "search", "grep", "stat", "status",
];

struct PendingEntry {
    approval: ApprovalRequest,
    run_id: Option<RunId>,
    options: Vec<AgentPermissionOption>,
    tx: oneshot::Sender<PermissionDecision>,
}

#[derive(Default)]
struct GateState {
    pending: HashMap<ApprovalId, PendingEntry>,
    approved_for_session: HashSet<(ThreadId, String)>,
}

/// Maps a Maltor approval decision onto the best-matching driver permission option,
/// failing closed (`PermissionDecision::Cancelled`) when no compatible option exists.
#[must_use]
pub fn select_permission_decision(
    decision: ApprovalDecision,
    options: &[AgentPermissionOption],
) -> PermissionDecision {
    match decision {
        ApprovalDecision::ApprovedSession => {
            let matched = options
                .iter()
                .find(|opt| opt.kind == "allow_always")
                .or_else(|| options.iter().find(|opt| opt.kind == "allow_once"))
                .or_else(|| options.iter().find(|opt| opt.kind.starts_with("allow")));
            match matched {
                Some(opt) => PermissionDecision::Selected {
                    option_id: opt.option_id.clone(),
                },
                None => PermissionDecision::Cancelled,
            }
        }
        ApprovalDecision::ApprovedOnce => {
            let matched = options
                .iter()
                .find(|opt| opt.kind == "allow_once")
                .or_else(|| options.iter().find(|opt| opt.kind.starts_with("allow")));
            match matched {
                Some(opt) => PermissionDecision::Selected {
                    option_id: opt.option_id.clone(),
                },
                None => PermissionDecision::Cancelled,
            }
        }
        ApprovalDecision::Denied => {
            let matched = options
                .iter()
                .find(|opt| opt.kind == "reject_once")
                .or_else(|| options.iter().find(|opt| opt.kind.starts_with("reject")));
            match matched {
                Some(opt) => PermissionDecision::Selected {
                    option_id: opt.option_id.clone(),
                },
                None => PermissionDecision::Cancelled,
            }
        }
    }
}

/// Derives the normalized tool name for an incoming agent permission request.
#[must_use]
pub fn derive_tool_name(req: &AgentPermissionRequest) -> String {
    let raw = req
        .title
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| {
            let trimmed = req.tool_call_id.trim();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed)
            }
        })
        .unwrap_or("agent.permission");
    truncate_chars(raw, 256)
}

/// Classifies tool permission risk from tool title and identifier.
#[must_use]
pub fn classify_permission_risk(req: &AgentPermissionRequest) -> ApprovalRisk {
    let combined = format!(
        "{} {}",
        req.title.as_deref().unwrap_or_default(),
        req.tool_call_id
    )
    .to_ascii_lowercase();

    let mut is_low = false;
    for token in combined.split(|c: char| !c.is_ascii_alphanumeric()) {
        if token.is_empty() {
            continue;
        }
        if HIGH_RISK_TOKENS.contains(&token) {
            return ApprovalRisk::High;
        }
        if LOW_RISK_TOKENS.contains(&token) {
            is_low = true;
        }
    }
    if is_low {
        ApprovalRisk::Low
    } else {
        ApprovalRisk::Medium
    }
}

fn truncate_chars(raw: &str, max_chars: usize) -> String {
    if raw.chars().count() <= max_chars {
        raw.to_owned()
    } else {
        raw.chars().take(max_chars).collect()
    }
}

async fn wait_for_cancel(rx: &mut watch::Receiver<bool>) {
    if *rx.borrow() {
        return;
    }
    // A dropped sender without `true` means no cancellation signal will arrive; park instead of
    // spuriously cancelling an approval whose owner does not hold a cancel sender.
    if rx.wait_for(|cancelled| *cancelled).await.is_err() {
        std::future::pending::<()>().await;
    }
}

/// Coordinates durable approval persistence, session grants, and fail-closed lease timeouts.
#[derive(Clone)]
pub struct ApprovalsGate {
    storage: StorageClient,
    event_bus: broadcast::Sender<DomainBroadcastEvent>,
    approval_lease_timeout: Duration,
    state: Arc<Mutex<GateState>>,
}

impl ApprovalsGate {
    #[must_use]
    pub fn new(storage: StorageClient, event_bus: broadcast::Sender<DomainBroadcastEvent>) -> Self {
        Self {
            storage,
            event_bus,
            approval_lease_timeout: DEFAULT_APPROVAL_LEASE_TIMEOUT,
            state: Arc::new(Mutex::new(GateState::default())),
        }
    }

    #[must_use]
    pub const fn with_lease_timeout(mut self, timeout: Duration) -> Self {
        self.approval_lease_timeout = timeout;
        self
    }

    #[must_use]
    pub const fn lease_timeout(&self) -> Duration {
        self.approval_lease_timeout
    }

    #[must_use]
    pub fn is_approved_for_session(&self, thread_id: &ThreadId, tool_name: &str) -> bool {
        self.state
            .lock()
            .map(|guard| {
                guard
                    .approved_for_session
                    .contains(&(thread_id.clone(), tool_name.to_owned()))
            })
            .unwrap_or(false)
    }

    pub async fn list_pending(
        &self,
        query: ApprovalListPendingQuery,
    ) -> Result<ApprovalListPendingOutput, DomainError> {
        let approvals = self
            .storage
            .list_pending_approvals(query.thread_id)
            .await
            .map_err(storage_err)?;
        Ok(ApprovalListPendingOutput { approvals })
    }

    pub async fn count_pending(&self) -> Result<u64, DomainError> {
        self.storage
            .count_pending_approvals()
            .await
            .map_err(storage_err)
    }

    pub async fn request_approval(
        &self,
        thread_id: &ThreadId,
        turn_id: &TurnId,
        run_id: Option<&RunId>,
        req: &AgentPermissionRequest,
    ) -> Result<PermissionDecision, DomainError> {
        let (_cancel_tx, cancel_rx) = watch::channel(false);
        self.request_approval_with_cancel(thread_id, turn_id, run_id, req, cancel_rx)
            .await
    }

    pub async fn request_approval_with_cancel(
        &self,
        thread_id: &ThreadId,
        turn_id: &TurnId,
        run_id: Option<&RunId>,
        req: &AgentPermissionRequest,
        mut cancel_rx: watch::Receiver<bool>,
    ) -> Result<PermissionDecision, DomainError> {
        if *cancel_rx.borrow() {
            return Ok(PermissionDecision::Cancelled);
        }

        let tool_name = derive_tool_name(req);
        if self.is_approved_for_session(thread_id, &tool_name) {
            return Ok(select_permission_decision(
                ApprovalDecision::ApprovedSession,
                &req.options,
            ));
        }

        let summary = match req
            .title
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            Some(title) => truncate_chars(&format!("Approve {title}"), 2048),
            None => truncate_chars(&format!("Approve tool call {}", req.tool_call_id), 2048),
        };
        let approval_id =
            ApprovalId::new(format!("apr-{}", Uuid::new_v4())).map_err(contract_err)?;
        let created_at = now_utc_iso8601();

        let approval = ApprovalRequest {
            id: approval_id.clone(),
            thread_id: thread_id.clone(),
            turn_id: turn_id.clone(),
            tool_name,
            summary,
            risk: classify_permission_risk(req),
            payload: json!({
                "sessionId": req.session_id,
                "toolCallId": req.tool_call_id,
                "title": req.title,
                "options": req.options,
            }),
            status: ApprovalStatus::Pending,
            decision_reason: None,
            created_at: created_at.clone(),
            resolved_at: None,
        };

        let (tx, mut rx) = oneshot::channel::<PermissionDecision>();
        {
            if *cancel_rx.borrow() {
                return Ok(PermissionDecision::Cancelled);
            }
            let mut guard = self
                .state
                .lock()
                .map_err(|_| internal_error("approval gate lock poisoned"))?;
            guard.pending.insert(
                approval_id.clone(),
                PendingEntry {
                    approval: approval.clone(),
                    run_id: run_id.cloned(),
                    options: req.options.clone(),
                    tx,
                },
            );
        }

        if *cancel_rx.borrow() {
            if let Ok(mut guard) = self.state.lock() {
                guard.pending.remove(&approval_id);
            }
            return Ok(PermissionDecision::Cancelled);
        }

        let persisted = match self.storage.create_approval(approval).await {
            Ok(record) => record,
            Err(err) => {
                if let Ok(mut guard) = self.state.lock() {
                    guard.pending.remove(&approval_id);
                }
                return Err(storage_err(err));
            }
        };

        if *cancel_rx.borrow() {
            // Cancelled while persisting: `cancel_pending_for_thread` may have already drained
            // `state.pending` before `create_approval` committed to SQLite, so unconditionally run
            // the idempotent `WHERE status = 'pending'` SQLite denial without emitting an orphaned
            // ApprovalRequested/ApprovalResolved pair.
            if let Ok(mut guard) = self.state.lock() {
                guard.pending.remove(&approval_id);
            }
            let _ = self
                .storage
                .resolve_approval(ResolveApprovalInput {
                    id: approval_id,
                    decision: ApprovalDecision::Denied,
                    resolved_at: now_utc_iso8601(),
                    reason: Some(APPROVAL_CANCELLED_REASON.to_owned()),
                })
                .await
                .map_err(storage_err)?;
            return Ok(PermissionDecision::Cancelled);
        }

        let event_id = EventId::new(format!("evt-{}", Uuid::new_v4())).map_err(contract_err)?;
        let requested_event = self
            .storage
            .append_event(AppendThreadEventInput {
                id: event_id,
                thread_id: persisted.thread_id.clone(),
                turn_id: persisted.turn_id.clone(),
                run_id: run_id.cloned(),
                occurred_at: created_at,
                payload: ThreadEventPayload::ApprovalRequested(ApprovalRequestedEventPayload {
                    approval: persisted.clone(),
                }),
            })
            .await
            .map_err(storage_err)?;

        let _ = self
            .event_bus
            .send(DomainBroadcastEvent::ThreadEvent(requested_event));
        let _ = self
            .event_bus
            .send(DomainBroadcastEvent::ApprovalUpdated(persisted));

        tokio::select! {
            res = &mut rx => Ok(res.unwrap_or(PermissionDecision::Cancelled)),
            _ = tokio::time::sleep(self.approval_lease_timeout) => {
                self.expire_or_cancel_pending(
                    &approval_id,
                    run_id,
                    APPROVAL_TIMEOUT_REASON,
                    &mut rx,
                )
                .await
            }
            _ = wait_for_cancel(&mut cancel_rx) => {
                self.expire_or_cancel_pending(
                    &approval_id,
                    run_id,
                    APPROVAL_CANCELLED_REASON,
                    &mut rx,
                )
                .await
            }
        }
    }

    async fn expire_or_cancel_pending(
        &self,
        approval_id: &ApprovalId,
        run_id: Option<&RunId>,
        reason: &str,
        rx: &mut oneshot::Receiver<PermissionDecision>,
    ) -> Result<PermissionDecision, DomainError> {
        // Claim ownership of the pending entry before DB update so concurrent `resolve()` or
        // `cancel_pending_for_thread()` cannot double-emit `approval.resolved`.
        let owned_entry = {
            let mut guard = self
                .state
                .lock()
                .map_err(|_| internal_error("approval gate lock poisoned"))?;
            guard.pending.remove(approval_id)
        };

        if owned_entry.is_none() {
            return Ok(rx.try_recv().unwrap_or(PermissionDecision::Cancelled));
        }

        let resolved_at = now_utc_iso8601();
        if let Some(resolved) = self
            .storage
            .resolve_approval(ResolveApprovalInput {
                id: approval_id.clone(),
                decision: ApprovalDecision::Denied,
                resolved_at: resolved_at.clone(),
                reason: Some(reason.to_owned()),
            })
            .await
            .map_err(storage_err)?
        {
            self.emit_resolved_event(
                &resolved,
                run_id.cloned(),
                ApprovalDecision::Denied,
                resolved_at,
            )
            .await?;
        }
        Ok(PermissionDecision::Cancelled)
    }

    pub async fn resolve(
        &self,
        approval_id: &ApprovalId,
        input: ApprovalResolveInput,
    ) -> Result<ApprovalRequest, DomainError> {
        let existing = self
            .storage
            .get_approval(approval_id)
            .await
            .map_err(storage_err)?
            .ok_or_else(|| not_found(format!("Approval \"{approval_id}\" not found")))?;

        if existing.status != ApprovalStatus::Pending {
            return Err(conflict(format!(
                "Approval \"{approval_id}\" is already resolved ({:?})",
                existing.status
            )));
        }

        let resolved_at = now_utc_iso8601();
        let resolved = self
            .storage
            .resolve_approval(ResolveApprovalInput {
                id: approval_id.clone(),
                decision: input.decision,
                resolved_at: resolved_at.clone(),
                reason: input.reason,
            })
            .await
            .map_err(storage_err)?
            .ok_or_else(|| {
                conflict(format!(
                    "Approval \"{approval_id}\" was concurrently resolved"
                ))
            })?;

        let pending_entry = {
            let mut guard = self
                .state
                .lock()
                .map_err(|_| internal_error("approval gate lock poisoned"))?;
            if input.decision == ApprovalDecision::ApprovedSession {
                guard
                    .approved_for_session
                    .insert((resolved.thread_id.clone(), resolved.tool_name.clone()));
            }
            guard.pending.remove(approval_id)
        };

        let run_id = pending_entry.as_ref().and_then(|e| e.run_id.clone());
        self.emit_resolved_event(&resolved, run_id, input.decision, resolved_at)
            .await?;

        if let Some(entry) = pending_entry {
            let decision = select_permission_decision(input.decision, &entry.options);
            let _ = entry.tx.send(decision);
        }

        Ok(resolved)
    }

    pub async fn cancel_pending_for_thread(
        &self,
        thread_id: &ThreadId,
        reason: &str,
    ) -> Result<usize, DomainError> {
        let entries = {
            let mut guard = self
                .state
                .lock()
                .map_err(|_| internal_error("approval gate lock poisoned"))?;
            let matching_ids: Vec<ApprovalId> = guard
                .pending
                .iter()
                .filter(|(_, entry)| entry.approval.thread_id == *thread_id)
                .map(|(id, _)| id.clone())
                .collect();
            let mut drained = Vec::with_capacity(matching_ids.len());
            for id in matching_ids {
                if let Some(entry) = guard.pending.remove(&id) {
                    drained.push(entry);
                }
            }
            drained
        };

        let db_pending = self
            .storage
            .list_pending_approvals(Some(thread_id.clone()))
            .await
            .map_err(storage_err)?;

        self.cancel_entries_and_orphans(entries, db_pending, reason)
            .await
    }

    pub async fn cancel_all_pending(&self, reason: &str) -> Result<usize, DomainError> {
        let entries = {
            let mut guard = self
                .state
                .lock()
                .map_err(|_| internal_error("approval gate lock poisoned"))?;
            guard.approved_for_session.clear();
            guard.pending.drain().map(|(_, entry)| entry).collect()
        };

        let db_pending = self
            .storage
            .list_pending_approvals(None)
            .await
            .map_err(storage_err)?;

        self.cancel_entries_and_orphans(entries, db_pending, reason)
            .await
    }

    async fn cancel_entries_and_orphans(
        &self,
        entries: Vec<PendingEntry>,
        db_pending: Vec<ApprovalRequest>,
        reason: &str,
    ) -> Result<usize, DomainError> {
        let mut handled_ids = HashSet::new();
        let mut cancelled_count = 0usize;

        for entry in entries {
            handled_ids.insert(entry.approval.id.clone());
            let resolved_at = now_utc_iso8601();
            if let Some(resolved) = self
                .storage
                .resolve_approval(ResolveApprovalInput {
                    id: entry.approval.id,
                    decision: ApprovalDecision::Denied,
                    resolved_at: resolved_at.clone(),
                    reason: Some(reason.to_owned()),
                })
                .await
                .map_err(storage_err)?
            {
                let _ = self
                    .emit_resolved_event(
                        &resolved,
                        entry.run_id,
                        ApprovalDecision::Denied,
                        resolved_at,
                    )
                    .await;
            }
            let _ = entry.tx.send(PermissionDecision::Cancelled);
            cancelled_count += 1;
        }

        for orphan in db_pending {
            if !handled_ids.insert(orphan.id.clone()) {
                continue;
            }
            let resolved_at = now_utc_iso8601();
            if let Some(resolved) = self
                .storage
                .resolve_approval(ResolveApprovalInput {
                    id: orphan.id,
                    decision: ApprovalDecision::Denied,
                    resolved_at: resolved_at.clone(),
                    reason: Some(reason.to_owned()),
                })
                .await
                .map_err(storage_err)?
            {
                let _ = self
                    .emit_resolved_event(&resolved, None, ApprovalDecision::Denied, resolved_at)
                    .await;
                cancelled_count += 1;
            }
        }

        Ok(cancelled_count)
    }

    async fn emit_resolved_event(
        &self,
        resolved: &ApprovalRequest,
        run_id: Option<RunId>,
        decision: ApprovalDecision,
        occurred_at: String,
    ) -> Result<(), DomainError> {
        let event_id = EventId::new(format!("evt-{}", Uuid::new_v4())).map_err(contract_err)?;
        let resolved_event = self
            .storage
            .append_event(AppendThreadEventInput {
                id: event_id,
                thread_id: resolved.thread_id.clone(),
                turn_id: resolved.turn_id.clone(),
                run_id,
                occurred_at,
                payload: ThreadEventPayload::ApprovalResolved(ApprovalResolvedEventPayload {
                    approval: resolved.clone(),
                    decision,
                    reason: resolved.decision_reason.clone(),
                }),
            })
            .await
            .map_err(storage_err)?;

        let _ = self
            .event_bus
            .send(DomainBroadcastEvent::ThreadEvent(resolved_event));
        let _ = self
            .event_bus
            .send(DomainBroadcastEvent::ApprovalUpdated(resolved.clone()));
        Ok(())
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use maltor_contract::errors::ErrorCode;
    use maltor_contract::events::thread::{
        ApprovalStatus, ThreadEvent, ThreadStatus, TurnRole, TurnStatus,
    };
    use maltor_contract::ids::IdempotencyKey;
    use maltor_contract::rpc::threads::{Thread, Turn};

    use super::*;
    use crate::storage::CreateTurnPairInput;

    async fn seed_thread_and_turn(storage: &StorageClient) -> (ThreadId, TurnId, RunId) {
        let now = "2026-12-26T12:00:00.000Z";
        let thread_id = ThreadId::new("thd-apr-1").unwrap();
        let user_turn_id = TurnId::new("turn-u-1").unwrap();
        let assistant_turn_id = TurnId::new("turn-a-1").unwrap();
        let run_id = RunId::new("run-apr-1").unwrap();

        storage
            .create_thread(Thread {
                id: thread_id.clone(),
                project_id: None,
                title: "Approval test".to_owned(),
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
                    content: "test".to_owned(),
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
                idempotency_key: IdempotencyKey::new("idem-apr-1").unwrap(),
            })
            .await
            .unwrap();

        (thread_id, assistant_turn_id, run_id)
    }

    fn sample_perm_req(title: &str) -> AgentPermissionRequest {
        AgentPermissionRequest {
            session_id: "sess-1".to_owned(),
            tool_call_id: "tc-1".to_owned(),
            title: Some(title.to_owned()),
            options: vec![
                AgentPermissionOption {
                    option_id: "allow_once".to_owned(),
                    name: "Allow once".to_owned(),
                    kind: "allow_once".to_owned(),
                },
                AgentPermissionOption {
                    option_id: "reject_once".to_owned(),
                    name: "Reject once".to_owned(),
                    kind: "reject_once".to_owned(),
                },
            ],
        }
    }

    #[test]
    fn select_permission_decision_maps_options_and_fails_closed_when_missing() {
        let opts = vec![
            AgentPermissionOption {
                option_id: "opt-once".to_owned(),
                name: "Allow once".to_owned(),
                kind: "allow_once".to_owned(),
            },
            AgentPermissionOption {
                option_id: "opt-always".to_owned(),
                name: "Allow always".to_owned(),
                kind: "allow_always".to_owned(),
            },
            AgentPermissionOption {
                option_id: "opt-reject".to_owned(),
                name: "Reject once".to_owned(),
                kind: "reject_once".to_owned(),
            },
        ];

        assert_eq!(
            select_permission_decision(ApprovalDecision::ApprovedSession, &opts),
            PermissionDecision::Selected {
                option_id: "opt-always".to_owned()
            }
        );
        assert_eq!(
            select_permission_decision(ApprovalDecision::ApprovedOnce, &opts),
            PermissionDecision::Selected {
                option_id: "opt-once".to_owned()
            }
        );
        assert_eq!(
            select_permission_decision(ApprovalDecision::Denied, &opts),
            PermissionDecision::Selected {
                option_id: "opt-reject".to_owned()
            }
        );
        // Only reject option present -> approving MUST fail closed.
        let reject_only = vec![opts[2].clone()];
        assert_eq!(
            select_permission_decision(ApprovalDecision::ApprovedOnce, &reject_only),
            PermissionDecision::Cancelled
        );
        assert_eq!(
            select_permission_decision(ApprovalDecision::ApprovedSession, &[]),
            PermissionDecision::Cancelled
        );
    }

    #[tokio::test]
    async fn approval_lifecycle_session_grant_double_resolve_and_lease_timeout_fail_closed() {
        let storage = StorageClient::open_in_memory().await.unwrap();
        let (thread_id, turn_id, run_id) = seed_thread_and_turn(&storage).await;
        let (bus_tx, mut bus_rx) = broadcast::channel(64);
        let gate = ApprovalsGate::new(storage.clone(), bus_tx)
            .with_lease_timeout(Duration::from_millis(120));

        // 1. ApprovedSession wakes waiter, broadcasts events, and remembers tool for thread.
        let gate_req = gate.clone();
        let tid_req = thread_id.clone();
        let turn_req = turn_id.clone();
        let run_req = run_id.clone();
        let req_task = tokio::spawn(async move {
            gate_req
                .request_approval(
                    &tid_req,
                    &turn_req,
                    Some(&run_req),
                    &sample_perm_req("Run shell command"),
                )
                .await
        });

        let pending_id = tokio::time::timeout(Duration::from_secs(2), async {
            loop {
                if let Ok(DomainBroadcastEvent::ThreadEvent(ThreadEvent::ApprovalRequested {
                    payload,
                    ..
                })) = bus_rx.recv().await
                {
                    assert_eq!(payload.approval.risk, ApprovalRisk::High);
                    break payload.approval.id;
                }
            }
        })
        .await
        .expect("expected ApprovalRequested broadcast");

        let resolved = gate
            .resolve(
                &pending_id,
                ApprovalResolveInput {
                    decision: ApprovalDecision::ApprovedSession,
                    reason: Some("Safe in test".to_owned()),
                },
            )
            .await
            .unwrap();
        assert_eq!(resolved.status, ApprovalStatus::ApprovedSession);
        assert_eq!(
            req_task.await.unwrap().unwrap(),
            PermissionDecision::Selected {
                option_id: "allow_once".to_owned()
            }
        );

        // Double-resolve must fail with Conflict.
        let dup_err = gate
            .resolve(
                &pending_id,
                ApprovalResolveInput {
                    decision: ApprovalDecision::Denied,
                    reason: None,
                },
            )
            .await
            .unwrap_err();
        assert_eq!(dup_err.envelope.code, ErrorCode::Conflict);

        // Unknown approval must fail with NotFound.
        let missing_err = gate
            .resolve(
                &ApprovalId::new("apr-missing").unwrap(),
                ApprovalResolveInput {
                    decision: ApprovalDecision::Denied,
                    reason: None,
                },
            )
            .await
            .unwrap_err();
        assert_eq!(missing_err.envelope.code, ErrorCode::NotFound);

        // Second request for the same tool skips DB creation via session grant.
        let fast = gate
            .request_approval(
                &thread_id,
                &turn_id,
                Some(&run_id),
                &sample_perm_req("Run shell command"),
            )
            .await
            .unwrap();
        assert_eq!(
            fast,
            PermissionDecision::Selected {
                option_id: "allow_once".to_owned()
            }
        );
        assert_eq!(gate.count_pending().await.unwrap(), 0);

        // 2. Lease timeout on a different tool auto-denies in SQLite and returns Cancelled.
        let timed_out = gate
            .request_approval(
                &thread_id,
                &turn_id,
                Some(&run_id),
                &sample_perm_req("Write config file"),
            )
            .await
            .unwrap();
        assert_eq!(timed_out, PermissionDecision::Cancelled);
        assert_eq!(gate.count_pending().await.unwrap(), 0);

        // 3. Cancel pending clears session grants on shutdown.
        let cancelled = gate.cancel_all_pending("shutdown").await.unwrap();
        assert_eq!(cancelled, 0);
        assert!(!gate.is_approved_for_session(&thread_id, "Run shell command"));
    }

    #[tokio::test]
    async fn request_approval_with_cancel_skips_pre_cancelled_and_auto_denies_in_flight() {
        let storage = StorageClient::open_in_memory().await.unwrap();
        let (thread_id, turn_id, run_id) = seed_thread_and_turn(&storage).await;
        let (bus_tx, mut bus_rx) = broadcast::channel(64);
        let gate =
            ApprovalsGate::new(storage.clone(), bus_tx).with_lease_timeout(Duration::from_secs(30));

        // 1. Pre-cancelled signal returns Cancelled immediately without persisting any row.
        let (pre_tx, pre_rx) = watch::channel(true);
        drop(pre_tx);
        let pre_res = gate
            .request_approval_with_cancel(
                &thread_id,
                &turn_id,
                Some(&run_id),
                &sample_perm_req("Pre-cancelled command"),
                pre_rx,
            )
            .await
            .unwrap();
        assert_eq!(pre_res, PermissionDecision::Cancelled);
        assert_eq!(gate.count_pending().await.unwrap(), 0);

        // 2. Cancel signal fired mid-wait auto-denies in SQLite immediately without waiting 30s.
        let (cancel_tx, cancel_rx) = watch::channel(false);
        let gate_req = gate.clone();
        let tid_req = thread_id.clone();
        let turn_req = turn_id.clone();
        let run_req = run_id.clone();
        let req_task = tokio::spawn(async move {
            gate_req
                .request_approval_with_cancel(
                    &tid_req,
                    &turn_req,
                    Some(&run_req),
                    &sample_perm_req("In-flight cancelled command"),
                    cancel_rx,
                )
                .await
        });

        let requested_id = tokio::time::timeout(Duration::from_secs(2), async {
            loop {
                if let Ok(DomainBroadcastEvent::ThreadEvent(ThreadEvent::ApprovalRequested {
                    payload,
                    ..
                })) = bus_rx.recv().await
                {
                    break payload.approval.id;
                }
            }
        })
        .await
        .expect("expected ApprovalRequested broadcast");

        cancel_tx.send_replace(true);
        let decision = tokio::time::timeout(Duration::from_secs(2), req_task)
            .await
            .expect("cancel must unblock approval immediately")
            .unwrap()
            .unwrap();
        assert_eq!(decision, PermissionDecision::Cancelled);
        assert_eq!(gate.count_pending().await.unwrap(), 0);

        let stored = storage.get_approval(&requested_id).await.unwrap().unwrap();
        assert_eq!(stored.status, ApprovalStatus::Denied);
        assert_eq!(
            stored.decision_reason.as_deref(),
            Some(APPROVAL_CANCELLED_REASON)
        );
    }
}
