use thiserror::Error;

#[derive(Debug, Error)]
pub enum PtyError {
    #[error("maximum concurrent PTY limit ({max_ptys}) reached")]
    CapacityReached { max_ptys: usize },
    #[error("invalid PTY {dimension}: {value} (allowed {min}..={max})")]
    InvalidDimensions {
        dimension: &'static str,
        value: u16,
        min: u16,
        max: u16,
    },
    #[error("PTY session not found: {pty_id}")]
    SessionNotFound { pty_id: String },
    #[error("PTY operation failed: {reason}")]
    OperationFailed { reason: String },
}
