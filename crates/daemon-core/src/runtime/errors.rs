use std::path::PathBuf;

use maltor_contract::errors::{DomainError, DomainErrorEnvelope, ErrorCode};
use maltor_contract::ids::DaemonInstanceId;
use maltor_process::ProcessError;
use thiserror::Error;

use crate::storage::StorageError;

#[derive(Debug, Error)]
pub enum RuntimeError {
    #[error("another maltord instance is already running (pid={pid})")]
    AlreadyRunning {
        pid: u32,
        daemon_instance_id: Option<DaemonInstanceId>,
    },

    #[error("existing lock file at {lock_path} is corrupt within grace window")]
    CorruptLockWithinGrace { lock_path: PathBuf },

    #[error("failed to acquire lock file at {lock_path} after {attempts} attempts")]
    LockContention { lock_path: PathBuf, attempts: usize },

    #[error("invalid runtime configuration: {reason}")]
    InvalidConfig { reason: String },

    #[error("invalid origin/host policy: {reason}")]
    InvalidOriginPolicy { reason: String },

    #[error("CSPRNG failure: {reason}")]
    RandomSource { reason: String },

    #[error("storage error: {0}")]
    Storage(#[from] StorageError),

    #[error("process error: {0}")]
    Process(#[from] ProcessError),

    #[error("blocking task join error: {0}")]
    TaskJoin(String),

    #[error("serialization error: {0}")]
    Serialization(#[from] serde_json::Error),

    #[error("{context}{}: {source}", path.as_ref().map(|p| format!(" ({})", p.display())).unwrap_or_default())]
    Io {
        context: &'static str,
        path: Option<PathBuf>,
        #[source]
        source: std::io::Error,
    },
}

impl RuntimeError {
    #[must_use]
    pub fn io(context: &'static str, path: Option<PathBuf>, source: std::io::Error) -> Self {
        Self::Io {
            context,
            path,
            source,
        }
    }

    #[must_use]
    pub fn error_code(&self) -> ErrorCode {
        match self {
            Self::AlreadyRunning { .. }
            | Self::CorruptLockWithinGrace { .. }
            | Self::LockContention { .. } => ErrorCode::Conflict,
            Self::InvalidConfig { .. } | Self::InvalidOriginPolicy { .. } => {
                ErrorCode::InvalidInput
            }
            Self::Storage(err) => err.error_code(),
            Self::RandomSource { .. }
            | Self::Process(_)
            | Self::TaskJoin(_)
            | Self::Serialization(_)
            | Self::Io { .. } => ErrorCode::InternalError,
        }
    }

    #[must_use]
    pub fn to_domain_error(&self) -> DomainError {
        DomainError::new(DomainErrorEnvelope {
            code: self.error_code(),
            message: self.to_string(),
            retryable: matches!(self, Self::LockContention { .. }),
            details: None,
        })
    }
}
