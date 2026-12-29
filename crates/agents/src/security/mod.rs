//! Security hygiene: secret redaction, bounded stderr ring buffer, output truncation,
//! and child environment sanitization.

pub mod env;
pub mod redaction;
pub mod stderr;

pub use env::{
    LOOPBACK_NO_PROXY_ENTRIES, build_child_env, expand_home_tilde, merge_no_proxy_values,
};
pub use redaction::{REDACTED_PLACEHOLDER, SecretRedactor, redact_secrets};
pub use stderr::{
    MAX_RAW_OUTPUT_BYTES, STDERR_TAIL_MAX_BYTES, SanitizedStderrTail, TruncatedRawOutput,
    truncate_raw_output,
};
