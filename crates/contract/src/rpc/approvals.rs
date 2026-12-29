use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use crate::errors::DomainErrorEnvelope;
use crate::events::thread::{ApprovalDecision, ApprovalRequest};
use crate::ids::{ApprovalId, ThreadId};

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, IntoParams, ToSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[into_params(parameter_in = Query)]
pub struct ApprovalListPendingQuery {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thread_id: Option<ThreadId>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ApprovalListPendingOutput {
    pub approvals: Vec<ApprovalRequest>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ApprovalResolveInput {
    pub decision: ApprovalDecision,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "crate::validation::de_opt_trimmed_string::<_, 1, 1024>"
    )]
    #[schema(min_length = 1, max_length = 1024, pattern = r"\S")]
    pub reason: Option<String>,
}

#[utoipa::path(
    get,
    path = "/api/v1/approvals/pending",
    operation_id = "approvals_list_pending",
    tag = "approvals",
    params(ApprovalListPendingQuery),
    responses(
        (status = 200, description = "List pending approvals", body = ApprovalListPendingOutput),
        (status = 401, description = "Unauthorized", body = DomainErrorEnvelope)
    )
)]
#[allow(dead_code)]
pub(crate) fn approvals_list_pending_spec() {}

#[utoipa::path(
    post,
    path = "/api/v1/approvals/{approval_id}/resolve",
    operation_id = "approvals_resolve",
    tag = "approvals",
    params(
        ("approval_id" = ApprovalId, Path, description = "Approval identifier")
    ),
    request_body = ApprovalResolveInput,
    responses(
        (status = 200, description = "Resolved approval record", body = ApprovalRequest),
        (status = 400, description = "Invalid input", body = DomainErrorEnvelope),
        (status = 401, description = "Unauthorized", body = DomainErrorEnvelope),
        (status = 404, description = "Approval not found", body = DomainErrorEnvelope),
        (status = 409, description = "Approval already resolved", body = DomainErrorEnvelope)
    )
)]
#[allow(dead_code)]
pub(crate) fn approvals_resolve_spec() {}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn approval_resolve_input_validates_decision_and_reason_bounds() {
        let valid: ApprovalResolveInput =
            serde_json::from_str(r#"{"decision":"approved_once","reason":"  Safe command  "}"#)
                .unwrap();
        assert_eq!(valid.decision, ApprovalDecision::ApprovedOnce);
        assert_eq!(valid.reason.as_deref(), Some("Safe command"));

        let invalid_cases = [
            r#"{"decision":"auto_allow"}"#.to_owned(),
            r#"{"decision":"denied","reason":"   "}"#.to_owned(),
            format!(r#"{{"decision":"denied","reason":"{}"}}"#, "r".repeat(1025)),
        ];
        for raw in invalid_cases {
            assert!(serde_json::from_str::<ApprovalResolveInput>(&raw).is_err());
        }
    }
}
