# `packages/process` (`@maltor/process`)

Zero-dependency Node 24 process-group lifecycle and cross-platform tree-reaping substrate (`ProcessRegistry`, `spawnManagedProcess`, `killProcessTree`, `createProcessSpawner`). Isolates OS subprocess spawning, identity verification, Windows `.cmd` launching, and lock/socket ownership for `apps/daemon`.

## Hard Invariants

1. **Zero runtime dependencies**: `package.json` `dependencies` MUST remain empty (`node:*` built-ins only).
2. **Never enable `shell: true`**: Every spawn MUST use `shell: false`; Windows `.cmd`/`.bat` launches route strictly through an allowlisted `ComSpec /d /s /c` `CommandDescriptor` with explicit escaping.
3. **Strict POSIX liveness (`ESRCH` only)**: Treat ONLY `ESRCH` from `process.kill(-pgid, 0)` as definitively dead; never treat `EPERM` or timeouts as dead.
4. **PID-reuse verification**: Restart-time orphan reaping MUST verify OS process identity (`{ pid, pgid, executable, startedAt, spawnToken }`) before signaling persisted PIDs/PGIDs.
5. **Ownership-verified lock/socket cleanup**: Never unconditionally unlink a shared lock file or Unix socket on exit without verifying current ownership.

## Forbidden Imports

`apps/*`, `@maltor/contract`, `@maltor/agents`, `node-pty`, `electron`, `drizzle-orm*`, or any third-party runtime dependency.

## Test Layout & Doc-Code Sync

- **Tests**: Co-locate pure unit tests in `src/**/*.test.ts`; place multi-process suites under `test/{integration,conformance,chaos}/`.
- **Doc-Code Sync**: Any change to spawn flags, reaping signals/grace periods, PID-reuse checks, `.cmd` launching, or lock ownership MUST update this file and [`packages/agents/docs/runtime-policies.md`](../agents/docs/runtime-policies.md) (plus its `zh/` mirror) in the same PR.

## References

- [ADR 001: Monorepo Package Boundaries](../../docs/adrs/001-monorepo-package-boundaries.md)
- [`@maltor/agents` Documentation Index](../agents/docs/README.md)
