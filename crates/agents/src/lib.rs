//! Stateless multi-protocol agent substrate for Maltor.

pub mod driver;
pub mod drivers;
pub mod error;
pub mod framing;
pub mod profiles;
pub mod security;
pub mod spawner;
pub mod time;

pub use driver::{
    AgentCapabilities, AgentConnection, AgentDriver, AgentEventListener, AgentInfo, AgentMcpHeader,
    AgentMcpServerConfig, AgentMcpTransport, AgentPermissionOption, AgentPermissionRequest,
    AgentSession, AgentSpawnSpec, AgentTurnHandle, CanonicalAgentEvent, CanonicalAgentEventPayload,
    CreateAgentSessionOptions, EventSubscription, PermissionDecision, PermissionRequestHandler,
    StderrLineHook, TurnResult, WireDirection, WireTraceHook,
};
pub use drivers::{AcpV1Driver, AcpV1DriverConfig};
pub use error::AgentError;
pub use framing::{DEFAULT_MAX_LINE_BYTES, JsonLineFramer};
pub use profiles::{
    AGY_CLI_DISABLE_AUTO_UPDATE_ENV, AGY_CLI_FORCE_FILE_TOKEN_STORAGE_ENV, AgyDialectConfig,
    AgyMetaExtension, AgyTurnUsage, ProfileEnvSpec, ProfileIsolationTier, apply_agy_dialect,
    apply_profile_env, build_agy_meta, parse_agy_turn_usage,
};
pub use security::{
    LOOPBACK_NO_PROXY_ENTRIES, MAX_RAW_OUTPUT_BYTES, REDACTED_PLACEHOLDER, STDERR_TAIL_MAX_BYTES,
    SanitizedStderrTail, SecretRedactor, TruncatedRawOutput, build_child_env, expand_home_tilde,
    merge_no_proxy_values, redact_secrets, truncate_raw_output,
};
pub use spawner::{
    BoxedAsyncRead, BoxedAsyncWrite, ProcessExitStatus, ProcessSpawner, SpawnRequest, SpawnedChild,
    SpawnedProcess,
};
pub use time::{format_unix_ms_rfc3339, now_rfc3339_utc, now_unix_ms};
