# Maltor Agent Instructions

Maltor is a local-first multi-agent product/engineering orchestrator (`MaltorAI/Maltor`).

## Workspace Layout

Hybrid Cargo + pnpm workspace with runnable/deployable app shells (`apps/*`), Rust capability crates (`crates/*`), and client-safe shared packages (`packages/*`):

- `crates/contract` (`AGPL-3.0`) — Rust contract source of truth: `serde`, `utoipa` (OpenAPI 3.1), and `specta` (WS events), generating `packages/contract`.
- `crates/process` (`AGPL-3.0`) — Detached process-group spawning and cross-platform process-tree reaping.
- `crates/agents` (`AGPL-3.0`) — Stateless multi-protocol agent compute substrate (`agent-client-protocol` + selective `native-codex` / `native-claude` drivers); zero PTY, zero SQLite, zero hardcoded `~/.maltor/` paths.
- `crates/daemon-core` (`AGPL-3.0`) — Stateful host runtime and composition root (`tokio`, `axum`, `tokio-tungstenite`, `rusqlite` `bundled` WAL + `rusqlite_migration`, `rmcp`, `portable-pty`, system `git` CLI, `keyring` + `chacha20poly1305` `0600` fallback, `tracing`).
- `packages/contract` (`@maltor/contract`, `Apache-2.0`) — Generated TS SDK and Zod v4 validators from `crates/contract` (`pnpm contract:gen`), plus the shared UI-free `HostConnectionPool` consumed by `apps/web` and `apps/mobile`.
- `packages/ui` (`@maltor/ui`, `Apache-2.0`) — Zero-workspace-dependency pure presentational design system package: Foundations, Primitives, Components, Blocks, and Layouts (OKLCH semantic tokens, `ThemePack` engine, `shadcn` Base UI primitives, pure-Props blocks, spatial layouts).
- `apps/daemon` (`maltord`, `AGPL-3.0`) — Standalone single-binary CLI/service wrapper over `crates/daemon-core` (optional `embed-web` feature via `rust-embed`, `--web <path>` override).
- `apps/desktop` (`AGPL-3.0`) — Thin Tauri v2 shell embedding `crates/daemon-core` in-process on `127.0.0.1` (auto-attaching to system `maltord` if running, close-to-tray, Cloudflare R2 dual-mirror updater).
- `apps/web` (`@maltor/web`, `AGPL-3.0`) — React 19 desktop & wide-screen tablet Web Workbench (`>= 768px`, `@media (pointer: coarse)` touch adaptation; `HostConnectionPool` + `activeHostId`, `@modelcontextprotocol/ext-apps` `AppBridge` UI host, consuming `@maltor/contract` + `@maltor/ui`).
- `apps/mobile` (`Apache-2.0`) — Expo (React Native) phone companion (`expo-notifications`, `expo-secure-store`, `expo-camera`, Live Activities), consuming `@maltor/contract` over LAN/Tailscale or opt-in E2EE WS relay.
- `apps/design-system` (`@maltor/design-system`, `Apache-2.0`) — Standalone internal UI showcase & component workbench consuming `@maltor/ui` only (`pnpm dev:design`, default `127.0.0.1:14311`).

> **Active Strangler Migration**: Legacy TypeScript `packages/{process,agents}` and `apps/{daemon,desktop}` (Node 24 + `node:sqlite`/Drizzle + `node-pty` + Electron 45) remain in the workspace and enforced by `pnpm check` until Wave 4 atomic cutover. See [specs/RUST-TAURI-MIGRATION.md](./specs/RUST-TAURI-MIGRATION.md).

## Global Invariants

> **Escape Hatch (No Clever Workarounds)**: Architectural and security redlines below (package/crate dependency DAG, license isolation, loopback/auth guards, zero business Tauri IPC, `semantic-paths`) are non-negotiable. Local implementation/UI conventions are defaults, not straitjackets: if obeying a local convention forces an ugly hack, brittle CSS override, or 3× detour while modifying the root cause (e.g., editing `packages/ui/src/components/ui/*.tsx` or reshaping an internal helper) takes a few clean lines, **stop working around it** — state the 2-sentence trade-off and ask to fix the root cause directly.

