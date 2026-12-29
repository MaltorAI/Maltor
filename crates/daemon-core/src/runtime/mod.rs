//! Host daemon runtime lifecycle, exclusive lock, auth guards, and warm-process pool policy.

pub mod auth;
pub mod config;
pub mod errors;
pub mod lifecycle;
pub mod lock;
pub mod warm_pool;

pub use auth::{OriginHostPolicy, TokenStore, extract_bearer_header};
pub use config::{
    DEFAULT_DEV_PORT, DEFAULT_HOST, DEFAULT_PROD_PORT, DEFAULT_TEST_PORT, DaemonEnvMode,
    DaemonRuntimeConfig, RuntimeMetadata, normalize_canonical_path,
    remove_runtime_metadata_if_owned, strip_windows_verbatim_prefix, write_runtime_metadata_0600,
};
pub use errors::RuntimeError;
pub use lifecycle::{
    ORPHAN_RECOVERY_DENIAL_REASON, OrphanSweepRecord, ShutdownCoordinator, ShutdownReport,
    ShutdownStepOutcome, StartupRecoveryReport, run_startup_recovery,
};
pub use lock::{
    DEFAULT_CORRUPT_GRACE, DEFAULT_MAX_LOCK_ATTEMPTS, DEFAULT_RECLAIM_LOCK_STALE_AFTER, DaemonLock,
    DaemonLockOptions, DaemonLockPayload,
};
pub use maltor_process::install_parent_death_signal;
pub use warm_pool::{
    CloseBoxFuture, CloseableConnection, DEFAULT_CLOSE_GRACE, DEFAULT_MAX_IDLE_CONNECTIONS,
    DEFAULT_MAX_LIFETIME, DEFAULT_STANDARD_IDLE_TTL, DEFAULT_STICKY_IDLE_TTL, ReleaseOutcome,
    WarmConnectionPool, WarmPoolPolicy, WarmPoolStats, WarmTier,
};
