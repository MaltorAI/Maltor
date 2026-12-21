# ADR 001: Monorepo Package Boundaries

- **Status**: Accepted

## Context

Maltor combines deployable app shells (`apps/*`) with shared stateless capabilities (`packages/*`). Without clear boundaries, monorepos either collapse into a tangled bundle leaking Node/native dependencies into client builds, or fracture into dozens of domain packages that slow down cross-cutting iteration.

## Decision

1. **App shells vs. bounded capability packages**: Keep runnable/deployable shells under `apps/*` (such as `@maltor/daemon`, `@maltor/web`, `@maltor/desktop`, and internal UI workbenches like `@maltor/design-system`) and stateless, domain-agnostic shared capabilities under `packages/*` (`@maltor/contract`, `@maltor/process`, `@maltor/agents`, `@maltor/ui`). Business domains remain co-located vertical slices inside `apps/*` and never become npm packages (rejecting fine-grained per-domain packages).
2. **Decoupling invariants (exact allowlists enforced mechanically by `oxlint.config.ts`)**:
   - **Zero cross-app imports**: `apps/*` never import from each other. Client/UI apps may depend only on client-safe shared `packages/*` (such as contract schemas or stateless presentational UI primitives/blocks), never on Node/native runtime packages (`@maltor/process`, `@maltor/agents`).
   - **Parallel-decoupled capability packages**: `packages/*` have **zero dependency edges between each other** (for example, neither `@maltor/agents` nor `@maltor/ui` may depend on `@maltor/contract` or any sibling capability package); consuming `apps/*` wire them together at their own composition boundary (`@maltor/daemon` injects `ProcessSpawner` and translates substrate events; UI apps bind domain state/i18n to `@maltor/ui` props).
   - **Runtime isolation**: `@maltor/process` uses Node built-ins only; `@maltor/agents` stays stateless (zero `node-pty`, zero SQLite, zero hardcoded home paths); `@maltor/ui` stays pure presentational (zero workspace deps, zero Node/Electron/store/router/i18n runtime coupling).
3. **Daemon layering**: Separate composition wiring, domain features (depending on ports rather than concrete adapters or peer feature internals), and infrastructure adapters; enforce exact per-package and per-path allowlists mechanically in `oxlint.config.ts` (the single executable source of truth).
4. **Minimal tooling**: Use `pnpm` workspaces (`catalog:`) and a single root `pnpm check` gate (rejecting Turborepo, Nx, and Makefile).

## Consequences

- Compile-time and lint-time isolation between contracts, process supervision, stateless drivers, and stateful daemon logic without domain-package sprawl.
- Vertical features iterate quickly while internal layouts can refactor freely without rewriting architecture docs.

## Revisit Triggers

- Extract a new package under `packages/*` only when independent isolation or reuse outside `@maltor/daemon` (or a second frontend outside `@maltor/web`) is concretely proven.
- Add a task runner only if cross-package build/test fan-out exceeds `pnpm` execution budgets.
