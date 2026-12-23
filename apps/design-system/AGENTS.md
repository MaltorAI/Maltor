# `apps/design-system` (`@maltor/design-system`)

## Role

Lightweight, English-only, auto-discovered Fixture Workbench (`pnpm dev:design`, loopback `127.0.0.1:14311`, overridable via `MALTOR_DESIGN_PORT`). Consumes `@maltor/ui` only inside Maltor's own Γ-frame recessed shell (`AppShell` + `SidebarRail`), defaulting to **Grid view** across all named cases and switching on demand into **Focus view** with a real isolated `/preview/<group>/<name>?case=<name>` `iframe` (`Desktop 100%` / `Tablet 768px` / `Mobile 390×844`). Zero manual catalog registry, zero `i18next` overhead, zero bilingual doc tax.

## Directory Blueprint (`apps/design-system/src/`)

| Path | Ownership & Rules |
| --- | --- |
| `main.tsx` / `app.tsx` | Pre-first-paint `themeStore.getSnapshot()` + `fontStore.initialize()` bootstrap (CSP-safe, zero inline HTML scripts), single root `<MotionProvider>` + `<TooltipProvider>` + `<Toaster>`, routing between `/preview/<group>/<name>` and the Γ-frame workbench. |
| `index.css` | Imports `@maltor/ui/styles/globals.css` and registers `@source "../../../packages/ui/src/**/*.{ts,tsx}"` for Tailwind v4 scanning. |
| `workbench/` | Core workbench shell (`shell.tsx`), auto-discovery via `import.meta.glob("../fixtures/**/*.fixture.tsx", { eager: true })` (`fixtures.ts`, `fixtures.test.ts`), History API router (`routing.ts`, `routing.test.ts`), Focus isolated iframe stage (`focus-stage.tsx`), standalone `/preview` frame (`preview-frame.tsx`), and same-origin `postMessage` sync (`preview-sync.ts`). Topbar keeps only icon-first controls with Tooltips (Grid/Focus, Desktop/Tablet/Mobile, Light/Dark); Named Case pill strip appears only in Focus mode. |
| `fixtures/` | Folder = sidebar group (`foundations/`, `primitives/`, `components/`, `blocks/`, `layouts/`); each `*.fixture.tsx` default-exports a map of named case renderers (`Record<string, FixtureCaseRenderer>`) with optional `toolbar` (used locally in `colors`, `typography`, `markdown`, and `code-diff`) and `layout: "fullscreen"` (for spatial layouts). `fixtures/shared/` holds shared local fixture helpers excluded from glob discovery. |

## Hard Restrictions

- **Workspace & runtime boundary**: Import ONLY `@maltor/ui` (`@maltor/ui/*`) from the workspace. Zero `@maltor/contract`, `@maltor/web`, `@maltor/daemon`, `@maltor/desktop`, `@maltor/agents`, `@maltor/process`, `i18next`, `react-i18next`, `zustand`, `msw`, or `node:*` imports under `src/`.
- **Zero manual registry**: Adding or removing a fixture is strictly adding or deleting a `src/fixtures/<group>/<name>.fixture.tsx` file. Never reintroduce a manual catalog registry or bilingual i18n dictionary.
- **Minimal UI chrome**: Keep the workbench shell clean and icon-first with Tooltips; never add meta/status footers or decorative stress badges. Put CJK/mixed-language and overflow inputs directly inside fixture case data.
- **Semantic tokens & pure `oklch` CSS**: Enforce `outtrue/semantic-tokens-only`, `outtrue/no-theme-overrides`, `outtrue/no-template-classname`, and `pnpm css:check`. Use `font-sans` and `font-mono` only.

## References

- [Theme Architecture (`theme.md`)](../../packages/ui/docs/theme.md)
- [Design System Charter](../../specs/DESIGN.md)
- [`@maltor/ui` Rules](../../packages/ui/AGENTS.md)
