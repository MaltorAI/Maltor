//! Agent run coordinator, canonical event mapper, and 3-tier warm connection pool policy.

use std::collections::{BTreeMap, HashMap};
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
    ApprovalDecision, TextDeltaEventPayload, ThinkingDeltaEventPayload, ThreadStatus,
    ToolCallEventPayload, ToolResultEventPayload, TurnCompletedEventPayload,
    TurnFailedEventPayload, TurnRole, TurnStartedEventPayload, TurnStatus,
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
use crate::storage::{
    AppendThreadEventInput, AssistantTurnPatch, StorageClient, ThreadEventPayload,
};
use crate::time::now_utc_iso8601;

/// Default global LRU cap for pooled warm agent connections.
pub const DEFAULT_WARM_POOL_MAX_CONNECTIONS: usize = 8;

/// Default Tier-1 hot idle window (kept warm unless global cap is exceeded).
pub const DEFAULT_WARM_POOL_TIER1_HOT_IDLE: Duration = Duration::from_secs(60);

/// Default Tier-2 warm idle window (reclaimed under pool pressure).
pub const DEFAULT_WARM_POOL_TIER2_WARM_IDLE: Duration = Duration::from_secs(300);

/// Default Tier-3 cold idle window (always reclaimed on sweep).
pub const DEFAULT_WARM_POOL_TIER3_COLD_IDLE: Duration = Duration::from_secs(900);

const CONNECTION_CLOSE_GRACE: Duration = Duration::from_secs(2);
const FORCE_CLOSE_GRACE: Duration = Duration::from_millis(200);
const INTERRUPT_WAIT_GRACE: Duration = Duration::from_secs(5);

/// Resolved subprocess launch parameters for starting an agent turn.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AgentLaunchSpec {
    pub driver: String,
    pub command: String,
    pub args: Vec<String>,
    pub cwd: Option<PathBuf>,
    pub env: BTreeMap<String, String>,
}

/// Resolves the agent executable, arguments, working directory, and environment for a thread.
pub trait AgentLaunchResolver: Send + Sync {
    fn resolve(
        &self,
        thread: &Thread,
        project: Option<&Project>,
    ) -> Result<AgentLaunchSpec, DomainError>;
}

/// Fixed-command launch resolver useful for deterministic tests and single-agent host setups.
#[derive(Debug, Clone)]
pub struct StaticCommandLaunchResolver {
    pub driver: Option<String>,
    pub command: String,
    pub args: Vec<String>,
    pub cwd: Option<PathBuf>,
    pub env: BTreeMap<String, String>,
}

impl StaticCommandLaunchResolver {
    #[must_use]
    pub fn new(command: impl Into<String>, args: Vec<String>) -> Self {
        Self {
            driver: None,
            command: command.into(),
            args,
            cwd: None,
            env: BTreeMap::new(),
        }
    }

    #[must_use]
    pub fn with_driver(mut self, driver: impl Into<String>) -> Self {
        self.driver = Some(driver.into());
        self
    }

    #[must_use]
    pub fn with_cwd(mut self, cwd: impl Into<PathBuf>) -> Self {
        self.cwd = Some(cwd.into());
        self
    }

    #[must_use]
    pub fn with_env(mut self, env: BTreeMap<String, String>) -> Self {
        self.env = env;
        self
    }
}

impl AgentLaunchResolver for StaticCommandLaunchResolver {
    fn resolve(
        &self,
        thread: &Thread,
        project: Option<&Project>,
    ) -> Result<AgentLaunchSpec, DomainError> {
        let cwd = self.cwd.clone().or_else(|| {
            project
                .and_then(|p| p.directories.first())
                .map(PathBuf::from)
        });
        Ok(AgentLaunchSpec {
            driver: self
                .driver
                .clone()
                .unwrap_or_else(|| thread.agent_driver.clone()),
            command: self.command.clone(),
            args: self.args.clone(),
            cwd,
            env: self.env.clone(),
        })
    }
}

