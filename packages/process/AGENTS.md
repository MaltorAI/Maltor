# `packages/process` (Target: `crates/process`)

Zero-dependency process-group spawning and cross-platform process-tree reaping substrate (`ProcessRegistry`, `ProcessSpawner`). _(Legacy TS `@maltor/process` migrates to Rust `crates/process` in Waves 1–4.)_

## Hard Rules

1. **Parallel isolation**: Zero workspace or third-party runtime dependencies (OS/std primitives only).
2. **No shell spawning**: Always spawn with `shell: false` (Windows `.cmd` routes strictly through allowlisted `ComSpec /d /s /c` escaping; Rust Windows uses Job Objects `KILL_ON_JOB_CLOSE`).
3. **Safe liveness & reaping**: On POSIX, treat only `ESRCH` as dead. Verify persisted process identity (`{ pid, pgid, executable, startedAt, spawnToken }`) before orphan sweeps to prevent PID-reuse mis-kills, and verify ownership before unlinking locks/sockets.
4. **Doc-code sync**: Update [`packages/agents/docs/runtime-policies.md`](../agents/docs/runtime-policies.md) when spawn/reap invariants change.
