# Dependencies and Caveats

Engineering caveats for active dependencies. Items marked **(Legacy Strangler — Removed in Wave 4)** apply only to the transitional TypeScript daemon/Electron baseline until Rust + Tauri v2 cutover ([RUST-TAURI-MIGRATION.md](../../specs/RUST-TAURI-MIGRATION.md)).

---

## 1. `shadcn/ui` (Base UI in `packages/ui`)

- All primitives live in `packages/ui` (`packages/ui/components.json`, added via `pnpm --filter @maltor/ui exec shadcn add <component>`). The leftover `apps/web/components.json` stub is slated for removal in Wave 0.
- `packages/ui/src/components/ui/*.tsx` is owned by `@maltor/ui`: edit primitives directly whenever fixing a root cause is cleaner than downstream CSS overrides.
- Base UI uses the `render` prop instead of Radix `asChild`, Base UI `toast` (`@maltor/ui/components/ui/toast`) instead of `sonner`, and `cn` instead of `clsx` + `tailwind-merge`. Never mix `cmdk` or Radix portals with Base UI dialogs/menus.

---

## 2. Drizzle ORM `1.0.0-rc.6` _(Legacy Strangler — Removed in Wave 4)_

- Keep `drizzle-orm` and `drizzle-kit` pinned to exact `1.0.0-rc.6` (with `skipLibCheck: true`) while legacy `apps/daemon` remains in the workspace; replaced by Rust `rusqlite` (`bundled`) + `rusqlite_migration`.

---

## 3. oRPC `1.17.x` vs `@orpc/msw` _(Legacy Strangler — Removed in Wave 4)_

- Keep `@orpc/*` pinned to `1.17.x` (do not install `@orpc/msw` `2.0.0-beta.*`) until Wave 4 replaces `@orpc/*` with `crates/contract` (`utoipa` + `specta`) → `@hey-api/openapi-ts` + Zod v4.

---

## 4. Multi-Host Web Push (VAPID)

- Mobile background push belongs to native `apps/mobile` (Expo → redacted `exp.host` APNs/FCM + China Mainland Android outbound IM plugins — see [ADR 004](../adrs/004-client-surface-separation.md)). Browser Web Push remains unused because a single `ServiceWorkerRegistration` binds only one VAPID `applicationServerKey`, breaking concurrent multi-host push without a central relay.

---

## 5. Media Storage and Local `runtime.json`

- Store compressed images under `blobs/<sha256>.webp` served over host-scoped `/api/blobs/<sha256>` (never persist `blob://` URIs).
- Local standalone `maltord` writes port + ephemeral session token to `runtime.json` (`0600`) so `apps/desktop` can detect and attach cleanly.
