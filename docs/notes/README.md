# Engineering Notes

Operational notes, platform caveats, and pending upgrade reminders for Maltor.

## Contents

- [node-pty-and-packaging.md](./node-pty-and-packaging.md) — `node-pty@1.1.0` prebuild limits, Linux install script expectations, Windows ConPTY vs `1.2.0-beta`, N-API vs Electron packaging, and `pnpm deploy` + `electron-builder` rules.
- [dependencies-and-caveats.md](./dependencies-and-caveats.md) — Drizzle `1.0.0-rc.6` pin, oRPC `1.17.x` vs `@orpc/msw`, `shadcn/ui` Base UI (`render` prop; active preset in `apps/web/components.json`), multi-host Web Push VAPID constraint, media `blobs/<sha256>.webp` URLs, dev `runtime.json`, and Electron CI parity gate.
