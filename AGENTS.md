# Maltor Agent Instructions

Maltor is a local-first multi-agent product/engineering orchestrator (`MaltorAI/Maltor`).

## Workspace Layout

Deployable app shells (`apps/*`) plus bounded stateless capability packages (`packages/*`):

- `packages/contract` (`@maltor/contract`) — Single public contract source of truth: Zod v4 schemas, `@orpc/contract`, WS envelopes, IDs, errors, desktop bridge types.
- `packages/process` (`@maltor/process`) — Pure Node.js built-ins only: detached process-group spawning (`ProcessRegistry`, `ProcessSpawner`) and cross-platform process-tree reaping.
- `packages/agents` (`@maltor/agents`) — Stateless multi-protocol agent compute substrate (ACP and native protocol drivers); zero `node-pty`, zero SQLite, zero hardcoded `~/.maltor/` paths.
- `apps/daemon` (`@maltor/daemon`, `maltord`) — Stateful Node 24 runtime and composition root (Hono/oRPC, WS, `node:sqlite` + Drizzle, MCP, Git worktrees, `node-pty`, wiring `@maltor/process` + `@maltor/agents`).
- `apps/web` (`@maltor/web`) — React 19 responsive Web Shell (`HostConnectionPool` + `activeHostId`).
- `apps/desktop` (`@maltor/desktop`) — Thin Electron 45 shell bundling `apps/web` and managing local `maltord`.

## Global Invariants

1. **Bounded package boundary**: Zero cross-app imports; client shells (`@maltor/web`, `@maltor/desktop`) depend only on `@maltor/contract`; capability packages (`@maltor/contract`, `@maltor/process`, `@maltor/agents`) are parallel-decoupled with zero edges between them, wired only by `@maltor/daemon`; business domains stay as vertical slices, never npm packages. Enforced in `oxlint.config.ts` — see [ADR 001](./docs/adrs/001-monorepo-package-boundaries.md).
2. **Single C++ native module**: Only `node-pty@1.1.0` is permitted as a C++ native addon (restricted to the PTY adapter boundary in `@maltor/daemon`; exact path allowlist enforced in `oxlint.config.ts`). All other dependencies must be pure JS/TS/WASM or Node 24 built-ins (`node:sqlite`).
3. **ACP boundary**: Never expose raw `@agentclientprotocol/sdk` types outside the ACP driver boundary in `@maltor/agents` (exact file allowlist enforced in `oxlint.config.ts`).
4. **Desktop boundary**: Zero business logic and zero business IPC in `apps/desktop`. `preload.ts` exposes only `window.__MALTOR_DESKTOP__` shell primitives.
5. **Loopback default**: Bind `127.0.0.1` by default (`dev: 14310`, `prod: 4310`, `test: 0`). Validate both `Origin` and `Host` headers on HTTP and WS.
6. **Quality gate**: Run `pnpm check` (`oxfmt` + `oxlint --type-aware --type-check` + tests + build) before finishing code changes. No Makefile, Turborepo, or Nx.
7. **Test-first & anti-bloat discipline**: Use Red-Green-Refactor vertical slices at public seams for core state machines (DAG, approvals, reconnect/resync, worktree orchestration), contract/security/protocol boundaries, and bug/review fixes (reproducing failing test first). Skip rigid test-first for pure UI layout polish, docs, and spikes. Prefer extending/parameterizing existing specs over appending redundant tests; delete or consolidate overlapping tests during refactors. See [.agents/skills/tdd/SKILL.md](./.agents/skills/tdd/SKILL.md).
8. **Test layout convention**: Prefer co-located unit and state-machine tests (`src/**/*.test.ts`, excluded from build outputs) for new or growing modules, and categorized `test/{integration,conformance,chaos}/` subdirectories for multi-module, contract, and chaos tests. Avoid dumping new tests into a flat `test/` directory.
9. **Code-Doc Sync & CR verification**: Any code change altering architectural boundaries, runtime policies (`packages/agents/docs/runtime-policies.md`), protocol/driver invariants (`packages/agents/docs/protocol-and-drivers.md`), or ADRs MUST update both canonical English docs and their `zh/` 1:1 mirrors in the same PR. Code Review MUST verify doc-code parity before merge.
10. **Feature ledger & spec-locked verification**: Daily product features and complex bugs live in [specs/LEDGER.md](./specs/LEDGER.md) + flat `specs/{FEAT,BUG}-*.md` (paths stay immutable; `T0` changes are exempt). `T2`/`T3` work requires a `Spec Ready` spec before coding, `pnpm check` + `pnpm spec:check` before audit, and an independent read-only `[VERIFIED]` audit + human smoke check before marking `Verified`. See [.agents/skills/feat-ledger/SKILL.md](./.agents/skills/feat-ledger/SKILL.md).
11. **Code commenting discipline**: Comment **why** and non-obvious invariants/traps in concise English — never narrate **what** the code does. **Must comment**: exported package contracts/APIs (concise TSDoc for public boundaries & side effects), counter-intuitive platform/protocol traps (e.g., POSIX `ESRCH`-only liveness, `U+2028`/`U+2029` framing, `ELECTRON_RUN_AS_NODE` stripping, macOS Keychain literal paths), concurrency/ordering/state-machine constraints, security/redaction boundaries, and tracked `TODO(FEAT-XX)` / `FIXME(BUG-XX)` markers (no orphan `TODO`s). **Never comment**: literal code narration, commented-out dead code, chronological diary notes (e.g., `// Added in yesterday's refactor`), or prose masking poor naming. Code Review enforces both directions (missing invariant explanations and noisy filler comments).
12. **ADR discipline**: Write an ADR only for cross-cutting, hard-to-reverse structural tradeoffs with explicit rejected alternatives; keep each record concise, state durable principles over volatile paths or counts, and supersede published ADRs by appending a new record (`Superseded by ADR NNN`).

