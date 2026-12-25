# `packages/ui` (`@maltor/ui`)

## Role

Zero-workspace-dependency, pure presentational design system package (Foundations, Primitives, Components, Blocks, and Layouts) exported directly as TypeScript/CSS source for Vite/bundler-native consumption across Maltor UI apps (`@maltor/web`, `@maltor/design-system`).

## Directory Blueprint (`packages/ui/src/`)

| Path | Layer | Ownership & Rules |
| --- | --- | --- |
| `styles/` | Foundations | `globals.css` and `prose.css`: single source of truth for Tailwind v4 `@theme inline`, per-OS desktop UI scale (`13px` macOS / `14px` Win-Linux via `html[data-platform]`), `0.5px` `--hairline` border weakening, unified Scheme A desktop focus policy (`--focus-ring` 75% `--ring`, `--focus-ring-destructive` 75% `--destructive`, invariant `1.5px` zero-overflow inset strokes via `box-shadow` instead of `outline`, filled-button inner background separator keyed on `data-button=""`, flush switch ring, `[data-focus-tier="ambient"]` zero-ring work surfaces, `3px * scale(0.5)` centered pane-splitter `::before`), non-circular `--app-font-sans` / `--app-font-mono` preset mappings (native OS system stacks by default, `0 KB` first-paint web font load) + `--app-prose-size` / `--app-code-size` size tokens + `--diffs-font-*` Shadow DOM typography bindings, restrained desktop motion tokens + 1-frame `html[data-theme-switching="true"]` transition suppression, pure `oklch(...)` 3-tier light/dark UI tokens (`29` public ThemePack keys + `3` internal derived vars `--sidebar-hover`, `--primary-text`, `--sidebar-accent-unfocused`), and full GFM `.maltor-prose` typography. |
| `fonts/` | Foundations | Independent UI & Prose (`Sans`) and Code & Terminal (`Mono`) font preset + content size system (`types.ts`, `presets.ts`, `loader.ts`, `store.ts`, co-located `store.test.ts`; exported via `./fonts/*` with no barrel `index.ts` and no font-pair presets). Defaults both Sans and Mono to `"system"` (`0 KB` initial font payload), persists to `maltor.fontPreferences.v1`, applies `data-font-*`, `data-code-ligatures`, `data-prose-size` (`13–16`, default `14`), and `data-code-size` (`12–16`, default `13`) synchronously, and lazy-loads all Fontsource presets (`inter`, `jetbrains-mono`, `geist`, `geist-mono`, `ibm-plex-sans`, `ibm-plex-mono`) on demand. |
| `motion/` | Foundations | Declarative motion presets (`presets.ts`: durations, ease-out curve, zero-bounce springs) and root `<MotionProvider>` (`provider.tsx`: async `LazyMotion` loading `domMax` from `features.ts` + `MotionConfig reducedMotion="user"`). Exported via `./motion/presets` and `./motion/provider` (no barrel `index.ts`). |
| `theme/` | Foundations | Declarative UI `MaltorThemePack` engine + unified Shiki built-in code/diff/terminal theme bridge (`types.ts`, `catalog.ts`, `schema.ts`, `color-math.ts`, `contrast.ts`, `code-themes.ts`, `terminal.ts`, `store.ts`, `index.ts`, co-located tests). Supports strict 29-key `oklch(...)` UI validation (+ `3` internal derived vars), CSS Color 4 gamut reduction, body/muted/status WCAG AA (`>= 4.5:1`) text contrast verification, curated lazy-loaded Shiki built-in light/dark pairs (`github`, `vitesse`, `catppuccin`, `rose-pine`) with legacy `"default"` → `"github"` migration, `resolveTerminalTheme()` extracting `terminal.*`/`editor.*` colors from Shiki theme JSON with deterministic fallback, 1-frame `data-theme-switching` smear suppression, transient non-persisted draft previews (`applyTransientThemeState` / `clearTransientThemeState` / `reloadFromStorage`), and `setSystemDarkOverride()` (accepts `boolean` or `null`) for the desktop shell's OS dark-mode override. Primary defaults to theme blue `#1874DA` (`oklch(0.565 0.176 255.4)`); no accent catalog module. |
| `lib/utils.ts` | Foundations | Pure class composition helper (`cn`). |
| `hooks/` | Foundations | Small shared React hooks (`use-highlighted-code`, `use-merged-ref`, `use-size-morph`) exported via `./hooks/*`. |
| `components/ui/` | Primitives | Official `shadcn` (`base-nova`, Base UI) primitives plus Hugeicons-based controls (`@hugeicons/*`) and chat/number primitives (`kbd`, `message-scroller`, `message`, `bubble`, `marker`, `trace`, `attachment`, `collapsible`, `number-flow.tsx` wrapping `@number-flow/react`). Initialized via `shadcn add <component>` using `@maltor/ui/*` monorepo self-referencing; owned by `@maltor/ui` and freely editable directly in `src/components/ui/*.tsx` when needed for desktop feel, styling, or behavior. |
| `components/` | Components | Domain-agnostic composite components built strictly on `components/ui/` (`segmented-control.tsx`, `color-chip.tsx`). Use standard `<Tooltip>` + `<Button>` (+ `<Kbd>`) for icon buttons instead of wrapper abstractions. |
| `blocks/{slice}/` | Blocks | Pure-Props, high-craft product capability blocks: `blocks/composer/composer.tsx` (1:1 ADE Composer with `composer-controls.tsx`, `composer-menu.tsx`, `effort-fill.tsx`), `blocks/chat/*` (approval/question cards, assistant turn, timeline, subagent card, task plan), lazy `@pierre/diffs` + Shiki `blocks/code/{code-block,diff-view,file-viewer}.tsx`, and lazy Streamdown + Shiki/Mermaid/KaTeX/CJK `blocks/markdown/markdown.tsx` (controlled local `file://` file badge via `onFileOpen`, strict `rehype-harden` default policy, Base UI link safety dialog). All copy/labels/themes are passed via typed props; zero i18n or store coupling. |
| `layouts/` | Layouts | Pure-slot spatial shells: `workspace-shell.tsx` (explicit 4-mode `ShellChrome`: `mac-desktop`, `windows-desktop`, `linux-desktop`, `web`; `44px` physical titlebar lock; `248px` borderless recessed sidebar with `x = 16px` identity redline), `sidebar-rail.tsx` (roving tabindex with nested active preservation), `desktop-panes.tsx`, `compact-shell.tsx` (narrow `< 768px` fallback). |

