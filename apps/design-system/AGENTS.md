# `apps/design-system` (`@maltor/design-system`)

## Role

Standalone internal Design System documentation & component workbench (`pnpm dev:design`, loopback `127.0.0.1:14311`, overridable via `MALTOR_DESIGN_PORT`). Consumes `@maltor/ui` only so visual verification, `ThemePack` JSON debugging, the V1 Official 4-Preset Font Studio, and isolated `iframe` 3-viewport (`Desktop | Tablet | Mobile`) specimen inspection stay completely decoupled from `@maltor/web`'s production bundle.

## Directory Blueprint (`apps/design-system/src/`)

| Path | Ownership & Rules |
| --- | --- |
| `main.tsx` / `app.tsx` | Pre-first-paint `themeStore` + `fontStore.initialize()` bootstrap (CSP-safe, zero inline HTML scripts) and root switch between `/preview/*` isolated frames and the borderless workbench shell. |
| `index.css` | Imports `@maltor/ui/styles/globals.css` and registers `@source "../../../packages/ui/src/**/*.{ts,tsx}"` for Tailwind v4 scanning. |
| `routing/` | Lightweight History API router (`navigation.ts`, `navigation.test.ts`) parsing catalog, studio (`/themes`, `/fonts`), and `/preview/<slug>` routes. |
| `catalog/` | Declarative layered catalog registry (`registry.ts`, `registry.test.ts`) covering `Foundations`, `Primitives`, `Blocks`, and `Layouts` plus sequential Prev/Next lookup. |
| `shell/` | Borderless `bg-background` editorial docs chrome (`workbench.tsx`, `header.tsx`, `navigation-rail.tsx`) with sticky divider-free header, 2 studio links (`Theme Studio`, `Fonts`), mobile `Dialog` drawer, and 216px desktop catalog rail. |
| `preview/` | Isolated `/preview/<slug>` iframe document (`frame.tsx`), 3-viewport (`Desktop 100% | Tablet 768px | Mobile 390px`) pill stage (`stage.tsx`), and same-origin `postMessage`+`storage` live state sync (`sync.ts`). |
| `specimens/` | Pure isolated visual specimens grouped by layer (`foundations/`, `primitives/`, `blocks/`, `layouts/`), rendered inside `/preview/<slug>` without workbench chrome. |
| `pages/` | Top-level workbench pages: `catalog/page.tsx`, `fonts/page.tsx` (V1 4-preset Font Studio with bilingual + CLI glyph alignment previews), and `themes/page.tsx`. |
| `theme-packs/inspector.tsx` | Live `System / Light / Dark` switcher and `ThemePack` JSON import/export/delete inspector rendered directly on `bg-background`. |
| `i18n/` | Standalone EN + `zh-CN` 1:1 parity resources (`resources/en.ts`, `resources/zh-CN.ts`, `index.test.ts`). |

## Hard Restrictions

- **Workspace boundary**: Import ONLY `@maltor/ui` (`@maltor/ui/*`) from the workspace. Zero `@maltor/contract`, `@maltor/web`, `@maltor/daemon`, `@maltor/desktop`, `@maltor/agents`, `@maltor/process`, `msw`, or `node:*` imports under `src/`.
- **Semantic tokens & pure `oklch` CSS**: Enforce `outtrue/semantic-tokens-only`, `outtrue/no-theme-overrides`, `outtrue/no-inline-style`, `outtrue/no-template-classname`, and `pnpm css:check`. Use `font-sans` and `font-mono` only — never hardcode font-family names in JSX/TSX.
- **Semantic paths**: Follow `{slice}/{sub-capability?}/{variant?}/{leaf}` and avoid colliding with `@maltor/ui/components/ui/*` primitive filenames.

## References

- [Design System Charter](../../specs/DESIGN.md)
- [`@maltor/ui` Rules](../../packages/ui/AGENTS.md)
- [UI Workflow](../../.agents/skills/ui-workflow/SKILL.md)
