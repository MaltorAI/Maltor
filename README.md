# Maltor

[中文文档](./README.zh-CN.md) | [Documentation](./docs/README.md)

Maltor is a local-first, multi-agent product and engineering orchestrator. It connects a requirements discussion phase to an explicit task graph, then executes tasks in isolated Git worktrees through the Agent Client Protocol (ACP) and a built-in Streamable HTTP MCP server.

Maltor pairs a single-binary **Rust** runtime (`crates/*` + `maltord` with optional `embed-web` offline UI bundling) with a thin **Electron** desktop shell (`apps/desktop` managing a bundled `maltord` sidecar over `127.0.0.1`, auto-attaching to an external `maltord`, close-to-tray) and a **React 19** desktop & wide-screen tablet Web Workbench (`apps/web`). Planned mobile architecture reserves an **Expo (React Native)** phone companion (`apps/mobile`, not yet in tree) and an opt-in zero-knowledge E2EE WebSocket relay.

## Prerequisites

- **Rust stable** (`2024` edition)
- **Node.js** `>= 24.15.0` (exact pinned version in `.nvmrc`)
- **pnpm** `>= 12.0.0` (Corepack / `packageManager` pinned in `package.json`)

## Quick Start

1. Install dependencies:
   ```bash
   pnpm install
   ```
2. Start the local Web + Daemon dev stack (`maltord` on `127.0.0.1:14310`, Vite Web Shell on `127.0.0.1:5173`):
   ```bash
   pnpm dev
   ```
3. Or start the full Desktop dev stack:
   ```bash
   pnpm dev:desktop
   ```

## Configuration

- Copy [`.env.example`](./.env.example) to `.env.local` (gitignored) to customize ports, data directory, log level, or a stable dev session token.
- Never commit real secrets or session tokens to `.env.example` or git history.
- **Automatic multi-worktree isolation**: running `pnpm dev` or `pnpm dev:desktop` inside a secondary Git worktree automatically derives deterministic non-conflicting daemon/web ports and an isolated data directory (`~/.maltor-dev/worktrees/<hash>`) unless explicit ports or `MALTOR_PORT_OFFSET` are configured.

## Command Cheatsheet

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Watch contract, `maltord`, and Web shell |
| `pnpm dev:desktop` | Run Vite + Electron desktop shell with a local `maltord` sidecar (`electron-vite dev`) |
| `pnpm dev:web:mock` | Run Web shell standalone with MSW mocks (`VITE_MSW=true`) |
| `pnpm contract:gen` | Regenerate `@maltor/contract` TS SDK and Zod v4 schemas from `crates/contract` OpenAPI 3.1 |
| `pnpm check` | Full quality gate (`rust:check`, `contract:check`, `build`, `build:design`, `fmt:check`, `lint`, `knip`, `test:unit`, `spec:check`) |
| `pnpm fmt` | Format repository with `cargo fmt` and `oxfmt` |
| `pnpm lint` | Type-aware lint and typecheck (`oxlint --type-aware --type-check`) |
| `pnpm knip` | Detect unused files, exports, and dependencies |
| `pnpm test` / `pnpm test:watch` | Run unit and integration test suites |
| `pnpm test:e2e` | Run all Playwright E2E suites (Web, compact viewport, Design System, and Electron real-window smoke) |
| `pnpm test:e2e:electron` | Run Playwright real-window Electron + `maltord` sidecar E2E smoke test |

## Repository Layout

| Path | Role |
| --- | --- |
| `crates/contract` | Rust contract source of truth (`serde`, `utoipa` OpenAPI 3.1) generating `@maltor/contract` |
| `crates/process` | Rust process-group spawning and cross-platform process-tree reaping |
| `crates/agents` | Stateless Rust multi-protocol agent substrate (`agent-client-protocol` + selective native drivers) |
| `crates/daemon-core` | Stateful Rust host runtime (`tokio`, `axum`, `rusqlite` WAL, `rmcp`, `portable-pty`, system `git` CLI, `keyring`) |
| `packages/contract` | Shared TS SDK, Zod v4 validators, and `HostConnectionPool` generated/shared across clients |
| `packages/ui` | Presentational design system: OKLCH semantic tokens, theme packs, Base UI (`shadcn`) primitives, blocks, and layouts |
| `apps/daemon` | `maltord` standalone single binary wrapping `crates/daemon-core` |
| `apps/desktop` | Thin Electron desktop shell managing the `maltord` sidecar over `127.0.0.1` |
| `apps/web` | React 19 desktop & wide-screen tablet Web Workbench (`>= 768px`) with concurrent multi-host connections |
| `apps/design-system` | Standalone internal UI showcase and component workbench consuming `@maltor/ui` |
| `apps/mobile` _(planned)_ | Reserved `Apache-2.0` path for the future Expo (React Native) phone companion (not yet in tree) |

## Licensing

Maltor uses a layered licensing model ([LICENSING.md](./LICENSING.md), [ADR 005](./docs/adrs/005-licensing-and-cloud-delivery.md)):

- **`Apache-2.0`** ([`LICENSE-APACHE`](./LICENSE-APACHE)): `apps/mobile`, `apps/design-system`, `packages/contract`, and `packages/ui`
- **`AGPL-3.0-only`** ([`LICENSE-AGPL-3.0`](./LICENSE-AGPL-3.0)): `crates/*`, `apps/daemon`, `apps/desktop`, and `apps/web`

## Documentation

- [Architecture Overview](./docs/architecture/overview.md) — process topology, Sidecar lifecycle sequence, monorepo DAG, and security boundaries.
- [Documentation Index](./docs/README.md) — tech stack baseline, ACP guide, engineering notes, and ADRs.
- [Contributing Guide](./CONTRIBUTING.md) & [Security Policy](./.github/SECURITY.md) — layered licensing, CLA, verification workflow, and private vulnerability reporting.
- [Agent Instructions](./AGENTS.md) — anti-decay engineering charter and progressive-disclosure guide for coding agents.