/// Closure-backed [`AgentLaunchResolver`] adapter.
pub struct FnLaunchResolver<F>(F);

impl<F> FnLaunchResolver<F>
where
    F: Fn(&Thread, Option<&Project>) -> Result<AgentLaunchSpec, DomainError> + Send + Sync,
{
    #[must_use]
    pub const fn new(f: F) -> Self {
        Self(f)
    }
}

impl<F> AgentLaunchResolver for FnLaunchResolver<F>
where
    F: Fn(&Thread, Option<&Project>) -> Result<AgentLaunchSpec, DomainError> + Send + Sync,
{
    fn resolve(
        &self,
        thread: &Thread,
        project: Option<&Project>,
    ) -> Result<AgentLaunchSpec, DomainError> {
        (self.0)(thread, project)
    }
}

/// 3-tier idle reclamation thresholds and global LRU cap for [`WarmConnectionPool`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WarmPoolConfig {
    pub max_connections: usize,
    pub tier1_hot_idle: Duration,
    pub tier2_warm_idle: Duration,
    pub tier3_cold_idle: Duration,
}

impl Default for WarmPoolConfig {
    fn default() -> Self {
        Self {
            max_connections: DEFAULT_WARM_POOL_MAX_CONNECTIONS,
            tier1_hot_idle: DEFAULT_WARM_POOL_TIER1_HOT_IDLE,
            tier2_warm_idle: DEFAULT_WARM_POOL_TIER2_WARM_IDLE,
            tier3_cold_idle: DEFAULT_WARM_POOL_TIER3_COLD_IDLE,
        }
    }
}

/// Classification of an idle connection in the 3-tier warm pool.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WarmPoolTier {
    Hot,
    Warm,
    Cold,
}

/// Point-in-time occupancy snapshot of [`WarmConnectionPool`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WarmPoolSnapshot {
    pub active: usize,
    pub idle: usize,
    pub total: usize,
    pub max_connections: usize,
}

#[derive(Clone, Copy)]
enum EntryState {
    Active,
    Idle { since: Instant },
}

struct WarmPoolEntry {
    connection: Arc<dyn AgentConnection>,
    state: EntryState,
    last_used_seq: u64,
}

#[derive(Default)]
struct WarmPoolState {
    entries: HashMap<String, WarmPoolEntry>,
    next_seq: u64,
}

impl WarmPoolState {
    fn next_lru_seq(&mut self) -> u64 {
        self.next_seq = self.next_seq.saturating_add(1);
        self.next_seq
    }

    fn evict_lru_idle_to_cap(&mut self, cap: usize) -> Vec<Arc<dyn AgentConnection>> {
        let mut evicted = Vec::new();
        while self.entries.len() > cap {
            let lru_idle_key = self
                .entries
                .iter()
                .filter(|(_, entry)| matches!(entry.state, EntryState::Idle { .. }))
                .min_by_key(|(_, entry)| entry.last_used_seq)
                .map(|(k, _)| k.clone());
            match lru_idle_key {
                Some(key) => {
                    if let Some(entry) = self.entries.remove(&key) {
                        evicted.push(entry.connection);
                    }
                }
                // Never evict active connections even when active count exceeds cap.
                None => break,
            }
        }
        evicted
    }
}

/// Connection pool hook implementing 3-tier idle reclamation and a global LRU cap.
/// Active (in-flight) connections are NEVER evicted regardless of pool pressure.
#[derive(Clone)]
pub struct WarmConnectionPool {
    config: WarmPoolConfig,
    state: Arc<Mutex<WarmPoolState>>,
}

impl WarmConnectionPool {
    #[must_use]
    pub fn new(config: WarmPoolConfig) -> Self {
        Self {
            config,
            state: Arc::new(Mutex::new(WarmPoolState::default())),
        }
    }

    #[must_use]
    pub const fn config(&self) -> WarmPoolConfig {
        self.config
    }

