# `packages/ui` (`@maltor/ui`)

Zero-workspace-dependency, pure presentational design system (`Apache-2.0`) exported as TypeScript/CSS source for `@maltor/web` and `@maltor/design-system`: `styles/`, `fonts/`, `motion/`, `theme/`, `hooks/`, `components/ui/` (Base UI `shadcn` `base-nova` primitives), `components/`, `blocks/{slice}/`, and `layouts/`. Source files and `semantic-paths` are the source of truth for implementation details.

## Hard Rules

1. **Zero workspace & runtime coupling**: Never import `@maltor/*` sibling packages, `apps/*`, `i18next`, `react-i18next`, `zustand`, `@tanstack/*`, `@orpc/*`, `msw`, `electron`, `@tauri-apps/*`, or `node:*` under `src/`. Pass all copy, callbacks, and state via typed props.
2. **One-way layers**: Strictly enforce `components/ui -> components -> blocks -> layouts` (`outtrue/one-way-imports`).
3. **Owned `base-nova` primitives (`src/components/ui/`)**:
   - Initialize via `pnpm --filter @maltor/ui exec shadcn add <component>`, using Base UI `render` prop (never Radix `asChild`) and `@hugeicons/*` (zero `@radix-ui/*`, `lucide-react`, or `@ai-sdk/*`).
   - Primitives are owned by `@maltor/ui`: edit `src/components/ui/*.tsx` directly whenever fixing a root cause (sizing, focus, hover, desktop feel) is cleaner than downstream CSS overrides.
   - Wrap `<SelectItem>` inside `<SelectGroup>` within `<SelectContent>`. New primitives require zero manual catalog entry in `apps/design-system`.
4. **Semantic tokens & pure `oklch` CSS**: Outside `src/components/ui/`, forbid raw Tailwind color palettes (`outtrue/semantic-tokens-only`) and `dark:*` color overrides (`outtrue/no-theme-overrides`). All CSS color literals must use `oklch(...)`.
5. **Semantic paths**: Follow [`.agents/skills/semantic-paths/SKILL.md`](../../.agents/skills/semantic-paths/SKILL.md) and never duplicate a `components/ui/*` filename outside `components/ui/`.

## References

- [Theme Architecture (`theme.md`)](./docs/theme.md)
- [ADR 001: Hybrid Bounded Monorepo](../../docs/adrs/001-monorepo-package-boundaries.md)
