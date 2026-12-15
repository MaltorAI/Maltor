# `apps/web` (`@maltor/web`)

## Role

React 19 responsive Web Shell and future PWA. Supports concurrent multi-host connections via `HostConnectionPool` and `activeHostId`.

## Hard Restrictions

- Import only `@maltor/contract` from the workspace. **Zero** imports of `electron`, `node:*`, `@maltor/daemon`, or `drizzle-orm*`.
- All TanStack Query keys (`["host", hostId, ...]`) and Zustand live stores (`storesByHost.get(hostId)`) **must** be scoped by `hostId`.
- `shadcn/ui` uses Base UI (`base-rhea` preset, `render` prop). Do **not** use Radix `asChild` or `cmdk`; `"rsc": false` in `components.json`.
- Never put PTY output chunks in React state; pipe WS chunks via direct ref to `@xterm/xterm`.
- Maintain typed EN + `zh-CN` (`i18next`) resources from the start.

## References

- [Architecture Overview](../../docs/architecture/overview.md)
- [Tech Stack Baseline](../../docs/tech-stack/README.md)
- [Dependencies & Caveats](../../docs/notes/dependencies-and-caveats.md)
