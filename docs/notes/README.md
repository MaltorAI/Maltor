# Engineering Notes

Maltor's maintenance watchlist and architectural caveats.

## Contents

- [dependencies-and-caveats.md](./dependencies-and-caveats.md) — `shadcn/ui` Base UI ownership in `packages/ui`, multi-host Web Push VAPID limitation (superseded for mobile by native Expo `apps/mobile`), media `blobs/<sha256>.webp` URLs, and local `runtime.json` service attachment.
- [release-and-signing.md](./release-and-signing.md) — GitHub Actions release secrets/variables matrix, Tauri updater keypair generation, Cloudflare R2/Pages & `tauri.conf.json` endpoint sync reminders, caching hygiene, and OS code signing checklist.
