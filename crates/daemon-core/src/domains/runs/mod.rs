//! Agent run coordinator and canonical event mapper backed by [`crate::runtime::warm_pool`].

mod launch;
mod mapping;

pub use launch::{
    AgentLaunchResolver, AgentLaunchSpec, FnLaunchResolver, StaticCommandLaunchResolver,
};
pub use mapping::map_canonical_event;

use std::collections::HashMap;
use std::future::Future;
use std::path::PathBuf;
use std::pin::Pin;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use maltor_agents::{
    AgentConnection, AgentDriver, AgentError, AgentPermissionRequest, AgentSession, AgentSpawnSpec,
    CanonicalAgentEvent, CanonicalAgentEventPayload, CreateAgentSessionOptions, PermissionDecision,
};
use maltor_contract::errors::DomainError;
use maltor_contract::events::thread::{
    ApprovalDecision, ThreadStatus, TurnCompletedEventPayload, TurnFailedEventPayload, TurnRole,
    TurnStartedEventPayload, TurnStatus,
};
use maltor_contract::ids::{EventId, RunId, ThreadId, TurnId};
use maltor_contract::rpc::projects::Project;
use maltor_contract::rpc::threads::{Thread, Turn};
use tokio::sync::{broadcast, mpsc, watch};
use uuid::Uuid;

use crate::domains::approvals::{ApprovalsGate, derive_tool_name, select_permission_decision};
use crate::domains::{
    DomainBroadcastEvent, conflict, contract_err, internal_error, invalid_input, storage_err,
};
use crate::runtime::warm_pool::{WarmConnectionPool, WarmPoolPolicy, WarmTier};
use crate::storage::{
    AppendThreadEventInput, AssistantTurnPatch, StorageClient, ThreadEventPayload,
};
use crate::time::{now_unix_ms, now_utc_iso8601};

use mapping::clamp_chars;

const CONNECTION_CLOSE_GRACE: Duration = Duration::from_secs(2);
const FORCE_CLOSE_GRACE: Duration = Duration::from_millis(200);
const INTERRUPT_WAIT_GRACE: Duration = Duration::from_secs(5);

/// Configuration for [`RunsCoordinator`].
pub struct RunsCoordinatorConfig {
    pub storage: StorageClient,
    pub approvals: ApprovalsGate,
    pub event_bus: broadcast::Sender<DomainBroadcastEvent>,
    pub launch_resolver: Arc<dyn AgentLaunchResolver>,
    pub drivers: HashMap<String, Arc<dyn AgentDriver>>,
    pub warm_pool_policy: WarmPoolPolicy,
}

/// Input parameters for starting a new agent run on a reserved thread slot.
#[derive(Debug, Clone)]
pub struct StartRunInput {
    pub thread: Thread,
    pub project: Option<Project>,
    pub user_turn: Turn,
    pub assistant_turn: Turn,
    pub run_id: RunId,
}

struct ActiveRunHandle {
    run_id: RunId,
    pool_key: String,
    interrupted: AtomicBool,
    cancel_tx: watch::Sender<bool>,
    connection: Mutex<Option<Arc<dyn AgentConnection>>>,
    session: Mutex<Option<Arc<dyn AgentSession>>>,
    done_rx: watch::Receiver<bool>,
}

impl ActiveRunHandle {
    fn signal_cancel(&self) {
        self.interrupted.store(true, Ordering::Release);
        self.cancel_tx.send_replace(true);
    }

    fn subscribe_cancel(&self) -> watch::Receiver<bool> {
        self.cancel_tx.subscribe()
    }

    fn is_interrupted(&self) -> bool {
        self.interrupted.load(Ordering::Acquire) || *self.cancel_tx.borrow()
    }

    fn set_connection(&self, conn: Option<Arc<dyn AgentConnection>>) {
        if let Ok(mut guard) = self.connection.lock() {
            *guard = conn;
        }
    }

    fn take_connection(&self) -> Option<Arc<dyn AgentConnection>> {
        self.connection.lock().ok().and_then(|mut g| g.take())
    }

