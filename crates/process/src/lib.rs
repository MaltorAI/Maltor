//! Cross-platform process tree lifecycle and PID incarnation guards for Maltor.

pub mod env;
pub mod error;
pub mod incarnation;
pub mod registry;
mod sys;
pub mod windows_cmd;

pub use env::{NON_INTERACTIVE_ENV_OVERRIDES, apply_non_interactive_env, non_interactive_env};
pub use error::ProcessError;
pub use incarnation::{
    OrphanSweepOutcome, ProcessIdentity, ProcessIncarnation, START_TIME_TOLERANCE_MS,
    incarnation_matches, is_process_alive, is_process_group_alive, probe_process_identity,
    sweep_orphan,
};
pub use registry::{
    BoundedOutput, BoxFuture, DEFAULT_KILL_GRACE, DEFAULT_PIPE_DRAIN_TIMEOUT,
    MAX_CAPTURED_STREAM_BYTES, MAX_PIPE_DRAIN_TIMEOUT, MIN_PIPE_DRAIN_TIMEOUT, ManagedChild,
    ManagedSpawnSpec, ProcessRegistry, ProcessSpawner, RegistrySpawner, StdioConfig, StdioStream,
    create_process_spawner,
};
pub use windows_cmd::{
    FORBIDDEN_CMD_METACHARACTERS, WindowsCmdAllowlist, WindowsCmdInvocation,
    build_windows_cmd_invocation, is_windows_batch_script, validate_windows_cmd_token,
};

/// Installs OS-level parent-death signal delivery (`PR_SET_PDEATHSIG(SIGTERM)` on Linux;
/// no-op on macOS/Windows where stdin EOF and Job Objects cover parent termination).
pub fn install_parent_death_signal() -> std::io::Result<()> {
    sys::install_parent_death_signal()
}
