# `apps/design-system` (`@maltor/design-system`)

Lightweight, English-only, auto-discovered Fixture Workbench (`pnpm dev:design`, `127.0.0.1:14311`, `Apache-2.0`) consuming `@maltor/ui` only inside Maltor's Γ-frame shell (`Grid` + isolated iframe `Focus` stage across Desktop / Tablet / Mobile viewports).

## Hard Rules

1. **Workspace & runtime boundary**: Import ONLY `@maltor/ui` (`@maltor/ui/*`). Zero `@maltor/contract`, sibling `apps/*`, `i18next`, `zustand`, `msw`, or `node:*` imports under `src/`.
2. **Zero manual registry**: Fixtures are auto-discovered strictly from `src/fixtures/<group>/<name>.fixture.tsx` via `import.meta.glob`. Never reintroduce a manual catalog registry or i18n dictionary.
3. **Minimal chrome & pure `oklch` tokens**: Keep workbench chrome icon-first with Tooltips; place CJK/overflow stress cases directly in fixture data; enforce `outtrue/semantic-tokens-only`, `outtrue/no-theme-overrides`, and `outtrue/no-template-classname`.

## References

- [Theme Architecture (`theme.md`)](../../packages/ui/docs/theme.md)
- [`@maltor/ui` Rules](../../packages/ui/AGENTS.md)
