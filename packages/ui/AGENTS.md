# `packages/ui` (`@maltor/ui`)

## Role

Zero-workspace-dependency, pure presentational `L0–L4` design system package exported directly as TypeScript/CSS source for Vite/bundler-native consumption across Maltor UI apps (`@maltor/web`, `@maltor/design-system`).

## Directory Blueprint (`packages/ui/src/`)

| Path | Layer | Ownership & Rules |
| --- | --- | --- |
| `styles/globals.css` | `L0` | Single source of truth for Tailwind v4 `@theme inline`, first-paint `@fontsource-variable/inter/opsz.css` + `@fontsource-variable/jetbrains-mono`, non-circular `--app-font-sans` / `--app-font-mono` preset mappings + ligature rules, pure `oklch(...)` light/dark semantic tokens (3-step elevation, hairlines, 4×4 status families), and titlebar utilities. |
| `fonts/` | `L0` | V1 official 4-preset font system (`types.ts`, `presets.ts`, `loader.ts`, `store.ts`, co-located `store.test.ts`; exported via `./fonts/*` with no barrel `index.ts`). Decoupled from `theme/`, persists to `maltor.fontPreferences.v1`, applies `data-font-*` / `data-code-ligatures` synchronously, and lazy-loads non-default Fontsource presets on demand. |
| `theme/` | `L0` | Declarative `MaltorThemePack` engine (`types.ts`, `catalog.ts`, `schema.ts`, `store.ts`, `index.ts`, co-located `store.test.ts`). Strict whitelisted keys + single-line `oklch(...)` validation + clean inline-override teardown. |
| `lib/utils.ts` | `L0` | Pure class composition helper (`cn`). |
| `components/ui/` | `L1` | Official `shadcn` (`base-nova`, Base UI) primitives only. Managed via `pnpm --filter @maltor/ui exec shadcn add <component>` (use relative sibling imports so consuming apps never collide on `@/`). |
| `components/` | `L2` | Domain-agnostic composite components built strictly on `components/ui/`. |
| `blocks/{slice}/` | `L3` | Pure-Props, high-craft product capability blocks (for example `blocks/composer/tray-well.tsx`). All copy/labels are passed via typed props; zero i18n or store coupling. |
| `layouts/` | `L4` | Pure-slot spatial shells (for example `layouts/app-shell.tsx`). |

## Hard Restrictions

- **Zero workspace dependencies**: `@maltor/ui` is parallel-decoupled and MUST NOT import `@maltor/contract`, `@maltor/process`, `@maltor/agents`, or any `apps/*` package.
- **Pure presentational boundary**: Zero `i18next`, `react-i18next`, `zustand`, `@tanstack/*`, `@orpc/*`, `msw`, `electron`, `drizzle-orm`, or `node:*` imports under `src/` (`packages/ui/scripts/**` may use only `node:fs`, `node:path`, `node:process`, and `node:url`).
- **One-way layers**: Strictly enforce `components/ui -> components -> blocks -> layouts` (`outtrue/one-way-imports`).
- **Semantic paths**: Follow `{slice}/{sub-capability?}/{variant?}/{leaf}` inside `blocks/` and `theme/`. Never duplicate a `components/ui/*` filename outside `components/ui/`.
- **Semantic tokens & pure `oklch` CSS**: Outside `src/components/ui/`, forbid raw Tailwind palettes (`outtrue/semantic-tokens-only`) and ad-hoc `dark:*` color overrides (`outtrue/no-theme-overrides`). All CSS color literals must be pure `oklch(...)` verified by `pnpm css:check`.

## References

- [Design System Charter](../../specs/DESIGN.md)
- [ADR 001: Monorepo Package Boundaries](../../docs/adrs/001-monorepo-package-boundaries.md)
- [Semantic Paths](../../.agents/skills/semantic-paths/SKILL.md)
