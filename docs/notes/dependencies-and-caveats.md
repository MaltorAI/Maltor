# Dependencies and Caveats

Factual engineering caveats and upgrade triggers for Maltor's pinned baseline dependencies.

---

## 1. Drizzle ORM `1.0.0-rc.6`

- **Exact pin required**: Pin both `drizzle-orm` and `drizzle-kit` to `1.0.0-rc.6` without `^`.
- **Why not `0.45.4`**: `drizzle-orm@0.45.4` lacks the `drizzle-orm/node-sqlite` export.
- **TypeScript settings**: Keep `skipLibCheck: true` in `tsconfig.json` while on the RC release, and avoid tsconfig `paths` aliases inside Drizzle schema files.
- **Upgrade watch**: Re-evaluate and upgrade once Drizzle `1.0.0` reaches GA.

---

## 2. oRPC `1.17.x` vs `@orpc/msw`

- `@orpc/msw` only exists on `2.0.0-beta.*` and pulls in `@orpc/*@2.0.0-beta.*`.
- Keep `@orpc/contract`, `@orpc/server`, and `@orpc/client` pinned to stable `1.17.x`.
- In `apps/web` dev mocking (`import.meta.env.DEV && import.meta.env.VITE_MSW === "true"`), use plain MSW HTTP and `ws.link` handlers validated with `@maltor/contract` Zod schemas.
- **Upgrade watch**: Re-evaluate `@orpc/msw` after oRPC `2.0` reaches GA.

---

## 3. `shadcn/ui` (Base UI, Active Preset in `apps/web/components.json`)

- Add or update primitives via `pnpm --filter @maltor/web exec shadcn add <component>` (`shadcn@4.24.1`); never hand-write `apps/web/src/components/ui/*`.
- Base UI uses the `render` prop instead of Radix's `asChild`, and uses Base UI `toast` (`@/components/ui/toast`) instead of `sonner`.
- Class merging uses the `cn` package (re-exported via `@/lib/utils`) instead of `clsx` + `tailwind-merge`.
- Set `"rsc": false` in `components.json` for Vite SPA builds, and keep `apps/web/src/index.css` pure `oklch(...)`.
- Audit any third-party `shadcn` registry snippets before copying them into `apps/web`.
- Do not mix `cmdk` or Radix portals with Base UI dialogs/menus; use native Base UI Command/Combobox/Dialog primitives.

---

## 4. Multi-Host Web Push (VAPID)

- Mobile background push and notifications move to the planned native `apps/mobile` Companion (APNs/FCM), which avoids this browser constraint entirely — see [ADR 004](../adrs/004-client-surface-separation.md). The following VAPID limitation is retained as one reason mobile PWA push was rejected, and as a caveat if browser Web Push is ever added.
- A single PWA origin's `ServiceWorkerRegistration` binds only **one** `applicationServerKey`.
- Because Maltor supports multiple concurrent `maltord` hosts, multi-host Web Push requires one of:
  1. Shared user VAPID keys across daemons.
  2. An external webhook relay (Bark, ntfy, Telegram).
  3. A single designated push host.

---

## 5. Media Storage and URLs

- Store compressed images under `blobs/<sha256>.webp`.
- Serve and reference images through a host-scoped HTTP endpoint (`/api/blobs/<sha256>`).
- Never use `blob://` as a persisted URI scheme.

---

## 6. Local Dev Daemon Auth (`runtime.json`)

- In development, `maltord` writes its bound port and random session token to `~/.maltor-dev/runtime.json` with `0600` permissions.
- `apps/desktop` reads `~/.maltor-dev/runtime.json` in dev mode so it authenticates identically to production without hardcoded secrets.

---

## 7. Electron `utilityProcess` CI Gate

- Electron `45.x` bundles Node `24.23` (supporting `node:sqlite`), and `node-pty@1.1.0` uses N-API.
- Even with ABI stability, CI must execute Playwright `_electron.launch()` against real Electron binaries on macOS, Windows, and Linux to verify runtime parity.
