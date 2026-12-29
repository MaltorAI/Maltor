# Engineering Notes

Maltor's maintenance watchlist and architectural caveats.

## Contents

- [dependencies-and-caveats.md](./dependencies-and-caveats.md) — `shadcn/ui` Base UI ownership in `packages/ui`, multi-host Web Push VAPID limitation (superseded for mobile by native Expo `apps/mobile`), media `blobs/<sha256>.webp` URLs, and local `runtime.json` service attachment.
- [release-and-signing.md](./release-and-signing.md) — GitHub Actions release secrets/variables matrix, Electron `electron-updater` YAML feeds, Cloudflare R2/Pages delivery & endpoint sync, caching hygiene, and dual-binary macOS/Windows code signing checklist.
- [archived-desktop-ipc.md](./archived-desktop-ipc.md) — Archive branch/tag index and restore commands for 5 tested Electron shell IPC primitives (`pickDirectory`, `showNotification`, `setBadgeCount`, `setProgressBar`, `confirmDialog`) parked until UI consumers land.
