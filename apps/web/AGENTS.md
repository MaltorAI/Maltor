# `apps/web` (`@maltor/web`)

## Role

React 19 desktop & wide-screen Web Workbench — the primary surface for desktop browsers and the `apps/desktop` shell at `>= 768px`. Supports concurrent multi-host connections via `HostConnectionPool` and `activeHostId`, consuming `@maltor/contract` for protocol schemas and `@maltor/ui` for pure presentational Foundations, Primitives, Components, Blocks, and Layouts. `@maltor/ui/layouts/compact-shell` is retained only as a narrow-window (`< 768px`) fallback; dedicated phone UX is deferred to the planned native `apps/mobile` companion (see [ADR 004](../../docs/adrs/004-client-surface-separation.md)).

## Directory Blueprint (`apps/web/src/`)

| Path | Ownership & Rules |
| --- | --- |
| `features/<domain>/` | Feature-based business slices (`features/hosts/`, `features/workspace/`, `features/settings/`) acting as UI Adapters between domain state/RPC and `@maltor/ui` primitives/blocks. Expose a single public `index.ts` boundary; optional internal subfolders follow `components/`, `hooks/`, `api/`, `store/`. Omit redundant domain prefixes on internal filenames (`store.ts`, `list.tsx`, `add-dialog.tsx`, `status-badge.tsx`). |
| `pages/` | Thin route views (`pages/workspace/page.tsx`, `pages/app-layout.tsx`) plus `pages/router.tsx` wiring TanStack Router routes to features and `@maltor/ui/layouts/{workspace-shell,compact-shell}`. |
| `hooks/` | Shared cross-feature React hooks (for example `use-focus-scope.ts`). |
| `lib/` | Pure app utilities (`utils.ts`, `focus-scope.ts`, `viewport.ts`). |
| `i18n/` | `i18next` setup and typed `resources/en.ts` + `resources/zh-CN.ts` parity resources. |
| `mocks/` | Dev-only MSW browser worker and typed handlers (`msw` imports allowed only here). |
| `index.css` | Imports `@maltor/ui/styles/globals.css` and registers `@source "../../../packages/ui/src/**/*.{ts,tsx}"` for Tailwind v4 scanning. |

## Hard Restrictions

- **Package boundary**: Import only `@maltor/contract` and `@maltor/ui` (`@maltor/ui/*`) from the workspace. **Zero** imports of `electron`, `node:*`, `@maltor/daemon`, `@maltor/desktop`, `@maltor/design-system`, `@maltor/agents`, `@maltor/process`, or `drizzle-orm*` under `src/`.
- **One-way layers & feature boundaries**: Enforce `features -> pages` (`outtrue/one-way-imports`), no cross-feature component imports (`outtrue/no-cross-surface-imports`), and no deep `@/features/*/*` imports (external callers import from `@/features/<name>`; files inside the same feature use relative `./` or `../` imports).
- **Semantic paths**: Name folders and files as `{slice}/{sub-capability?}/{variant?}/{leaf}` (see `.agents/skills/semantic-paths/SKILL.md`).
- **Host-scoped state**: All TanStack Query keys (`["host", hostId, ...]`) and Zustand live stores (`storesByHost.get(hostId)`) **must** be scoped by `hostId`.
- **`@maltor/ui` & `shadcn` (Base UI) discipline**:
  - Consume primitives, theme store, blocks, and layouts from `@maltor/ui/*`; install or update `shadcn` primitives inside `packages/ui` (`pnpm --filter @maltor/ui exec shadcn add <component>`), never hand-write duplicate primitives in `apps/web`.
  - Follow `.agents/skills/shadcn/SKILL.md`: use Base UI `render` prop (never Radix `asChild`), Base UI `toast` (`@maltor/ui/components/ui/toast`, never `sonner`), `Field`/`FieldGroup` for forms, `data-icon="inline-start" | "inline-end"` on button icons, and `cn`. Never install `cmdk`; keep `"rsc": false` in `components.json`.
- **Semantic tokens & pure `oklch` CSS**:
  - Never use raw Tailwind color palettes (`bg-red-500`, `text-slate-400`; `outtrue/semantic-tokens-only`) or `dark:*` color overrides (`outtrue/no-theme-overrides`). Always use semantic tokens (`bg-card`, `text-muted-foreground`, `text-destructive`).
  - All CSS property color values under `src/` must use `oklch(...)` or semantic CSS variables (no hex, `rgb()`, `rgba()`, `hsl()`, `hsla()`, `hwb()`, `lab()`, `lch()`).
- **Dev-only mocking & showcase separation**: Never statically import `msw` or `@/mocks/*` outside `src/mocks/**`. Only `src/main.tsx` lazy-loads `./mocks/browser`, gated behind `import.meta.env.DEV && import.meta.env.VITE_MSW === "true"` (`outtrue/dev-only-imports`). Keep design-system showcase work inside standalone `apps/design-system` (`pnpm dev:design`), never inside `apps/web`.
- **Desktop workbench priority**: Never compromise desktop control density (`28-32px`), pointer/hover affordances, or keyboard workflows for mobile phone screens; phone UX belongs to the planned `apps/mobile` companion.
- **Terminal streaming**: Never put PTY output chunks in React state; pipe WS chunks via direct ref to `@xterm/xterm`.
- **i18n parity**: Maintain typed EN + `zh-CN` (`i18next`) resources in lockstep.

## References

- [Architecture Overview](../../docs/architecture/overview.md)
- [`@maltor/ui` Rules](../../packages/ui/AGENTS.md)
- [Tech Stack Baseline](../../docs/tech-stack/README.md)
- [Dependencies & Caveats](../../docs/notes/dependencies-and-caveats.md)
- [ADR 004: Client Surface Separation](../../docs/adrs/004-client-surface-separation.md)
