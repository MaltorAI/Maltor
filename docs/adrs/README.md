# Architectural Decision Records (ADRs)

Numbered records documenting Maltor's structural and runtime decisions.

## Index

- [001-monorepo-4-packages.md](./001-monorepo-4-packages.md) — 4-package monorepo layout, daemon internal boundaries, and build/task runner policy.
- [002-desktop-and-runtime.md](./002-desktop-and-runtime.md) — Electron 45 + Node 24 (`node:sqlite`), `utilityProcess.fork()`, single C++ addon rule, and `pnpm deploy` packaging.
- [003-multi-host-shell-and-auth.md](./003-multi-host-shell-and-auth.md) — three-tier decoupled delivery, concurrent `HostConnectionPool`, `hostId`-scoped state, and security boundaries.
