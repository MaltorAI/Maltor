//! Protocol-agnostic agent driver seams (`AgentDriver`, `AgentConnection`,
//! `AgentSession`, `CanonicalAgentEvent`).

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use futures::future::BoxFuture;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::AgentError;
use crate::profiles::{AgyDialectConfig, AgyMetaExtension, AgyTurnUsage, ProfileEnvSpec};

/// Normalized 11-boolean capability surface exposed by any Maltor agent driver.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentCapabilities {
    /// Supports loading a persisted session (`session/load`).
    pub load_session: bool,
    /// Supports resuming an existing session (`session/resume`).
    pub resume_session: bool,
    /// Supports listing sessions (`session/list`).
    pub list_sessions: bool,
    /// Supports native exact session forking (`session/fork`).
    pub fork_session: bool,
    /// Supports graceful session closing (`session/close`).
    pub close_session: bool,
    /// Supports inline image content blocks in prompts.
    pub image_input: bool,
    /// Supports inline audio content blocks in prompts.
    pub audio_input: bool,
    /// Supports embedded context resources in prompts.
    pub embedded_context: bool,
    /// Supports Streamable HTTP MCP servers.
    pub mcp_http: bool,
    /// Supports SSE MCP servers.
    pub mcp_sse: bool,
    /// Supports system prompt injection on session creation.
    pub system_prompt: bool,
}

/// Self-reported agent implementation metadata.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AgentInfo {
    /// Implementation name.
    pub name: String,
    /// Implementation version string.
    pub version: String,
}

/// Single option presented in a tool permission request.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentPermissionOption {
    /// Opaque option identifier echoed back if selected.
    pub option_id: String,
    /// Human-readable option label.
    pub name: String,
    /// Option kind (`allow_once`, `allow_always`, `reject_once`, `reject_always`).
    pub kind: String,
}

/// Incoming permission request surfaced from an agent turn.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AgentPermissionRequest {
    /// Opaque session identifier.
    pub session_id: String,
    /// Opaque tool call identifier.
    pub tool_call_id: String,
    /// Optional human-readable tool title.
    pub title: Option<String>,
    /// Available choices.
    pub options: Vec<AgentPermissionOption>,
}

/// Client decision returned for a tool permission request.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PermissionDecision {
    /// User/policy selected one of the advertised option IDs.
    Selected {
        /// Selected option ID.
        option_id: String,
    },
    /// Fail-closed cancellation / denial.
    Cancelled,
}

/// Async callback handling interactive permission prompts.
pub type PermissionRequestHandler = Arc<
    dyn Fn(AgentPermissionRequest) -> BoxFuture<'static, Result<PermissionDecision, AgentError>>
        + Send
        + Sync,
>;

/// Direction of a wire protocol frame emitted to a trace hook.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WireDirection {
    /// Frame received from agent `stdout`.
    Incoming,
    /// Frame written to agent `stdin`.
    Outgoing,
}

/// Diagnostic trace hook receiving **secret-redacted** wire frames.
pub type WireTraceHook = Arc<dyn Fn(WireDirection, &str) + Send + Sync>;

/// Diagnostic hook receiving **secret-redacted** `stderr` lines.
pub type StderrLineHook = Arc<dyn Fn(&str) + Send + Sync>;

/// Canonical protocol-agnostic agent event emitted with monotonic `seq` (`1..=N`).
#[derive(Debug, Clone, PartialEq)]
pub struct CanonicalAgentEvent {
    /// Opaque daemon instance identifier.
    pub daemon_instance_id: String,
    /// Opaque run identifier for the active turn.
    pub run_id: String,
    /// Monotonically increasing 1-based sequence number within the run.
    pub seq: u64,
    /// Unique event identifier.
    pub event_id: String,
    /// RFC-3339 UTC timestamp when the event was emitted.
    pub occurred_at: String,
    /// Event-specific canonical payload.
    pub payload: CanonicalAgentEventPayload,
}

