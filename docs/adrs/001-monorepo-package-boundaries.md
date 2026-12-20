# ADR 001: Monorepo Package Boundaries

- **Status**: Accepted

## Context

Maltor combines deployable app shells (`apps/*`) with shared stateless capabilities (`packages/*`). Without clear boundaries, monorepos either collapse into a tangled bundle leaking Node/native dependencies into client builds, or fracture into dozens of domain packages that slow down cross-cutting iteration.

## Decision

1. **App shells vs. bounded capability packages**: Keep deployable runtimes/UIs under `apps/*` (`@maltor/daemon`, `@maltor/web`, `@maltor/desktop`) and stateless reusable infrastructure under `packages/*` (`@maltor/contract`, `@maltor/process`, `@maltor/agents`). Business domains remain co-located vertical slices and never become npm packages (rejecting fine-grained per-domain packages).
2. **Decoupling invariants (enforced by `oxlint.config.ts`)**:
   - Zero cross-app imports; client shells (`@maltor/web`, `@maltor/desktop`) depend only on `@maltor/contract`.
   - Capability packages are parallel-decoupled with zero dependency edges between them (rejecting direct `@maltor/agents` -> `@maltor/contract` or `@maltor/process` links); `@maltor/daemon` injects `ProcessSpawner` and translates substrate events at its boundary.
   - `@maltor/process` uses Node built-ins only; `@maltor/agents` stays stateless (zero `node-pty`, zero SQLite, zero hardcoded home paths).
3. **Daemon layering**: Separate composition wiring, domain features (depending on ports rather than concrete adapters or peer feature internals), and infrastructure adapters; enforce exact path allowlists mechanically in `oxlint.config.ts`.
4. **Minimal tooling**: Use `pnpm` workspaces (`catalog:`) and a single root `pnpm check` gate (rejecting Turborepo, Nx, and Makefile).

## Consequences

- Compile-time and lint-time isolation between contracts, process supervision, stateless drivers, and stateful daemon logic without domain-package sprawl.
- Vertical features iterate quickly while internal layouts can refactor freely without rewriting architecture docs.

## Revisit Triggers

- Extract a new package under `packages/*` only when independent isolation or reuse outside `@maltor/daemon` (or a second frontend outside `@maltor/web`) is concretely proven.
- Add a task runner only if cross-package build/test fan-out exceeds `pnpm` execution budgets.