    #[must_use]
    pub fn classify_idle(&self, idle_for: Duration) -> WarmPoolTier {
        if idle_for >= self.config.tier3_cold_idle {
            WarmPoolTier::Cold
        } else if idle_for >= self.config.tier2_warm_idle {
            WarmPoolTier::Warm
        } else {
            WarmPoolTier::Hot
        }
    }

    /// Registers an active connection and returns any evicted **idle** connections to close.
    #[must_use]
    pub fn register_active(
        &self,
        key: String,
        connection: Arc<dyn AgentConnection>,
    ) -> Vec<Arc<dyn AgentConnection>> {
        let Ok(mut guard) = self.state.lock() else {
            return Vec::new();
        };
        let seq = guard.next_lru_seq();
        let mut evicted = Vec::new();
        if let Some(previous) = guard.entries.insert(
            key,
            WarmPoolEntry {
                connection,
                state: EntryState::Active,
                last_used_seq: seq,
            },
        ) {
            evicted.push(previous.connection);
        }
        evicted.extend(guard.evict_lru_idle_to_cap(self.config.max_connections));
        evicted
    }

    /// Marks an active connection as idle and enforces the global LRU cap on idle entries.
    #[must_use]
    pub fn mark_idle(&self, key: &str, now: Instant) -> Vec<Arc<dyn AgentConnection>> {
        let Ok(mut guard) = self.state.lock() else {
            return Vec::new();
        };
        let seq = guard.next_lru_seq();
        if let Some(entry) = guard.entries.get_mut(key) {
            entry.state = EntryState::Idle { since: now };
            entry.last_used_seq = seq;
        }
        guard.evict_lru_idle_to_cap(self.config.max_connections)
    }

    /// Promotes an idle connection back to active if present.
    #[must_use]
    pub fn take_idle(&self, key: &str) -> Option<Arc<dyn AgentConnection>> {
        let Ok(mut guard) = self.state.lock() else {
            return None;
        };
        let is_idle = matches!(
            guard.entries.get(key).map(|e| e.state),
            Some(EntryState::Idle { .. })
        );
        if !is_idle {
            return None;
        }
        let seq = guard.next_lru_seq();
        let entry = guard.entries.get_mut(key)?;
        entry.state = EntryState::Active;
        entry.last_used_seq = seq;
        Some(Arc::clone(&entry.connection))
    }

    /// Removes a tracked connection without affecting other entries.
    #[must_use]
    pub fn remove(&self, key: &str) -> Option<Arc<dyn AgentConnection>> {
        let Ok(mut guard) = self.state.lock() else {
            return None;
        };
        guard.entries.remove(key).map(|entry| entry.connection)
    }

    /// Sweeps idle connections using the 3-tier reclamation policy, never evicting active runs.
    #[must_use]
    pub fn reclaim_idle(&self, now: Instant) -> Vec<Arc<dyn AgentConnection>> {
        let Ok(mut guard) = self.state.lock() else {
            return Vec::new();
        };
        let mut reclaimed = Vec::new();

        // Tier 3 (Cold): always reclaim regardless of current pool utilization.
        let cold_keys: Vec<String> = guard
            .entries
            .iter()
            .filter_map(|(key, entry)| match entry.state {
                EntryState::Idle { since }
                    if self.classify_idle(now.saturating_duration_since(since))
                        == WarmPoolTier::Cold =>
                {
                    Some(key.clone())
                }
                _ => None,
            })
            .collect();
        for key in cold_keys {
            if let Some(entry) = guard.entries.remove(&key) {
                reclaimed.push(entry.connection);
            }
        }

        // Tier 2 (Warm): reclaim oldest-LRU warm entries when utilization exceeds 50% of cap.
        let pressure_target = self.config.max_connections / 2;
        while guard.entries.len() > pressure_target {
            let warm_lru_key = guard
                .entries
                .iter()
                .filter_map(|(key, entry)| match entry.state {
                    EntryState::Idle { since }
                        if self.classify_idle(now.saturating_duration_since(since))
                            == WarmPoolTier::Warm =>
                    {
                        Some((key.clone(), entry.last_used_seq))
                    }
                    _ => None,
                })
                .min_by_key(|(_, seq)| *seq)
                .map(|(k, _)| k);
            match warm_lru_key {
                Some(key) => {
                    if let Some(entry) = guard.entries.remove(&key) {
                        reclaimed.push(entry.connection);
                    }
                }
                None => break,
            }
        }

        // Tier 1 (Hot): retain up to global LRU cap; evict oldest idle only if over cap.
        reclaimed.extend(guard.evict_lru_idle_to_cap(self.config.max_connections));
        reclaimed
    }

