use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use crate::errors::DomainErrorEnvelope;
use crate::events::thread::{ApprovalRequest, ThreadEvent, ThreadStatus, TurnRole, TurnStatus};
use crate::ids::{IdempotencyKey, ProjectId, RunId, ThreadId, TurnId};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct Thread {
    pub id: ThreadId,
    pub project_id: Option<ProjectId>,
    #[serde(deserialize_with = "crate::validation::de_trimmed_string::<_, 1, 200>")]
    #[schema(min_length = 1, max_length = 200, pattern = r"\S")]
    pub title: String,
    #[serde(deserialize_with = "crate::validation::de_trimmed_string::<_, 1, 64>")]
    #[schema(min_length = 1, max_length = 64, pattern = r"\S")]
    pub agent_driver: String,
    #[serde(
        default,
        deserialize_with = "crate::validation::de_opt_trimmed_string::<_, 1, 128>"
    )]
    #[schema(min_length = 1, max_length = 128, pattern = r"\S")]
    pub model: Option<String>,
    pub status: ThreadStatus,
    #[schema(format = "date-time")]
    pub created_at: String,
    #[schema(format = "date-time")]
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct Turn {
    pub id: TurnId,
    pub thread_id: ThreadId,
    pub role: TurnRole,
    pub content: String,
    pub status: TurnStatus,
    #[schema(format = "date-time")]
    pub created_at: String,
    #[schema(format = "date-time")]
    pub completed_at: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, IntoParams, ToSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[into_params(parameter_in = Query)]
pub struct ThreadListQuery {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_id: Option<ProjectId>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ThreadListOutput {
    pub threads: Vec<Thread>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ThreadCreateInput {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_id: Option<ProjectId>,
    #[serde(deserialize_with = "crate::validation::de_trimmed_string::<_, 1, 200>")]
    #[schema(min_length = 1, max_length = 200, pattern = r"\S")]
    pub title: String,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "crate::validation::de_opt_trimmed_string::<_, 1, 64>"
    )]
    #[schema(min_length = 1, max_length = 64, pattern = r"\S")]
    pub agent_driver: Option<String>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "crate::validation::de_opt_trimmed_string::<_, 1, 128>"
    )]
    #[schema(min_length = 1, max_length = 128, pattern = r"\S")]
    pub model: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ThreadGetOutput {
    pub thread: Thread,
    pub turns: Vec<Turn>,
    pub pending_approvals: Vec<ApprovalRequest>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ThreadSendMessageInput {
    pub idempotency_key: IdempotencyKey,
    #[serde(deserialize_with = "crate::validation::de_raw_string::<_, 1, 100_000>")]
    #[schema(min_length = 1, max_length = 100_000)]
    pub content: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ThreadSendMessageOutput {
    pub thread_id: ThreadId,
    pub user_turn: Turn,
    pub assistant_turn: Turn,
    pub run_id: RunId,
    pub idempotency_key: IdempotencyKey,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ThreadInterruptOutput {
    pub thread_id: ThreadId,
    pub interrupted: bool,
    pub status: ThreadStatus,
}

/// Cursor query for listing sequenced thread events using `lastSeq`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, IntoParams, ToSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[into_params(parameter_in = Query)]
pub struct ThreadListEventsQuery {
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "crate::validation::de_opt_safe_u64"
    )]
    #[param(minimum = 0)]
    #[schema(minimum = 0)]
    pub last_seq: Option<u64>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "crate::validation::de_opt_bounded_u32::<_, 1, 1000>"
    )]
    #[param(minimum = 1, maximum = 1000)]
    #[schema(minimum = 1, maximum = 1000)]
    pub limit: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ThreadListEventsOutput {
    pub thread_id: ThreadId,
    pub events: Vec<ThreadEvent>,
    #[serde(deserialize_with = "crate::validation::de_safe_u64")]
    #[schema(minimum = 0)]
    pub latest_seq: u64,
}

#[utoipa::path(
    get,
    path = "/api/v1/threads",
    operation_id = "threads_list",
    tag = "threads",
    params(ThreadListQuery),
    responses(
        (status = 200, description = "List threads", body = ThreadListOutput),
        (status = 401, description = "Unauthorized", body = DomainErrorEnvelope)
    )
)]
#[allow(dead_code)]
pub(crate) fn threads_list_spec() {}

#[utoipa::path(
    post,
    path = "/api/v1/threads",
    operation_id = "threads_create",
    tag = "threads",
    request_body = ThreadCreateInput,
    responses(
        (status = 201, description = "Created thread", body = Thread),
        (status = 400, description = "Invalid input", body = DomainErrorEnvelope),
        (status = 401, description = "Unauthorized", body = DomainErrorEnvelope)
    )
)]
#[allow(dead_code)]
pub(crate) fn threads_create_spec() {}

