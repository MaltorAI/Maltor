# Maltor

[中文文档](./README.zh-CN.md) | [Documentation](./docs/README.md)

Maltor is a local-first, multi-agent product and engineering orchestrator. It connects a requirements discussion phase to an explicit task graph, then executes tasks in isolated Git worktrees through the Agent Client Protocol (ACP) and a built-in Streamable HTTP MCP server.

Target architecture pairs a single-binary **Rust** runtime (`crates/*` + `maltord` with optional `embed-web` offline UI bundling) with a thin **Tauri v2** desktop shell (`apps/desktop` embedding `crates/daemon-core` in-process, auto-attaching to system `maltord`, close-to-tray), a **React 19** desktop & wide-screen tablet Web Workbench (`apps/web`), and an **Expo (React Native)** mobile companion (`apps/mobile`). Clients connect over LAN/Tailscale direct links or an opt-in stateless zero-knowledge E2EE WebSocket relay (`X25519` QR pairing, zero user accounts).

> **Active Strangler Migration**: While Waves 1–4 migrate the runtime to Rust and Tauri v2, the working legacy TypeScript walking skeleton (`packages/{process,agents}`, `apps/{daemon,desktop}` on Node 24 + Electron 45) remains active so `pnpm dev`, `pnpm dev:desktop`, and `pnpm check` stay green until cutover. See [`specs/RUST-TAURI-MIGRATION.md`](./specs/RUST-TAURI-MIGRATION.md).

## Prerequisites

- **Node.js** `>= 24.15.0` (exact pinned version in `.nvmrc`)
- **pnpm** `>= 12.0.0` (Corepack / `packageManager` pinned in `package.json`)
- **Rust stable** (`2024` edition, required for `crates/*`, `maltord`, and Tauri v2 builds as migration waves land)

## Quick Start (Current Strangler Transition)

1. Install dependencies:
   ```bash
   pnpm install
   ```
2. Start the local Web + Daemon dev stack (`@maltor/contract` watch, `maltord` on `127.0.0.1:14310`, Vite Web Shell on `127.0.0.1:5173`):
   ```bash
   pnpm dev
   ```
3. Or start the full Desktop dev stack (waits for Web + Daemon readiness, then launches the current Electron shell):
   ```bash
   pnpm dev:desktop
   ```

## Configuration

- Copy [`.env.example`](./.env.example) to `.env.local` (gitignored) to customize ports, data directory, log level, or a stable dev session token.
- Never commit real secrets or session tokens to `.env.example` or git history.
- **Automatic multi-worktree isolation**: running `pnpm dev` or `pnpm dev:desktop` inside a secondary Git worktree automatically derives deterministic non-conflicting daemon/web ports and an isolated data directory (`~/.maltor-dev/worktrees/<hash>`) unless explicit ports or `MALTOR_PORT_OFFSET` are configured.

## Editor Support

Preconfigured workspace settings are included for both **Zed** (`.zed/settings.json`, `.zed/tasks.json`) and **VS Code** (`.vscode/settings.json`, `.vscode/extensions.json`, `.vscode/launch.json`), using `oxlint` (`typeAware: true`) and `oxfmt` on save.

## Command Cheatsheet

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Build contract, watch contract + `maltord` + Web shell |
| `pnpm dev:desktop` | Start Web + Daemon stack and launch current Desktop dev shell |
| `pnpm dev:web:mock` | Run Web shell standalone with MSW mocks (`VITE_MSW=true`) |
| `pnpm check` | Full quality gate (`fmt:check`, `build`, `lint`, `db:check`, `knip`, `test:unit`; extends to `contract:gen` drift + Rust `cargo` checks as crates land) |
| `pnpm fmt` | Format repository with `oxfmt` |
| `pnpm lint` | Type-aware lint and typecheck (`oxlint --type-aware --type-check`) |
| `pnpm knip` | Detect unused files, exports, and dependencies |
| `pnpm test` / `pnpm test:watch` | Run Vitest unit/integration suite |
| `pnpm test:e2e` | Run Playwright Web, compact viewport, and Desktop E2E tests |
| `pnpm db:generate` / `pnpm db:check` / `pnpm db:studio` | Legacy Drizzle migration tooling (active until Rust `rusqlite_migration` cutover) |

## Repository Layout

| Path | Role |
| --- | --- |
| `crates/contract` | Rust contract source of truth (`serde`, `utoipa` OpenAPI 3.1, `specta` WS events) generating `@maltor/contract` |
| `crates/process` | Rust process-group spawning and cross-platform process-tree reaping |
| `crates/agents` | Stateless Rust multi-protocol agent substrate (`agent-client-protocol` + selective native drivers) |
| `crates/daemon-core` | Stateful Rust host runtime (`tokio`, `axum`, `rusqlite` WAL, `rmcp`, `portable-pty`, system `git` CLI, `keyring`) |
| `packages/contract` | Shared TS SDK + Zod v4 validators (generated from `crates/contract` after cutover) |
| `packages/ui` | Presentational design system: OKLCH semantic tokens, theme packs, Base UI (`shadcn`) primitives, blocks, and layouts |
| `apps/daemon` | `maltord` standalone single binary wrapping `crates/daemon-core` (legacy Node 24 runtime during transition) |
| `apps/desktop` | Thin Tauri v2 shell embedding `crates/daemon-core` (legacy Electron 45 shell during transition) |
| `apps/web` | React 19 desktop & wide-screen tablet Web Workbench (`>= 768px`) with concurrent multi-host connections |
| `apps/mobile` | Expo (React Native) phone companion connecting to `maltord` over LAN/Tailscale or E2EE WS relay |
| `apps/design-system` | Standalone internal UI showcase and component workbench consuming `@maltor/ui` |
| `packages/process`, `packages/agents` | Legacy TypeScript walking-skeleton packages retained until Wave 4 cutover |

## Licensing

Maltor uses a layered licensing model ([ADR 005](./docs/adrs/005-licensing-and-cloud-delivery.md)):

- **`Apache-2.0`**: `apps/mobile`, `apps/design-system`, `packages/contract`, and `packages/ui`
- **`AGPL-3.0`**: `crates/*`, `apps/daemon`, `apps/desktop`, and `apps/web`

## Documentation

- [Documentation Index](./docs/README.md) — architecture overview, tech stack baseline, ACP guide, engineering notes, ADRs, and code patterns.
- [Agent Instructions](./AGENTS.md) — progressive-disclosure guide for coding agents working in this repository.
- [Rust + Tauri v2 Migration Plan](./specs/RUST-TAURI-MIGRATION.md) — active strangler migration waves and cutover gates.
