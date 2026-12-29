---
name: semantic-paths
description: Universal Screaming Architecture naming grammar for directories and source files across the entire repository. Use when creating, moving, or naming modules.
---

# Semantic Paths

Name directories and source files across the entire repository by domain capability so every path reads like an architectural sentence:

`{slice}/{sub-capability?}/{variant?}/{leaf}`

- `slice` — top-level domain or runtime capability (`hosts`, `threads`, `runs`, `theme`, `auth`, `sqlite`, `pty`).
- `sub-capability` *(optional)* — bounded concept inside the slice (`approvals`, `worktrees`, `composer`).
- `variant` *(optional)* — protocol, channel, or adapter face (`acp`, `codex`, `claude`, `ws`).
- `leaf` — single role or concept (`store`, `schema`, `page`, `pool`, `framer`), using each language's idiomatic file casing.

## Hard Rules

1. **No parent-echo prefixes**: Never repeat an ancestor folder name in the leaf (`pty/pool.*`, `hosts/store.*`; never `pty/pty-pool.*`, `hosts/host-store.*`).
2. **No junk-drawer names**: Forbid `helpers.*`, `utils.*`, `misc.*`, `common.*`, `*-manager.*`, `*-panel.*`, `*-showcase.*` when a concrete domain concept exists.
3. **Standard containers stay intact**: Preserve compiler/framework entrypoints and layer roots (`lib.rs`, `main.rs`, `mod.rs`, `build.rs`, `index.ts`, `components/ui/*`, `components/`, `blocks/`, `layouts/`, `features/`, `pages/`, `tests/`, `test/{integration,conformance,chaos}/`) and apply the grammar inside them. Never duplicate a `components/ui/*` primitive filename elsewhere in UI packages.
4. **Co-located unit tests**: Keep unit tests beside (or inline within) their module; put multi-module suites in `tests/` or `test/{integration,conformance,chaos}/`.
