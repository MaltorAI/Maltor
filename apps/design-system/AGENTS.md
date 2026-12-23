# `apps/design-system` (`@maltor/design-system`)

## Role

Lightweight, on-demand pre-web component & block verification workbench (`pnpm dev:design`, loopback `127.0.0.1:14311`, overridable via `MALTOR_DESIGN_PORT`). Consumes `@maltor/ui` only so visual parity with `@maltor/web`, live theme/font/size switching, motion choreography inspection, code/terminal palette inspection, and isolated `iframe` multi-surface (`Desktop | Tablet 768px | Mobile 390×844`) Block/Layout verification stay completely decoupled from `@maltor/web`'s production bundle. Adding new upstream `shadcn` primitives to `@maltor/ui` does **not** incur a mandatory showcase catalog or bilingual doc tax; future reusable settings/app UI belongs in `packages/ui/src/blocks/` and multi-feature end-to-end scenarios belong in `apps/web` `dev:mock`.

## Directory Blueprint (`apps/design-system/src/`)

| Path | Ownership & Rules |
| --- | --- |
| `main.tsx` / `app.tsx` | Pre-first-paint `themeStore` + `fontStore.initialize()` bootstrap (CSP-safe, zero inline HTML scripts), single root `<MotionProvider>` + `<Toaster>` + `<TooltipProvider>`, and switch between `/preview/*` isolated frames and the Geist-framed workbench shell. |
| `index.css` | Imports `@maltor/ui/styles/globals.css` and registers `@source "../../../packages/ui/src/**/*.{ts,tsx}"` for Tailwind v4 scanning. |
| `routing/` | History API router (`navigation.ts`, `query.ts`, `navigation.test.ts`) resolving `/` → `/introduction`, `/<slug>`, and `/preview/<slug>` with orthogonal `?__state`, `?__variant`, `?__break`, and `?__viewport` query contracts. No standalone `/themes` or `/fonts` pages. |
| `catalog/` | Declarative on-demand catalog (`schema.ts`, `registry.ts`, `registry.test.ts`) ordered as `Foundations` (including `Motion`), `Components` (curated showcase of `@maltor/ui` `base-nova` primitives and L2 composites `SegmentedControl` and `ColorChip`), `Blocks` (`Composer`, `Markdown`), `Layouts`, and reserved `Scenarios` (hidden when empty) — zero `L0–L5` internal labels in UI. Declares `origin`, consumed `tokens`, optional `coveredPrimitives`, and `maltorExtensions` (subset-checked against disk). |
| `doc/` | Geist-style documentation primitives (`page.tsx`, `section.tsx`) rendering entry hero (`origin` badge, read-only export path, consumed `tokens`, explicit `Maltor Extensions` box when present), `LiveCanvas`, `SpecTable`, and Prev/Next pagination (no `Copy Code` blocks). |
| `shell/` | `1220px` (`max-w-305`) hairline-framed architectural grid shell (`workbench.tsx`, `header.tsx`, `navigation-rail.tsx`) with `64px` sticky header (no `Search ⌘K`), `260px` sticky desktop rail, and mobile `Sheet` drawer. |
| `workbench/` | Global header settings controls that apply live in place: `appearance-toggle.tsx` (`SegmentedControl` `System | Light | Dark`), `font-popover.tsx`(independent Sans/Mono dropdowns + Prose/Code font sizes + ligatures toggle + Restore Defaults),`theme-popover.tsx`(UI ThemePack + Shiki Code & Terminal Theme + customizer trigger), and`theme-customizer.tsx`(desktop non-modal`Sheet`/ mobile modal`Sheet`with`ColorChip` OKLCH pickers, transient draft preview & WCAG contrast check). |
| `preview/` | Isolated `/preview/<slug>` iframe document (`frame.tsx`), unified single-frame multi-surface `ViewportSandbox` (`sandbox.tsx`: `SegmentedControl` `Desktop | Tablet 768px | Mobile 390×844`+ compact scenario controls in one top bar), and same-origin`postMessage`+`storage` live sync (`sync.ts`, including `proseFontSize`and`codeFontSize`). |
| `entries/` | Declarative documentation views (`renderer.tsx` + `foundations/`, `components/`, `blocks/`, `layouts/`): Foundations use Geist 3-column spec tables (`Example | Token / Class | Usage`), full GFM `.maltor-prose`, and cleanly separated Mono probes; Components stay canvas-first with tailored per-component copy and concise tables only where meaningful; Blocks/Layouts provide focused sandboxes (e.g. `Markdown`streaming animation/caret, incomplete syntax, controlled`file://` badges, and static local image verification). |
| `i18n/` | Standalone EN + `zh-CN` 1:1 parity resources (`resources/en.ts`, `resources/zh-CN.ts`, `index.test.ts`). |

## Hard Restrictions

- **Workspace boundary**: Import ONLY `@maltor/ui` (`@maltor/ui/*`) from the workspace. Zero `@maltor/contract`, `@maltor/web`, `@maltor/daemon`, `@maltor/desktop`, `@maltor/agents`, `@maltor/process`, `msw`, or `node:*` imports under `src/`.
- **Lightweight subset integrity (no 100% primitive tax)**: Newly added `packages/ui/src/components/ui/*.tsx` primitives do **not** require a showcase entry in `src/catalog/registry.ts` unless isolated pre-web verification is needed. However, any `coveredPrimitives` or `maltorExtensions` entry declared in `src/catalog/registry.ts` MUST match an existing file and `// @maltor-extension <id>:` tag on disk. Enforced automatically by root `scripts/ui-primitives-sync.test.ts` inside `pnpm check`.
- **Semantic tokens & pure `oklch` CSS**: Enforce `outtrue/semantic-tokens-only`, `outtrue/no-theme-overrides`, `outtrue/no-inline-style`, `outtrue/no-template-classname`, and `pnpm css:check`. Use `font-sans` and `font-mono` only — never hardcode font-family names in JSX/TSX.
- **No boilerplate filler copy**: Keep documentation clear and factual — avoid generic template sentences across component entries and never add bloated spec tables to trivial single-purpose primitives (`Separator`, `ScrollArea`, `Tooltip`).
- **Semantic paths**: Follow `{slice}/{sub-capability?}/{variant?}/{leaf}` and avoid colliding with `@maltor/ui/components/ui/*` primitive filenames.

## References

- [Theme Architecture (`theme.md`)](../../packages/ui/docs/theme.md)
- [Design System Charter](../../specs/DESIGN.md)
- [`@maltor/ui` Rules](../../packages/ui/AGENTS.md)
- [UI Workflow](../../.agents/skills/ui-workflow/SKILL.md)