/// Canonical event payload variants emitted across all drivers.
#[derive(Debug, Clone, PartialEq)]
pub enum CanonicalAgentEventPayload {
    /// Streamed assistant text delta.
    TextDelta {
        /// Text chunk.
        text: String,
        /// Optional message identifier.
        message_id: Option<String>,
    },
    /// Streamed assistant reasoning/thought delta.
    ThoughtDelta {
        /// Reasoning text chunk.
        text: String,
        /// Optional message identifier.
        message_id: Option<String>,
    },
    /// Tool call initiation or progress/result update.
    ToolUpdate {
        /// Opaque tool call identifier.
        tool_call_id: String,
        /// Optional tool title.
        title: Option<String>,
        /// Optional status (`pending`, `in_progress`, `completed`, `failed`).
        status: Option<String>,
        /// Optional raw tool input JSON.
        raw_input: Option<Value>,
        /// Optional bounded raw tool output JSON (capped at 256 KB).
        raw_output: Option<Value>,
        /// `true` if `raw_output` exceeded 256 KB and was truncated at a UTF-8 boundary.
        truncated: bool,
    },
    /// Terminal chunk emitted by drivers supporting terminal streaming.
    TerminalOutput {
        /// Opaque terminal identifier.
        terminal_id: String,
        /// Output text chunk.
        chunk: String,
    },
    /// Context window occupancy and/or cost/turn usage update.
    UsagePatch {
        /// Tokens currently in context window.
        used: Option<u64>,
        /// Total context window size.
        size: Option<u64>,
        /// Optional cumulative cost amount.
        cost_amount: Option<f64>,
        /// Optional cost currency code.
        cost_currency: Option<String>,
        /// Optional per-turn usage normalized from dialect extensions (`_meta.antigravity.turnUsage`).
        turn_usage: Option<AgyTurnUsage>,
    },
    /// Agent requested tool execution permission.
    PermissionRequest {
        /// Opaque session identifier.
        session_id: String,
        /// Opaque tool call identifier.
        tool_call_id: String,
        /// Optional tool title.
        title: Option<String>,
        /// Available options.
        options: Vec<AgentPermissionOption>,
    },
    /// Prompt turn completed normally or was cancelled.
    TurnFinished {
        /// Canonical stop reason (`end_turn`, `cancelled`, `max_tokens`, `max_turn_requests`, `refusal`).
        stop_reason: String,
    },
    /// Historical replay completed for a loaded/resumed session.
    ReplayComplete {
        /// Opaque session identifier.
        session_id: String,
    },
    /// Protocol or process error during a turn.
    Error {
        /// Secret-redacted error description.
        message: String,
        /// Optional machine-readable error code.
        code: Option<String>,
    },
}

/// Listener callback registered on an [`AgentSession`].
pub type AgentEventListener = Arc<dyn Fn(CanonicalAgentEvent) + Send + Sync>;

/// RAII subscription handle that unregisters its listener on drop unless detached.
pub struct EventSubscription {
    unsubscribe: Option<Box<dyn FnOnce() + Send + Sync>>,
}

impl std::fmt::Debug for EventSubscription {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("EventSubscription")
            .field("active", &self.unsubscribe.is_some())
            .finish()
    }
}

impl EventSubscription {
    /// Construct a subscription from an unsubscribe closure.
    #[must_use]
    pub fn new(unsubscribe: impl FnOnce() + Send + Sync + 'static) -> Self {
        Self {
            unsubscribe: Some(Box::new(unsubscribe)),
        }
    }

    /// Keep the listener registered for the lifetime of the session.
    pub fn detach(mut self) {
        self.unsubscribe = None;
    }
}

impl Drop for EventSubscription {
    fn drop(&mut self) {
        if let Some(unsub) = self.unsubscribe.take() {
            unsub();
        }
    }
}

/// MCP transport kind supported on ACP session setup.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AgentMcpTransport {
    /// Streamable HTTP transport.
    Http,
    /// Server-Sent Events transport.
    Sse,
}

/// HTTP header attached to an MCP server definition.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AgentMcpHeader {
    /// Header name.
    pub name: String,
    /// Header value.
    pub value: String,
}

/// Protocol-agnostic MCP server descriptor injected into agent sessions.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AgentMcpServerConfig {
    /// Transport type (`http` or `sse`).
    pub transport: AgentMcpTransport,
    /// Human-readable server identifier.
    pub name: String,
    /// Loopback or remote server URL.
    pub url: String,
    /// Optional HTTP headers.
    pub headers: Vec<AgentMcpHeader>,
}

