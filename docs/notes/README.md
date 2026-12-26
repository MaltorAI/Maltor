# Engineering Notes

Maltor's maintenance watchlist and dependency caveats. Legacy Node/Electron notes remain only while the transitional TypeScript baseline runs alongside Rust Waves 0–3 ([RUST-TAURI-MIGRATION.md](../../specs/RUST-TAURI-MIGRATION.md)) and are retired in Wave 4.

## Contents

- [dependencies-and-caveats.md](./dependencies-and-caveats.md) — `shadcn/ui` Base UI ownership in `packages/ui`, multi-host Web Push VAPID limitation (superseded for mobile by native Expo `apps/mobile`), media `blobs/<sha256>.webp` URLs, `runtime.json`, and legacy Drizzle / oRPC strangler pins.
- [node-pty-and-packaging.md](./node-pty-and-packaging.md) — _(Legacy Strangler — Removed in Wave 4)_ `node-pty@1.1.0` and Electron packaging rules retained until Rust `portable-pty` + Tauri v2 cutover.
