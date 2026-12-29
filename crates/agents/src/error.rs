//! Typed error surface for `maltor-agents`.

use thiserror::Error;

/// Unified error type returned across `maltor-agents` public seams.
#[derive(Debug, Error)]
pub enum AgentError {
    /// A session already has an active in-flight turn (single-flight guard).
    #[error("session `{session_id}` already has an active turn")]
    SessionBusy {
        /// Opaque session identifier.
        session_id: String,
    },

    /// A wire frame exceeded the configured single-line byte cap.
    #[error("JSONL frame exceeded max line length ({observed} > {limit} bytes)")]
    FrameTooLarge {
        /// Configured hard byte cap.
        limit: usize,
        /// Observed byte count at rejection.
        observed: usize,
    },

    /// Incoming wire bytes were not valid UTF-8.
    #[error("invalid UTF-8 sequence in JSONL frame")]
    InvalidUtf8,

    /// Invalid driver, environment, or profile configuration (fail-closed).
    #[error("invalid agent configuration: {0}")]
    InvalidConfig(String),

    /// Spawning the agent subprocess failed.
    #[error("failed to spawn agent process: {0}")]
    ProcessSpawnFailed(String),

    /// The agent subprocess exited unexpectedly while a request or turn was active.
    #[error("agent process exited unexpectedly (code={exit_code:?}): {message}")]
    ProcessExited {
        /// Optional exit status code.
        exit_code: Option<i32>,
        /// Diagnostic summary.
        message: String,
        /// Bounded, secret-redacted stderr tail captured up to process exit.
        stderr_tail: String,
    },

    /// Protocol or JSON-RPC failure.
    #[error("agent protocol error: {message}")]
    Protocol {
        /// Error detail.
        message: String,
        /// Bounded, secret-redacted stderr tail if available.
        stderr_tail: String,
    },

    /// The connection or session is already closed.
    #[error("agent connection is closed")]
    Closed,

    /// Underlying I/O failure.
    #[error("agent I/O error: {0}")]
    Io(#[from] std::io::Error),
}
