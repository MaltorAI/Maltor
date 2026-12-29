use std::collections::BTreeMap;

use maltor_contract::errors::{ContractError, DomainError, DomainErrorEnvelope, ErrorCode};
use serde_json::json;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum StorageError {
    #[error("{0}")]
    Domain(#[from] DomainError),
    #[error("contract validation error: {0}")]
    Contract(#[from] ContractError),
    #[error("migration error: {0}")]
    Migration(String),
    #[error("storage io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("storage worker unavailable")]
    WorkerClosed,
}

impl StorageError {
    pub fn error_code(&self) -> ErrorCode {
        match self {
            Self::Domain(err) => err.envelope.code,
            Self::Contract(_) => ErrorCode::InvalidInput,
            Self::Migration(_) | Self::Io(_) => ErrorCode::InternalError,
            Self::WorkerClosed => ErrorCode::DaemonUnavailable,
        }
    }

    pub fn is_retryable(&self) -> bool {
        match self {
            Self::Domain(err) => err.envelope.retryable,
            Self::WorkerClosed => true,
            Self::Contract(_) | Self::Migration(_) | Self::Io(_) => false,
        }
    }

    pub fn to_domain_error(&self) -> DomainError {
        match self {
            Self::Domain(err) => err.clone(),
            Self::Contract(err) => DomainError::new(DomainErrorEnvelope {
                code: ErrorCode::InvalidInput,
                message: err.to_string(),
                retryable: false,
                details: None,
            }),
            Self::WorkerClosed => DomainError::new(DomainErrorEnvelope {
                code: ErrorCode::DaemonUnavailable,
                message: "Storage worker is unavailable".to_owned(),
                retryable: true,
                details: None,
            }),
            Self::Migration(msg) => {
                tracing::error!(error = %msg, "database migration error");
                DomainError::new(DomainErrorEnvelope {
                    code: ErrorCode::InternalError,
                    message: "Database migration error".to_owned(),
                    retryable: false,
                    details: None,
                })
            }
            Self::Io(err) => {
                tracing::error!(error = %err, "database I/O error");
                DomainError::new(DomainErrorEnvelope {
                    code: ErrorCode::InternalError,
                    message: "Database I/O error".to_owned(),
                    retryable: false,
                    details: None,
                })
            }
        }
    }

    pub(crate) fn invalid_input(message: impl Into<String>) -> Self {
        Self::Domain(DomainError::new(DomainErrorEnvelope {
            code: ErrorCode::InvalidInput,
            message: message.into(),
            retryable: false,
            details: None,
        }))
    }

    pub(crate) fn internal(message: impl Into<String>) -> Self {
        Self::Domain(DomainError::new(DomainErrorEnvelope {
            code: ErrorCode::InternalError,
            message: message.into(),
            retryable: false,
            details: None,
        }))
    }
}

impl From<rusqlite::Error> for StorageError {
    fn from(err: rusqlite::Error) -> Self {
        Self::Domain(DomainError::new(map_rusqlite_error(&err)))
    }
}

pub fn map_rusqlite_error(err: &rusqlite::Error) -> DomainErrorEnvelope {
    if let rusqlite::Error::SqliteFailure(ffi_err, _) = err {
        let mut details = BTreeMap::new();
        details.insert(
            "sqliteCode".to_owned(),
            json!(format!("{:?}", ffi_err.code)),
        );
        details.insert("extendedCode".to_owned(), json!(ffi_err.extended_code));

        match ffi_err.code {
            rusqlite::ErrorCode::ConstraintViolation => {
                return DomainErrorEnvelope {
                    code: ErrorCode::Conflict,
                    message: "Database constraint violation".to_owned(),
                    retryable: false,
                    details: Some(details),
                };
            }
            rusqlite::ErrorCode::DatabaseBusy | rusqlite::ErrorCode::DatabaseLocked => {
                return DomainErrorEnvelope {
                    code: ErrorCode::DaemonUnavailable,
                    message: "Database is temporarily busy".to_owned(),
                    retryable: true,
                    details: Some(details),
                };
            }
            _ => {
                return DomainErrorEnvelope {
                    code: ErrorCode::InternalError,
                    message: "Internal database error".to_owned(),
                    retryable: false,
                    details: Some(details),
                };
            }
        }
    }

    let upper = err.to_string().to_ascii_uppercase();
    if upper.contains("SQLITE_CONSTRAINT")
        || upper.contains("UNIQUE CONSTRAINT FAILED")
        || upper.contains("FOREIGN KEY CONSTRAINT FAILED")
    {
        return DomainErrorEnvelope {
            code: ErrorCode::Conflict,
            message: "Database constraint violation".to_owned(),
            retryable: false,
            details: None,
        };
    }

    if upper.contains("SQLITE_BUSY")
        || upper.contains("SQLITE_LOCKED")
        || upper.contains("DATABASE IS LOCKED")
        || upper.contains("DATABASE IS BUSY")
    {
        return DomainErrorEnvelope {
            code: ErrorCode::DaemonUnavailable,
            message: "Database is temporarily busy".to_owned(),
            retryable: true,
            details: None,
        };
    }

    DomainErrorEnvelope {
        code: ErrorCode::InternalError,
        message: "Internal database error".to_owned(),
        retryable: false,
        details: None,
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn maps_sqlite_constraint_and_busy_locked_codes_to_contract_envelopes() {
        let constraint = rusqlite::Error::SqliteFailure(
            rusqlite::ffi::Error {
                code: rusqlite::ErrorCode::ConstraintViolation,
                extended_code: rusqlite::ffi::SQLITE_CONSTRAINT_UNIQUE,
            },
            Some("UNIQUE constraint failed".to_owned()),
        );
        let conflict = map_rusqlite_error(&constraint);
        assert_eq!(conflict.code, ErrorCode::Conflict);
        assert!(!conflict.retryable);

        for code in [
            rusqlite::ErrorCode::DatabaseBusy,
            rusqlite::ErrorCode::DatabaseLocked,
        ] {
            let busy = rusqlite::Error::SqliteFailure(
                rusqlite::ffi::Error {
                    code,
                    extended_code: 5,
                },
                Some("database is locked".to_owned()),
            );
            let env = map_rusqlite_error(&busy);
            assert_eq!(env.code, ErrorCode::DaemonUnavailable);
            assert!(env.retryable);
        }
    }

    #[test]
    fn to_domain_error_sanitizes_internal_io_and_migration_details() {
        let io_err = StorageError::Io(std::io::Error::other("/Users/secret/db.sqlite: EACCES"));
        let io_domain = io_err.to_domain_error();
        assert_eq!(io_domain.envelope.code, ErrorCode::InternalError);
        assert!(!io_domain.envelope.message.contains("/Users/secret"));
        assert!(!io_domain.envelope.message.contains("EACCES"));

        let mig_err = StorageError::Migration("SQL syntax near /secret/table".to_owned());
        let mig_domain = mig_err.to_domain_error();
        assert_eq!(mig_domain.envelope.code, ErrorCode::InternalError);
        assert!(!mig_domain.envelope.message.contains("/secret/table"));
    }
}
