# Maltor

[中文文档](./README.zh-CN.md) | [Documentation](./docs/README.md)

Maltor is a local-first, multi-agent product and engineering orchestrator. It connects a requirements discussion phase to an explicit task graph, then executes tasks in isolated Git worktrees through the Agent Client Protocol (ACP) and a built-in MCP server.

Clients include a thin Electron desktop shell and a desktop/wide-screen Web workbench that can connect to multiple local or remote `maltord` hosts concurrently. A dedicated native mobile companion (`apps/mobile`) is planned on the roadmap.

## Prerequisites

- **Node.js** `>= 24.15.0` (exact pinned version in `.nvmrc`)
- **pnpm** `>= 12.0.0` (Corepack / `packageManager` pinned in `package.json`)

## Quick Start

1. Install dependencies:
   ```bash
   pnpm install
   ```
2. Start the local Web + Daemon dev stack (`@maltor/contract` watch, `maltord` on `127.0.0.1:14310`, Vite Web Shell on `127.0.0.1:5173`):
   ```bash
   pnpm dev
   ```
3. Or start the full Electron Desktop dev stack (waits for Web + Daemon readiness, then launches Electron):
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
| `pnpm dev:desktop` | Start Web + Daemon stack and launch Electron dev shell |
| `pnpm dev:web:mock` | Run Web shell standalone with MSW mocks (`VITE_MSW=true`) |
| `pnpm check` | Full quality gate (`fmt:check`, `build`, `lint`, `db:check`, `knip`, `test:unit`) |
| `pnpm fmt` | Format repository with `oxfmt` |
| `pnpm lint` | Type-aware lint and typecheck (`oxlint --type-aware --type-check`) |
| `pnpm knip` | Detect unused files, exports, and dependencies |
| `pnpm test` / `pnpm test:watch` | Run Vitest unit/integration suite |
| `pnpm test:e2e` | Run Playwright Web, compact viewport, and Electron E2E tests |
| `pnpm db:generate` / `pnpm db:check` / `pnpm db:studio` | Generate Drizzle migrations, verify zero schema drift, or open Drizzle Studio |

## Repository Layout

| Package | Role |
| --- | --- |
| `packages/contract` | Shared Zod v4 schemas, `@orpc/contract` definitions, WS envelopes, canonical IDs, and error codes |
| `packages/process` | Pure Node.js process-group spawning and cross-platform process-tree reaping |
| `packages/agents` | Stateless multi-protocol agent compute substrate (ACP and native protocol drivers) |
| `packages/ui` | Presentational design system: OKLCH semantic tokens, theme packs, Base UI (`shadcn`) primitives, blocks, and layouts |
| `apps/daemon` | `maltord` Node 24 runtime (HTTP/oRPC, multiplexed WS, `node:sqlite`, ACP pool, Streamable HTTP MCP, Git worktrees, `node-pty`) |
| `apps/web` | React 19 desktop & wide-screen Web Workbench with concurrent multi-host connections |
| `apps/desktop` | Thin Electron 45 shell bundling `apps/web` and managing local `maltord` lifecycle |
| `apps/design-system` | Standalone internal UI showcase and component workbench consuming `@maltor/ui` |
| `apps/mobile` | Planned dedicated native mobile companion connecting to `maltord` over the shared contract (Roadmap) |

## Documentation

- [Documentation Index](./docs/README.md) — architecture, tech stack baseline, ACP guide, engineering notes, ADRs, and code patterns.
- [Agent Instructions](./AGENTS.md) — progressive-disclosure guide for coding agents working in this repository.
