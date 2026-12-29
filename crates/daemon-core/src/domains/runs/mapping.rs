//! Anti-corruption mapping from canonical agent events to SQLite thread events.

use maltor_agents::{CanonicalAgentEvent, CanonicalAgentEventPayload};
use maltor_contract::events::thread::{
    TextDeltaEventPayload, ThinkingDeltaEventPayload, ToolCallEventPayload, ToolResultEventPayload,
};
use maltor_contract::ids::{EventId, RunId, ThreadId, TurnId};
use uuid::Uuid;

use crate::storage::{AppendThreadEventInput, ThreadEventPayload};
use crate::time::now_utc_iso8601;

pub(super) fn clamp_chars(raw: &str, max_chars: usize) -> String {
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
