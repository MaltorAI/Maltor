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

impl TransportError {
    #[must_use]
    pub fn from_envelope(envelope: DomainErrorEnvelope) -> Self {
        Self::Domain(DomainError::new(envelope))
    }

    #[must_use]
    pub fn unauthorized(message: impl Into<String>) -> Self {
        Self::from_envelope(DomainErrorEnvelope {
            code: ErrorCode::Unauthorized,
            message: message.into(),
            retryable: false,
            details: None,
        })
    }

    #[must_use]
    pub fn forbidden_origin(message: impl Into<String>) -> Self {
        Self::from_envelope(DomainErrorEnvelope {
            code: ErrorCode::ForbiddenOrigin,
            message: message.into(),
            retryable: false,
            details: None,
        })
    }

    #[must_use]
    pub fn invalid_input(message: impl Into<String>) -> Self {
        Self::from_envelope(DomainErrorEnvelope {
            code: ErrorCode::InvalidInput,
            message: message.into(),
            retryable: false,
            details: None,
        })
    }

    #[must_use]
    pub fn not_found(message: impl Into<String>) -> Self {
        Self::from_envelope(DomainErrorEnvelope {
            code: ErrorCode::NotFound,
            message: message.into(),
            retryable: false,
            details: None,
        })
    }

    #[must_use]
    pub fn daemon_unavailable(message: impl Into<String>) -> Self {
        Self::from_envelope(DomainErrorEnvelope {
            code: ErrorCode::DaemonUnavailable,
            message: message.into(),
            retryable: true,
            details: None,
        })
    }

    #[must_use]
    pub fn internal_error(message: impl Into<String>) -> Self {
        Self::from_envelope(DomainErrorEnvelope {
            code: ErrorCode::InternalError,
            message: message.into(),
            retryable: false,
            details: None,
        })
    }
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

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn error_code_status_maps_every_contract_error_deterministically() {
        let cases = [
            (ErrorCode::Unauthorized, StatusCode::UNAUTHORIZED),
            (ErrorCode::ForbiddenOrigin, StatusCode::FORBIDDEN),
            (ErrorCode::InvalidInput, StatusCode::BAD_REQUEST),
            (ErrorCode::NotFound, StatusCode::NOT_FOUND),
            (ErrorCode::Conflict, StatusCode::CONFLICT),
            (ErrorCode::IdempotencyConflict, StatusCode::CONFLICT),
            (ErrorCode::ReplayTooOld, StatusCode::CONFLICT),
            (ErrorCode::InstanceMismatch, StatusCode::CONFLICT),
            (
                ErrorCode::DaemonUnavailable,
                StatusCode::SERVICE_UNAVAILABLE,
            ),
            (ErrorCode::InternalError, StatusCode::INTERNAL_SERVER_ERROR),
        ];
        for (code, expected) in cases {
            assert_eq!(error_code_status(code), expected);
        }
    }
}
