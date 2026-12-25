# Engineering Notes

Maltor's known maintenance watchlist and dependency upgrade triggers — upstream caveats and constraints we already know we will revisit as dependencies mature.

## Contents

- [node-pty-and-packaging.md](./node-pty-and-packaging.md) — `node-pty@1.1.0` prebuild limits, Linux install script expectations, Windows ConPTY vs `1.2.0-beta`, N-API vs Electron packaging, and `pnpm deploy` + `electron-builder` rules.
- [dependencies-and-caveats.md](./dependencies-and-caveats.md) — Drizzle `1.0.0-rc.6` pin, oRPC `1.17.x` vs `@orpc/msw`, `shadcn/ui` Base UI (`render` prop; active preset in `apps/web/components.json`), multi-host Web Push VAPID constraint (browser Web Push only; mobile push uses planned native `apps/mobile`, see [ADR 004](../adrs/004-client-surface-separation.md)), media `blobs/<sha256>.webp` URLs, dev `runtime.json`, and Electron CI parity gate.
