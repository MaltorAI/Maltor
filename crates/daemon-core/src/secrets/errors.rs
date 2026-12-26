use std::path::PathBuf;

use thiserror::Error;

/// Errors returned by secret storage operations.
/// Secret values are NEVER interpolated into any variant.
#[derive(Debug, Error)]
pub enum SecretError {
    #[error("invalid secret key: {reason}")]
    InvalidKey { reason: String },
    #[error(
        "insecure filesystem permissions on {path}: expected owner-only access (mode {mode:o})"
    )]
    InsecurePermissions { path: PathBuf, mode: u32 },
    #[error("encrypted secret vault is corrupted or tampered: {reason}")]
    CorruptedVault { reason: String },
    #[error("keyring backend unavailable: {reason}")]
    KeyringUnavailable { reason: String },
    #[error("secret storage io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("cryptographic operation failed: {reason}")]
    Crypto { reason: String },
}
