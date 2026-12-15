# ADR 001: 4-Package Monorepo and Internal Daemon Boundaries

- **Status**: Accepted

## Context

Maltor needs a shared contract layer between a Node daemon, a React Web/Mobile UI, and an Electron desktop shell. Splitting into 10–15 fine-grained workspace packages early adds tsconfig project-reference churn, release/bundling overhead, and cross-package boilerplate before initial interfaces stabilize.

## Decision

1. **Keep 4 workspace packages**:
   - `packages/contract` (`@maltor/contract`)
   - `apps/daemon` (`@maltor/daemon`)
   - `apps/web` (`@maltor/web`)
   - `apps/desktop` (`@maltor/desktop`)
2. **Enforce strict package boundaries**: `apps/*` may depend only on `packages/contract`; cross-app imports are forbidden via `oxlint` rules.
3. **Enforce internal boundaries inside `apps/daemon/src/`**:
   - Split wiring under `compose/` per domain (no monolithic `compose.ts`).
   - `features/` depend on ports/interfaces only and never import concrete `infrastructure/` adapters or another feature's internals.
4. **No Turborepo, Nx, or Makefile**: Use `pnpm` workspaces (`catalog:` pinning) and a single root `pnpm check` script.

## Consequences

- Faster initial iteration with one shared contract boundary and zero cross-app coupling.
- Clear internal seams inside `apps/daemon` allow extracting packages later without rewriting feature logic.

## Revisit Triggers

- Extract `packages/acp` if a second independent runtime (outside `apps/daemon`) needs to embed Maltor's ACP driver pool.
- Extract `packages/ui` if a second independent frontend app (outside `apps/web`) needs Maltor's design system components.
- Add a task runner (e.g., Turborepo) only if build/test fan-out across packages exceeds single-host `pnpm` execution budgets.
