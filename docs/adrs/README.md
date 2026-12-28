# Architectural Decision Records (ADRs)

Write an ADR only for cross-cutting, hard-to-reverse structural tradeoffs with explicit rejected alternatives; keep each record concise, state durable principles over volatile paths or counts, and supersede published ADRs by appending a new record (`Superseded by ADR NNN`).

## Index

- [001-monorepo-package-boundaries.md](./001-monorepo-package-boundaries.md) — hybrid Cargo + pnpm bounded monorepo, zero cross-app imports, parallel-decoupled capabilities, and single `pnpm check` gate.
- [002-desktop-and-runtime.md](./002-desktop-and-runtime.md) — _(Superseded by [ADR 006](./006-electron-thin-shell-and-rust-sidecar.md))_ Tauri v2 desktop with in-process Rust `daemon-core`, `maltord` `embed-web` binary, storage/PTY/Git/secret adapters, and rejected runtimes.
- [003-multi-host-shell-and-auth.md](./003-multi-host-shell-and-auth.md) — multi-host pool topology, Rust-first contract codegen, zero-account `X25519` pairing, stateless E2EE relay, and dual-region networking.
- [004-client-surface-separation.md](./004-client-surface-separation.md) — Desktop/tablet Web Workbench vs. Expo mobile companion, dual-region lock-screen push, and IM notification fallback.
- [005-licensing-and-cloud-delivery.md](./005-licensing-and-cloud-delivery.md) — Apache-2.0/AGPL-3.0 layered licensing, commercial cloud repo boundary, and single-domain dual-region delivery.
- [006-electron-thin-shell-and-rust-sidecar.md](./006-electron-thin-shell-and-rust-sidecar.md) — Electron zero-native-addon thin shell with unified hidden titlebars, Rust `maltord` single-binary sidecar (`--parent-stdin-eof`), shell-update agent continuity, and dual-binary signing/updater delivery.
