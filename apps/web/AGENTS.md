# `apps/web` (`@maltor/web`)

React 19 desktop & wide-screen tablet Web Workbench (`>= 768px`, `AGPL-3.0`) running standalone in browsers (desktop + `@media (pointer: coarse)` tablets) and embedded inside `apps/desktop`. Consumes `@maltor/contract` and `@maltor/ui` only (`CompactShell` is a `< 768px` narrow-window fallback, not a phone product surface — see [ADR 004](../../docs/adrs/004-client-surface-separation.md)).

## Hard Rules

1. **Workspace boundary**: Import only `@maltor/contract` and `@maltor/ui` (`@maltor/ui/*`). Zero imports of `electron`, `@tauri-apps/*`, `node:*`, or other `apps/*` / runtime packages.
2. **Feature & layer isolation**: Enforce `features -> pages` (`outtrue/one-way-imports`), zero cross-feature component imports (`outtrue/no-cross-surface-imports`), and single public `features/<domain>/index.ts` entrypoints (no deep `@/features/*/*` imports). Follow [`.agents/skills/semantic-paths/SKILL.md`](../../.agents/skills/semantic-paths/SKILL.md).
3. **Host-scoped state & shared connection pool**: Scope all TanStack Query keys (`["host", hostId, ...]`) and Zustand stores (`storesByHost.get(hostId)`) by `hostId`. Headless `HostConnectionPool` and replay logic migrate into `@maltor/contract` in Wave 3 for shared `apps/web` + `apps/mobile` reuse.
4. **Optional desktop bridge**: Access OS shell features solely via optional `window.__MALTOR_DESKTOP__` with clean browser fallbacks when absent.
5. **UI, tokens & streaming discipline**:
   - Install/edit `shadcn` Base UI primitives in `packages/ui` (never duplicate primitives in `apps/web`; no `sonner`, `cmdk`, or Radix).
   - Use semantic tokens only (`outtrue/semantic-tokens-only`, `outtrue/no-theme-overrides`) and pure `oklch(...)` CSS colors.
   - Pipe PTY chunks to `@xterm/xterm` via direct refs (never React state); virtualize completed chat messages only.
   - Gate `src/mocks/**` strictly behind `import.meta.env.DEV && import.meta.env.VITE_MSW === "true"` (`outtrue/dev-only-imports`), and keep EN + `zh-CN` i18n keys in lockstep.

## References

- [Architecture Overview](../../docs/architecture/overview.md)
- [`@maltor/ui` Rules](../../packages/ui/AGENTS.md)
- [Tech Stack Baseline](../../docs/tech-stack/README.md)
