use std::collections::BTreeMap;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as BASE64;
use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{ChaCha20Poly1305, Key, Nonce};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::secrets::errors::SecretError;
use crate::secrets::store::{SecretValue, validate_secret_key};

const VAULT_VERSION: u32 = 1;
const VAULT_ALGORITHM: &str = "chacha20poly1305";
const VAULT_AAD: &[u8] = b"maltor-secret-vault-v1";
const KEY_DERIVATION_DOMAIN: &[u8] = b"maltor-secret-vault-key-v1\0";
const MASTER_KEY_LEN: usize = 32;
const NONCE_LEN: usize = 12;

#[derive(Debug, Serialize, Deserialize)]
struct VaultEnvelope {
    version: u32,
    algorithm: String,
    nonce: String,
    ciphertext: String,
}

#[derive(Debug, Clone)]
pub struct EncryptedFileSecretStore {
    dir: PathBuf,
    key_path: PathBuf,
    vault_path: PathBuf,
}

impl EncryptedFileSecretStore {
    pub fn new(dir: impl Into<PathBuf>) -> Self {
        let dir = dir.into();
        let key_path = dir.join("master.key");
        let vault_path = dir.join("vault.enc.json");
        Self {
            dir,
            key_path,
            vault_path,
        }
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    pub fn key_path(&self) -> &Path {
        &self.key_path
    }

    pub fn vault_path(&self) -> &Path {
        &self.vault_path
    }

    pub fn get(&self, key: &str) -> Result<Option<SecretValue>, SecretError> {
        validate_secret_key(key)?;
        if !self.vault_path.exists() {
            return Ok(None);
        }
        let Some(master_key) = self.load_or_create_key(false)? else {
            return Err(SecretError::CorruptedVault {
                reason: "encrypted vault exists without a master key".to_owned(),
            });
        };
        let map = self.read_decrypted_map(&master_key)?;
        Ok(map.get(key).map(|v| SecretValue::new(v.clone())))
    }

    pub fn set(&self, key: &str, value: &str) -> Result<(), SecretError> {
        validate_secret_key(key)?;
        let master_key = self
            .load_or_create_key(true)?
            .ok_or_else(|| SecretError::Crypto {
                reason: "failed to initialize master key".to_owned(),
            })?;
        let mut map = if self.vault_path.exists() {
            self.read_decrypted_map(&master_key)?
        } else {
            BTreeMap::new()
        };
        map.insert(key.to_owned(), value.to_owned());
        self.write_encrypted_map(&master_key, &map)
    }

    pub fn delete(&self, key: &str) -> Result<bool, SecretError> {
        validate_secret_key(key)?;
        if !self.vault_path.exists() {
            return Ok(false);
        }
        let Some(master_key) = self.load_or_create_key(false)? else {
            return Err(SecretError::CorruptedVault {
                reason: "encrypted vault exists without a master key".to_owned(),
            });
        };
        let mut map = self.read_decrypted_map(&master_key)?;
        let existed = map.remove(key).is_some();
        if existed {
            self.write_encrypted_map(&master_key, &map)?;
        }
        Ok(existed)
    }

    fn ensure_dir_owner_only(&self) -> Result<(), SecretError> {
        if self.dir.exists() {
            verify_owner_only_permissions(&self.dir)?;
            return Ok(());
        }

        #[cfg(unix)]
        {
            use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
            let mut builder = fs::DirBuilder::new();
            builder.recursive(true).mode(0o700);
            builder.create(&self.dir)?;
            fs::set_permissions(&self.dir, fs::Permissions::from_mode(0o700))?;
        }
        #[cfg(not(unix))]
        {
            fs::create_dir_all(&self.dir)?;
        }

        Ok(())
    }

    fn load_or_create_key(&self, create_if_missing: bool) -> Result<Option<[u8; 32]>, SecretError> {
        if self.key_path.exists() {
            verify_owner_only_permissions(&self.dir)?;
            verify_owner_only_permissions(&self.key_path)?;
            let raw = fs::read_to_string(&self.key_path)?;
            let decoded = BASE64
                .decode(raw.trim())
                .map_err(|_| SecretError::CorruptedVault {
                    reason: "master key file is not valid base64".to_owned(),
                })?;
            let key: [u8; MASTER_KEY_LEN] =
                decoded
                    .try_into()
                    .map_err(|_| SecretError::CorruptedVault {
                        reason: "master key has unexpected length".to_owned(),
                    })?;
            return Ok(Some(key));
        }

        if !create_if_missing {
            return Ok(None);
        }

        self.ensure_dir_owner_only()?;
        let mut raw_key = [0u8; MASTER_KEY_LEN];
        getrandom::fill(&mut raw_key).map_err(|err| SecretError::Crypto {
            reason: format!("OS CSPRNG failed while generating master key: {err}"),
        })?;
        let encoded = BASE64.encode(raw_key);
        atomic_write_0600(&self.dir, &self.key_path, encoded.as_bytes())?;
        Ok(Some(raw_key))
    }

    fn derive_aead_key(master_key: &[u8; MASTER_KEY_LEN]) -> [u8; 32] {
        let mut hasher = Sha256::new();
        hasher.update(KEY_DERIVATION_DOMAIN);
        hasher.update(master_key);
        let digest = hasher.finalize();
        let mut out = [0u8; 32];
        out.copy_from_slice(&digest);
        out
    }

    fn read_decrypted_map(
        &self,
        master_key: &[u8; MASTER_KEY_LEN],
    ) -> Result<BTreeMap<String, String>, SecretError> {
        verify_owner_only_permissions(&self.dir)?;
        verify_owner_only_permissions(&self.vault_path)?;

        let raw = fs::read(&self.vault_path)?;
        let envelope: VaultEnvelope =
            serde_json::from_slice(&raw).map_err(|_| SecretError::CorruptedVault {
                reason: "vault envelope is not valid JSON".to_owned(),
            })?;

        if envelope.version != VAULT_VERSION || envelope.algorithm != VAULT_ALGORITHM {
            return Err(SecretError::CorruptedVault {
                reason: "unsupported vault envelope version or algorithm".to_owned(),
            });
        }

        let nonce_bytes =
            BASE64
                .decode(envelope.nonce.trim())
                .map_err(|_| SecretError::CorruptedVault {
                    reason: "vault nonce is not valid base64".to_owned(),
                })?;
        let nonce_arr: [u8; NONCE_LEN] =
            nonce_bytes
                .try_into()
                .map_err(|_| SecretError::CorruptedVault {
                    reason: "vault nonce has invalid length".to_owned(),
                })?;

        let ciphertext =
            BASE64
                .decode(envelope.ciphertext.trim())
                .map_err(|_| SecretError::CorruptedVault {
                    reason: "vault ciphertext is not valid base64".to_owned(),
                })?;

        let derived = Self::derive_aead_key(master_key);
        let cipher = ChaCha20Poly1305::new(&Key::from(derived));
        let nonce = Nonce::from(nonce_arr);
        let plaintext = cipher
            .decrypt(
                &nonce,
                Payload {
                    msg: ciphertext.as_slice(),
                    aad: VAULT_AAD,
                },
            )
            .map_err(|_| SecretError::CorruptedVault {
                reason: "AEAD authentication tag verification failed".to_owned(),
            })?;

        serde_json::from_slice(&plaintext).map_err(|_| SecretError::CorruptedVault {
            reason: "decrypted vault payload is not a valid JSON map".to_owned(),
        })
    }

    fn write_encrypted_map(
        &self,
        master_key: &[u8; MASTER_KEY_LEN],
        map: &BTreeMap<String, String>,
    ) -> Result<(), SecretError> {
        self.ensure_dir_owner_only()?;
        if self.vault_path.exists() {
            verify_owner_only_permissions(&self.vault_path)?;
        }

        let plaintext = serde_json::to_vec(map).map_err(|err| SecretError::Crypto {
            reason: format!("failed to serialize secret vault: {err}"),
        })?;

        let mut nonce_arr = [0u8; NONCE_LEN];
        getrandom::fill(&mut nonce_arr).map_err(|err| SecretError::Crypto {
            reason: format!("OS CSPRNG failed while generating nonce: {err}"),
        })?;

        let derived = Self::derive_aead_key(master_key);
        let cipher = ChaCha20Poly1305::new(&Key::from(derived));
        let nonce = Nonce::from(nonce_arr);
        let ciphertext = cipher
            .encrypt(
                &nonce,
                Payload {
                    msg: plaintext.as_slice(),
                    aad: VAULT_AAD,
                },
            )
            .map_err(|_| SecretError::Crypto {
                reason: "ChaCha20Poly1305 encryption failed".to_owned(),
            })?;

        let envelope = VaultEnvelope {
            version: VAULT_VERSION,
            algorithm: VAULT_ALGORITHM.to_owned(),
            nonce: BASE64.encode(nonce_arr),
            ciphertext: BASE64.encode(ciphertext),
        };
        let encoded = serde_json::to_vec_pretty(&envelope).map_err(|err| SecretError::Crypto {
            reason: format!("failed to serialize encrypted envelope: {err}"),
        })?;

        atomic_write_0600(&self.dir, &self.vault_path, &encoded)
    }
}

fn verify_owner_only_permissions(path: &Path) -> Result<(), SecretError> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = fs::metadata(path)?.permissions().mode() & 0o777;
        // Reject any group or world read/write/exec bits fail-closed.
        if mode & 0o077 != 0 {
            return Err(SecretError::InsecurePermissions {
                path: path.to_path_buf(),
                mode,
            });
        }
    }
    #[cfg(not(unix))]
    {
        let _ = path;
    }
    Ok(())
}

fn atomic_write_0600(dir: &Path, target: &Path, data: &[u8]) -> Result<(), SecretError> {
    let tmp_name = format!(".tmp-{}", Uuid::new_v4().simple());
    let tmp_path = dir.join(tmp_name);

    let write_result = (|| -> Result<(), SecretError> {
        let mut opts = OpenOptions::new();
        opts.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }

        let mut file = opts.open(&tmp_path)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            file.set_permissions(fs::Permissions::from_mode(0o600))?;
        }

        file.write_all(data)?;
        file.sync_all()?;
        drop(file);

        fs::rename(&tmp_path, target)?;
        Ok(())
    })();

    if write_result.is_err() {
        let _ = fs::remove_file(&tmp_path);
    }

    write_result
}