    fn set_session(&self, session: Option<Arc<dyn AgentSession>>) {
        if let Ok(mut guard) = self.session.lock() {
            *guard = session;
        }
    }

    fn clone_session(&self) -> Option<Arc<dyn AgentSession>> {
        self.session.lock().ok().and_then(|g| g.clone())
    }

    async fn wait_done(&self, grace: Duration) -> bool {
        let mut rx = self.done_rx.clone();
        if *rx.borrow() {
            return true;
        }
        matches!(
            tokio::time::timeout(grace, rx.wait_for(|done| *done)).await,
            Ok(Ok(_))
        )
    }
}

struct DoneSignalGuard(watch::Sender<bool>);

impl Drop for DoneSignalGuard {
    fn drop(&mut self) {
        self.0.send_replace(true);
    }
}

enum RunSlot {
    Reserved(u64),
    Running(Arc<ActiveRunHandle>),
}

/// RAII reservation preventing concurrent runs on the same thread before `start_run` is invoked.
pub struct ThreadRunReservation {
    thread_id: ThreadId,
    token: u64,
    active_runs: Arc<Mutex<HashMap<ThreadId, RunSlot>>>,
    consumed: bool,
}

impl Drop for ThreadRunReservation {
    fn drop(&mut self) {
        if self.consumed {
            return;
        }
        if let Ok(mut guard) = self.active_runs.lock()
            && matches!(guard.get(&self.thread_id), Some(RunSlot::Reserved(t)) if *t == self.token)
        {
            guard.remove(&self.thread_id);
        }
    }
}

/// Orchestrates single-flight live agent runs per thread.
#[derive(Clone)]
pub struct RunsCoordinator {
    storage: StorageClient,
    approvals: ApprovalsGate,
    event_bus: broadcast::Sender<DomainBroadcastEvent>,
    launch_resolver: Arc<dyn AgentLaunchResolver>,
    drivers: Arc<HashMap<String, Arc<dyn AgentDriver>>>,
    warm_pool: WarmConnectionPool,
    active_runs: Arc<Mutex<HashMap<ThreadId, RunSlot>>>,
    next_reservation_token: Arc<AtomicU64>,
}

impl RunsCoordinator {
    #[must_use]
    pub fn new(config: RunsCoordinatorConfig) -> Self {
        Self {
            storage: config.storage,
            approvals: config.approvals,
            event_bus: config.event_bus,
            launch_resolver: config.launch_resolver,
            drivers: Arc::new(config.drivers),
            warm_pool: WarmConnectionPool::new(config.warm_pool_policy),
            active_runs: Arc::new(Mutex::new(HashMap::new())),
            next_reservation_token: Arc::new(AtomicU64::new(1)),
        }
    }

    #[must_use]
    pub const fn warm_pool(&self) -> &WarmConnectionPool {
        &self.warm_pool
    }

    #[must_use]
    pub fn active_run_count(&self) -> u32 {
        self.active_runs
            .lock()
            .map(|guard| u32::try_from(guard.len()).unwrap_or(u32::MAX))
            .unwrap_or(0)
    }

    #[must_use]
    pub fn is_thread_active(&self, thread_id: &ThreadId) -> bool {
        self.active_runs
            .lock()
            .map(|guard| guard.contains_key(thread_id))
            .unwrap_or(false)
    }

    pub fn try_reserve_thread(
        &self,
        thread_id: &ThreadId,
    ) -> Result<ThreadRunReservation, DomainError> {
        let mut guard = self
            .active_runs
            .lock()
            .map_err(|_| internal_error("active runs lock poisoned"))?;
        if guard.contains_key(thread_id) {
            return Err(conflict(format!(
                "Thread \"{thread_id}\" already has an active agent turn"
            )));
        }
        let token = self.next_reservation_token.fetch_add(1, Ordering::Relaxed);
        guard.insert(thread_id.clone(), RunSlot::Reserved(token));
        Ok(ThreadRunReservation {
            thread_id: thread_id.clone(),
            token,
            active_runs: Arc::clone(&self.active_runs),
            consumed: false,
        })
    }

