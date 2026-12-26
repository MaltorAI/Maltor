use std::fmt;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicU8, Ordering};

use tokio::sync::Mutex;

use crate::secrets::encrypted_file::EncryptedFileSecretStore;
use crate::secrets::errors::SecretError;

/// Environment flag forcing the encrypted file secret backend on headless or CI hosts.
pub const FORCE_FILE_SECRETS_ENV: &str = "MALTOR_FORCE_FILE_SECRETS";

const MAX_KEY_LEN: usize = 256;
const BACKEND_KEYRING: u8 = 0;
const BACKEND_ENCRYPTED_FILE: u8 = 1;

/// Wrapper for secret material that redacts itself in `Debug` output and intentionally omits `Display`.
#[derive(Clone, PartialEq, Eq)]
pub struct SecretValue(String);

impl SecretValue {
    pub fn new(raw: impl Into<String>) -> Self {
        Self(raw.into())
    }

    pub fn expose_secret(&self) -> &str {
        &self.0
    }
}

impl fmt::Debug for SecretValue {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("SecretValue([REDACTED])")
    }
}

pub(crate) fn validate_secret_key(key: &str) -> Result<(), SecretError> {
    let trimmed = key.trim();
    if trimmed.is_empty() {
        return Err(SecretError::InvalidKey {
            reason: "secret key must not be empty".to_owned(),
        });
    }
    if trimmed.chars().count() > MAX_KEY_LEN {
        return Err(SecretError::InvalidKey {
            reason: format!("secret key must be at most {MAX_KEY_LEN} characters"),
        });
    }
    if key.chars().any(|c| c.is_control() || c == '\0') {
        return Err(SecretError::InvalidKey {
            reason: "secret key must not contain control characters".to_owned(),
        });
    }
    Ok(())
}

