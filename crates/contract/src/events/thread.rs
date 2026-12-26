use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::ids::{ApprovalId, EventId, RunId, ThreadId, TurnId};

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
}
