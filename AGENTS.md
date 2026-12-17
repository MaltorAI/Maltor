# Maltor Agent Instructions

Maltor is a local-first multi-agent product/engineering orchestrator (`MaltorAI/Maltor`).

## Workspace Layout (4 Packages)

- `packages/contract` — Zod v4 schemas, `@orpc/contract`, WS envelopes, IDs, errors, desktop bridge types.
- `apps/daemon` — `maltord` Node 24 runtime (Hono/oRPC, WS, `node:sqlite` + Drizzle, ACP, MCP, Git worktrees, `node-pty`).
- `apps/web` — React 19 responsive Web Shell and future PWA (`HostConnectionPool` + `activeHostId`).
- `apps/desktop` — Thin Electron 45 shell bundling `apps/web` and managing local `maltord`.

## Global Invariants

1. **4-package boundary**: `apps/*` may depend only on `packages/contract`. Zero cross-app imports (`daemon <-> web <-> desktop` imports are forbidden).
2. **Single C++ native module**: Only `node-pty@1.1.0` is permitted as a C++ native addon. All other dependencies must be pure JS/TS/WASM or Node 24 built-ins (`node:sqlite`).
3. **ACP boundary**: Never expose raw `@agentclientprotocol/sdk` types outside `apps/daemon/src/infrastructure/acp/**`.
4. **Desktop boundary**: Zero business logic and zero business IPC in `apps/desktop`. `preload.ts` exposes only `window.__MALTOR_DESKTOP__` shell primitives.
5. **Loopback default**: Bind `127.0.0.1` by default (`dev: 14310`, `prod: 4310`, `test: 0`). Validate both `Origin` and `Host` headers on HTTP and WS.
6. **Quality gate**: Run `pnpm check` (`oxfmt` + `oxlint --type-aware --type-check` + tests + build) before finishing code changes. No Makefile, Turborepo, or Nx.
7. **Test-first & anti-bloat discipline**: Use Red-Green-Refactor vertical slices at public seams for core state machines (DAG, approvals, reconnect/resync, worktree orchestration), contract/security/protocol boundaries, and bug/review fixes (reproducing failing test first). Skip rigid test-first for pure UI layout polish, docs, and spikes. Prefer extending/parameterizing existing specs over appending redundant tests; delete or consolidate overlapping tests during refactors. See [.agents/skills/tdd/SKILL.md](./.agents/skills/tdd/SKILL.md).
8. **Feature ledger & spec-locked verification**: Daily product features and complex bugs live in [specs/LEDGER.md](./specs/LEDGER.md) + flat `specs/{FEAT,BUG}-*.md` (paths stay immutable; `T0` changes are exempt). `T2`/`T3` work requires a `Spec Ready` spec before coding, `pnpm check` + `pnpm spec:check` before audit, and an independent read-only `[VERIFIED]` audit + human smoke check before marking `Verified`. See [.agents/skills/feat-ledger/SKILL.md](./.agents/skills/feat-ledger/SKILL.md).

## Before Working on X, Read Y

| Topic | Read First |
| --- | --- |
| Architecture, multi-host connections, security boundaries | [docs/architecture/overview.md](./docs/architecture/overview.md) |
| Tech stack baseline (living reference; update only with user confirmation) | [docs/tech-stack/README.md](./docs/tech-stack/README.md) |
| ACP protocol, v1 -> v2 seam, CLI support matrix | [docs/acp/README.md](./docs/acp/README.md) |
| Platform pitfalls & pending upgrades (`node-pty`, Drizzle RC, Base UI, oRPC) | [docs/notes/README.md](./docs/notes/README.md) |
| Architectural Decision Records (ADRs) | [docs/adrs/README.md](./docs/adrs/README.md) |
| Code patterns & anti-hallucination snippets | [docs/patterns/README.md](./docs/patterns/README.md) |
| Writing or editing documentation | [docs/AGENTS.md](./docs/AGENTS.md) |
| Feature ledger, backlog triage, spec contracts & AC verification | [.agents/skills/feat-ledger/SKILL.md](./.agents/skills/feat-ledger/SKILL.md) and [specs/LEDGER.md](./specs/LEDGER.md) |
| Test-driven development, seam testing, anti-bloat test hygiene | [.agents/skills/tdd/SKILL.md](./.agents/skills/tdd/SKILL.md) |

## Package-Specific Instructions

Always read the nearest `AGENTS.md` inside `packages/contract/`, `apps/daemon/`, `apps/web/`, or `apps/desktop/` before editing files in that package.