    pub async fn start_run(
        &self,
        mut reservation: ThreadRunReservation,
        input: StartRunInput,
    ) -> Result<(), DomainError> {
        if reservation.thread_id != input.thread.id {
            return Err(invalid_input(
                "run reservation thread_id does not match StartRunInput.thread.id",
            ));
        }

        let thread_id = input.thread.id.clone();
        let started_at = now_utc_iso8601();

        self.storage
            .update_thread_status(&thread_id, ThreadStatus::Running, &started_at)
            .await
            .map_err(storage_err)?;
        self.storage
            .update_assistant_turn(
                &input.assistant_turn.id,
                AssistantTurnPatch {
                    content: None,
                    status: Some(TurnStatus::Streaming),
                    completed_at: None,
                },
            )
            .await
            .map_err(storage_err)?;

        let started_event_id =
            EventId::new(format!("evt-{}", Uuid::new_v4())).map_err(contract_err)?;
        let started_event = self
            .storage
            .append_event(AppendThreadEventInput {
                id: started_event_id,
                thread_id: thread_id.clone(),
                turn_id: input.assistant_turn.id.clone(),
                run_id: Some(input.run_id.clone()),
                occurred_at: started_at,
                payload: ThreadEventPayload::TurnStarted(TurnStartedEventPayload {
                    role: TurnRole::Assistant,
                    content: None,
                }),
            })
            .await
            .map_err(storage_err)?;
        let _ = self
            .event_bus
            .send(DomainBroadcastEvent::ThreadEvent(started_event));

        let (done_tx, done_rx) = watch::channel(false);
        let (cancel_tx, _cancel_rx) = watch::channel(false);
        let pool_key = format!("{}:{}", thread_id.as_str(), input.run_id.as_str());
        let handle = Arc::new(ActiveRunHandle {
            run_id: input.run_id.clone(),
            pool_key,
            interrupted: AtomicBool::new(false),
            cancel_tx,
            connection: Mutex::new(None),
            session: Mutex::new(None),
            done_rx,
        });

        {
            let mut guard = self
                .active_runs
                .lock()
                .map_err(|_| internal_error("active runs lock poisoned"))?;
            guard.insert(thread_id, RunSlot::Running(Arc::clone(&handle)));
            reservation.consumed = true;
        }

        let coordinator = self.clone();
        tokio::spawn(async move {
            let _done_guard = DoneSignalGuard(done_tx);
            coordinator.execute_run(handle, input).await;
        });

        Ok(())
    }

    pub async fn interrupt_thread(&self, thread_id: &ThreadId) -> Result<bool, DomainError> {
        let active_handle = {
            let guard = self
                .active_runs
                .lock()
                .map_err(|_| internal_error("active runs lock poisoned"))?;
            match guard.get(thread_id) {
                Some(RunSlot::Running(handle)) => Some(Arc::clone(handle)),
                _ => None,
            }
        };

        let Some(handle) = active_handle else {
            let _ = self
                .approvals
                .cancel_pending_for_thread(thread_id, "Thread interrupted")
                .await?;
            return Ok(false);
        };

        handle.signal_cancel();
        let _ = self
            .approvals
            .cancel_pending_for_thread(thread_id, "Thread interrupted")
            .await?;

        if let Some(session) = handle.clone_session() {
            let _ = session.cancel_turn().await;
        }

        let mut settled = handle.wait_done(INTERRUPT_WAIT_GRACE).await;
        if !settled {
            if let Some(conn) = handle.take_connection() {
                let _ = conn.close(Some(FORCE_CLOSE_GRACE)).await;
            }
            settled = handle.wait_done(Duration::from_secs(1)).await;
        }

        if !settled {
            // Only apply a fallback Interrupted write when waiting timed out; otherwise the run
            // task already persisted its authoritative terminal state.
            let updated_at = now_utc_iso8601();
            let _ = self
                .storage
                .update_thread_status(thread_id, ThreadStatus::Interrupted, &updated_at)
                .await;
        }

        Ok(true)
    }

