use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use thiserror::Error;
use utoipa::ToSchema;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ErrorCode {
    Unauthorized,
    ForbiddenOrigin,
    InvalidInput,
    NotFound,
    Conflict,
    IdempotencyConflict,
    DaemonUnavailable,
    ReplayTooOld,
    InstanceMismatch,
    InternalError,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DomainErrorEnvelope {
    pub code: ErrorCode,
    #[serde(deserialize_with = "crate::validation::de_raw_string::<_, 1, 4096>")]
    #[schema(min_length = 1, max_length = 4096)]
    pub message: String,
    pub retryable: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub details: Option<BTreeMap<String, serde_json::Value>>,
}

#[derive(Debug, Clone, PartialEq, Error)]
#[error("{0}", envelope.message)]
pub struct DomainError {
    pub envelope: DomainErrorEnvelope,
}

impl DomainError {
    pub fn new(envelope: DomainErrorEnvelope) -> Self {
        Self { envelope }
    }
}

#[derive(Debug, Error)]
pub enum ContractError {
    #[error("validation error for {field}: {reason}")]
    Validation { field: &'static str, reason: String },
    #[error("serialization error: {0}")]
    Serialization(#[from] serde_json::Error),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn error_code_roundtrips_known_variants_and_rejects_unknown_tags() {
        let valid_codes = [
            (ErrorCode::Unauthorized, "\"UNAUTHORIZED\""),
            (ErrorCode::ForbiddenOrigin, "\"FORBIDDEN_ORIGIN\""),
            (ErrorCode::InvalidInput, "\"INVALID_INPUT\""),
            (ErrorCode::NotFound, "\"NOT_FOUND\""),
            (ErrorCode::Conflict, "\"CONFLICT\""),
            (ErrorCode::IdempotencyConflict, "\"IDEMPOTENCY_CONFLICT\""),
            (ErrorCode::DaemonUnavailable, "\"DAEMON_UNAVAILABLE\""),
            (ErrorCode::ReplayTooOld, "\"REPLAY_TOO_OLD\""),
            (ErrorCode::InstanceMismatch, "\"INSTANCE_MISMATCH\""),
            (ErrorCode::InternalError, "\"INTERNAL_ERROR\""),
        ];

        for (variant, expected_json) in valid_codes {
            let encoded = serde_json::to_string(&variant).unwrap();
            assert_eq!(encoded, expected_json);
            let decoded: ErrorCode = serde_json::from_str(&encoded).unwrap();
            assert_eq!(decoded, variant);
        }

        let invalid_codes = ["\"UNKNOWN_CODE\"", "\"unauthorized\"", "\"\""];
        for raw in invalid_codes {
            assert!(
                serde_json::from_str::<ErrorCode>(raw).is_err(),
                "expected ErrorCode rejection for {raw}"
            );
        }

        let empty_msg = r#"{"code":"INVALID_INPUT","message":"","retryable":false}"#;
        assert!(serde_json::from_str::<DomainErrorEnvelope>(empty_msg).is_err());
    }
}
