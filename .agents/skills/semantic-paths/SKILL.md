---
name: semantic-paths
description: Screaming Architecture naming grammar and path rules for directories and source files across apps/* and packages/*. Use when creating, moving, or naming modules.
---

# Semantic Paths (Screaming Architecture)

Name directories and modules across `apps/*` and `packages/*` by domain capability so every path reads like an architectural sentence.

## Core Grammar

Inside any package's capability, feature, or domain root, every module path must parse as:

`{slice}/{sub-capability?}/{variant?}/{leaf}`

- `slice` — top-level business or runtime capability (`hosts`, `sessions`, `theme`, `auth`, `sqlite`, `pty`).
- `sub-capability` *(optional)* — bounded concept inside the slice (`approvals`, `worktrees`, `theme-packs`, `composer`).
- `variant` *(optional)* — real provider, channel, actor, protocol, or implementation face (`acp-v1`, `codex`, `sqlite`, `ws`, `tray-well`).
- `leaf` — single use case, role, or concept (`store.ts`, `schema.ts`, `page.tsx`, `inspector.tsx`, `pool.ts`).

## Hard Rules

1. **No parent-echo prefixes**: Never repeat an ancestor folder name in the leaf (`hosts/store.ts`, `diagnostics/page.tsx`, `pty/pool.ts`; never `hosts/host-store.ts`, `diagnostics/diagnostics-page.tsx`, `pty/pty-pool.ts`).
2. **No junk-drawer or UI-widget noise names**: Avoid `helpers.ts`, `misc.ts`, `common.ts`, `*-manager.ts`, `*-panel.tsx`, `*-showcase.tsx` when a domain concept exists.
3. **Toolchain & layer container compatibility**: Keep required framework/linter containers (`components/ui/*` managed by `shadcn` CLI, `components/`, `blocks/`, `layouts/`, `features/`, `pages/`, `test/{integration,conformance,chaos}/`) intact and apply the grammar inside them. In React packages governed by `outtrue/no-duplicate-primitives`, never give a non-primitive `.tsx` file the exact filename of a `components/ui/*` primitive (`button.tsx`, `card.tsx`, `input.tsx`, `badge.tsx`, etc.).
4. **Co-located tests**: Place `<leaf>.test.ts(x)` directly beside `<leaf>.ts(x)`.
