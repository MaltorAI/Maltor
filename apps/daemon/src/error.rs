use axum::Json;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use maltor_contract::errors::{DomainError, DomainErrorEnvelope, ErrorCode};

#[derive(Debug, thiserror::Error)]
pub enum TransportError {
    #[error("{0}")]
    Domain(#[from] DomainError),
    #[error("invalid daemon transport configuration: {0}")]
    InvalidConfig(String),
    #[error("transport I/O error: {0}")]
    Io(#[from] std::io::Error),
}

#[must_use]
pub const fn error_code_status(code: ErrorCode) -> StatusCode {
    match code {
        ErrorCode::Unauthorized => StatusCode::UNAUTHORIZED,
        ErrorCode::ForbiddenOrigin => StatusCode::FORBIDDEN,
        ErrorCode::InvalidInput => StatusCode::BAD_REQUEST,
        ErrorCode::NotFound => StatusCode::NOT_FOUND,
        ErrorCode::Conflict
        | ErrorCode::IdempotencyConflict
        | ErrorCode::ReplayTooOld
        | ErrorCode::InstanceMismatch => StatusCode::CONFLICT,
        ErrorCode::DaemonUnavailable => StatusCode::SERVICE_UNAVAILABLE,
        ErrorCode::InternalError => StatusCode::INTERNAL_SERVER_ERROR,
    }
}

impl IntoResponse for TransportError {
    fn into_response(self) -> Response {
        let envelope = match self {
            Self::Domain(err) => err.envelope,
            Self::InvalidConfig(message) => DomainErrorEnvelope {
                code: ErrorCode::InvalidInput,
                message,
                retryable: false,
                details: None,
            },
            Self::Io(err) => DomainErrorEnvelope {
                code: ErrorCode::InternalError,
                message: err.to_string(),
                retryable: false,
                details: None,
            },
        };
        let status = error_code_status(envelope.code);
        (status, Json(envelope)).into_response()
    }
}
