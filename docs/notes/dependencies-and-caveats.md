# Dependencies and Caveats

Engineering caveats for Maltor's dependencies and runtime conventions.

---

## 1. `shadcn/ui` (Base UI in `packages/ui`)

- All primitives live in `packages/ui` (`packages/ui/components.json`, added via `pnpm --filter @maltor/ui exec shadcn add <component>`).
- `packages/ui/src/components/ui/*.tsx` is owned by `@maltor/ui`: edit primitives directly whenever fixing a root cause is cleaner than downstream CSS overrides.
- Base UI uses the `render` prop instead of Radix `asChild`, Base UI `toast` (`@maltor/ui/components/ui/toast`) instead of `sonner`, and `cn` instead of `clsx` + `tailwind-merge`. Never mix `cmdk` or Radix portals with Base UI dialogs/menus.

---

## 2. Multi-Host Web Push (VAPID)

- Mobile background push belongs to native `apps/mobile` (Expo → redacted `exp.host` APNs/FCM + China Mainland Android outbound IM plugins — see [ADR 004](../adrs/004-client-surface-separation.md)). Browser Web Push remains unused because a single `ServiceWorkerRegistration` binds only one VAPID `applicationServerKey`, breaking concurrent multi-host push without a central relay.

---

## 3. Media Storage and Local `runtime.json`

- Store compressed images under `blobs/<sha256>.webp` served over host-scoped `/api/blobs/<sha256>` (never persist `blob://` URIs).
- Local standalone `maltord` writes port + ephemeral session token to `runtime.json` (`0600`) so `apps/desktop` can detect and attach cleanly.
