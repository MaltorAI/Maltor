# `packages/agents` (`@maltor/agents`)

Stateless multi-driver agent compute substrate unifying ACP v1 and native CLI protocol drivers (`native-pi`, `native-claude`, `native-codex`) behind canonical interfaces (`AgentDriver`, `AgentConnection`, `AgentSession`, `CanonicalAgentEvent`).

## Hard Invariants

1. **Parallel decoupling**: Zero imports from `@maltor/contract`, `@maltor/process`, or `apps/*`; `apps/daemon` composes packages and owns `toContractAgentEvent()`.
2. **Mandatory `ProcessSpawner` injection**: Spawn and reap subprocesses solely via the injected `ProcessSpawner` port — never call `node:child_process` runtime functions.
3. **Stateless & host-agnostic**: Zero `node-pty`, zero SQLite/persistence, and zero hardcoded `~/.maltor/` paths; normalize injected paths (`expandHomePath` + `path.resolve`, preserving literal symlink paths where macOS Keychain requires them).
4. **Strict SDK quarantine**: Confine raw `@agentclientprotocol/sdk` imports strictly inside the ACP driver boundary (enforced by `oxlint.config.ts`); never expose SDK types on public exports.
5. **Disabled ACP v1 host callbacks**: `initialize` MUST advertise `clientCapabilities: {}` (zero `fs/*` or `terminal/*` callbacks).
6. **Framing & redaction safety**: Never use Node.js `readline` (`U+2028`/`U+2029` hazard); use byte-level `\n` `JsonLineFramer` with a line cap and unified `redactSecrets()` across wire traces and the 4 KB `stderr` ring buffer.

## Forbidden Imports

`apps/*`, `@maltor/contract`, `@maltor/process`, `node-pty`, `node:sqlite`, `drizzle-orm*`, `electron`, `hono`, `ws`, runtime `node:child_process` (type-only `ChildProcess`/`SpawnOptions` allowed), and `@agentclientprotocol/sdk` outside the ACP driver boundary.

## Test Layout & Doc-Code Sync

- **Tests**: Co-locate pure unit tests in `src/**/*.test.ts`; place protocol, integration, and fault-injection suites under `test/{conformance,integration,chaos}/`.
- **Doc-Code Sync**: Any change to driver contracts, capabilities, protocol mappings, or policy thresholds MUST update [`packages/agents/docs/`](./docs/README.md) AND its 1:1 `zh/` mirror in the same PR.

## References

- [Documentation Index](./docs/README.md)
- [ADR 001: Monorepo Package Boundaries](../../docs/adrs/001-monorepo-package-boundaries.md)
