# `apps/design-system` (`@maltor/design-system`)

## Role

Standalone internal Design System documentation & component workbench (`pnpm dev:design`, loopback `127.0.0.1:14311`, overridable via `MALTOR_DESIGN_PORT`). Consumes `@maltor/ui` only so visual parity with `@maltor/web`, live theme/font switching, code/terminal palette inspection, and isolated `iframe` multi-surface (`Desktop | Tablet 768px | Mobile 390×844`) Block/Layout verification stay completely decoupled from `@maltor/web`'s production bundle.

## Directory Blueprint (`apps/design-system/src/`)

| Path | Ownership & Rules |
| --- | --- |
| `main.tsx` / `app.tsx` | Pre-first-paint `themeStore` + `fontStore.initialize()` bootstrap (CSP-safe, zero inline HTML scripts), single root `<Toaster>` + `<TooltipProvider>`, and switch between `/preview/*` isolated frames and the Geist-framed workbench shell. |
| `index.css` | Imports `@maltor/ui/styles/globals.css` and registers `@source "../../../packages/ui/src/**/*.{ts,tsx}"` for Tailwind v4 scanning. |
| `routing/` | History API router (`navigation.ts`, `query.ts`, `navigation.test.ts`) resolving `/` → `/introduction`, `/<slug>`, and `/preview/<slug>` with orthogonal `?__state`, `?__variant`, `?__break`, and `?__viewport` query contracts. No standalone `/themes` or `/fonts` pages. |
| `catalog/` | Declarative formal catalog (`schema.ts`, `registry.ts`, `registry.test.ts`) ordered as `Foundations`, `Components` (covering all 18 `@maltor/ui` primitives), `Blocks`, `Layouts`, and reserved `Scenarios` (hidden when empty) — zero `L0–L5` internal labels in UI. |
| `doc/` | Geist-style documentation primitives (`page.tsx`, `section.tsx`) rendering entry hero, read-only export path, `LiveCanvas`, `SpecTable`, and Prev/Next pagination (no `Copy Code` blocks). |
| `shell/` | `1220px` (`max-w-305`) hairline-framed architectural grid shell (`workbench.tsx`, `header.tsx`, `navigation-rail.tsx`) with `64px` sticky header (no `Search ⌘K`), `260px` sticky desktop rail, and mobile `Sheet` drawer. |
| `workbench/` | Global header settings controls that apply live in place: `appearance-toggle.tsx` (`System | Light | Dark`), `font-popover.tsx`(independent Sans/Mono dropdowns + ligatures toggle + Restore Defaults),`theme-popover.tsx`(UI ThemePack + Code & Terminal Palette + customizer trigger), and`theme-customizer.tsx`(desktop non-modal`Sheet`/ mobile modal`Sheet` with transient draft preview & WCAG contrast check). |
| `preview/` | Isolated `/preview/<slug>` iframe document (`frame.tsx`), first-class multi-surface `ViewportSandbox` (`sandbox.tsx`: `Desktop | Tablet 768px | Mobile 390×844`), and same-origin `postMessage`+`storage` live state sync (`sync.ts`). |
| `entries/` | Declarative documentation views (`renderer.tsx` + `foundations/`, `components/`, `blocks/`, `layouts/`), including `Introduction` Bento grid and `Code & Terminal` live OKLCH/ANSI/Shiki/CodeMirror specimen. |
| `i18n/` | Standalone EN + `zh-CN` 1:1 parity resources (`resources/en.ts`, `resources/zh-CN.ts`, `index.test.ts`). |

## Hard Restrictions

- **Workspace boundary**: Import ONLY `@maltor/ui` (`@maltor/ui/*`) from the workspace. Zero `@maltor/contract`, `@maltor/web`, `@maltor/daemon`, `@maltor/desktop`, `@maltor/agents`, `@maltor/process`, `msw`, or `node:*` imports under `src/`.
- **Semantic tokens & pure `oklch` CSS**: Enforce `outtrue/semantic-tokens-only`, `outtrue/no-theme-overrides`, `outtrue/no-inline-style`, `outtrue/no-template-classname`, and `pnpm css:check`. Use `font-sans` and `font-mono` only — never hardcode font-family names in JSX/TSX.
- **Semantic paths**: Follow `{slice}/{sub-capability?}/{variant?}/{leaf}` and avoid colliding with `@maltor/ui/components/ui/*` primitive filenames.

## References

- [Theme Architecture (`theme.md`)](../../packages/ui/docs/theme.md)
- [Design System Charter](../../specs/DESIGN.md)
- [`@maltor/ui` Rules](../../packages/ui/AGENTS.md)
- [UI Workflow](../../.agents/skills/ui-workflow/SKILL.md)
