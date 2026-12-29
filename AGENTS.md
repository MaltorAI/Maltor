# Maltor Agent Instructions

Local-first multi-agent product/engineering orchestrator (`MaltorAI/Maltor`). Read the nearest package/crate `AGENTS.md` before editing inside `crates/*`, `packages/*`, or `apps/*`.

## Workspace Map

- **Rust (`Cargo.toml`, `AGPL-3.0`)**: parallel `crates/{contract,process,agents}` → `crates/daemon-core` → `apps/daemon` (`maltord` single binary, optional `embed-web`).
- **Clients (`pnpm-workspace.yaml`)**: `packages/contract` (`Apache-2.0`, generated SDK + Zod v4 + `HostConnectionPool`); `packages/ui` (`Apache-2.0`, zero-workspace-dep UI); `apps/web` (`AGPL-3.0`, React 19 workbench `>= 768px`); `apps/desktop` (`AGPL-3.0`, Electron shell + `maltord` sidecar over `127.0.0.1`); `apps/design-system` (`Apache-2.0`, UI workbench); `apps/mobile` (`Apache-2.0`, planned, not yet in tree).

## Global Invariants

> **Escape Hatch**: Architectural/security redlines below are non-negotiable. Local conventions are defaults: if one forces an ugly hack or 3× detour while fixing the root cause (e.g., editing `packages/ui/src/components/ui/*.tsx`) is clean, **stop working around it** — state the 2-sentence trade-off and ask to fix the root cause.

1. **DAG & licensing**: Zero cross-app imports (`apps/*`). Parallel `crates/{contract,process,agents}` and parallel `packages/{contract,ui}` never import siblings. Never copy `AGPL-3.0` code into `Apache-2.0` targets (`apps/{mobile,design-system}`, `packages/{contract,ui}`) — [ADR 001](./docs/adrs/001-monorepo-package-boundaries.md), [ADR 005](./docs/adrs/005-licensing-and-cloud-delivery.md).
2. **Rust & FFI**: Permit only `rusqlite` (`bundled`), `portable-pty`, and `keyring` native bindings; invoke `git` via CLI (`shell: false`, no `libgit2`). Enforce `clippy::unwrap_used/expect_used = "deny"` (non-test) and `unsafe_code = "forbid"` (except `crates/process` OS bindings with `// SAFETY:`).
3. **Contract, protocol & shell**: `crates/contract` is the sole wire SSOT — regenerate TS types/Zod via `pnpm contract:gen` (never hand-edit `packages/contract/src/generated/` or bypass with `any`). Quarantine raw ACP SDK types inside `acp_v1`. Zero business logic/IPC and zero native Node addons in `apps/desktop` (thin `contextBridge` primitives only; business traffic uses `127.0.0.1` HTTP+WS).
4. **Loopback, secrets & MCP**: Default bind `127.0.0.1` (`dev: 14310`, `prod: 4310`, `test: 0`); validate `Origin` + `Host` on HTTP/WS. Pass tokens via env/headers/`0600` files — never CLI argv or URL query. Bind/advertise MCP on numeric `http://127.0.0.1:<port>/mcp`. Merge `NO_PROXY`/`no_proxy` appending literal `127.0.0.1,localhost,::1,.ts.net` (no CIDR).
5. **Paths & comments**: Enforce [semantic-paths](./.agents/skills/semantic-paths/SKILL.md). Never add `*_v2`/`*_old`/`*.bak` shadows or root scratch docs. Comment **why** (contracts, platform/protocol traps, invariants, `TODO(FEAT-XX)`); never narrate **what**.
6. **Testing & gate**: Red-Green-Refactor at seams ([tdd](./.agents/skills/tdd/SKILL.md)); co-locate unit tests, put multi-module tests in `tests/` or `test/{integration,conformance,chaos}/`. Pass `pnpm check` (+ `pnpm spec:check` for tracked `T2`/`T3` items in [specs/LEDGER.md](./specs/LEDGER.md); [feat-ledger](./.agents/skills/feat-ledger/SKILL.md)).
7. **Docs & ADRs**: `docs/` and `AGENTS.md` are English-only (`<= 4.5 KB` root / `<= 1.5 KB` package); `README.md`/`README.zh-CN.md` are bilingual; `specs/` is Chinese-friendly. Update docs in the same PR when boundaries change.

## Read First

| Topic | Start Here |
| --- | --- |
| UI, themes & components | [Tech stack §3](./docs/tech-stack/README.md#3-web-and-wide-screen-tablet-shell-appsweb-packagesui) → [packages/ui/AGENTS.md](./packages/ui/AGENTS.md) → [apps/web/AGENTS.md](./apps/web/AGENTS.md) → [theme.md](./packages/ui/docs/theme.md) |
| Architecture, ADRs & licensing | [overview.md](./docs/architecture/overview.md) → [docs/adrs/README.md](./docs/adrs/README.md) |
| Rust & Electron shell | [rust-async](./.agents/skills/rust-async/SKILL.md) → [electron-shell](./.agents/skills/electron-shell/SKILL.md) |
| Agent substrate & CLI probes | [crates/agents/docs/README.md](./crates/agents/docs/README.md) → [docs/research/README.md](./docs/research/README.md) |
| Docs, caveats & ledger | [docs/AGENTS.md](./docs/AGENTS.md) → [docs/notes/README.md](./docs/notes/README.md) → [specs/LEDGER.md](./specs/LEDGER.md) |