pub(crate) fn is_force_file_env_enabled(raw: Option<&str>) -> bool {
    matches!(
        raw.map(str::trim),
        Some(v) if v == "1" || v.eq_ignore_ascii_case("true")
    )
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SecretBackendPolicy {
    Auto,
    ForceFile,
    KeyringOnly,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SecretBackendKind {
    Keyring,
    EncryptedFile,
}

pub trait KeyringBackend: Send + Sync {
    fn get(&self, service: &str, key: &str) -> Result<Option<SecretValue>, SecretError>;
    fn set(&self, service: &str, key: &str, value: &str) -> Result<(), SecretError>;
    fn delete(&self, service: &str, key: &str) -> Result<bool, SecretError>;
}

#[derive(Debug, Default, Clone)]
pub struct OsKeyringBackend;

impl KeyringBackend for OsKeyringBackend {
    fn get(&self, service: &str, key: &str) -> Result<Option<SecretValue>, SecretError> {
        let entry =
            keyring::Entry::new(service, key).map_err(|err| SecretError::KeyringUnavailable {
                reason: err.to_string(),
            })?;
        match entry.get_password() {
            Ok(secret) => Ok(Some(SecretValue::new(secret))),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(err) => Err(SecretError::KeyringUnavailable {
                reason: err.to_string(),
            }),
        }
    }

    fn set(&self, service: &str, key: &str, value: &str) -> Result<(), SecretError> {
        let entry =
            keyring::Entry::new(service, key).map_err(|err| SecretError::KeyringUnavailable {
                reason: err.to_string(),
            })?;
        entry
            .set_password(value)
            .map_err(|err| SecretError::KeyringUnavailable {
                reason: err.to_string(),
            })
    }

    fn delete(&self, service: &str, key: &str) -> Result<bool, SecretError> {
        let entry =
            keyring::Entry::new(service, key).map_err(|err| SecretError::KeyringUnavailable {
                reason: err.to_string(),
            })?;
        match entry.delete_credential() {
            Ok(()) => Ok(true),
            Err(keyring::Error::NoEntry) => Ok(false),
            Err(err) => Err(SecretError::KeyringUnavailable {
                reason: err.to_string(),
            }),
        }
    }
}

#[derive(Clone)]
pub struct SecretStore {
    service: String,
    file_store: EncryptedFileSecretStore,
    policy: SecretBackendPolicy,
    keyring: Arc<dyn KeyringBackend>,
    active_backend: Arc<AtomicU8>,
    file_lock: Arc<Mutex<()>>,
}

impl fmt::Debug for SecretStore {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("SecretStore")
            .field("service", &self.service)
            .field("policy", &self.policy)
            .field("active_backend", &self.active_backend())
            .finish()
    }
}

impl SecretStore {
    pub fn new(
        service: impl Into<String>,
        file_dir: impl Into<PathBuf>,
        policy: SecretBackendPolicy,
    ) -> Self {
        Self::with_keyring_backend(service, file_dir, policy, Arc::new(OsKeyringBackend))
    }

    pub fn with_keyring_backend(
        service: impl Into<String>,
        file_dir: impl Into<PathBuf>,
        policy: SecretBackendPolicy,
        keyring: Arc<dyn KeyringBackend>,
    ) -> Self {
        let force_file = match policy {
            SecretBackendPolicy::ForceFile => true,
            SecretBackendPolicy::KeyringOnly => false,
            SecretBackendPolicy::Auto => {
                let env_val = std::env::var(FORCE_FILE_SECRETS_ENV).ok();
                is_force_file_env_enabled(env_val.as_deref())
            }
        };

        let initial = if force_file {
            BACKEND_ENCRYPTED_FILE
        } else {
            BACKEND_KEYRING
        };

        Self {
            service: service.into(),
            file_store: EncryptedFileSecretStore::new(file_dir),
            policy,
            keyring,
            active_backend: Arc::new(AtomicU8::new(initial)),
            file_lock: Arc::new(Mutex::new(())),
        }
    }

    pub fn active_backend(&self) -> SecretBackendKind {
        match self.active_backend.load(Ordering::Acquire) {
            BACKEND_ENCRYPTED_FILE => SecretBackendKind::EncryptedFile,
            _ => SecretBackendKind::Keyring,
        }
    }

    pub fn file_store(&self) -> &EncryptedFileSecretStore {
        &self.file_store
    }

    pub async fn get(&self, key: &str) -> Result<Option<SecretValue>, SecretError> {
        self.run_backend_op(
            key,
            |keyring, service, key| keyring.get(service, key),
            |file_store, key| file_store.get(key),
        )
        .await
    }

    pub async fn set(&self, key: &str, value: &str) -> Result<(), SecretError> {
        let value_for_keyring = value.to_owned();
        let value_for_file = value.to_owned();
        self.run_backend_op(
            key,
            move |keyring, service, key| keyring.set(service, key, &value_for_keyring),
            move |file_store, key| file_store.set(key, &value_for_file),
        )
        .await
    }

    pub async fn delete(&self, key: &str) -> Result<bool, SecretError> {
        self.run_backend_op(
            key,
            |keyring, service, key| keyring.delete(service, key),
            |file_store, key| file_store.delete(key),
        )
        .await
    }

    async fn run_backend_op<T, K, F>(
        &self,
        key: &str,
        keyring_op: K,
        file_op: F,
    ) -> Result<T, SecretError>
    where
        T: Send + 'static,
        K: FnOnce(&dyn KeyringBackend, &str, &str) -> Result<T, SecretError> + Send + 'static,
        F: FnOnce(&EncryptedFileSecretStore, &str) -> Result<T, SecretError> + Send + 'static,
    {
        validate_secret_key(key)?;
        if self.active_backend() == SecretBackendKind::Keyring {
            let keyring = Arc::clone(&self.keyring);
            let service = self.service.clone();
            let key_owned = key.to_owned();
            let res = tokio::task::spawn_blocking(move || {
                keyring_op(keyring.as_ref(), &service, &key_owned)
            })
            .await
            .map_err(|err| SecretError::Crypto {
                reason: format!("secret worker task failed: {err}"),
            })?;

            match res {
                Ok(val) => return Ok(val),
                Err(SecretError::KeyringUnavailable { .. })
                    if self.policy == SecretBackendPolicy::Auto =>
                {
                    self.active_backend
                        .store(BACKEND_ENCRYPTED_FILE, Ordering::Release);
                }
                Err(err) => return Err(err),
            }
        }

        let _guard = self.file_lock.lock().await;
        let file_store = self.file_store.clone();
        let key_owned = key.to_owned();
        tokio::task::spawn_blocking(move || file_op(&file_store, &key_owned))
            .await
            .map_err(|err| SecretError::Crypto {
                reason: format!("secret file worker task failed: {err}"),
            })?
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    struct FailingKeyring;

    impl KeyringBackend for FailingKeyring {
        fn get(&self, _service: &str, _key: &str) -> Result<Option<SecretValue>, SecretError> {
            Err(SecretError::KeyringUnavailable {
                reason: "headless dbus absent".to_owned(),
            })
        }

        fn set(&self, _service: &str, _key: &str, _value: &str) -> Result<(), SecretError> {
            Err(SecretError::KeyringUnavailable {
                reason: "headless dbus absent".to_owned(),
            })
        }

        fn delete(&self, _service: &str, _key: &str) -> Result<bool, SecretError> {
            Err(SecretError::KeyringUnavailable {
                reason: "headless dbus absent".to_owned(),
            })
        }
    }

    #[test]
    fn secret_value_redacts_debug_and_encrypted_file_persists_with_0600_and_tamper_detection() {
        let secret = SecretValue::new("sk-top-secret-token-999");
        let dbg = format!("{secret:?}");
        assert!(!dbg.contains("sk-top-secret-token-999"));
        assert!(dbg.contains("REDACTED"));

        let temp = tempfile::tempdir().unwrap();
        let store_dir = temp.path().join("secrets");
        let store = EncryptedFileSecretStore::new(&store_dir);

        store.set("openai_api_key", "sk-live-secret-123").unwrap();
        let fetched = store
            .get("openai_api_key")
            .unwrap()
            .expect("secret present");
        assert_eq!(fetched.expose_secret(), "sk-live-secret-123");

        let raw_vault = std::fs::read_to_string(store.vault_path()).unwrap();
        assert!(!raw_vault.contains("sk-live-secret-123"));
        assert!(!raw_vault.contains("openai_api_key"));

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let dir_mode = std::fs::metadata(&store_dir).unwrap().permissions().mode() & 0o777;
            let key_mode = std::fs::metadata(store.key_path())
                .unwrap()
                .permissions()
                .mode()
                & 0o777;
            let vault_mode = std::fs::metadata(store.vault_path())
                .unwrap()
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(dir_mode, 0o700);
            assert_eq!(key_mode, 0o600);
            assert_eq!(vault_mode, 0o600);
        }

        // Reopen across instances
        let reopened = EncryptedFileSecretStore::new(&store_dir);
        assert_eq!(
            reopened
                .get("openai_api_key")
                .unwrap()
                .unwrap()
                .expose_secret(),
            "sk-live-secret-123"
        );

        // Insecure permissions rejected fail-closed on Unix
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(store.vault_path(), std::fs::Permissions::from_mode(0o644))
                .unwrap();
            let perm_err = reopened
                .get("openai_api_key")
                .expect_err("0644 vault must fail closed");
            assert!(matches!(perm_err, SecretError::InsecurePermissions { .. }));
            std::fs::set_permissions(store.vault_path(), std::fs::Permissions::from_mode(0o600))
                .unwrap();
        }

        // Tamper ciphertext -> fail-closed
        let mut tampered = std::fs::read(store.vault_path()).unwrap();
        let last = tampered.len() - 4;
        tampered[last] ^= 0x55;
        std::fs::write(store.vault_path(), tampered).unwrap();
        let err = reopened
            .get("openai_api_key")
            .expect_err("tampered vault must fail closed");
        assert!(matches!(err, SecretError::CorruptedVault { .. }));
    }

    #[test]
    fn force_file_env_flag_parser_accepts_1_and_true_only() {
        assert!(is_force_file_env_enabled(Some("1")));
        assert!(is_force_file_env_enabled(Some("true")));
        assert!(is_force_file_env_enabled(Some("TRUE")));
        assert!(!is_force_file_env_enabled(Some("0")));
        assert!(!is_force_file_env_enabled(Some("")));
        assert!(!is_force_file_env_enabled(None));
    }

    #[tokio::test]
    async fn auto_policy_falls_back_to_encrypted_file_when_keyring_unavailable() {
        let temp = tempfile::tempdir().unwrap();
        let store = SecretStore::with_keyring_backend(
            "maltor-test",
            temp.path().join("secrets"),
            SecretBackendPolicy::Auto,
            Arc::new(FailingKeyring),
        );

        store
            .set("provider_token", "tok-fallback-42")
            .await
            .unwrap();
        assert_eq!(store.active_backend(), SecretBackendKind::EncryptedFile);
        let value = store.get("provider_token").await.unwrap().expect("present");
        assert_eq!(value.expose_secret(), "tok-fallback-42");
        assert!(store.delete("provider_token").await.unwrap());
        assert!(store.get("provider_token").await.unwrap().is_none());
    }
}
