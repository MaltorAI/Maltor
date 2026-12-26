//! Profile isolation helpers and CLI dialect adapters (`agy`).

pub mod agy;
pub mod isolation;

pub use agy::{
    AGY_CLI_DISABLE_AUTO_UPDATE_ENV, AGY_CLI_FORCE_FILE_TOKEN_STORAGE_ENV, AgyDialectConfig,
    AgyMetaExtension, AgyTurnUsage, apply_agy_dialect, build_agy_meta, parse_agy_turn_usage,
};
pub use isolation::{ProfileEnvSpec, ProfileIsolationTier, apply_profile_env};