1. **Hybrid bounded package/crate boundary**: `apps/*` are runnable/deployable shells with **zero cross-app imports**. `crates/{contract,process,agents}` are parallel-decoupled Rust crates wired only by `crates/daemon-core` (embedded by `apps/daemon` and `apps/desktop`). `crates/contract` generates `packages/contract`; `packages/{contract,ui}` remain parallel-decoupled client-safe packages with zero Node/native runtime deps (`packages/{contract,ui}` → `apps/web`, `packages/contract` → `apps/mobile`, `packages/ui` → `apps/design-system`). Business domains stay as vertical slices inside `crates/daemon-core` and apps, never shared capability packages. Legacy TS allowlists stay enforced in `oxlint.config.ts` until cutover — see [ADR 001](./docs/adrs/001-monorepo-package-boundaries.md).
2. **Minimal C/C++ FFI & Rust safety boundary**: Avoid C/C++ FFI sprawl in Rust crates; only `rusqlite` (`bundled`) and OS PTY/keyring crates (`portable-pty`, `keyring`) are permitted. Invoke `git` via system CLI subprocesses (`shell: false`), never `libgit2`. Enforce workspace `clippy::unwrap_used = "deny"` and `clippy::expect_used = "deny"` outside `#[cfg(test)]`, and `unsafe_code = "forbid"` (exempted only in `crates/process` OS process-group/Job Object bindings with `// SAFETY:` comments). During strangler migration, `node-pty@1.1.0` remains the sole permitted Node native addon in legacy TS `apps/daemon`.
3. **ACP boundary**: Never expose raw `agent-client-protocol` types (or legacy `@agentclientprotocol/sdk` types until cutover) outside the ACP driver boundary in `crates/agents` (legacy `packages/agents`).
4. **Desktop boundary**: Zero business logic and zero business IPC in `apps/desktop`. Expose thin Tauri shell primitives only (during transition, legacy Electron `preload.ts` exposes only `window.__MALTOR_DESKTOP__`).
5. **Loopback, proxy & MCP boundary**: Bind `127.0.0.1` by default (`dev: 14310`, `prod: 4310`, `test: 0`). Validate both `Origin` and `Host` headers on HTTP and WS. Serve and advertise MCP on numeric `http://127.0.0.1:<port>/mcp` (immune to TUN Fake-IP). When merging `NO_PROXY`/`no_proxy`, always append literal `127.0.0.1,localhost,::1,.ts.net` (no CIDR).
6. **Quality gate**: Run unified `pnpm check` (`oxfmt`, `oxlint --type-aware --type-check`, tests, build, plus `pnpm contract:gen && git diff --exit-code` and Rust `cargo fmt`, `cargo clippy -D warnings`, `cargo nextest`/`cargo test` as crates land) before finishing code changes. No Makefile, Turborepo, or Nx.
7. **Test-first & anti-bloat discipline**: Use Red-Green-Refactor vertical slices at public seams for core state machines (DAG, approvals, reconnect/resync, worktree orchestration), contract/security/protocol boundaries, and bug/review fixes (reproducing failing test first). Skip rigid test-first for pure UI layout polish, docs, and spikes. Prefer extending/parameterizing existing specs over appending redundant tests; delete or consolidate overlapping tests during refactors. See [.agents/skills/tdd/SKILL.md](./.agents/skills/tdd/SKILL.md).
8. **Test layout convention**: Prefer co-located unit and state-machine tests (`src/**/*.test.ts`, Rust `#[cfg(test)]` modules, excluded from build outputs) for new or growing modules, and categorized `test/{integration,conformance,chaos}/` (or crate `tests/`) subdirectories for multi-module, contract, and chaos tests. Avoid dumping new tests into a flat `test/` directory.
9. **Code-Doc Sync & CR verification**: English is canonical for internal `docs/`, `packages/*/docs/`, and `AGENTS.md`; root `README.md` + `README.zh-CN.md` stay bilingual, while `specs/` remains Chinese-friendly working docs. Any code change altering architectural boundaries, runtime policies (`packages/agents/docs/runtime-policies.md`), protocol/driver invariants (`packages/agents/docs/protocol-and-drivers.md`), or ADRs MUST update the canonical English docs in the same PR. Code Review MUST verify doc-code parity before merge.
10. **Feature ledger & spec-locked verification**: Daily product features and complex bugs live in [specs/LEDGER.md](./specs/LEDGER.md) + flat `specs/{FEAT,BUG}-*.md` (paths stay immutable; `T0` changes are exempt). `T2`/`T3` work requires a `Spec Ready` spec before coding, `pnpm check` + `pnpm spec:check` before audit, and an independent read-only `[VERIFIED]` audit + human smoke check before marking `Verified`. See [.agents/skills/feat-ledger/SKILL.md](./.agents/skills/feat-ledger/SKILL.md).
11. **Code commenting discipline**: Comment **why** and non-obvious invariants/traps in concise English — never narrate **what** the code does. **Must comment**: exported package/crate contracts and public APIs (concise TSDoc/rustdoc for boundaries & side effects), counter-intuitive platform/protocol traps (e.g., POSIX `ESRCH`-only liveness, `U+2028`/`U+2029` framing, `NO_PROXY` literal hosts, numeric `127.0.0.1` MCP, macOS Keychain literal paths), concurrency/ordering/state-machine constraints, security/redaction boundaries, and tracked `TODO(FEAT-XX)` / `FIXME(BUG-XX)` markers (no orphan `TODO`s). **Never comment**: literal code narration, commented-out dead code, chronological diary notes (e.g., `// Added in yesterday's refactor`), or prose masking poor naming. Code Review enforces both directions (missing invariant explanations and noisy filler comments).
12. **ADR discipline**: Write an ADR only for cross-cutting, hard-to-reverse structural tradeoffs with explicit rejected alternatives; keep each record concise, state durable principles over volatile paths or counts, and supersede published ADRs by appending a new record (`Superseded by ADR NNN`).
13. **Layered licensing discipline**: Keep `Apache-2.0` (`apps/{mobile,design-system}`, `packages/{contract,ui}`) and `AGPL-3.0` (`crates/*`, `apps/{daemon,desktop,web}`) boundaries clean. Never copy `AGPL-3.0` implementation code into `Apache-2.0` packages or `apps/mobile` — see [ADR 005](./docs/adrs/005-licensing-and-cloud-delivery.md).

