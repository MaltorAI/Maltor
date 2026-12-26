---
name: semantic-paths
description: Screaming Architecture naming grammar and path rules for directories and source files across crates/*, apps/*, and packages/*. Use when creating, moving, or naming modules.
---

# Semantic Paths (Screaming Architecture)

Name directories and modules across `crates/*`, `apps/*`, and `packages/*` by domain capability so every path reads like an architectural sentence.

## Core Grammar

Inside any crate or package's capability, feature, or domain root, every module path must parse as:

`{slice}/{sub-capability?}/{variant?}/{leaf}`

- `slice` — top-level business or runtime capability (`hosts`, `threads`, `runs`, `theme`, `auth`, `sqlite`, `pty`).
- `sub-capability` *(optional)* — bounded concept inside the slice (`approvals`, `worktrees`, `theme-packs`, `composer`).
- `variant` *(optional)* — real provider, channel, actor, protocol, or implementation face (`acp_v1` / `acp-v1`, `codex`, `claude`, `sqlite`, `ws`).
- `leaf` — single use case, role, or concept (`store.ts`, `schema.ts`, `page.tsx`, `pool.rs`, `framer.rs`). Use `kebab-case` in TypeScript (`packages/*`, `apps/*`) and `snake_case` in Rust (`crates/*`, `apps/{daemon,desktop}`).

## Hard Rules

1. **No parent-echo prefixes**: Never repeat an ancestor folder name in the leaf (`hosts/store.ts`, `diagnostics/page.tsx`, `pty/pool.rs`; never `hosts/host-store.ts`, `diagnostics/diagnostics-page.tsx`, `pty/pty_pool.rs`).
2. **No junk-drawer or UI-widget noise names**: Forbid `helpers.*`, `utils.*`, `misc.*`, `common.*`, `*-manager.*`, `*-panel.tsx`, `*-showcase.tsx` when a concrete domain concept exists.
3. **Toolchain & compiler container compatibility**:
   - **Rust (`crates/*`, `apps/{daemon,desktop}`)**: Keep Cargo/rustc entrypoints (`lib.rs`, `main.rs`, `mod.rs`, `build.rs`, `tests/`) intact and apply the grammar to all domain/adapter modules inside `src/` and `tests/`.
   - **TypeScript/React (`packages/*`, `apps/*`)**: Keep required framework/linter containers (`components/ui/*` managed by `shadcn` CLI, `components/`, `blocks/`, `layouts/`, `features/`, `pages/`, `test/{integration,conformance,chaos}/`) intact. In React packages governed by `outtrue/no-duplicate-primitives`, never give a non-primitive `.tsx` file the exact filename of a `components/ui/*` primitive (`button.tsx`, `card.tsx`, `input.tsx`, `badge.tsx`, etc.).
4. **Co-located tests**: Place `<leaf>.test.ts(x)` directly beside `<leaf>.ts(x)` in TypeScript, and unit `#[cfg(test)] mod tests` inline (or `<leaf>_test.rs` beside `<leaf>.rs`) in Rust, with multi-module integration tests under `tests/`.