/// Spawn specification passed to [`AgentDriver::connect`].
#[derive(Default)]
pub struct AgentSpawnSpec {
    /// Agent executable command (invoked with `shell: false`).
    pub command: String,
    /// Command arguments.
    pub args: Vec<String>,
    /// Optional child working directory.
    pub cwd: Option<PathBuf>,
    /// Explicit environment overrides applied after host pollution stripping.
    pub env: BTreeMap<String, Option<String>>,
    /// Optional profile environment isolation spec.
    pub profile: Option<ProfileEnvSpec>,
    /// Optional `agy` dialect configuration & validation hooks.
    pub agy_dialect: Option<AgyDialectConfig>,
    /// Explicit home directory used for `~` expansion (never mutates `HOME`).
    pub home_dir: Option<PathBuf>,
    /// Optional client version advertised during handshake.
    pub client_version: Option<String>,
    /// Dynamic secret literals registered into the unified redaction pipeline.
    pub dynamic_secrets: Vec<String>,
    /// Optional interactive permission handler (absent -> fail-closed `Cancelled`).
    pub on_permission_request: Option<PermissionRequestHandler>,
    /// Optional redacted wire trace hook.
    pub on_wire_trace: Option<WireTraceHook>,
    /// Optional redacted stderr diagnostic hook.
    pub on_stderr_line: Option<StderrLineHook>,
}

impl std::fmt::Debug for AgentSpawnSpec {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("AgentSpawnSpec")
            .field("command", &self.command)
            .field("args", &self.args)
            .field("cwd", &self.cwd)
            .field("client_version", &self.client_version)
            .field(
                "has_permission_handler",
                &self.on_permission_request.is_some(),
            )
            .field("has_wire_trace", &self.on_wire_trace.is_some())
            .finish()
    }
}

/// Options passed when opening a new agent session.
#[derive(Debug, Clone, Default)]
pub struct CreateAgentSessionOptions {
    /// Workspace working directory (absolute path).
    pub cwd: PathBuf,
    /// MCP servers attached to this session.
    pub mcp_servers: Vec<AgentMcpServerConfig>,
    /// Optional `_meta.antigravity` dialect extensions for `session/new`.
    pub agy_meta: Option<AgyMetaExtension>,
}

/// Final settled result of a completed agent prompt turn.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TurnResult {
    /// Canonical stop reason string (`end_turn`, `cancelled`, etc.).
    pub stop_reason: String,
    /// Optional per-turn token usage parsed from response `_meta`.
    pub turn_usage: Option<AgyTurnUsage>,
}

/// Handle to an active in-flight turn returned by [`AgentSession::start_turn`].
pub struct AgentTurnHandle {
    /// Opaque run identifier assigned to this turn.
    pub run_id: String,
    /// Future resolving when the turn settles or fails.
    pub done: BoxFuture<'static, Result<TurnResult, AgentError>>,
}

/// Active conversation session bound to a single [`AgentConnection`].
pub trait AgentSession: Send + Sync {
    /// Opaque protocol session identifier.
    fn session_id(&self) -> &str;

    /// Subscribe to canonical events emitted on this session.
    fn on_event(&self, listener: AgentEventListener) -> EventSubscription;

    /// Start a prompt turn; enforces single-flight concurrency (`AgentError::SessionBusy`).
    fn start_turn(
        &self,
        prompt: String,
        explicit_run_id: Option<String>,
    ) -> Result<AgentTurnHandle, AgentError>;

    /// Request cancellation of the active turn (idempotent).
    fn cancel_turn(&self) -> BoxFuture<'_, Result<(), AgentError>>;
}

/// Live connection to a spawned agent subprocess and its normalized capabilities.
pub trait AgentConnection: Send + Sync {
    /// Negotiated protocol version (e.g. `1` for ACP v1).
    fn protocol_version(&self) -> u16;

    /// Subprocess PID, if available.
    fn pid(&self) -> Option<u32>;

    /// Normalized 11-boolean capability set.
    fn capabilities(&self) -> &AgentCapabilities;

    /// Optional self-reported agent info.
    fn agent_info(&self) -> Option<&AgentInfo>;

    /// Snapshot of the bounded 4 KB secret-redacted `stderr` tail.
    fn stderr_tail(&self) -> String;

    /// Create a new conversation session on this connection.
    fn create_session(
        &self,
        options: CreateAgentSessionOptions,
    ) -> BoxFuture<'_, Result<Arc<dyn AgentSession>, AgentError>>;

    /// Tear down the protocol stream and reap the underlying process cleanly (idempotent).
    fn close(&self, grace: Option<Duration>) -> BoxFuture<'_, Result<(), AgentError>>;
}

/// Protocol backend adapter implemented by each agent driver (`acp-v1`, etc.).
pub trait AgentDriver: Send + Sync {
    /// Canonical protocol identifier (e.g. `"acp-v1"`).
    fn protocol_name(&self) -> &'static str;

    /// Spawn, sanitize, and complete the initial protocol handshake.
    fn connect(
        &self,
        spec: AgentSpawnSpec,
    ) -> BoxFuture<'_, Result<Arc<dyn AgentConnection>, AgentError>>;
}