    /// Reclaims idle expired pooled connections according to the runtime warm pool policy.
    pub async fn reclaim_idle_connections(&self) -> usize {
        self.warm_pool.evict_expired(now_unix_ms()).await.len()
    }

    pub async fn shutdown(&self, grace: Duration) {
        let handles: Vec<Arc<ActiveRunHandle>> = self
            .active_runs
            .lock()
            .map(|guard| {
                guard
                    .values()
                    .filter_map(|slot| match slot {
                        RunSlot::Running(h) => Some(Arc::clone(h)),
                        RunSlot::Reserved(_) => None,
                    })
                    .collect()
            })
            .unwrap_or_default();

        // Signal cancellation BEFORE sweeping pending approvals so in-flight permission handlers
        // cannot insert a new approval row after `cancel_all_pending`.
        for handle in &handles {
            handle.signal_cancel();
        }

        let _ = self
            .approvals
            .cancel_all_pending("Daemon shutting down")
            .await;

        for handle in &handles {
            if let Some(session) = handle.clone_session() {
                let _ = session.cancel_turn().await;
            }
        }

        let deadline = Instant::now() + grace;
        for handle in &handles {
            let remaining = deadline.saturating_duration_since(Instant::now());
            if !handle.wait_done(remaining).await {
                let from_handle = handle.take_connection();
                let removed = self
                    .warm_pool
                    .remove_and_close(&handle.pool_key, Some(FORCE_CLOSE_GRACE))
                    .await;
                if !removed && let Some(conn) = from_handle {
                    let _ = conn.close(Some(FORCE_CLOSE_GRACE)).await;
                }
            }
        }

        let _ = self.warm_pool.close_all(Some(FORCE_CLOSE_GRACE)).await;

        if let Ok(mut guard) = self.active_runs.lock() {
            guard.clear();
        }
    }

    fn release_active_slot(&self, thread_id: &ThreadId, run_id: &RunId) {
        if let Ok(mut guard) = self.active_runs.lock()
            && matches!(guard.get(thread_id), Some(RunSlot::Running(h)) if h.run_id == *run_id)
        {
            guard.remove(thread_id);
        }
    }

    async fn close_run_connection(&self, handle: &ActiveRunHandle, pool_key: &str) {
        let from_handle = handle.take_connection();
        let removed = self
            .warm_pool
            .remove_and_close(pool_key, Some(CONNECTION_CLOSE_GRACE))
            .await;
        if !removed && let Some(conn) = from_handle {
            let _ = conn.close(Some(CONNECTION_CLOSE_GRACE)).await;
        }
    }

