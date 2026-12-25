# Architectural Decision Records (ADRs)

Write an ADR only for cross-cutting, hard-to-reverse structural tradeoffs with explicit rejected alternatives; keep each record concise, state durable principles over volatile paths or counts, and supersede published ADRs by appending a new record (`Superseded by ADR NNN`).

## Index

- [001-monorepo-package-boundaries.md](./001-monorepo-package-boundaries.md) — app shells vs. bounded stateless capability packages, parallel decoupling, daemon layering, and minimal workspace tooling.
- [002-desktop-and-runtime.md](./002-desktop-and-runtime.md) — Electron 45 + Node 24 (`node:sqlite`), `utilityProcess.fork()`, single C++ addon rule, and `pnpm deploy` packaging.
- [003-multi-host-shell-and-auth.md](./003-multi-host-shell-and-auth.md) — three-tier decoupled delivery, concurrent `HostConnectionPool`, `hostId`-scoped state, and security boundaries.
- [004-client-surface-separation.md](./004-client-surface-separation.md) — Desktop/Wide-Screen Web Workbench vs. planned native Mobile Companion (`apps/mobile`), shared protocol semantics only.