    /// Removes and returns all connections (active and idle) for graceful daemon shutdown.
    #[must_use]
    pub fn drain_all(&self) -> Vec<Arc<dyn AgentConnection>> {
        let Ok(mut guard) = self.state.lock() else {
            return Vec::new();
        };
        guard
            .entries
            .drain()
            .map(|(_, entry)| entry.connection)
            .collect()
    }

    #[must_use]
    pub fn snapshot(&self) -> WarmPoolSnapshot {
        let Ok(guard) = self.state.lock() else {
            return WarmPoolSnapshot {
                active: 0,
                idle: 0,
                total: 0,
                max_connections: self.config.max_connections,
            };
        };
        let mut active = 0usize;
        let mut idle = 0usize;
        for entry in guard.entries.values() {
            match entry.state {
                EntryState::Active => active += 1,
                EntryState::Idle { .. } => idle += 1,
            }
        }
        WarmPoolSnapshot {
            active,
            idle,
            total: active + idle,
            max_connections: self.config.max_connections,
        }
    }
}

fn clamp_chars(raw: &str, max_chars: usize) -> String {
    if raw.chars().count() <= max_chars {
        raw.to_owned()
    } else {
        raw.chars().take(max_chars).collect()
    }
}

fn clamp_non_empty_opt(raw: Option<&str>, max_chars: usize) -> Option<String> {
    raw.map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| clamp_chars(s, max_chars))
}

fn is_terminal_tool_status(status: &str) -> bool {
    matches!(
        status,
        "completed" | "failed" | "error" | "cancelled" | "canceled"
    )
}

fn is_error_tool_status(status: &str) -> bool {
    matches!(status, "failed" | "error")
}

/// Anti-corruption mapper translating a [`CanonicalAgentEvent`] into a SQLite [`AppendThreadEventInput`].
/// Returns `None` for terminal/internal events owned by the run coordinator or approval gate.
#[must_use]
pub fn map_canonical_event(
    event: &CanonicalAgentEvent,
    thread_id: &ThreadId,
    turn_id: &TurnId,
    run_id: &RunId,
) -> Option<AppendThreadEventInput> {
    let payload = match &event.payload {
        CanonicalAgentEventPayload::TextDelta { text, message_id } => {
            ThreadEventPayload::TextDelta(TextDeltaEventPayload {
                delta: text.clone(),
                message_id: clamp_non_empty_opt(message_id.as_deref(), 256),
            })
        }
        CanonicalAgentEventPayload::ThoughtDelta { text, message_id } => {
            ThreadEventPayload::ThinkingDelta(ThinkingDeltaEventPayload {
                delta: text.clone(),
                message_id: clamp_non_empty_opt(message_id.as_deref(), 256),
            })
        }
        CanonicalAgentEventPayload::ToolUpdate {
            tool_call_id,
            title,
            status,
            raw_input,
            raw_output,
            ..
        } => {
            let safe_call_id = clamp_non_empty_opt(Some(tool_call_id.as_str()), 256)
                .unwrap_or_else(|| "tool-call".to_owned());
            let normalized_status = status
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_ascii_lowercase);
            let is_result = raw_output.is_some()
                || normalized_status
                    .as_deref()
                    .is_some_and(is_terminal_tool_status);

            if is_result {
                let is_error = normalized_status
                    .as_deref()
                    .is_some_and(is_error_tool_status);
                ThreadEventPayload::ToolResult(ToolResultEventPayload {
                    tool_call_id: safe_call_id,
                    tool_name: clamp_non_empty_opt(title.as_deref(), 256),
                    status: clamp_non_empty_opt(status.as_deref(), 128)
                        .unwrap_or_else(|| "completed".to_owned()),
                    output: raw_output.clone(),
                    is_error: Some(is_error),
                })
            } else {
                let tool_name = clamp_non_empty_opt(title.as_deref(), 256)
                    .unwrap_or_else(|| safe_call_id.clone());
                ThreadEventPayload::ToolCall(ToolCallEventPayload {
                    tool_call_id: safe_call_id,
                    tool_name,
                    status: clamp_non_empty_opt(status.as_deref(), 128)
                        .unwrap_or_else(|| "in_progress".to_owned()),
                    input: raw_input.clone(),
                })
            }
        }
        CanonicalAgentEventPayload::TurnFinished { .. }
        | CanonicalAgentEventPayload::ReplayComplete { .. }
        | CanonicalAgentEventPayload::PermissionRequest { .. }
        | CanonicalAgentEventPayload::UsagePatch { .. }
        | CanonicalAgentEventPayload::TerminalOutput { .. }
        | CanonicalAgentEventPayload::Error { .. } => return None,
    };

    let id = EventId::new(&event.event_id)
        .or_else(|_| EventId::new(format!("evt-{}", Uuid::new_v4())))
        .ok()?;
    let occurred_at = if event.occurred_at.trim().is_empty() {
        now_utc_iso8601()
    } else {
        event.occurred_at.clone()
    };

    Some(AppendThreadEventInput {
        id,
        thread_id: thread_id.clone(),
        turn_id: turn_id.clone(),
        run_id: Some(run_id.clone()),
        occurred_at,
        payload,
    })
}

