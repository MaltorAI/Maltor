# `apps/web` (`@maltor/web`)

## Role

React 19 responsive Web Shell and future PWA. Supports concurrent multi-host connections via `HostConnectionPool` and `activeHostId`.

## Directory Blueprint (`apps/web/src/`)

| Path | Ownership & Rules |
| --- | --- |
| `components/ui/` | Generated `shadcn` (Base UI; active preset in `apps/web/components.json`) primitives only. Domain-agnostic and pure: may only import `@/lib/utils`, sibling `./*` or `@/components/ui/*` primitives, and external UI/icon/React packages. |
| `components/layout/` | Shared structural shell components (`AppShell`, split panes, drawers) composed from `components/ui/`. |
| `features/<domain>/` | Feature-based business slices (for example `features/hosts/`). Expose a single public `index.ts` boundary; optional internal subfolders follow the fixed vocabulary `components/`, `hooks/`, `api/`, `store/`. Omit redundant domain prefixes on internal non-UI filenames (use `store.ts`, `connection.ts`, not `host-store.ts`). |
| `pages/` | Thin route views plus `pages/router.tsx` wiring TanStack Router routes to features and layout. |
| `hooks/` | Shared cross-feature React hooks (for example `use-focus-scope.ts`). |
| `lib/` | Pure frontend utilities (`utils.ts`, `theme.ts`, `focus-scope.ts`, `viewport.ts`). |
| `i18n/` | `i18next` setup and typed `resources/en.ts` + `resources/zh-CN.ts` parity resources. |
| `mocks/` | Dev-only MSW browser worker and typed handlers (`msw` imports allowed only here). |
| `index.css` | Tailwind v4 theme, `@fontsource-variable/inter`, and pure `oklch(...)` semantic CSS variables. |

## Hard Restrictions

- **Package boundary**: Import only `@maltor/contract` from the workspace. **Zero** imports of `electron`, `node:*`, `@maltor/daemon`, or `drizzle-orm*` under `src/` (`apps/web/scripts/**` may use only `node:fs`, `node:path`, `node:process`, and `node:url`).
- **One-way layers & feature boundaries**: Enforce `components/ui -> components -> features -> pages` (`outtrue/one-way-imports`), no cross-feature component imports (`outtrue/no-cross-surface-imports`), and no deep `@/features/*/*` imports (external callers import from `@/features/<name>`; files inside the same feature use relative `./` or `../` imports).
- **Host-scoped state**: All TanStack Query keys (`["host", hostId, ...]`) and Zustand live stores (`storesByHost.get(hostId)`) **must** be scoped by `hostId`.
- **`shadcn` (Base UI) discipline**:
  - **Never** hand-write files under `src/components/ui/*`; always install or update them via `pnpm --filter @maltor/web exec shadcn add <component>`.
  - Follow `.agents/skills/shadcn/SKILL.md`: use Base UI `render` prop (never Radix `asChild`), Base UI `toast` (`@/components/ui/toast`, never `sonner`), `Field`/`FieldGroup` for forms, `data-icon="inline-start" | "inline-end"` on button icons, and `cn` (from `cn`, re-exported via `@/lib/utils`). Never install `cmdk`; keep `"rsc": false` in `components.json`.
- **Semantic tokens & pure `oklch` CSS**:
  - Outside `src/components/ui/`, never use raw Tailwind color palettes (`bg-red-500`, `text-slate-400`; `outtrue/semantic-tokens-only`) or `dark:*` color overrides (`outtrue/no-theme-overrides`). Always use semantic tokens (`bg-card`, `text-muted-foreground`, `text-destructive`).
  - All CSS property color values under `src/` must use `oklch(...)` or semantic CSS variables (no hex, `rgb()`, `rgba()`, `hsl()`, `hsla()`, `hwb()`, `lab()`, `lch()`), verified by `pnpm css:check`.
- **Dev-only mocking**: Never statically import `msw` or `@/mocks/*` outside `src/mocks/**`. Only `src/main.tsx` lazy-loads `./mocks/browser`, gated behind `import.meta.env.DEV && import.meta.env.VITE_MSW === "true"` (`outtrue/dev-only-imports`).
- **Terminal streaming**: Never put PTY output chunks in React state; pipe WS chunks via direct ref to `@xterm/xterm`.
- **i18n parity**: Maintain typed EN + `zh-CN` (`i18next`) resources in lockstep.

## References

- [Architecture Overview](../../docs/architecture/overview.md)
- [Tech Stack Baseline](../../docs/tech-stack/README.md)
- [Base UI (`base-rhea`) Pattern](../../docs/patterns/base-ui-rhea-render-prop.md)
- [Dependencies & Caveats](../../docs/notes/dependencies-and-caveats.md)
