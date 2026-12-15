# Maltor

[中文文档](./README.zh-CN.md) | [Documentation](./docs/README.md)

Maltor is a local-first, multi-agent product and engineering orchestrator. It connects a requirements discussion phase to an explicit task graph, then executes tasks in isolated Git worktrees through the Agent Client Protocol (ACP) and a built-in MCP server.

Clients include a thin Electron desktop shell and a responsive Web/Mobile shell that can connect to multiple local or remote `maltord` hosts concurrently.

## Project Status

Documentation and architecture baselines are in place. Implementation is next.

## Repository Layout

| Package | Role |
| --- | --- |
| `packages/contract` | Shared Zod v4 schemas, `@orpc/contract` definitions, WS envelopes, canonical IDs, and error codes |
| `apps/daemon` | `maltord` Node 24 runtime (HTTP/oRPC, multiplexed WS, `node:sqlite`, ACP pool, Streamable HTTP MCP, Git worktrees, `node-pty`) |
| `apps/web` | React 19 responsive Web Shell and future PWA with concurrent multi-host connections |
| `apps/desktop` | Thin Electron 45 shell bundling `apps/web` and managing local `maltord` lifecycle |

## Documentation

- [Documentation Index](./docs/README.md) — architecture, tech stack baseline, ACP guide, engineering notes, ADRs, and code patterns.
- [Agent Instructions](./AGENTS.md) — progressive-disclosure guide for coding agents working in this repository.