    async fn execute_run(self, handle: Arc<ActiveRunHandle>, input: StartRunInput) {
        let thread_id = input.thread.id.clone();
        let assistant_turn_id = input.assistant_turn.id.clone();
        let run_id = input.run_id.clone();
        let pool_key = handle.pool_key.clone();

        let launch_spec = match self
            .launch_resolver
            .resolve(&input.thread, input.project.as_ref())
        {
            Ok(spec) => spec,
            Err(err) => {
                self.settle_failed(
                    &handle,
                    &thread_id,
                    &assistant_turn_id,
                    &run_id,
                    &pool_key,
                    String::new(),
                    err.envelope.message,
                )
                .await;
                return;
            }
        };

        let Some(driver) = self.drivers.get(&launch_spec.driver).cloned() else {
            self.settle_failed(
                &handle,
                &thread_id,
                &assistant_turn_id,
                &run_id,
                &pool_key,
                String::new(),
                format!("Agent driver \"{}\" is not registered", launch_spec.driver),
            )
            .await;
            return;
        };

        let permission_handler = {
            let handle_perm = Arc::clone(&handle);
            let storage = self.storage.clone();
            let approvals = self.approvals.clone();
            let tid = thread_id.clone();
            let turn_id = assistant_turn_id.clone();
            let rid = run_id.clone();

            Arc::new(move |req: AgentPermissionRequest| {
                let handle_perm = Arc::clone(&handle_perm);
                let storage = storage.clone();
                let approvals = approvals.clone();
                let tid = tid.clone();
                let turn_id = turn_id.clone();
                let rid = rid.clone();

                Box::pin(async move {
                    let cancel_rx = handle_perm.subscribe_cancel();
                    if *cancel_rx.borrow() || handle_perm.is_interrupted() {
                        return Ok(PermissionDecision::Cancelled);
                    }

                    let tool_name = derive_tool_name(&req);
                    if approvals.is_approved_for_session(&tid, &tool_name) {
                        return Ok(select_permission_decision(
                            ApprovalDecision::ApprovedSession,
                            &req.options,
                        ));
                    }

                    if !*cancel_rx.borrow() {
                        let waiting_at = now_utc_iso8601();
                        let _ = storage
                            .update_thread_status(&tid, ThreadStatus::WaitingApproval, &waiting_at)
                            .await;
                    }
                    if !*cancel_rx.borrow() {
                        let _ = storage
                            .update_assistant_turn(
                                &turn_id,
                                AssistantTurnPatch {
                                    content: None,
                                    status: Some(TurnStatus::WaitingApproval),
                                    completed_at: None,
                                },
                            )
                            .await;
                    }

                    let decision = approvals
                        .request_approval_with_cancel(&tid, &turn_id, Some(&rid), &req, cancel_rx)
                        .await
                        .unwrap_or(PermissionDecision::Cancelled);

                    if !handle_perm.is_interrupted() {
                        let resumed_at = now_utc_iso8601();
                        let _ = storage
                            .update_thread_status(&tid, ThreadStatus::Running, &resumed_at)
                            .await;
                        let _ = storage
                            .update_assistant_turn(
                                &turn_id,
                                AssistantTurnPatch {
                                    content: None,
                                    status: Some(TurnStatus::Streaming),
                                    completed_at: None,
                                },
                            )
                            .await;
                    }

                    Ok(decision)
                })
                    as Pin<Box<dyn Future<Output = Result<PermissionDecision, AgentError>> + Send>>
            })
        };

        let session_cwd = launch_spec
            .cwd
            .clone()
            .or_else(|| {
                input
                    .project
                    .as_ref()
                    .and_then(|p| p.directories.first())
                    .map(PathBuf::from)
            })
            .unwrap_or_else(|| std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")));

        let spawn_spec = AgentSpawnSpec {
            command: launch_spec.command,
            args: launch_spec.args,
            cwd: launch_spec.cwd,
            env: launch_spec
                .env
                .into_iter()
                .map(|(k, v)| (k, Some(v)))
                .collect(),
            on_permission_request: Some(permission_handler),
            ..AgentSpawnSpec::default()
        };

        let conn = match driver.connect(spawn_spec).await {
            Ok(c) => c,
            Err(err) => {
                self.settle_failed(
                    &handle,
                    &thread_id,
                    &assistant_turn_id,
                    &run_id,
                    &pool_key,
                    String::new(),
                    err.to_string(),
                )
                .await;
                return;
            }
        };

        handle.set_connection(Some(Arc::clone(&conn)));
        self.warm_pool
            .register_active(
                pool_key.clone(),
                Arc::clone(&conn),
                WarmTier::Standard,
                now_unix_ms(),
            )
            .await;

        if handle.is_interrupted() {
            self.settle_completed(
                &handle,
                &thread_id,
                &assistant_turn_id,
                &run_id,
                &pool_key,
                String::new(),
                "cancelled".to_owned(),
            )
            .await;
            return;
        }

        let session = match conn
            .create_session(CreateAgentSessionOptions {
                cwd: session_cwd,
                ..CreateAgentSessionOptions::default()
            })
            .await
        {
            Ok(s) => s,
            Err(err) => {
                self.settle_failed(
                    &handle,
                    &thread_id,
                    &assistant_turn_id,
                    &run_id,
                    &pool_key,
                    String::new(),
                    err.to_string(),
                )
                .await;
                return;
            }
        };
        handle.set_session(Some(Arc::clone(&session)));

        if handle.is_interrupted() {
            self.settle_completed(
                &handle,
                &thread_id,
                &assistant_turn_id,
                &run_id,
                &pool_key,
                String::new(),
                "cancelled".to_owned(),
            )
            .await;
            return;
        }

        // Drain canonical events sequentially in strict arrival order on a dedicated task
        // before settling the terminal turn event.
        let (ev_tx, mut ev_rx) = mpsc::unbounded_channel::<CanonicalAgentEvent>();
        let subscription = session.on_event(Arc::new(move |ev| {
            let _ = ev_tx.send(ev);
        }));

        let drain_storage = self.storage.clone();
        let drain_bus = self.event_bus.clone();
        let drain_tid = thread_id.clone();
        let drain_turn_id = assistant_turn_id.clone();
        let drain_run_id = run_id.clone();
        let drain_task = tokio::spawn(async move {
            let mut accumulated = String::new();
            let mut last_error: Option<String> = None;
            while let Some(ev) = ev_rx.recv().await {
                match &ev.payload {
                    CanonicalAgentEventPayload::TextDelta { text, .. } => {
                        accumulated.push_str(text);
                    }
                    CanonicalAgentEventPayload::Error { message, .. } => {
                        last_error = Some(message.clone());
                        continue;
                    }
                    _ => {}
                }
                if let Some(mapped) =
                    map_canonical_event(&ev, &drain_tid, &drain_turn_id, &drain_run_id)
                {
                    match drain_storage.append_event(mapped).await {
                        Ok(persisted) => {
                            let _ = drain_bus.send(DomainBroadcastEvent::ThreadEvent(persisted));
                        }
                        Err(err) => {
                            tracing::error!(
                                thread_id = %drain_tid,
                                turn_id = %drain_turn_id,
                                run_id = %drain_run_id,
                                error = %err,
                                "failed to persist streamed thread event"
                            );
                        }
                    }
                }
            }
            (accumulated, last_error)
        });

        let turn_handle = match session.start_turn(
            input.user_turn.content.clone(),
            Some(run_id.as_str().to_owned()),
        ) {
            Ok(th) => th,
            Err(err) => {
                drop(subscription);
                let (accumulated, _) = drain_task.await.unwrap_or_default();
                self.settle_failed(
                    &handle,
                    &thread_id,
                    &assistant_turn_id,
                    &run_id,
                    &pool_key,
                    accumulated,
                    err.to_string(),
                )
                .await;
                return;
            }
        };

        let turn_outcome = turn_handle.done.await;
        // Dropping `subscription` closes `ev_tx`, allowing `drain_task` to flush every buffered event.
        drop(subscription);
        let (accumulated_content, stream_error) = drain_task.await.unwrap_or_default();

        match turn_outcome {
            Ok(result) => {
                self.settle_completed(
                    &handle,
                    &thread_id,
                    &assistant_turn_id,
                    &run_id,
                    &pool_key,
                    accumulated_content,
                    result.stop_reason,
                )
                .await;
            }
            Err(err) => {
                let message = stream_error.unwrap_or_else(|| err.to_string());
                self.settle_failed(
                    &handle,
                    &thread_id,
                    &assistant_turn_id,
                    &run_id,
                    &pool_key,
                    accumulated_content,
                    message,
                )
                .await;
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    async fn settle_completed(
        &self,
        handle: &ActiveRunHandle,
        thread_id: &ThreadId,
        assistant_turn_id: &TurnId,
        run_id: &RunId,
        pool_key: &str,
        accumulated_content: String,
        stop_reason: String,
    ) {
        handle.set_session(None);
        self.close_run_connection(handle, pool_key).await;

        let completed_at = now_utc_iso8601();
        let was_interrupted = handle.is_interrupted() || stop_reason == "cancelled";
        let final_turn_status = if was_interrupted {
            TurnStatus::Interrupted
        } else {
            TurnStatus::Completed
        };
        let final_thread_status = if was_interrupted {
            ThreadStatus::Interrupted
        } else {
            ThreadStatus::Idle
        };
        let normalized_stop_reason = if was_interrupted {
            "cancelled".to_owned()
        } else if stop_reason.trim().is_empty() {
            "end_turn".to_owned()
        } else {
            clamp_chars(stop_reason.trim(), 128)
        };

        if let Err(err) = self
            .storage
            .update_assistant_turn(
                assistant_turn_id,
                AssistantTurnPatch {
                    content: Some(accumulated_content.clone()),
                    status: Some(final_turn_status),
                    completed_at: Some(Some(completed_at.clone())),
                },
            )
            .await
        {
            tracing::error!(
                thread_id = %thread_id,
                turn_id = %assistant_turn_id,
                run_id = %run_id,
                error = %err,
                "failed to persist completed assistant turn"
            );
        }
        if let Err(err) = self
            .storage
            .update_thread_status(thread_id, final_thread_status, &completed_at)
            .await
        {
            tracing::error!(
                thread_id = %thread_id,
                run_id = %run_id,
                error = %err,
                "failed to persist completed thread status"
            );
        }

        // Release active slot BEFORE emitting `turn.completed` so subscribers reacting
        // immediately can start the next turn without a false `Conflict`.
        self.release_active_slot(thread_id, run_id);

        if let Ok(event_id) = EventId::new(format!("evt-{}", Uuid::new_v4())) {
            match self
                .storage
                .append_event(AppendThreadEventInput {
                    id: event_id,
                    thread_id: thread_id.clone(),
                    turn_id: assistant_turn_id.clone(),
                    run_id: Some(run_id.clone()),
                    occurred_at: completed_at,
                    payload: ThreadEventPayload::TurnCompleted(TurnCompletedEventPayload {
                        stop_reason: normalized_stop_reason,
                        content: accumulated_content,
                    }),
                })
                .await
            {
                Ok(persisted) => {
                    let _ = self
                        .event_bus
                        .send(DomainBroadcastEvent::ThreadEvent(persisted));
                }
                Err(err) => {
                    tracing::error!(
                        thread_id = %thread_id,
                        turn_id = %assistant_turn_id,
                        run_id = %run_id,
                        error = %err,
                        "failed to persist turn.completed event"
                    );
                }
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    async fn settle_failed(
        &self,
        handle: &ActiveRunHandle,
        thread_id: &ThreadId,
        assistant_turn_id: &TurnId,
        run_id: &RunId,
        pool_key: &str,
        accumulated_content: String,
        message: String,
    ) {
        handle.set_session(None);
        self.close_run_connection(handle, pool_key).await;

        let failed_at = now_utc_iso8601();
        let was_interrupted = handle.is_interrupted();
        let final_turn_status = if was_interrupted {
            TurnStatus::Interrupted
        } else {
            TurnStatus::Failed
        };
        let final_thread_status = if was_interrupted {
            ThreadStatus::Interrupted
        } else {
            ThreadStatus::Error
        };
        let code = if was_interrupted {
            "INTERRUPTED".to_owned()
        } else {
            "AGENT_RUNTIME_ERROR".to_owned()
        };
        let safe_message = if message.trim().is_empty() {
            "Agent turn failed".to_owned()
        } else {
            clamp_chars(&message, 4096)
        };

        if let Err(err) = self
            .storage
            .update_assistant_turn(
                assistant_turn_id,
                AssistantTurnPatch {
                    content: Some(accumulated_content),
                    status: Some(final_turn_status),
                    completed_at: Some(Some(failed_at.clone())),
                },
            )
            .await
        {
            tracing::error!(
                thread_id = %thread_id,
                turn_id = %assistant_turn_id,
                run_id = %run_id,
                error = %err,
                "failed to persist failed assistant turn"
            );
        }
        if let Err(err) = self
            .storage
            .update_thread_status(thread_id, final_thread_status, &failed_at)
            .await
        {
            tracing::error!(
                thread_id = %thread_id,
                run_id = %run_id,
                error = %err,
                "failed to persist failed thread status"
            );
        }

        self.release_active_slot(thread_id, run_id);

        if let Ok(event_id) = EventId::new(format!("evt-{}", Uuid::new_v4())) {
            match self
                .storage
                .append_event(AppendThreadEventInput {
                    id: event_id,
                    thread_id: thread_id.clone(),
                    turn_id: assistant_turn_id.clone(),
                    run_id: Some(run_id.clone()),
                    occurred_at: failed_at,
                    payload: ThreadEventPayload::TurnFailed(TurnFailedEventPayload {
                        message: safe_message,
                        code: Some(code),
                    }),
                })
                .await
            {
                Ok(persisted) => {
                    let _ = self
                        .event_bus
                        .send(DomainBroadcastEvent::ThreadEvent(persisted));
                }
                Err(err) => {
                    tracing::error!(
                        thread_id = %thread_id,
                        turn_id = %assistant_turn_id,
                        run_id = %run_id,
                        error = %err,
                        "failed to persist turn.failed event"
                    );
                }
            }
        }
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn canonical_event_mapper_translates_deltas_and_tool_events_and_suppresses_internals() {
        let tid = ThreadId::new("thd-1").unwrap();
        let turn_id = TurnId::new("turn-1").unwrap();
        let run_id = RunId::new("run-1").unwrap();

        let make = |payload| CanonicalAgentEvent {
            daemon_instance_id: "d-1".to_owned(),
            run_id: "run-1".to_owned(),
            seq: 1,
            event_id: "evt-test-1".to_owned(),
            occurred_at: "2026-12-26T12:00:00.000Z".to_owned(),
            payload,
        };

        let text = map_canonical_event(
            &make(CanonicalAgentEventPayload::TextDelta {
                text: "hi".to_owned(),
                message_id: Some("m1".to_owned()),
            }),
            &tid,
            &turn_id,
            &run_id,
        )
        .expect("text delta maps");
        assert!(matches!(text.payload, ThreadEventPayload::TextDelta(_)));

        let thought = map_canonical_event(
            &make(CanonicalAgentEventPayload::ThoughtDelta {
                text: "hmm".to_owned(),
                message_id: None,
            }),
            &tid,
            &turn_id,
            &run_id,
        )
        .expect("thought delta maps");
        assert!(matches!(
            thought.payload,
            ThreadEventPayload::ThinkingDelta(_)
        ));

        let call = map_canonical_event(
            &make(CanonicalAgentEventPayload::ToolUpdate {
                tool_call_id: "tc-1".to_owned(),
                title: Some("Inspect".to_owned()),
                status: Some("in_progress".to_owned()),
                raw_input: Some(json!({"path": "."})),
                raw_output: None,
                truncated: false,
            }),
            &tid,
            &turn_id,
            &run_id,
        )
        .expect("in_progress tool update maps to ToolCall");
        assert!(matches!(call.payload, ThreadEventPayload::ToolCall(_)));

        let result = map_canonical_event(
            &make(CanonicalAgentEventPayload::ToolUpdate {
                tool_call_id: "tc-1".to_owned(),
                title: Some("Inspect".to_owned()),
                status: Some("failed".to_owned()),
                raw_input: None,
                raw_output: Some(json!({"exitCode": 1})),
                truncated: false,
            }),
            &tid,
            &turn_id,
            &run_id,
        )
        .expect("failed tool update maps to ToolResult");
        match result.payload {
            ThreadEventPayload::ToolResult(p) => assert_eq!(p.is_error, Some(true)),
            other => panic!("expected ToolResult, got {other:?}"),
        }

        // Suppressed events return None.
        for payload in [
            CanonicalAgentEventPayload::TurnFinished {
                stop_reason: "end_turn".to_owned(),
            },
            CanonicalAgentEventPayload::ReplayComplete {
                session_id: "s1".to_owned(),
            },
            CanonicalAgentEventPayload::Error {
                message: "boom".to_owned(),
                code: None,
            },
            CanonicalAgentEventPayload::UsagePatch {
                used: Some(10),
                size: Some(100),
                cost_amount: None,
                cost_currency: None,
                turn_usage: None,
            },
            CanonicalAgentEventPayload::TerminalOutput {
                terminal_id: "t1".to_owned(),
                chunk: "ok".to_owned(),
            },
        ] {
            assert!(map_canonical_event(&make(payload), &tid, &turn_id, &run_id).is_none());
        }
    }
}