## Before Working on X, Read Y

For UI work, including discussion, code-first screen/block prototyping, design review, implementation and resuming a design after a context reset, follow the UI row below before proposing libraries or changing artifacts. Prefer the repository copy of the workflow. A discussion is read-only. Design approval and application implementation are separate decisions.

| Topic | Read First |
| --- | --- |
| UI discussion, code-first screen/block prototyping, design review and implementation | [Tech stack §3](./docs/tech-stack/README.md#3-web-and-wide-screen-tablet-shell-appsweb-packagesui) → [UI package rules](./packages/ui/AGENTS.md) → [Web constraints](./apps/web/AGENTS.md) |
| UI themes, OKLCH code/diff/editor/terminal palettes, and transient `themeStore` lifecycle | [packages/ui/docs/theme.md](./packages/ui/docs/theme.md) |
| Architecture, multi-host connections, hybrid Cargo + pnpm DAG, security boundaries | [docs/architecture/overview.md](./docs/architecture/overview.md) |
| Rust + Tauri v2 strangler migration plan & wave gates | [specs/RUST-TAURI-MIGRATION.md](./specs/RUST-TAURI-MIGRATION.md) |
| Licensing (`Apache-2.0` / `AGPL-3.0`) & cloud delivery boundaries | [docs/adrs/005-licensing-and-cloud-delivery.md](./docs/adrs/005-licensing-and-cloud-delivery.md) |
| Architectural Decision Records (ADRs) | [docs/adrs/README.md](./docs/adrs/README.md) |
| Agent substrate index (architecture, protocol/drivers, boundaries) | [packages/agents/docs/README.md](./packages/agents/docs/README.md) |
| Agent runtime policies (approvals, backpressure, redaction, recovery, isolation) | [packages/agents/docs/runtime-policies.md](./packages/agents/docs/runtime-policies.md) |
| Agent substrate roadmap | [packages/agents/docs/roadmap.md](./packages/agents/docs/roadmap.md) |
| Tech stack baseline (living reference; update only with user confirmation) | [docs/tech-stack/README.md](./docs/tech-stack/README.md) |
| Known maintenance watchlist & upgrade triggers | [docs/notes/README.md](./docs/notes/README.md) |
| External empirical research cache (dated first-party CLI probes and protocol/SDK teardowns) | [docs/research/README.md](./docs/research/README.md) |
| Feature ledger, backlog triage, spec contracts & AC verification | [.agents/skills/feat-ledger/SKILL.md](./.agents/skills/feat-ledger/SKILL.md) and [specs/LEDGER.md](./specs/LEDGER.md) |
| Writing or editing documentation (SSOT rules, co-located docs & CR sync) | [docs/AGENTS.md](./docs/AGENTS.md) |
| Creating, moving, or naming directories and source files across `crates/*`, `apps/*`, and `packages/*` | [.agents/skills/semantic-paths/SKILL.md](./.agents/skills/semantic-paths/SKILL.md) |
| Rust async, blocking SQLite/PTY isolation, and zero-unwrap discipline | [.agents/skills/rust-async/SKILL.md](./.agents/skills/rust-async/SKILL.md) |
| Tauri v2 thin shell, capabilities ACL, and 3-engine WebView quirks | [.agents/skills/tauri-shell/SKILL.md](./.agents/skills/tauri-shell/SKILL.md) |
| Test-driven development, seam testing, anti-bloat test hygiene | [.agents/skills/tdd/SKILL.md](./.agents/skills/tdd/SKILL.md) |

## Package-Specific Instructions

Always read the nearest `AGENTS.md` inside `crates/*`, `packages/contract/`, `packages/process/`, `packages/agents/`, `packages/ui/`, `apps/daemon/`, `apps/web/`, `apps/desktop/`, `apps/mobile/`, or `apps/design-system/` (when present) before editing files in that package or crate.
