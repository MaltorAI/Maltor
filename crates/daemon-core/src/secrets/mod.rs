//! Secret storage with OS keyring primary backend and `0600` AEAD encrypted-file fallback.

mod encrypted_file;
mod errors;
mod store;

pub use encrypted_file::EncryptedFileSecretStore;
pub use errors::SecretError;
pub use store::{
    FORCE_FILE_SECRETS_ENV, KeyringBackend, OsKeyringBackend, SecretBackendKind,
    SecretBackendPolicy, SecretStore, SecretValue,
};