## Hard Restrictions

- **Zero workspace dependencies**: `@maltor/ui` is parallel-decoupled and MUST NOT import `@maltor/contract`, `@maltor/process`, `@maltor/agents`, or any `apps/*` package.
- **Pure presentational boundary**: Zero `i18next`, `react-i18next`, `zustand`, `@tanstack/*`, `@orpc/*`, `msw`, `electron`, `drizzle-orm`, or `node:*` imports under `src/`.
- **One-way layers**: Strictly enforce `components/ui -> components -> blocks -> layouts` (`outtrue/one-way-imports`).
- **`base-nova` primitives (`src/components/ui/`)**:
  - Primitives are owned by `@maltor/ui` — edit `src/components/ui/*.tsx` directly whenever fixing root causes (hover states, sizing, focus, layout, desktop feel) is cleaner than downstream overrides.
  - Newly added primitives do **not** require a showcase entry in `apps/design-system` (zero showcase catalog tax); upstream primitives live in `apps/design-system/src/fixtures/primitives/overview.fixture.tsx` and Maltor-authored components/blocks/layouts are auto-discovered from `apps/design-system/src/fixtures/<group>/*.fixture.tsx`.
  - `oxlint.config.ts` enforces zero `@radix-ui/*` / `lucide-react` / `@ai-sdk/*` imports in `src/components/ui/**` inside `pnpm check` (use Base UI + `@hugeicons/*`).
  - Wrap `<SelectItem>` inside `<SelectGroup>` within `<SelectContent>` for consistent Base UI select list grouping.
- **Semantic paths**: Follow `{slice}/{sub-capability?}/{variant?}/{leaf}` inside `blocks/` and `theme/`. Never duplicate a `components/ui/*` filename outside `components/ui/`.
- **Semantic tokens & pure `oklch` CSS**: Outside `src/components/ui/`, forbid raw Tailwind palettes (`outtrue/semantic-tokens-only`) and ad-hoc `dark:*` color overrides (`outtrue/no-theme-overrides`). All CSS color literals must be pure `oklch(...)`.

## References

- [Theme Architecture (`theme.md`)](./docs/theme.md)
- [Design System Charter](../../specs/DESIGN.md)
- [ADR 001: Monorepo Package Boundaries](../../docs/adrs/001-monorepo-package-boundaries.md)
- [Semantic Paths](../../.agents/skills/semantic-paths/SKILL.md)
