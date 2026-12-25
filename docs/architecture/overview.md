# Architecture Overview

## 1. Physical Topology (Three-Tier Decoupled Model)

Maltor separates thin UI clients from `maltord` host runtimes. One client can connect to a local host and one or more remote hosts at the same time.

```mermaid
flowchart LR
    subgraph Clients["Clients (Stateless UI Shells)"]
        Desktop["Desktop App (Electron Thin Shell<br/>Bundles apps/web)"]
        Web["Web Workbench (Static apps/web)"]
        Mobile["Mobile Companion (Planned apps/mobile)"]
    end

    subgraph LocalHost["Local Host (macOS / Windows / Linux)"]
        LocalDaemon["maltord (Node 24 API + WS)"]
        LocalStore[("node:sqlite + Local Filesystem")]
        LocalProcs["OS Child Processes (stdio + PTY)"]
        LocalDaemon --> LocalStore
        LocalDaemon --> LocalProcs
    end

    subgraph RemoteHost["Remote Host(s) (macOS / Windows / Linux<br/>via Tailscale HTTPS)"]
        RemoteDaemon["maltord (Node 24 API + WS)"]
        RemoteStore[("node:sqlite + Local Filesystem")]
        RemoteProcs["OS Child Processes (stdio + PTY)"]
        RemoteDaemon --> RemoteStore
        RemoteDaemon --> RemoteProcs
    end

    Desktop <-->|"HTTP + WS (127.0.0.1)"| LocalDaemon
    Desktop <-->|"HTTPS + WSS (*.ts.net)"| RemoteDaemon
    Web <-->|"HTTP + WS (127.0.0.1)"| LocalDaemon
    Web <-->|"HTTPS + WSS (*.ts.net)"| RemoteDaemon
    Mobile <-->|"LAN/Tailscale HTTP(S) + WS(S)"| LocalDaemon
    Mobile <-->|"HTTPS + WSS (*.ts.net)"| RemoteDaemon
```

`apps/daemon` (`maltord`) is a pure API and WebSocket runtime. It does **not** bundle `apps/web` at build or publish time. By default, `maltord start` serves pure API/WS only (no static web assets). A single optional flag `--web [path]` (or `"web": true | "<path>"` in `config.json`, also usable with `maltord service install --web`) controls static serving:

- `maltord start --web`: serves a pre-existing cached standalone `maltor-web` static bundle from `~/.maltor/web/<version>/` (throws with a hint to pass `--web <path>` if that version is not cached; automatic download is not implemented).
- `maltord start --web <path>`: serves a local/offline directory directly.

For users who do not want to self-host web assets, an optional zero-deploy convenience static web workbench can be hosted on GitHub Pages or Cloudflare Pages (zero backend, zero relay): a desktop/wide-screen browser connects directly to the user's `maltord` over Tailscale HTTPS (not a mobile phone PWA). `maltord pair` QR codes carry only a short-lived one-time pairing code, never a long-lived bearer token.

Client surfaces are split by interaction model ([ADR 004](../adrs/004-client-surface-separation.md)): `apps/desktop` and `apps/web` share the Desktop & Wide-Screen Web Workbench (`>= 768px`), while phone workflows belong to a planned native Mobile Companion (`apps/mobile`, roadmap) with native push, one-tap approvals, and camera QR pairing. All three connect directly to `maltord` over `@maltor/contract` and share protocol/connection semantics only, never UI surfaces.

---

## 2. Concurrent Multi-Host Connection Model

Switching the active UI viewport from Host A to Host B does **not** stop Host A's daemon tasks and does **not** disconnect Host A's client connection.

- **`HostConnectionPool`**: `@maltor/web`'s host-connection feature maintains `Map<HostId, HostConnection>`. Each host keeps its own WebSocket, `daemonInstanceId`, `lastSeq`, auth state, and `hostId`-scoped state buckets:
  - TanStack Query keys: `["host", hostId, ...]`
  - Zustand live stores: `storesByHost.get(hostId)`
- **Focused Viewport & Channel Tiers**: `activeHostId` controls which host renders in the main viewport and which WebSocket channels are active:
  - **Background connected hosts**: stay subscribed to lightweight channels (daemon health, active run counts, pending approval badges).
  - **Focused host (`activeHostId`)**: subscribes to heavy streams (PTY output chunks, large diffs, live tool logs) only while focused.
- **Explicit Per-Host Connection States**: `connecting | connected | degraded | reconnecting | offline | auth-expired | host-unavailable | replay-too-old`
- **Server-Owned Identities & Replay**:
  - Every `maltord` instance generates a `daemonInstanceId` at startup and exposes a capability document.
  - Event sequence numbers (`lastSeq`) are scoped to `(daemonInstanceId, stream)`. If `maltord` restarts (new `daemonInstanceId`) or the client cursor falls behind the in-memory ring buffer (`replay-too-old`), the client resets its cursor and fetches a full snapshot.
  - Mutating RPCs include a client-generated `idempotencyKey` so retries across reconnects do not duplicate side effects.

---

## 3. Bounded Monorepo Dependency DAG

```mermaid
flowchart TD
    Process["packages/process (@maltor/process)<br/>Pure Node.js Process Groups & Reaping"]
    Agents["packages/agents (@maltor/agents)<br/>Stateless Agent Substrate (ACP v1 / Native)"]
    Contract["packages/contract (@maltor/contract)<br/>Zod v4 + @orpc/contract + WS Envelopes"]
    UI["packages/ui (@maltor/ui)<br/>Pure Presentational Foundations, Primitives, Components, Blocks & Layouts"]
    Daemon["apps/daemon (@maltor/daemon)<br/>Stateful Host + Composition Root"]
    Web["apps/web (@maltor/web)"]
    Desktop["apps/desktop (@maltor/desktop)"]
    DesignSystem["apps/design-system (@maltor/design-system)<br/>Internal UI Showcase & Workbench"]

    Daemon --> Process
    Daemon --> Agents
    Daemon --> Contract
    Web --> Contract
    Web --> UI
    Desktop --> Contract
    DesignSystem --> UI
```