/// Configuration for [`RunsCoordinator`].
pub struct RunsCoordinatorConfig {
    pub storage: StorageClient,
    pub approvals: ApprovalsGate,
    pub event_bus: broadcast::Sender<DomainBroadcastEvent>,
    pub launch_resolver: Arc<dyn AgentLaunchResolver>,
    pub drivers: HashMap<String, Arc<dyn AgentDriver>>,
    pub warm_pool_config: WarmPoolConfig,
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
    interrupted: AtomicBool,
    connection: Mutex<Option<Arc<dyn AgentConnection>>>,
    session: Mutex<Option<Arc<dyn AgentSession>>>,
    done_rx: watch::Receiver<bool>,
}

impl ActiveRunHandle {
    fn is_interrupted(&self) -> bool {
        self.interrupted.load(Ordering::Acquire)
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
            warm_pool: WarmConnectionPool::new(config.warm_pool_config),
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
        let handle = Arc::new(ActiveRunHandle {
            run_id: input.run_id.clone(),
            interrupted: AtomicBool::new(false),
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

        handle.interrupted.store(true, Ordering::Release);
        let _ = self
            .approvals
            .cancel_pending_for_thread(thread_id, "Thread interrupted")
            .await?;

        if let Some(session) = handle.clone_session() {
            let _ = session.cancel_turn().await;
        }

        if !handle.wait_done(INTERRUPT_WAIT_GRACE).await {
            if let Some(conn) = handle.take_connection() {
                let _ = conn.close(Some(FORCE_CLOSE_GRACE)).await;
            }
            let _ = handle.wait_done(Duration::from_secs(1)).await;
        }

        let updated_at = now_utc_iso8601();
        let _ = self
            .storage
            .update_thread_status(thread_id, ThreadStatus::Interrupted, &updated_at)
            .await;

        Ok(true)
    }

    /// Reclaims idle pooled connections according to the 3-tier warm pool policy and closes them.
    pub async fn reclaim_idle_connections(&self) -> usize {
        let reclaimed = self.warm_pool.reclaim_idle(Instant::now());
        let count = reclaimed.len();
        for conn in reclaimed {
            let _ = conn.close(Some(CONNECTION_CLOSE_GRACE)).await;
        }
        count
    }

    pub async fn shutdown(&self, grace: Duration) {
        let _ = self
            .approvals
            .cancel_all_pending("Daemon shutting down")
            .await;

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

        for handle in &handles {
            handle.interrupted.store(true, Ordering::Release);
            if let Some(session) = handle.clone_session() {
                let _ = session.cancel_turn().await;
            }
        }

        let deadline = Instant::now() + grace;
        for handle in &handles {
            let remaining = deadline.saturating_duration_since(Instant::now());
            if !handle.wait_done(remaining).await
                && let Some(conn) = handle.take_connection()
            {
                let _ = conn.close(Some(FORCE_CLOSE_GRACE)).await;
            }
        }

        for conn in self.warm_pool.drain_all() {
            let _ = conn.close(Some(FORCE_CLOSE_GRACE)).await;
        }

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
        let from_pool = self.warm_pool.remove(pool_key);
        let from_handle = handle.take_connection();
        if let Some(conn) = from_handle.or(from_pool) {
            let _ = conn.close(Some(CONNECTION_CLOSE_GRACE)).await;
        }
    }

    async fn execute_run(self, handle: Arc<ActiveRunHandle>, input: StartRunInput) {
        let thread_id = input.thread.id.clone();
        let assistant_turn_id = input.assistant_turn.id.clone();
        let run_id = input.run_id.clone();
        let pool_key = format!("{}:{}", thread_id.as_str(), run_id.as_str());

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
                    if handle_perm.is_interrupted() {
                        return Ok(PermissionDecision::Cancelled);
                    }

                    let tool_name = derive_tool_name(&req);
                    if approvals.is_approved_for_session(&tid, &tool_name) {
                        return Ok(select_permission_decision(
                            ApprovalDecision::ApprovedSession,
                            &req.options,
                        ));
                    }

                    let waiting_at = now_utc_iso8601();
                    let _ = storage
                        .update_thread_status(&tid, ThreadStatus::WaitingApproval, &waiting_at)
                        .await;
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

                    let decision = approvals
                        .request_approval(&tid, &turn_id, Some(&rid), &req)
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
        let evicted = self
            .warm_pool
            .register_active(pool_key.clone(), Arc::clone(&conn));
        for stale in evicted {
            let _ = stale.close(Some(CONNECTION_CLOSE_GRACE)).await;
        }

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
                    && let Ok(persisted) = drain_storage.append_event(mapped).await
                {
                    let _ = drain_bus.send(DomainBroadcastEvent::ThreadEvent(persisted));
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

        let _ = self
            .storage
            .update_assistant_turn(
                assistant_turn_id,
                AssistantTurnPatch {
                    content: Some(accumulated_content.clone()),
                    status: Some(final_turn_status),
                    completed_at: Some(Some(completed_at.clone())),
                },
            )
            .await;
        let _ = self
            .storage
            .update_thread_status(thread_id, final_thread_status, &completed_at)
            .await;

        // Release active slot BEFORE emitting `turn.completed` so subscribers reacting
        // immediately can start the next turn without a false `Conflict`.
        self.release_active_slot(thread_id, run_id);

        if let Ok(event_id) = EventId::new(format!("evt-{}", Uuid::new_v4()))
            && let Ok(persisted) = self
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
            let _ = self
                .event_bus
                .send(DomainBroadcastEvent::ThreadEvent(persisted));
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

        let _ = self
            .storage
            .update_assistant_turn(
                assistant_turn_id,
                AssistantTurnPatch {
                    content: Some(accumulated_content),
                    status: Some(final_turn_status),
                    completed_at: Some(Some(failed_at.clone())),
                },
            )
            .await;
        let _ = self
            .storage
            .update_thread_status(thread_id, final_thread_status, &failed_at)
            .await;

        self.release_active_slot(thread_id, run_id);

        if let Ok(event_id) = EventId::new(format!("evt-{}", Uuid::new_v4()))
            && let Ok(persisted) = self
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
            let _ = self
                .event_bus
                .send(DomainBroadcastEvent::ThreadEvent(persisted));
        }
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use maltor_agents::{AgentCapabilities, AgentInfo};
    use serde_json::json;

    use super::*;

    struct DummyConnection {
        pid: u32,
        caps: AgentCapabilities,
    }

    impl DummyConnection {
        fn arc(pid: u32) -> Arc<dyn AgentConnection> {
            Arc::new(Self {
                pid,
                caps: AgentCapabilities::default(),
            })
        }
    }

    impl AgentConnection for DummyConnection {
        fn protocol_version(&self) -> u16 {
            1
        }
        fn pid(&self) -> Option<u32> {
            Some(self.pid)
        }
        fn capabilities(&self) -> &AgentCapabilities {
            &self.caps
        }
        fn agent_info(&self) -> Option<&AgentInfo> {
            None
        }
        fn stderr_tail(&self) -> String {
            String::new()
        }
        fn create_session(
            &self,
            _options: CreateAgentSessionOptions,
        ) -> Pin<Box<dyn Future<Output = Result<Arc<dyn AgentSession>, AgentError>> + Send + '_>>
        {
            Box::pin(async { Err(AgentError::Closed) })
        }
        fn close(
            &self,
            _grace: Option<Duration>,
        ) -> Pin<Box<dyn Future<Output = Result<(), AgentError>> + Send + '_>> {
            Box::pin(async { Ok(()) })
        }
    }

    #[test]
    fn warm_pool_enforces_lru_cap_3_tier_reclaim_and_never_evicts_active_runs() {
        let cfg = WarmPoolConfig {
            max_connections: 3,
            tier1_hot_idle: Duration::from_secs(10),
            tier2_warm_idle: Duration::from_secs(30),
            tier3_cold_idle: Duration::from_secs(60),
        };
        let pool = WarmConnectionPool::new(cfg);
        let t0 = Instant::now();

        assert_eq!(
            pool.classify_idle(Duration::from_secs(5)),
            WarmPoolTier::Hot
        );
        assert_eq!(
            pool.classify_idle(Duration::from_secs(35)),
            WarmPoolTier::Warm
        );
        assert_eq!(
            pool.classify_idle(Duration::from_secs(65)),
            WarmPoolTier::Cold
        );

        // Register 3 active connections, mark 2 idle, keep k-active active.
        assert!(
            pool.register_active("k-idle-1".to_owned(), DummyConnection::arc(1))
                .is_empty()
        );
        assert!(
            pool.register_active("k-idle-2".to_owned(), DummyConnection::arc(2))
                .is_empty()
        );
        assert!(
            pool.register_active("k-active".to_owned(), DummyConnection::arc(3))
                .is_empty()
        );
        assert!(pool.mark_idle("k-idle-1", t0).is_empty());
        assert!(
            pool.mark_idle("k-idle-2", t0 + Duration::from_secs(1))
                .is_empty()
        );

        // Adding a 4th active connection evicts LRU idle (pid=1), never k-active.
        let evicted = pool.register_active("k-active-2".to_owned(), DummyConnection::arc(4));
        assert_eq!(evicted.len(), 1);
        assert_eq!(evicted[0].pid(), Some(1));

        // Tier-3 cold sweep reclaims k-idle-2 (pid=2) after 61s, leaving 2 active connections untouched.
        let reclaimed = pool.reclaim_idle(t0 + Duration::from_secs(62));
        assert_eq!(reclaimed.len(), 1);
        assert_eq!(reclaimed[0].pid(), Some(2));
        assert_eq!(pool.snapshot().active, 2);
        assert_eq!(pool.snapshot().idle, 0);

        // Even when active runs exceed max_connections, active connections are NEVER evicted.
        assert!(
            pool.register_active("k-active-3".to_owned(), DummyConnection::arc(5))
                .is_empty()
        );
        assert!(
            pool.register_active("k-active-4".to_owned(), DummyConnection::arc(6))
                .is_empty()
        );
        assert_eq!(pool.snapshot().active, 4);
    }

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
