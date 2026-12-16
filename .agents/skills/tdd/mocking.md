# Maltor Boundary Mocking Guide

## Prefer Real Local Boundaries

Maltor tests run locally against real lightweight boundaries by default:

- **SQLite**: real `node:sqlite` (`DatabaseSync`) in a temporary directory.
- **Filesystem & Git**: real `mkdtemp` directories and local Git repos.
- **HTTP & WebSocket**: real local Hono / oRPC / WS server bound to `127.0.0.1` on ephemeral port `0`.
- **PTY & ACP**: real `node-pty` and the `fake-acp-agent.mjs` fixture.
- **E2E (`e2e/`)**: real daemon + real UI with **zero MSW** (MSW is opt-in `dev:mock` only).

## When to Mock

Mock **only** true external or nondeterministic boundaries:

1. **External network APIs** outside the local Maltor host.
2. **Clocks & timers**: `vi.useFakeTimers()` when testing reconnect backoff, heartbeats, or timeouts.
3. **Randomness / IDs**: deterministic ID/token generators when exact output stability is required.
4. **Forced OS error injection**: e.g., simulating `EROFS` or `EACCES` on `chmodSync` or disk-full errors that are impractical to trigger reliably on a real filesystem.

## Never Mock

- Your own domain modules, state machines, or `@maltor/contract` validators.
- Internal collaborators inside the same feature slice.
- Anything you control and can run fast in-process or in a temp directory.

## Designing Clean Boundary Ports

- Follow Maltor's feature-port convention (e.g., `apps/daemon/src/features/` depending only on port interfaces, wired in composition roots).
- Inject narrow, SDK-style port methods (e.g., `readFile`, `writeFile`, `spawnAgent`) rather than generic stringly-typed dispatchers (`call("fs", ...)`).
- Keep port contracts small enough that a real local implementation and an in-memory test double (when a real boundary is truly unavailable) satisfy the exact same TypeScript interface.