## Before Working on X, Read Y

| Topic | Read First |
| --- | --- |
| Architecture, multi-host connections, package DAG, security boundaries | [docs/architecture/overview.md](./docs/architecture/overview.md) |
| Architectural Decision Records (ADRs) | [docs/adrs/README.md](./docs/adrs/README.md) |
| Agent substrate index (architecture, protocol/drivers, boundaries) | [packages/agents/docs/README.md](./packages/agents/docs/README.md) |
| Agent runtime policies (approvals, backpressure, redaction, recovery, isolation) | [packages/agents/docs/runtime-policies.md](./packages/agents/docs/runtime-policies.md) |
| Agent substrate roadmap | [packages/agents/docs/roadmap.md](./packages/agents/docs/roadmap.md) |
| Tech stack baseline (living reference; update only with user confirmation) | [docs/tech-stack/README.md](./docs/tech-stack/README.md) |
| Known maintenance watchlist & upgrade triggers (`node-pty`, Drizzle RC, Base UI, oRPC) | [docs/notes/README.md](./docs/notes/README.md) |
| External empirical research cache (dated first-party CLI probes and protocol/SDK teardowns) | [docs/research/README.md](./docs/research/README.md) |
| Product capability map (non-technical user-facing capabilities) | [specs/CAPABILITIES.md](./specs/CAPABILITIES.md) |
| Feature ledger, backlog triage, spec contracts & AC verification | [.agents/skills/feat-ledger/SKILL.md](./.agents/skills/feat-ledger/SKILL.md) and [specs/LEDGER.md](./specs/LEDGER.md) |
| Writing or editing documentation (SSOT rules, co-located docs & CR sync) | [docs/AGENTS.md](./docs/AGENTS.md) |
| Test-driven development, seam testing, anti-bloat test hygiene | [.agents/skills/tdd/SKILL.md](./.agents/skills/tdd/SKILL.md) |

## Package-Specific Instructions

Always read the nearest `AGENTS.md` inside `packages/contract/`, `packages/process/`, `packages/agents/`, `apps/daemon/`, `apps/web/`, or `apps/desktop/` before editing files in that package.
