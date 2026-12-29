use std::str::FromStr;

use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::errors::ContractError;
use crate::ids::{ApprovalId, EventId, RunId, ThreadId, TurnId};

macro_rules! impl_str_enum {
    ($ty:ident, $field:literal, { $($variant:ident => $str:literal),+ $(,)? }) => {
        impl $ty {
            pub const fn as_str(&self) -> &'static str {
                match self {
                    $(Self::$variant => $str,)+
                }
            }
        }

        impl FromStr for $ty {
            type Err = ContractError;

            fn from_str(raw: &str) -> Result<Self, Self::Err> {
                match raw {
                    $($str => Ok(Self::$variant),)+
                    other => Err(ContractError::Validation {
                        field: $field,
                        reason: format!("unknown value: {other}"),
                    }),
                }
            }
        }
    };
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum ThreadStatus {
    Idle,
    Running,
    WaitingApproval,
    Error,
    Interrupted,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum TurnRole {
    User,
    Assistant,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum TurnStatus {
    Pending,
    Streaming,
    WaitingApproval,
    Completed,
    Interrupted,
    Failed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum ApprovalRisk {
    Low,
    Medium,
    High,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum ApprovalDecision {
    ApprovedOnce,
    ApprovedSession,
    Denied,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum ApprovalStatus {
    Pending,
    ApprovedOnce,
    ApprovedSession,
    Denied,
}

impl_str_enum!(ThreadStatus, "ThreadStatus", {
    Idle => "idle",
    Running => "running",
    WaitingApproval => "waiting_approval",
    Error => "error",
    Interrupted => "interrupted",
});

impl_str_enum!(TurnRole, "TurnRole", {
    User => "user",
    Assistant => "assistant",
});

impl_str_enum!(TurnStatus, "TurnStatus", {
    Pending => "pending",
    Streaming => "streaming",
    WaitingApproval => "waiting_approval",
    Completed => "completed",
    Interrupted => "interrupted",
    Failed => "failed",
});

impl_str_enum!(ApprovalRisk, "ApprovalRisk", {
    Low => "low",
    Medium => "medium",
    High => "high",
});

impl_str_enum!(ApprovalDecision, "ApprovalDecision", {
    ApprovedOnce => "approved_once",
    ApprovedSession => "approved_session",
    Denied => "denied",
});

impl_str_enum!(ApprovalStatus, "ApprovalStatus", {
    Pending => "pending",
    ApprovedOnce => "approved_once",
    ApprovedSession => "approved_session",
    Denied => "denied",
});

/// Persisted permission gate record emitted when an agent requests host approval.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ApprovalRequest {
    pub id: ApprovalId,
    pub thread_id: ThreadId,
    pub turn_id: TurnId,
    #[serde(deserialize_with = "crate::validation::de_raw_string::<_, 1, 256>")]
    #[schema(min_length = 1, max_length = 256)]
    pub tool_name: String,
    #[serde(deserialize_with = "crate::validation::de_raw_string::<_, 1, 2048>")]
    #[schema(min_length = 1, max_length = 2048)]
    pub summary: String,
    pub risk: ApprovalRisk,
    pub payload: serde_json::Value,
    pub status: ApprovalStatus,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "crate::validation::de_opt_raw_string::<_, 0, 1024>"
    )]
    #[schema(max_length = 1024)]
    pub decision_reason: Option<String>,
    #[schema(format = "date-time")]
    pub created_at: String,
    #[schema(format = "date-time")]
    pub resolved_at: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub enum ThreadEventType {
    #[serde(rename = "turn.started")]
    TurnStarted,
    #[serde(rename = "text.delta")]
    TextDelta,
    #[serde(rename = "thinking.delta")]
    ThinkingDelta,
    #[serde(rename = "tool.call")]
    ToolCall,
    #[serde(rename = "tool.result")]
    ToolResult,
    #[serde(rename = "approval.requested")]
    ApprovalRequested,
    #[serde(rename = "approval.resolved")]
    ApprovalResolved,
    #[serde(rename = "turn.completed")]
    TurnCompleted,
    #[serde(rename = "turn.failed")]
    TurnFailed,
}

impl_str_enum!(ThreadEventType, "ThreadEventType", {
    TurnStarted => "turn.started",
    TextDelta => "text.delta",
    ThinkingDelta => "thinking.delta",
    ToolCall => "tool.call",
    ToolResult => "tool.result",
    ApprovalRequested => "approval.requested",
    ApprovalResolved => "approval.resolved",
    TurnCompleted => "turn.completed",
    TurnFailed => "turn.failed",
});

/// Typed payload half of a [`ThreadEvent`], shared by storage persistence and domain emitters
/// so SQLite, WebSocket, and OpenAPI never maintain parallel event variant tables.
#[derive(Debug, Clone, PartialEq)]
pub enum ThreadEventPayload {
    TurnStarted(TurnStartedEventPayload),
    TextDelta(TextDeltaEventPayload),
    ThinkingDelta(ThinkingDeltaEventPayload),
    ToolCall(ToolCallEventPayload),
    ToolResult(ToolResultEventPayload),
    ApprovalRequested(ApprovalRequestedEventPayload),
    ApprovalResolved(ApprovalResolvedEventPayload),
    TurnCompleted(TurnCompletedEventPayload),
    TurnFailed(TurnFailedEventPayload),
}

impl ThreadEventPayload {
    pub const fn event_type(&self) -> ThreadEventType {
        match self {
            Self::TurnStarted(_) => ThreadEventType::TurnStarted,
            Self::TextDelta(_) => ThreadEventType::TextDelta,
            Self::ThinkingDelta(_) => ThreadEventType::ThinkingDelta,
            Self::ToolCall(_) => ThreadEventType::ToolCall,
            Self::ToolResult(_) => ThreadEventType::ToolResult,
            Self::ApprovalRequested(_) => ThreadEventType::ApprovalRequested,
            Self::ApprovalResolved(_) => ThreadEventType::ApprovalResolved,
            Self::TurnCompleted(_) => ThreadEventType::TurnCompleted,
            Self::TurnFailed(_) => ThreadEventType::TurnFailed,
        }
    }

    pub const fn type_name(&self) -> &'static str {
        self.event_type().as_str()
    }

    pub fn to_json_string(&self) -> Result<String, ContractError> {
        let encoded = match self {
            Self::TurnStarted(p) => serde_json::to_string(p),
            Self::TextDelta(p) => serde_json::to_string(p),
            Self::ThinkingDelta(p) => serde_json::to_string(p),
            Self::ToolCall(p) => serde_json::to_string(p),
            Self::ToolResult(p) => serde_json::to_string(p),
            Self::ApprovalRequested(p) => serde_json::to_string(p),
            Self::ApprovalResolved(p) => serde_json::to_string(p),
            Self::TurnCompleted(p) => serde_json::to_string(p),
            Self::TurnFailed(p) => serde_json::to_string(p),
        };
        Ok(encoded?)
    }

    pub fn from_type_and_json(
        kind: ThreadEventType,
        raw_json: &str,
    ) -> Result<Self, ContractError> {
        let payload = match kind {
            ThreadEventType::TurnStarted => Self::TurnStarted(serde_json::from_str(raw_json)?),
            ThreadEventType::TextDelta => Self::TextDelta(serde_json::from_str(raw_json)?),
            ThreadEventType::ThinkingDelta => Self::ThinkingDelta(serde_json::from_str(raw_json)?),
            ThreadEventType::ToolCall => Self::ToolCall(serde_json::from_str(raw_json)?),
            ThreadEventType::ToolResult => Self::ToolResult(serde_json::from_str(raw_json)?),
            ThreadEventType::ApprovalRequested => {
                Self::ApprovalRequested(serde_json::from_str(raw_json)?)
            }
            ThreadEventType::ApprovalResolved => {
                Self::ApprovalResolved(serde_json::from_str(raw_json)?)
            }
            ThreadEventType::TurnCompleted => Self::TurnCompleted(serde_json::from_str(raw_json)?),
            ThreadEventType::TurnFailed => Self::TurnFailed(serde_json::from_str(raw_json)?),
        };
        Ok(payload)
    }

    pub fn into_thread_event(
        self,
        id: EventId,
        seq: u64,
        thread_id: ThreadId,
        turn_id: TurnId,
        run_id: Option<RunId>,
        occurred_at: String,
    ) -> ThreadEvent {
        match self {
            Self::TurnStarted(payload) => ThreadEvent::TurnStarted {
                id,
                seq,
                thread_id,
                turn_id,
                run_id,
                occurred_at,
                payload,
            },
            Self::TextDelta(payload) => ThreadEvent::TextDelta {
                id,
                seq,
                thread_id,
                turn_id,
                run_id,
                occurred_at,
                payload,
            },
            Self::ThinkingDelta(payload) => ThreadEvent::ThinkingDelta {
                id,
                seq,
                thread_id,
                turn_id,
                run_id,
                occurred_at,
                payload,
            },
            Self::ToolCall(payload) => ThreadEvent::ToolCall {
                id,
                seq,
                thread_id,
                turn_id,
                run_id,
                occurred_at,
                payload,
            },
            Self::ToolResult(payload) => ThreadEvent::ToolResult {
                id,
                seq,
                thread_id,
                turn_id,
                run_id,
                occurred_at,
                payload,
            },
            Self::ApprovalRequested(payload) => ThreadEvent::ApprovalRequested {
                id,
                seq,
                thread_id,
                turn_id,
                run_id,
                occurred_at,
                payload,
            },
            Self::ApprovalResolved(payload) => ThreadEvent::ApprovalResolved {
                id,
                seq,
                thread_id,
                turn_id,
                run_id,
                occurred_at,
                payload,
            },
            Self::TurnCompleted(payload) => ThreadEvent::TurnCompleted {
                id,
                seq,
                thread_id,
                turn_id,
                run_id,
                occurred_at,
                payload,
            },
            Self::TurnFailed(payload) => ThreadEvent::TurnFailed {
                id,
                seq,
                thread_id,
                turn_id,
                run_id,
                occurred_at,
                payload,
            },
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct TurnStartedEventPayload {
    pub role: TurnRole,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub content: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct TextDeltaEventPayload {
    pub delta: String,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "crate::validation::de_opt_raw_string::<_, 1, 256>"
    )]
    #[schema(min_length = 1, max_length = 256)]
    pub message_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ThinkingDeltaEventPayload {
    pub delta: String,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "crate::validation::de_opt_raw_string::<_, 1, 256>"
    )]
    #[schema(min_length = 1, max_length = 256)]
    pub message_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ToolCallEventPayload {
    #[serde(deserialize_with = "crate::validation::de_raw_string::<_, 1, 256>")]
    #[schema(min_length = 1, max_length = 256)]
    pub tool_call_id: String,
    #[serde(deserialize_with = "crate::validation::de_raw_string::<_, 1, 256>")]
    #[schema(min_length = 1, max_length = 256)]
    pub tool_name: String,
    #[serde(deserialize_with = "crate::validation::de_raw_string::<_, 1, 128>")]
    #[schema(min_length = 1, max_length = 128)]
    pub status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub input: Option<serde_json::Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ToolResultEventPayload {
    #[serde(deserialize_with = "crate::validation::de_raw_string::<_, 1, 256>")]
    #[schema(min_length = 1, max_length = 256)]
    pub tool_call_id: String,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "crate::validation::de_opt_raw_string::<_, 1, 256>"
    )]
    #[schema(min_length = 1, max_length = 256)]
    pub tool_name: Option<String>,
    #[serde(deserialize_with = "crate::validation::de_raw_string::<_, 1, 128>")]
    #[schema(min_length = 1, max_length = 128)]
    pub status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub output: Option<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_error: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ApprovalRequestedEventPayload {
    pub approval: ApprovalRequest,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ApprovalResolvedEventPayload {
    pub approval: ApprovalRequest,
    pub decision: ApprovalDecision,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "crate::validation::de_opt_raw_string::<_, 0, 1024>"
    )]
    #[schema(max_length = 1024)]
    pub reason: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct TurnCompletedEventPayload {
    #[serde(deserialize_with = "crate::validation::de_raw_string::<_, 1, 128>")]
    #[schema(min_length = 1, max_length = 128)]
    pub stop_reason: String,
    pub content: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct TurnFailedEventPayload {
    #[serde(deserialize_with = "crate::validation::de_raw_string::<_, 1, 4096>")]
    #[schema(min_length = 1, max_length = 4096)]
    pub message: String,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "crate::validation::de_opt_raw_string::<_, 1, 128>"
    )]
    #[schema(min_length = 1, max_length = 128)]
    pub code: Option<String>,
}

/// Monotonically sequenced domain event emitted during a thread's agent turns.
/// Persisted in SQLite and broadcast over the cursor-replayed WebSocket stream.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(tag = "type", deny_unknown_fields)]
pub enum ThreadEvent {
    #[serde(rename = "turn.started")]
    TurnStarted {
        id: EventId,
        #[serde(deserialize_with = "crate::validation::de_positive_u64")]
        #[schema(minimum = 1)]
        seq: u64,
        #[serde(rename = "threadId")]
        thread_id: ThreadId,
        #[serde(rename = "turnId")]
        turn_id: TurnId,
        #[serde(rename = "runId")]
        run_id: Option<RunId>,
        #[serde(rename = "occurredAt")]
        #[schema(format = "date-time")]
        occurred_at: String,
        payload: TurnStartedEventPayload,
    },
    #[serde(rename = "text.delta")]
    TextDelta {
        id: EventId,
        #[serde(deserialize_with = "crate::validation::de_positive_u64")]
        #[schema(minimum = 1)]
        seq: u64,
        #[serde(rename = "threadId")]
        thread_id: ThreadId,
        #[serde(rename = "turnId")]
        turn_id: TurnId,
        #[serde(rename = "runId")]
        run_id: Option<RunId>,
        #[serde(rename = "occurredAt")]
        #[schema(format = "date-time")]
        occurred_at: String,
        payload: TextDeltaEventPayload,
    },
    #[serde(rename = "thinking.delta")]
    ThinkingDelta {
        id: EventId,
        #[serde(deserialize_with = "crate::validation::de_positive_u64")]
        #[schema(minimum = 1)]
        seq: u64,
        #[serde(rename = "threadId")]
        thread_id: ThreadId,
        #[serde(rename = "turnId")]
        turn_id: TurnId,
        #[serde(rename = "runId")]
        run_id: Option<RunId>,
        #[serde(rename = "occurredAt")]
        #[schema(format = "date-time")]
        occurred_at: String,
        payload: ThinkingDeltaEventPayload,
    },
    #[serde(rename = "tool.call")]
    ToolCall {
        id: EventId,
        #[serde(deserialize_with = "crate::validation::de_positive_u64")]
        #[schema(minimum = 1)]
        seq: u64,
        #[serde(rename = "threadId")]
        thread_id: ThreadId,
        #[serde(rename = "turnId")]
        turn_id: TurnId,
        #[serde(rename = "runId")]
        run_id: Option<RunId>,
        #[serde(rename = "occurredAt")]
        #[schema(format = "date-time")]
        occurred_at: String,
        payload: ToolCallEventPayload,
    },
    #[serde(rename = "tool.result")]
    ToolResult {
        id: EventId,
        #[serde(deserialize_with = "crate::validation::de_positive_u64")]
        #[schema(minimum = 1)]
        seq: u64,
        #[serde(rename = "threadId")]
        thread_id: ThreadId,
        #[serde(rename = "turnId")]
        turn_id: TurnId,
        #[serde(rename = "runId")]
        run_id: Option<RunId>,
        #[serde(rename = "occurredAt")]
        #[schema(format = "date-time")]
        occurred_at: String,
        payload: ToolResultEventPayload,
    },
    #[serde(rename = "approval.requested")]
    ApprovalRequested {
        id: EventId,
        #[serde(deserialize_with = "crate::validation::de_positive_u64")]
        #[schema(minimum = 1)]
        seq: u64,
        #[serde(rename = "threadId")]
        thread_id: ThreadId,
        #[serde(rename = "turnId")]
        turn_id: TurnId,
        #[serde(rename = "runId")]
        run_id: Option<RunId>,
        #[serde(rename = "occurredAt")]
        #[schema(format = "date-time")]
        occurred_at: String,
        payload: ApprovalRequestedEventPayload,
    },
    #[serde(rename = "approval.resolved")]
    ApprovalResolved {
        id: EventId,
        #[serde(deserialize_with = "crate::validation::de_positive_u64")]
        #[schema(minimum = 1)]
        seq: u64,
        #[serde(rename = "threadId")]
        thread_id: ThreadId,
        #[serde(rename = "turnId")]
        turn_id: TurnId,
        #[serde(rename = "runId")]
        run_id: Option<RunId>,
        #[serde(rename = "occurredAt")]
        #[schema(format = "date-time")]
        occurred_at: String,
        payload: ApprovalResolvedEventPayload,
    },
    #[serde(rename = "turn.completed")]
    TurnCompleted {
        id: EventId,
        #[serde(deserialize_with = "crate::validation::de_positive_u64")]
        #[schema(minimum = 1)]
        seq: u64,
        #[serde(rename = "threadId")]
        thread_id: ThreadId,
        #[serde(rename = "turnId")]
        turn_id: TurnId,
        #[serde(rename = "runId")]
        run_id: Option<RunId>,
        #[serde(rename = "occurredAt")]
        #[schema(format = "date-time")]
        occurred_at: String,
        payload: TurnCompletedEventPayload,
    },
    #[serde(rename = "turn.failed")]
    TurnFailed {
        id: EventId,
        #[serde(deserialize_with = "crate::validation::de_positive_u64")]
        #[schema(minimum = 1)]
        seq: u64,
        #[serde(rename = "threadId")]
        thread_id: ThreadId,
        #[serde(rename = "turnId")]
        turn_id: TurnId,
        #[serde(rename = "runId")]
        run_id: Option<RunId>,
        #[serde(rename = "occurredAt")]
        #[schema(format = "date-time")]
        occurred_at: String,
        payload: TurnFailedEventPayload,
    },
}

impl ThreadEvent {
    pub fn id(&self) -> &EventId {
        match self {
            Self::TurnStarted { id, .. }
            | Self::TextDelta { id, .. }
            | Self::ThinkingDelta { id, .. }
            | Self::ToolCall { id, .. }
            | Self::ToolResult { id, .. }
            | Self::ApprovalRequested { id, .. }
            | Self::ApprovalResolved { id, .. }
            | Self::TurnCompleted { id, .. }
            | Self::TurnFailed { id, .. } => id,
        }
    }

    pub fn seq(&self) -> u64 {
        match self {
            Self::TurnStarted { seq, .. }
            | Self::TextDelta { seq, .. }
            | Self::ThinkingDelta { seq, .. }
            | Self::ToolCall { seq, .. }
            | Self::ToolResult { seq, .. }
            | Self::ApprovalRequested { seq, .. }
            | Self::ApprovalResolved { seq, .. }
            | Self::TurnCompleted { seq, .. }
            | Self::TurnFailed { seq, .. } => *seq,
        }
    }

    pub fn thread_id(&self) -> &ThreadId {
        match self {
            Self::TurnStarted { thread_id, .. }
            | Self::TextDelta { thread_id, .. }
            | Self::ThinkingDelta { thread_id, .. }
            | Self::ToolCall { thread_id, .. }
            | Self::ToolResult { thread_id, .. }
            | Self::ApprovalRequested { thread_id, .. }
            | Self::ApprovalResolved { thread_id, .. }
            | Self::TurnCompleted { thread_id, .. }
            | Self::TurnFailed { thread_id, .. } => thread_id,
        }
    }

    pub fn turn_id(&self) -> &TurnId {
        match self {
            Self::TurnStarted { turn_id, .. }
            | Self::TextDelta { turn_id, .. }
            | Self::ThinkingDelta { turn_id, .. }
            | Self::ToolCall { turn_id, .. }
            | Self::ToolResult { turn_id, .. }
            | Self::ApprovalRequested { turn_id, .. }
            | Self::ApprovalResolved { turn_id, .. }
            | Self::TurnCompleted { turn_id, .. }
            | Self::TurnFailed { turn_id, .. } => turn_id,
        }
    }

    pub fn run_id(&self) -> Option<&RunId> {
        match self {
            Self::TurnStarted { run_id, .. }
            | Self::TextDelta { run_id, .. }
            | Self::ThinkingDelta { run_id, .. }
            | Self::ToolCall { run_id, .. }
            | Self::ToolResult { run_id, .. }
            | Self::ApprovalRequested { run_id, .. }
            | Self::ApprovalResolved { run_id, .. }
            | Self::TurnCompleted { run_id, .. }
            | Self::TurnFailed { run_id, .. } => run_id.as_ref(),
        }
    }

    pub fn occurred_at(&self) -> &str {
        match self {
            Self::TurnStarted { occurred_at, .. }
            | Self::TextDelta { occurred_at, .. }
            | Self::ThinkingDelta { occurred_at, .. }
            | Self::ToolCall { occurred_at, .. }
            | Self::ToolResult { occurred_at, .. }
            | Self::ApprovalRequested { occurred_at, .. }
            | Self::ApprovalResolved { occurred_at, .. }
            | Self::TurnCompleted { occurred_at, .. }
            | Self::TurnFailed { occurred_at, .. } => occurred_at,
        }
    }

    pub fn event_type(&self) -> ThreadEventType {
        match self {
            Self::TurnStarted { .. } => ThreadEventType::TurnStarted,
            Self::TextDelta { .. } => ThreadEventType::TextDelta,
            Self::ThinkingDelta { .. } => ThreadEventType::ThinkingDelta,
            Self::ToolCall { .. } => ThreadEventType::ToolCall,
            Self::ToolResult { .. } => ThreadEventType::ToolResult,
            Self::ApprovalRequested { .. } => ThreadEventType::ApprovalRequested,
            Self::ApprovalResolved { .. } => ThreadEventType::ApprovalResolved,
            Self::TurnCompleted { .. } => ThreadEventType::TurnCompleted,
            Self::TurnFailed { .. } => ThreadEventType::TurnFailed,
        }
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use serde_json::json;

    use super::*;

    fn sample_approval() -> ApprovalRequest {
        ApprovalRequest {
            id: ApprovalId::new("apr-1").unwrap(),
            thread_id: ThreadId::new("thr-1").unwrap(),
            turn_id: TurnId::new("turn-1").unwrap(),
            tool_name: "shell.exec".to_owned(),
            summary: "Run cargo test".to_owned(),
            risk: ApprovalRisk::Medium,
            payload: json!({"cmd": "cargo test"}),
            status: ApprovalStatus::Pending,
            decision_reason: None,
            created_at: "2026-12-26T00:00:00Z".to_owned(),
            resolved_at: None,
        }
    }

    #[test]
    fn all_nine_thread_event_variants_roundtrip_losslessly() {
        let id = EventId::new("evt-1").unwrap();
        let thread_id = ThreadId::new("thr-1").unwrap();
        let turn_id = TurnId::new("turn-1").unwrap();
        let run_id = Some(RunId::new("run-1").unwrap());
        let occurred_at = "2026-12-26T00:00:00Z".to_owned();
        let approval = sample_approval();

        let events = [
            ThreadEvent::TurnStarted {
                id: id.clone(),
                seq: 1,
                thread_id: thread_id.clone(),
                turn_id: turn_id.clone(),
                run_id: run_id.clone(),
                occurred_at: occurred_at.clone(),
                payload: TurnStartedEventPayload {
                    role: TurnRole::Assistant,
                    content: Some("Working".to_owned()),
                },
            },
            ThreadEvent::TextDelta {
                id: id.clone(),
                seq: 2,
                thread_id: thread_id.clone(),
                turn_id: turn_id.clone(),
                run_id: run_id.clone(),
                occurred_at: occurred_at.clone(),
                payload: TextDeltaEventPayload {
                    delta: "Hello".to_owned(),
                    message_id: Some("msg-1".to_owned()),
                },
            },
            ThreadEvent::ThinkingDelta {
                id: id.clone(),
                seq: 3,
                thread_id: thread_id.clone(),
                turn_id: turn_id.clone(),
                run_id: run_id.clone(),
                occurred_at: occurred_at.clone(),
                payload: ThinkingDeltaEventPayload {
                    delta: "Checking".to_owned(),
                    message_id: None,
                },
            },
            ThreadEvent::ToolCall {
                id: id.clone(),
                seq: 4,
                thread_id: thread_id.clone(),
                turn_id: turn_id.clone(),
                run_id: run_id.clone(),
                occurred_at: occurred_at.clone(),
                payload: ToolCallEventPayload {
                    tool_call_id: "tc-1".to_owned(),
                    tool_name: "read_file".to_owned(),
                    status: "started".to_owned(),
                    input: Some(json!({"path": "Cargo.toml"})),
                },
            },
            ThreadEvent::ToolResult {
                id: id.clone(),
                seq: 5,
                thread_id: thread_id.clone(),
                turn_id: turn_id.clone(),
                run_id: run_id.clone(),
                occurred_at: occurred_at.clone(),
                payload: ToolResultEventPayload {
                    tool_call_id: "tc-1".to_owned(),
                    tool_name: Some("read_file".to_owned()),
                    status: "ok".to_owned(),
                    output: Some(json!({"ok": true})),
                    is_error: Some(false),
                },
            },
            ThreadEvent::ApprovalRequested {
                id: id.clone(),
                seq: 6,
                thread_id: thread_id.clone(),
                turn_id: turn_id.clone(),
                run_id: run_id.clone(),
                occurred_at: occurred_at.clone(),
                payload: ApprovalRequestedEventPayload {
                    approval: approval.clone(),
                },
            },
            ThreadEvent::ApprovalResolved {
                id: id.clone(),
                seq: 7,
                thread_id: thread_id.clone(),
                turn_id: turn_id.clone(),
                run_id: run_id.clone(),
                occurred_at: occurred_at.clone(),
                payload: ApprovalResolvedEventPayload {
                    approval,
                    decision: ApprovalDecision::ApprovedOnce,
                    reason: Some("Looks safe".to_owned()),
                },
            },
            ThreadEvent::TurnCompleted {
                id: id.clone(),
                seq: 8,
                thread_id: thread_id.clone(),
                turn_id: turn_id.clone(),
                run_id: run_id.clone(),
                occurred_at: occurred_at.clone(),
                payload: TurnCompletedEventPayload {
                    stop_reason: "end_turn".to_owned(),
                    content: "All done".to_owned(),
                },
            },
            ThreadEvent::TurnFailed {
                id,
                seq: 9,
                thread_id,
                turn_id,
                run_id: None,
                occurred_at,
                payload: TurnFailedEventPayload {
                    message: "Timed out".to_owned(),
                    code: Some("INTERNAL_ERROR".to_owned()),
                },
            },
        ];

        assert_eq!(events.len(), 9);
        for (idx, event) in events.into_iter().enumerate() {
            let encoded = serde_json::to_string(&event).unwrap();
            let decoded: ThreadEvent = serde_json::from_str(&encoded).unwrap();
            assert_eq!(decoded, event, "roundtrip mismatch for variant #{idx}");
            assert_eq!(decoded.seq(), (idx + 1) as u64);
        }
    }

    #[test]
    fn thread_event_rejects_unknown_tag_zero_seq_and_unknown_fields() {
        let invalid_cases = [
            r#"{"type":"unknown.event","id":"e1","seq":1,"threadId":"t1","turnId":"u1","runId":null,"occurredAt":"2026-12-26T00:00:00Z","payload":{}}"#,
            r#"{"type":"text.delta","id":"e1","seq":0,"threadId":"t1","turnId":"u1","runId":null,"occurredAt":"2026-12-26T00:00:00Z","payload":{"delta":"hi"}}"#,
            r#"{"type":"text.delta","id":"e1","seq":9007199254740992,"threadId":"t1","turnId":"u1","runId":null,"occurredAt":"2026-12-26T00:00:00Z","payload":{"delta":"hi"}}"#,
            r#"{"type":"text.delta","id":"e1","seq":1,"threadId":"t1","turnId":"u1","runId":null,"occurredAt":"2026-12-26T00:00:00Z","payload":{"delta":"hi"},"extra":true}"#,
        ];
        for raw in invalid_cases {
            assert!(
                serde_json::from_str::<ThreadEvent>(raw).is_err(),
                "expected ThreadEvent rejection for {raw}"
            );
        }
    }

    #[test]
    fn enum_as_str_and_from_str_match_serde_and_reject_unknown() {
        fn assert_enum_str<T>(variants: &[T])
        where
            T: Copy + Eq + std::fmt::Debug + Serialize + FromStr,
            T::Err: std::fmt::Debug,
        {
            for &v in variants {
                let serde_str = serde_json::to_string(&v).unwrap();
                let bare = serde_str.trim_matches('"');
                assert_eq!(T::from_str(bare).unwrap(), v);
            }
            assert!(T::from_str("__unknown__").is_err());
        }

        assert_enum_str(&[
            ThreadStatus::Idle,
            ThreadStatus::Running,
            ThreadStatus::WaitingApproval,
            ThreadStatus::Error,
            ThreadStatus::Interrupted,
        ]);
        assert_enum_str(&[TurnRole::User, TurnRole::Assistant]);
        assert_enum_str(&[
            TurnStatus::Pending,
            TurnStatus::Streaming,
            TurnStatus::WaitingApproval,
            TurnStatus::Completed,
            TurnStatus::Interrupted,
            TurnStatus::Failed,
        ]);
        assert_enum_str(&[ApprovalRisk::Low, ApprovalRisk::Medium, ApprovalRisk::High]);
        assert_enum_str(&[
            ApprovalDecision::ApprovedOnce,
            ApprovalDecision::ApprovedSession,
            ApprovalDecision::Denied,
        ]);
        assert_enum_str(&[
            ApprovalStatus::Pending,
            ApprovalStatus::ApprovedOnce,
            ApprovalStatus::ApprovedSession,
            ApprovalStatus::Denied,
        ]);
        for variant in [
            ThreadEventType::TurnStarted,
            ThreadEventType::TextDelta,
            ThreadEventType::ThinkingDelta,
            ThreadEventType::ToolCall,
            ThreadEventType::ToolResult,
            ThreadEventType::ApprovalRequested,
            ThreadEventType::ApprovalResolved,
            ThreadEventType::TurnCompleted,
            ThreadEventType::TurnFailed,
        ] {
            let expected = serde_json::to_string(&variant).unwrap();
            assert_eq!(format!("\"{}\"", variant.as_str()), expected);
            assert_eq!(
                ThreadEventType::from_str(variant.as_str()).unwrap(),
                variant
            );
        }
        assert!(ThreadEventType::from_str("legacy.event").is_err());

        let payload = ThreadEventPayload::TextDelta(TextDeltaEventPayload {
            delta: "hi".to_owned(),
            message_id: None,
        });
        let raw = payload.to_json_string().unwrap();
        let decoded = ThreadEventPayload::from_type_and_json(payload.event_type(), &raw).unwrap();
        assert_eq!(decoded, payload);
    }
}
