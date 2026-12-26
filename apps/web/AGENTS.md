# `apps/web` (`@maltor/web`)

React 19 desktop & wide-screen tablet Web Workbench (`>= 768px`, `AGPL-3.0`) running in browsers and inside `apps/desktop`. (`CompactShell` is a `< 768px` narrow-window fallback only — [ADR 004](../../docs/adrs/004-client-surface-separation.md).)

## Hard Rules

1. **Imports**: Consume only `@maltor/contract` and `@maltor/ui` (`@maltor/ui/*`). Zero `electron`, `@tauri-apps/*`, `node:*`, or sibling `apps/*` / runtime imports.
2. **Feature isolation**: Enforce `features -> pages` (`outtrue/one-way-imports`), no cross-feature component imports (`outtrue/no-cross-surface-imports`), single `features/<domain>/index.ts` entrypoints, and [semantic-paths](../../.agents/skills/semantic-paths/SKILL.md).
3. **Host-scoped state**: Scope all Query keys (`["host", hostId, ...]`) and Zustand stores (`storesByHost.get(hostId)`) by `hostId`. Headless `HostConnectionPool` moves to `@maltor/contract` in Wave 3.
4. **Optional shell & UI discipline**: Access desktop shell solely via optional `window.__MALTOR_DESKTOP__`. Keep `shadcn` primitives in `packages/ui` (no `sonner`/`cmdk`/Radix), use semantic `oklch(...)` tokens only, pipe PTY chunks to `@xterm/xterm` via refs (never React state), gate `src/mocks/**` on `DEV && VITE_MSW === "true"`, and keep EN/`zh-CN` i18n keys in lockstep.

## References

- [Architecture Overview](../../docs/architecture/overview.md) · [`@maltor/ui` Rules](../../packages/ui/AGENTS.md) · [Tech Stack](../../docs/tech-stack/README.md)
