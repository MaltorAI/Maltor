use std::time::Duration;

use thiserror::Error;

#[derive(Debug, Error)]
pub enum GitError {
    #[error("invalid git ref or branch name '{value}': {reason}")]
    InvalidRef { value: String, reason: String },
    #[error("invalid worktree path: {reason}")]
    InvalidPath { reason: String },
    #[error("git command timed out after {timeout:?}: {command}")]
    Timeout { command: String, timeout: Duration },
    #[error("git command failed (exit {exit_code}): {stderr}")]
    CommandFailed {
        command: String,
        exit_code: i32,
        stderr: String,
    },
    #[error("unexpected git output: {reason}")]
    UnexpectedOutput { reason: String },
    #[error("git io error: {0}")]
    Io(#[from] std::io::Error),
}
