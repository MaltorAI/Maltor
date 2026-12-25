# ADR 003: Multi-Host Shell, Concurrent Connections, and Auth Boundaries

- **Status**: Accepted (amended by ADR 004 for client surfaces / mobile PWA assumptions)

## Context

Users run Maltor locally on a workstation while also connecting to one or more remote Linux/macOS/Windows `maltord` hosts (e.g., over Tailscale). Switching between hosts in the UI must not interrupt background work or lose live status badges, and local loopback listeners must be protected against DNS rebinding and cross-site requests.

## Decision

1. **Three-tier decoupled delivery**:
   - `apps/web` builds to static assets usable as a standalone desktop/wide-screen web workbench or bundled inside `apps/desktop`.
   - `apps/daemon` (`maltord`) is a pure API/WS runtime that does **not** bundle `apps/web` at build or publish time. Default `maltord start` serves pure API/WS only. Static serving is controlled by a single optional flag `--web [path]` (or `"web": true | "<path>"` in `config.json`, also usable with `maltord service install --web`): `--web` lazily downloads and caches the matching standalone `maltor-web` static archive into `~/.maltor/web/<version>/` on first run and serves it; `--web <path>` serves a local/offline custom directory directly without downloading.
   - Users who do not want to self-host web assets can use an optional zero-deploy convenience static web workbench (desktop/wide-screen browser access, not a mobile phone PWA) hosted on GitHub Pages or Cloudflare Pages (zero backend, zero relay): the browser connects directly to the user's `maltord` over Tailscale HTTPS. `maltord pair` QR codes carry only a short-lived one-time pairing code, never a long-lived bearer token.
2. **Concurrent `HostConnectionPool` + `activeHostId`**:
   - `apps/web` maintains `Map<HostId, HostConnection>` so multiple hosts remain connected concurrently.
   - Switching `activeHostId` changes only the focused viewport and subscription tier: background hosts keep lightweight health/run/approval subscriptions, while heavy streams (PTY, large diffs) subscribe only for the focused host.
3. **`hostId`-scoped state and server-owned identities**:
   - Scope all TanStack Query keys (`["host", hostId, ...]`) and Zustand stores (`storesByHost.get(hostId)`) by `hostId`.
   - Every `maltord` startup creates a `daemonInstanceId`; WS `lastSeq` is scoped to `(daemonInstanceId, stream)` so restarts or `replay-too-old` cursors cleanly fall back to full snapshots.
   - Mutating RPCs include a client-generated `idempotencyKey`.
4. **Loopback default and strict request validation**:
   - Bind `127.0.0.1` by default (`dev: 14310`, `prod: 4310`, `test: 0`).
   - Validate both `Origin` and `Host` headers against explicit allowlists on HTTP and WS.
   - Remote hosts use HTTPS (Tailscale `*.ts.net`) and explicit pairing with revocable, rotatable SHA-256-hashed bearer tokens.

## Consequences

- Users can monitor approvals and active runs across multiple hosts while working in one focused host.
- Loopback daemons resist DNS rebinding and CSRF without relying solely on CORS headers.

## Revisit Triggers

- Mobile background notifications and phone UX are covered by [ADR 004](./004-client-surface-separation.md) (planned native `apps/mobile`, native APNs/FCM push). The multi-host VAPID constraint ([dependencies-and-caveats.md](../notes/dependencies-and-caveats.md#4-multi-host-web-push-vapid)) remains a caveat only if browser Web Push is ever added.
