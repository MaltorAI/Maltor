# `packages/ui` (`@maltor/ui`)

Zero-workspace-dependency presentational design system (`Apache-2.0`) exported as TS/CSS source for `@maltor/web` and `@maltor/design-system`.

## Hard Rules

1. **Zero coupling**: Never import `@maltor/*`, `apps/*`, `i18next`, `zustand`, `@tanstack/*`, `msw`, `@tauri-apps/*`, or `node:*` under `src/`. Pass state and copy via props.
2. **Layer order**: Enforce `components/ui -> components -> blocks -> layouts` (`outtrue/one-way-imports`) and [semantic-paths](../../.agents/skills/semantic-paths/SKILL.md).
3. **Owned Base UI primitives (`src/components/ui/`)**: Add via `pnpm --filter @maltor/ui exec shadcn add <component>`; use Base UI `render` prop (no Radix `asChild`) and `@tabler/icons-react` (zero `@radix-ui/*`, `lucide-react`, `@hugeicons/*`, `@ai-sdk/*`). Edit `src/components/ui/*.tsx` directly when fixing a root cause is cleaner than overrides. Wrap `<SelectItem>` in `<SelectGroup>`.
4. **Pure `oklch` tokens**: Outside `src/components/ui/`, forbid raw Tailwind palettes (`outtrue/semantic-tokens-only`) and `dark:*` overrides (`outtrue/no-theme-overrides`). All CSS color literals use `oklch(...)`.

## References

- [Theme Architecture](./docs/theme.md) · [Motion Standard](./docs/motion.md) · [ADR 001](../../docs/adrs/001-monorepo-package-boundaries.md)