Topological invariants (exact per-package allowlists are enforced mechanically in `oxlint.config.ts` and documented canonically in [ADR 001: Monorepo Package Boundaries](../adrs/001-monorepo-package-boundaries.md)):

- `apps/*` are runnable/deployable shells with **zero cross-app imports**. Client/UI apps may depend only on client-safe shared `packages/*`, never on Node/native runtime packages.
- `packages/*` are bounded, stateless, domain-agnostic capability packages that remain **parallel-decoupled with zero dependency edges between capability packages** — wired only by consuming `apps/*`. Business domains stay as vertical slices inside `apps/*`, never npm packages.

For capability-package deep dives, see:

- [Agent Substrate (`packages/agents/docs/README.md`)](../../packages/agents/docs/README.md) — protocol superset, driver matrix, runtime policies, and roadmap.
- [`@maltor/process` Rules (`packages/process/AGENTS.md`)](../../packages/process/AGENTS.md) — detached process-group spawning and cross-platform tree reaping invariants.
- [`@maltor/ui` Rules (`packages/ui/AGENTS.md`)](../../packages/ui/AGENTS.md) — pure presentational Foundations, Primitives, Components, Blocks, and Layouts.

### Daemon Logical Layers (`@maltor/daemon`)

| Layer | Responsibility |
| --- | --- |
| `compose/` | Split composition modules per domain wiring `@maltor/process`, `@maltor/agents`, and daemon adapters (no monolithic composition root) |
| `features/` | Business modules depending on ports/interfaces only; no cross-feature private imports; pure domain/state logic separated from runtime/persistence bindings |
| `infrastructure/` | Concrete daemon-owned adapters: SQLite (`node:sqlite` + Drizzle), PTY pool (`node-pty@1.1.0`, sole permitted native-addon boundary), Git worktrees/snapshots, auth (`Origin`/`Host` checks, token hashing, pairing), and `pino` telemetry; exact path allowlists enforced by `oxlint.config.ts` |
| `transport/` | Hono HTTP/oRPC transport, multiplexed `ws` server, optional static `--web [path]` mount |
| `runtime/` | Boot, `runtime.json` write, startup crash reconciliation, power management |

---

## 4. Network, Auth, Storage, and OS Boundaries

- **Default Bind & Ports**:
  - Bind `127.0.0.1` by default (`dev: 14310`, `prod: 4310`, `test: 0`).
  - Reserve dev-preview ports outside `43xx` (for example, `15000–15999`).
  - Never default to `--host 0.0.0.0`. Remote access uses Tailscale HTTPS (`*.ts.net`) or explicit interface binding.
- **Origin, Host, and Auth Security**:
  - Validate both `Origin` and `Host` headers against explicit allowlists on every HTTP and WebSocket request (prevents DNS rebinding and cross-site requests against `127.0.0.1`). Do not rely on CORS alone.
  - **Local dev Electron**: `maltord` writes port + random session token to `~/.maltor-dev/runtime.json` (`0600`) for `apps/desktop` to read.
  - **Local prod Desktop**: `apps/desktop` spawns `maltord` via `utilityProcess.fork()` and passes ephemeral credentials over process setup.
  - **Remote hosts**: explicit pairing flow issuing revocable, rotatable bearer tokens (stored SHA-256 hashed on the daemon).
  - **Service Worker (only if static asset caching is used)**: must never cache authenticated API or blob responses.
- **Desktop Shell Boundaries (`apps/desktop`)**:
  - **Single-instance lock**: `app.requestSingleInstanceLock()` is acquired after `userData` resolution so isolated profiles do not collide; a second launch forwards validated deep-link and file targets to the running window instead of opening a second copy.
  - **Deep-link & open-target validation**: `main/security.ts` rejects ASCII control characters and URLs over `4096` chars before WHATWG `new URL()` (which silently strips `\r\n\t` and C0 controls). OS-delivered `maltor://` deep links and existing file/directory paths from argv, `open-url`, `open-file`, and `second-instance` are buffered in a bounded pre-renderer queue (`max 32`) until the renderer subscribes.
  - **Renderer scheme**: the bundled UI is served from the privileged `app://maltor` scheme (`main/protocol.ts`) with root-containment and path-traversal checks, never `file://`.
  - **External link interception**: `will-navigate`, `will-frame-navigate`, and `setWindowOpenHandler` block in-app navigation and open only sanitized `http(s)`/`mailto` URLs via `shell.openExternal`.
  - **Background-only native notifications**: `main/ipc.ts` validates payloads (non-empty title `<= 120` chars, body `<= 500` chars), suppresses OS toasts while the main window is focused, and routes clicks back through validated internal paths.
- **Media Storage**:
  - Store compressed images under `blobs/<sha256>.webp` and serve them over a host-scoped HTTP endpoint (`/api/blobs/<sha256>`). Never use `blob://` as a persisted URI scheme.
- **Power & Credential Ownership**:
  - `apps/daemon` owns cross-platform power keep-alive and secret storage for headless hosts:
    - macOS: `caffeinate -i` (prevents idle sleep only; does not prevent clamshell lid sleep).
    - Linux: `systemd-inhibit`.
    - Windows: desktop tray `powerSaveBlocker` when running Electron, or a lightweight helper script for headless Windows. Never add Win32 FFI native modules.
