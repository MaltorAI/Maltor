# `packages/ui` (`@maltor/ui`)

## Role

Zero-workspace-dependency, pure presentational `L0–L4` design system package exported directly as TypeScript/CSS source for Vite/bundler-native consumption across Maltor UI apps (`@maltor/web`, `@maltor/design-system`).

## Directory Blueprint (`packages/ui/src/`)

| Path | Layer | Ownership & Rules |
| --- | --- | --- |
| `styles/` | `L0` | `globals.css` and `prose.css`: single source of truth for Tailwind v4 `@theme inline`, Streamdown `@source` scanning (`streamdown/dist/*.js` + `@streamdown/*/dist/*.js`), first-paint `@fontsource-variable/inter/opsz.css` + `@fontsource-variable/jetbrains-mono`, non-circular `--app-font-sans` / `--app-font-mono` preset mappings + `--app-prose-size` / `--app-code-size` size tokens + `--diffs-font-*` Shadow DOM typography bindings, `--duration-*` / `--ease-*` motion tokens + 1-frame `html[data-theme-switching="true"]` transition suppression, pure `oklch(...)` light/dark UI tokens, and full GFM `.maltor-prose` typography with `overflow-wrap: anywhere` long-URL protection and `border-collapse: separate` rounded/scrollable tables harmonized with Streamdown. |
| `fonts/` | `L0` | Independent UI & Prose (`Sans`) and Code & Terminal (`Mono`) font preset + content size system (`types.ts`, `presets.ts`, `loader.ts`, `store.ts`, co-located `store.test.ts`; exported via `./fonts/*` with no barrel `index.ts` and no font-pair presets). Decoupled from `theme/`, persists to `maltor.fontPreferences.v1`, applies `data-font-*`, `data-code-ligatures`, `data-prose-size` (`13–16`, default `14`), and `data-code-size` (`12–16`, default `13`) synchronously, and lazy-loads non-default Fontsource presets on demand. |
| `motion/` | `L0` | Declarative motion presets (`presets.ts`: durations, ease-out curve, zero-bounce springs, press scale) and root `<MotionProvider>` (`provider.tsx`: `LazyMotion features={domMax} strict` + `MotionConfig reducedMotion="user"`). Exported via `./motion/presets` and `./motion/provider` (no barrel `index.ts`). |
| `theme/` | `L0` | Declarative UI `MaltorThemePack` engine + unified Shiki built-in code/diff/terminal theme bridge (`types.ts`, `catalog.ts`, `schema.ts`, `color-math.ts`, `contrast.ts`, `code-themes.ts`, `terminal.ts`, `store.ts`, `index.ts`, co-located tests). Supports strict 44-key `oklch(...)` UI validation, CSS Color 4 gamut reduction, `base-nova` `dark:bg-input/30` & `/50` and 6-surface focus-ring WCAG AA contrast verification, curated lazy-loaded Shiki built-in light/dark pairs (`github`, `vitesse`, `catppuccin`, `rose-pine`) with legacy `"default"` → `"github"` migration, `resolveTerminalTheme()` extracting `terminal.*`/`editor.*` colors from Shiki theme JSON with deterministic fallback, 1-frame `data-theme-switching` smear suppression, and transient non-persisted draft previews (`applyTransientThemeState` / `clearTransientThemeState` / `reloadFromStorage`). |
| `lib/utils.ts` | `L0` | Pure class composition helper (`cn`). |
| `components/ui/` | `L1` | Official `shadcn` (`base-nova`, Base UI) primitives only (including chat primitives `message-scroller`, `message`, `bubble`, `marker`, `trace`, `attachment`, `collapsible`). Managed via `pnpm --filter @maltor/ui exec shadcn add <component>` using `@maltor/ui/*` monorepo self-referencing (zero `@/*` collision with consuming apps). Keep primitives pure upstream unless a deliberate project extension is required. |
| `components/` | `L2` | Domain-agnostic composite components built strictly on `components/ui/` (for example `segmented-control.tsx`, `color-chip.tsx`). |
| `blocks/{slice}/` | `L3` | Pure-Props, high-craft product capability blocks (for example `blocks/composer/tray-well.tsx`, lazy `@pierre/diffs` + Shiki `blocks/code/{code-block,diff-view}.tsx`, and lazy Streamdown + Shiki/Mermaid/KaTeX/CJK `blocks/markdown/markdown.tsx` with streaming `animated`/`caret` pure props, controlled local `file://` badge buttons via `onFileOpen`, strict `rehype-harden` defaults, and Base UI link-safety dialog). All copy/labels/themes are passed via typed props; zero i18n or store coupling. |
| `layouts/` | `L4` | Pure-slot spatial shells (for example `layouts/app-shell.tsx`). |

## Hard Restrictions

- **Zero workspace dependencies**: `@maltor/ui` is parallel-decoupled and MUST NOT import `@maltor/contract`, `@maltor/process`, `@maltor/agents`, or any `apps/*` package.
- **Pure presentational boundary**: Zero `i18next`, `react-i18next`, `zustand`, `@tanstack/*`, `@orpc/*`, `msw`, `electron`, `drizzle-orm`, or `node:*` imports under `src/` (`packages/ui/scripts/**` may use only `node:fs`, `node:path`, `node:process`, and `node:url`).
- **One-way layers**: Strictly enforce `components/ui -> components -> blocks -> layouts` (`outtrue/one-way-imports`).
- **Upstream primitives & `@maltor-extension` hygiene rule**:
  - Any deliberate Maltor modification on top of upstream `shadcn base-nova` MUST carry an inline `// @maltor-extension <id>: <why>` tag right next to the change with a unique `<id>` per primitive file.
  - Newly added primitives or extensions do **not** require a showcase entry in `apps/design-system` (zero showcase catalog tax); upstream primitives live in `apps/design-system/src/fixtures/primitives/overview.fixture.tsx` and Maltor-authored components/blocks/layouts are auto-discovered from `apps/design-system/src/fixtures/<group>/*.fixture.tsx`.
  - Root conformance test `scripts/ui-primitives-sync.test.ts` enforces zero `@radix-ui/*` / `lucide-react` / `@ai-sdk/*` imports in `src/components/ui/*.tsx`, valid `// @maltor-extension <id>: <why>` syntax & per-file uniqueness, and fixture workbench invariants inside `pnpm check`.
  - Before running `shadcn add --overwrite`, grep `// @maltor-extension` in `src/components/ui/` so project extensions are deliberately re-applied and verified.
  - Upstream `base-nova` `Select` puts `p-1` concentric padding on `SelectGroup` (not `SelectPrimitive.List`); always wrap `<SelectItem>` inside `<SelectGroup>` within `<SelectContent>`.
- **Semantic paths**: Follow `{slice}/{sub-capability?}/{variant?}/{leaf}` inside `blocks/` and `theme/`. Never duplicate a `components/ui/*` filename outside `components/ui/`.
- **Semantic tokens & pure `oklch` CSS**: Outside `src/components/ui/`, forbid raw Tailwind palettes (`outtrue/semantic-tokens-only`) and ad-hoc `dark:*` color overrides (`outtrue/no-theme-overrides`). All CSS color literals must be pure `oklch(...)` verified by `pnpm css:check`.

## References

- [Theme Architecture (`theme.md`)](./docs/theme.md)
- [Design System Charter](../../specs/DESIGN.md)
- [ADR 001: Monorepo Package Boundaries](../../docs/adrs/001-monorepo-package-boundaries.md)
- [Semantic Paths](../../.agents/skills/semantic-paths/SKILL.md)