#[utoipa::path(
    get,
    path = "/api/v1/threads/{thread_id}",
    operation_id = "threads_get",
    tag = "threads",
    params(
        ("thread_id" = ThreadId, Path, description = "Thread identifier")
    ),
    responses(
        (status = 200, description = "Thread detail with turns and pending approvals", body = ThreadGetOutput),
        (status = 401, description = "Unauthorized", body = DomainErrorEnvelope),
        (status = 404, description = "Thread not found", body = DomainErrorEnvelope)
    )
)]
#[allow(dead_code)]
pub(crate) fn threads_get_spec() {}

#[utoipa::path(
    post,
    path = "/api/v1/threads/{thread_id}/messages",
    operation_id = "threads_send_message",
    tag = "threads",
    params(
        ("thread_id" = ThreadId, Path, description = "Thread identifier")
    ),
    request_body = ThreadSendMessageInput,
    responses(
        (status = 200, description = "Accepted user message and spawned run", body = ThreadSendMessageOutput),
        (status = 400, description = "Invalid input", body = DomainErrorEnvelope),
        (status = 401, description = "Unauthorized", body = DomainErrorEnvelope),
        (status = 404, description = "Thread not found", body = DomainErrorEnvelope),
        (status = 409, description = "Idempotency or state conflict", body = DomainErrorEnvelope)
    )
)]
#[allow(dead_code)]
pub(crate) fn threads_send_message_spec() {}

#[utoipa::path(
    post,
    path = "/api/v1/threads/{thread_id}/interrupt",
    operation_id = "threads_interrupt",
    tag = "threads",
    params(
        ("thread_id" = ThreadId, Path, description = "Thread identifier")
    ),
    responses(
        (status = 200, description = "Interrupt outcome", body = ThreadInterruptOutput),
        (status = 401, description = "Unauthorized", body = DomainErrorEnvelope),
        (status = 404, description = "Thread not found", body = DomainErrorEnvelope)
    )
)]
#[allow(dead_code)]
pub(crate) fn threads_interrupt_spec() {}

#[utoipa::path(
    get,
    path = "/api/v1/threads/{thread_id}/events",
    operation_id = "threads_list_events",
    tag = "threads",
    params(
        ("thread_id" = ThreadId, Path, description = "Thread identifier"),
        ThreadListEventsQuery
    ),
    responses(
        (status = 200, description = "Sequenced thread events after cursor", body = ThreadListEventsOutput),
        (status = 400, description = "Invalid query", body = DomainErrorEnvelope),
        (status = 401, description = "Unauthorized", body = DomainErrorEnvelope),
        (status = 404, description = "Thread not found", body = DomainErrorEnvelope)
    )
)]
#[allow(dead_code)]
pub(crate) fn threads_list_events_spec() {}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn thread_rpc_inputs_reject_oversized_content_out_of_range_limit_and_legacy_after_seq() {
        let valid_msg: ThreadSendMessageInput = serde_json::from_str(&format!(
            r#"{{"idempotencyKey":"idem-1","content":"{}"}}"#,
            "x".repeat(100_000)
        ))
        .unwrap();
        assert_eq!(valid_msg.content.len(), 100_000);

        let invalid_msgs = [
            r#"{"idempotencyKey":"idem-1","content":""}"#.to_owned(),
            format!(
                r#"{{"idempotencyKey":"idem-1","content":"{}"}}"#,
                "x".repeat(100_001)
            ),
        ];
        for raw in invalid_msgs {
            assert!(
                serde_json::from_str::<ThreadSendMessageInput>(&raw).is_err(),
                "expected ThreadSendMessageInput rejection"
            );
        }

        let invalid_creates = [
            r#"{"title":""}"#.to_owned(),
            r#"{"title":"   "}"#.to_owned(),
            format!(r#"{{"title":"{}"}}"#, "t".repeat(201)),
        ];
        for raw in invalid_creates {
            assert!(
                serde_json::from_str::<ThreadCreateInput>(&raw).is_err(),
                "expected ThreadCreateInput rejection"
            );
        }

        let valid_query: ThreadListEventsQuery =
            serde_json::from_str(r#"{"lastSeq":10,"limit":1000}"#).unwrap();
        assert_eq!(valid_query.last_seq, Some(10));
        assert_eq!(valid_query.limit, Some(1000));

        let invalid_queries = [
            r#"{"limit":0}"#,
            r#"{"limit":1001}"#,
            r#"{"afterSeq":5}"#,
            r#"{"lastSeq":5,"afterSeq":5}"#,
            r#"{"lastSeq":9007199254740992}"#,
        ];
        for raw in invalid_queries {
            assert!(
                serde_json::from_str::<ThreadListEventsQuery>(raw).is_err(),
                "expected query failure for {raw}"
            );
        }

        let max_safe_query: ThreadListEventsQuery =
            serde_json::from_str(r#"{"lastSeq":9007199254740991}"#).unwrap();
        assert_eq!(max_safe_query.last_seq, Some(9_007_199_254_740_991));
        assert!(
            serde_json::from_str::<ThreadListEventsOutput>(
                r#"{"threadId":"t1","events":[],"latestSeq":9007199254740992}"#
            )
            .is_err()
        );
    }
}
