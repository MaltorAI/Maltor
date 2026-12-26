# ADR 001: Hybrid Bounded Monorepo

- **Status**: Accepted

## Context

Maltor needs a Rust/Tauri runtime (daemon core, agent drivers, process/PTY supervision) alongside a React web/desktop workbench and an Expo mobile client. Mixing runtimes freely produces dependency leaks and duplicated domain packages; splitting into separate repositories stalls contract evolution across the Rust runtime and TypeScript clients.

## Decision

1. **Hybrid single-repository workspace**:
   - **Cargo workspace** (`Cargo.toml`) owns the runtime and desktop shell: capability and core crates `crates/{contract,process,agents,daemon-core}` and apps `apps/{daemon,desktop}`.
   - **`pnpm` workspace** (`pnpm-workspace.yaml`) owns clients and UI: capability packages `packages/{contract,ui}` and apps `apps/{web,mobile,design-system}`.
   - Business domains stay vertical slices inside `apps/*` and never become standalone packages.
2. **Decoupling invariants**:
   - **Zero cross-app imports**: `apps/*` never import from each other. Client apps depend only on client-safe shared packages (`@maltor/contract`, `@maltor/ui`), never on runtime crates.
   - **Parallel-decoupled capabilities**: `crates/{contract,process,agents}` have zero dependency edges between each other and are wired only by `crates/daemon-core`. Likewise `packages/{contract,ui}` have zero edges between each other; `@maltor/ui` stays pure presentational with zero workspace dependencies.
   - Stateless/runtime isolation: `crates/process` uses only Rust std + minimal OS bindings; `crates/agents` stays stateless (no SQLite, no hardcoded `~/.maltor` paths).
3. **Single quality gate**: One root `pnpm check` orchestrates `cargo fmt --check`, `cargo clippy -- -D warnings`, `cargo test`, contract codegen drift checking (`git diff --exit-code`), `oxfmt`, `oxlint --type-aware --type-check`, `knip`, and `vitest`. Reject Turborepo, Nx, and Makefile.
4. **Strangler transition**: Legacy TypeScript `packages/{process,agents}` and `apps/{daemon,desktop}` coexist temporarily until Rust parity cutover (`specs/RUST-TAURI-MIGRATION.md`).

## Consequences

- One reviewable repository for runtime, clients, and generated contracts; contract drift is caught at the gate.
- Cargo and pnpm toolchains coexist; contributors need both installed for full `pnpm check`.
- Cross-language dependency boundaries are enforced by Cargo's dependency graph, `oxlint.config.ts` allowlists, and workspace layout rather than a single linter.

## Revisit Triggers

- Extract a new crate or package only when independent isolation or reuse outside the current apps is concretely proven.
- Add a task runner only if cross-workspace build/test fan-out exceeds Cargo + pnpm execution budgets.
