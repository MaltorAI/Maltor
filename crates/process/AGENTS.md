# `crates/process` (`maltor-process`)

Cross-platform process-tree lifecycle, PID incarnation anti-reuse verification, non-interactive child env defaults, and Windows batch allowlist guards (`AGPL-3.0-only`).

## Module Layout (`semantic-paths`)

- `error.rs`: Typed `ProcessError` (`thiserror`).
- `env.rs`: `non_interactive_env()` and `apply_non_interactive_env()` (`GIT_TERMINAL_PROMPT`, `GIT_ASKPASS`, `SSH_ASKPASS`, `GCM_INTERACTIVE`, `PAGER`, `EDITOR`).
- `windows_cmd.rs`: Cross-platform `.cmd`/`.bat` allowlist and fail-closed `ComSpec /d /s /c` builder rejecting `& | < > ^ % ! \r \n \0 "`.
- `incarnation.rs`: Serializable `ProcessIncarnation`, `probe_process_identity()`, and identity-verified `sweep_orphan()`.
- `registry.rs`: `ProcessRegistry`, `ProcessSpawner`, `ManagedSpawnSpec`, `ManagedChild`, and bounded post-exit pipe drain (`100..=500 ms`).
- `sys/{mod,unix,windows}.rs`: Thin OS boundary for POSIX process groups (`killpg`, `ESRCH`-only liveness, macOS/Linux identity probes) and Win32 Job Objects (`KILL_ON_JOB_CLOSE`).

## Hard Rules

1. **Boundary**: Zero dependency on `maltor-contract`, `maltor-agents`, `rusqlite`, `portable-pty`, or `axum`.
2. **Localized `unsafe`**: Crate keeps `unsafe_code = "deny"`; only `sys/{unix,windows}.rs` may use localized `#[allow(unsafe_code)]` with `// SAFETY:` comments.
3. **Async & safety**: Zero `.unwrap()`/`.expect()` outside `#[cfg(test)]`; never hold sync `MutexGuard` across `.await`; always spawn with `shell: false`.
