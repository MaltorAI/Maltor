# Architecture Overview

## 1. Physical Topology (Three-Tier Decoupled Model)

Maltor separates thin UI clients from `maltord` host runtimes. One client can connect to a local host and one or more remote hosts at the same time.

```mermaid
flowchart LR
    subgraph Clients["Clients (Stateless UI Shells)"]
        Desktop["Desktop App (apps/desktop)<br/>Electron Thin Shell + maltord Sidecar<br/>(Close-to-Tray, Auto-Attach)"]
        Web["Web & Tablet Workbench (apps/web)<br/>React 19 Static App (>= 768px)"]
        Mobile["Mobile Companion (apps/mobile)<br/>Expo React Native (Phone)"]
    end

    subgraph LocalHost["Local Host (macOS / Windows / Linux)"]
        LocalDaemon["maltord (Rust Single Binary<br/>Managed Sidecar or External Service)"]
        LocalStore[("SQLite (rusqlite WAL) + Local Filesystem")]
        LocalProcs["OS Child Processes (stdio + portable-pty + git CLI)"]
        LocalDaemon --> LocalStore
        LocalDaemon --> LocalProcs
    end

    subgraph RemoteHost["Remote Host(s) (macOS / Windows / Linux)"]
        RemoteDaemon["maltord (Rust Single Binary<br/>Optional embed-web)"]
        RemoteStore[("SQLite (rusqlite WAL) + Local Filesystem")]
        RemoteProcs["OS Child Processes (stdio + portable-pty + git CLI)"]
        RemoteDaemon --> RemoteStore
        RemoteDaemon --> RemoteProcs
    end

    Relay["Opt-In Zero-Knowledge E2EE Relay<br/>(Stateless Outbound WS, X25519, Zero Accounts)"]

    Desktop <-->|"HTTP + WS (127.0.0.1)"| LocalDaemon
    Desktop <-->|"LAN / Tailscale HTTPS + WSS"| RemoteDaemon
    Web <-->|"HTTP + WS (127.0.0.1)"| LocalDaemon
    Web <-->|"LAN / Tailscale HTTPS + WSS"| RemoteDaemon
    Mobile <-->|"LAN / Tailscale Direct"| LocalDaemon
    Mobile <-->|"LAN / Tailscale Direct"| RemoteDaemon
    LocalDaemon <-.->|"Outbound WSS (E2EE)"| Relay
    RemoteDaemon <-.->|"Outbound WSS (E2EE)"| Relay
    Mobile <-.->|"E2EE WSS"| Relay
```

`apps/daemon` (`maltord`) is a standalone Rust single binary backed by `crates/daemon-core`. When built with the `embed-web` Cargo feature, `maltord` embeds a compressed `apps/web` bundle via `rust-embed` for offline `maltord start --web` serving; `--web <path>` overrides it with any local directory. Default `maltord start` serves API and WebSocket endpoints only. Desktop builds bundle `maltord` without `embed-web` (the Electron shell serves `apps/web/dist` itself), so standalone `maltord` remains the only consumer of `embed-web`.

For users who prefer not to self-host web assets, an optional static `apps/web` workbench can be hosted on Cloudflare Pages (zero backend, zero state), connecting directly to `maltord` over LAN or Tailscale HTTPS (`*.ts.net`).

Connection modes:

- **LAN / Tailscale direct**: default low-latency HTTP(S) + WS(S) path between any client and `maltord`.
- **Opt-in stateless zero-knowledge E2EE relay**: outbound-only WebSocket tunnel using `X25519` key exchange established via `maltord pair` QR pairing, with zero user accounts and zero plaintext visible to the relay. `maltord pair` QR codes carry only a short-lived one-time pairing code and ephemeral public key, never a long-lived bearer token.

Desktop shell (`apps/desktop`) is a thin Electron host with zero native Node addons ([ADR 006](../adrs/006-electron-thin-shell-and-rust-sidecar.md)). It bundles `maltord` as an `extraResources/bin` sidecar, attaches non-destructively to a verified local or external `maltord` runtime when `runtime.json` (`0600`) matches, and otherwise spawns a managed sidecar (`--fallback-ephemeral-port --ready-stdout --parent-stdin-eof`) whose stdin pipe close drives graceful shutdown. It serves `apps/web/dist` over a privileged `app://maltor` protocol, keeps close-to-tray behavior so background agent runs stay alive, and uses unified hidden titlebars across macOS, Windows, and Linux.

Client surfaces are split by interaction model ([ADR 004](../adrs/004-client-surface-separation.md)): `apps/desktop` and `apps/web` share the Desktop & Wide-Screen Tablet Web Workbench (`>= 768px`), while phone workflows live in the Expo React Native Mobile Companion (`apps/mobile`) with native push, one-tap approvals, Live Activities, and camera QR pairing. All three speak the contract generated from `crates/contract` (`@maltor/contract`) and share protocol/connection semantics only, never UI surfaces.

---

## 2. Concurrent Multi-Host Connection Model

Switching the active UI viewport from Host A to Host B does **not** stop Host A's daemon tasks and does **not** disconnect Host A's client connection.

- **`HostConnectionPool`**: maintains `Map<HostId, HostConnection>` across `apps/web` and `apps/mobile`. Each host keeps its own WebSocket, `daemonInstanceId`, `lastSeq`, auth state, and `hostId`-scoped state buckets:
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

## 3. Bounded Monorepo Dependency DAG (Hybrid Cargo + pnpm)

```mermaid
flowchart TD
    subgraph Cargo["Cargo Workspace (AGPL-3.0 runtime)"]
        CrateContract["crates/contract<br/>serde + utoipa (OpenAPI 3.1)"]
        CrateProcess["crates/process<br/>Process Groups & Tree Reaping"]
        CrateAgents["crates/agents<br/>ACP + Selective Native Drivers"]
        CrateDaemonCore["crates/daemon-core<br/>Stateful Host + Composition Root"]
        AppDaemon["apps/daemon (maltord)<br/>CLI + Service + embed-web"]
    end

    subgraph Pnpm["pnpm Workspace (client packages & shells)"]
        PkgContract["packages/contract (@maltor/contract)<br/>Generated TS SDK + Zod v4 Validators<br/>Apache-2.0"]
        PkgUI["packages/ui (@maltor/ui)<br/>Pure Presentational Design System (Apache-2.0)"]
        AppWeb["apps/web (@maltor/web)<br/>React 19 Web & Tablet Workbench (AGPL-3.0)"]
        AppDesktop["apps/desktop (@maltor/desktop)<br/>Electron Thin Shell (AGPL-3.0)"]
        AppMobile["apps/mobile (@maltor/mobile)<br/>Expo React Native Companion (Apache-2.0)"]
        AppDesign["apps/design-system (@maltor/design-system)<br/>Internal UI Showcase (Apache-2.0)"]
    end

    CrateDaemonCore --> CrateContract
    CrateDaemonCore --> CrateProcess
    CrateDaemonCore --> CrateAgents
    AppDaemon --> CrateDaemonCore
    CrateContract -.->|"codegen (pnpm contract:gen)"| PkgContract
    AppWeb --> PkgContract
    AppWeb --> PkgUI
    AppDesktop --> PkgContract
    AppMobile --> PkgContract
    AppDesign --> PkgUI
```

Topological invariants (documented canonically in [ADR 001: Monorepo Package Boundaries](../adrs/001-monorepo-package-boundaries.md)):

- `crates/{contract,process,agents}` are parallel-decoupled Rust capability crates with **zero dependency edges between each other**, wired only by `crates/daemon-core`.
- `apps/daemon` is the sole Cargo binary crate depending on `crates/daemon-core`; the Cargo workspace excludes `apps/desktop`.
- `crates/contract` is the single contract source of truth: OpenAPI 3.1 (`utoipa`, covering HTTP RPCs, WS control/event frames, and desktop bridge DTOs) generates `@maltor/contract` (`packages/contract`) via `@hey-api/openapi-ts`.
- `packages/{contract,ui}` are parallel-decoupled client-safe packages (`Apache-2.0`) with **zero dependency edges between them** and zero Node/native runtime dependencies.
- `apps/*` are runnable/deployable shells with **zero cross-app imports**. Business domains stay as vertical slices inside `crates/daemon-core` and each client app, never extracted into shared capability packages.

For capability deep dives, see:

- [Agent Substrate (`crates/agents/docs/README.md`)](../../crates/agents/docs/README.md) — protocol superset, driver matrix, runtime policies, and roadmap.
- [`maltor-process` Rules (`crates/process/AGENTS.md`)](../../crates/process/AGENTS.md) — detached process-group spawning and cross-platform tree reaping invariants.
- [`@maltor/ui` Rules (`packages/ui/AGENTS.md`)](../../packages/ui/AGENTS.md) — pure presentational Foundations, Primitives, Components, Blocks, and Layouts.

### Rust Daemon Logical Layers (`crates/daemon-core` & `apps/daemon`)

| Layer | Responsibility |
| --- | --- |
| `compose/` | Split composition modules per domain wiring `crates/process`, `crates/agents`, and daemon adapters (no monolithic composition root) |
| `features/` | Business modules depending on trait ports only; no cross-feature private imports; pure domain/state logic separated from runtime/persistence bindings |
| `infrastructure/` | Concrete daemon-owned adapters: SQLite (`rusqlite` `bundled` + `rusqlite_migration`, WAL), PTY pool (`portable-pty`), system `git` CLI worktrees/snapshots (`shell: false`), `rmcp` Streamable HTTP (`/mcp`), auth (`Origin`/`Host` checks, token hashing, `X25519` pairing), proxy/env builder, keyring (`keyring` + `chacha20poly1305` `0600` file fallback), push/IM outbound plugins, and `tracing` telemetry |
| `transport/` | `axum` HTTP/OpenAPI server, multiplexed `tokio-tungstenite` WS server, optional E2EE outbound relay client, and optional `rust-embed` static `--web [path]` mount |
| `runtime/` | Boot, `runtime.json` (`0600`) write, startup crash reconciliation, power keep-alive, and external-service attach detection (`--parent-stdin-eof`, `--ready-stdout`) |

---

## 4. Network, Proxy, Push, Keyring, and Licensing Boundaries

- **Default Bind & Ports**:
  - Bind `127.0.0.1` by default (`dev: 14310`, `prod: 4310`, `test: 0`).
  - Reserve dev-preview ports outside `43xx` (for example, `15000–15999`).
  - Never default to `--host 0.0.0.0`. Remote access uses LAN/Tailscale HTTPS (`*.ts.net`), explicit interface binding, or the opt-in E2EE relay.
- **Origin, Host, and Auth Security**:
  - Validate both `Origin` and `Host` headers against explicit allowlists on every HTTP and WebSocket request (prevents DNS rebinding and cross-site requests against `127.0.0.1`). Do not rely on CORS alone.
  - **Local Desktop (`apps/desktop`)**: spawns the bundled `maltord` sidecar with `--fallback-ephemeral-port --ready-stdout --parent-stdin-eof` and ephemeral session credentials, or attaches non-destructively to a verified external `maltord` using `runtime.json` (`0600`) and `GET /api/v1/system/info` (`daemonInstanceId` parity).
  - **Remote hosts**: explicit `maltord pair` flow issuing revocable, rotatable bearer tokens (stored SHA-256 hashed on the daemon) and optional `X25519` E2EE session keys for relay mode.
  - **Service Worker (only if static asset caching is used)**: must never cache authenticated API or blob responses.
- **Proxy, Fake-IP Immunity & Multi-Profile CLI Injection**:
  - Host-level HTTP/SOCKS5 proxy settings are injected per daemon profile and spawned agent subprocess.
  - When merging `NO_PROXY` / `no_proxy`, always append literal `127.0.0.1,localhost,::1,.ts.net` (no CIDR notation, which many CLI HTTP stacks misparse).
  - Built-in MCP Streamable HTTP binds and advertises numeric `http://127.0.0.1:<port>/mcp` (never `localhost`) so TUN/Fake-IP proxies cannot hijack loopback tool calls.
  - Multi-profile agent CLI configurations inject isolated env vars and `BaseURL` overrides without mutating the user's global shell profile.
- **Dual-Region Push & IM Wake Alerts**:
  - **iOS (global & China Mainland) + global Android**: `maltord` sends redacted wake alerts via `exp.host` (no code diffs, prompts, or secrets in push payloads; full context is fetched over the authenticated direct or E2EE channel).
  - **China Mainland Android**: foreground service fallback plus outbound IM plugins (WeChat iLink, WeCom, Feishu) initiated from `maltord` so users receive approval prompts without GMS/FCM dependency.
- **Keyring & Secret Storage**:
  - Desktop uses the OS keyring (`keyring` crate) by default.
  - Headless Linux (or environments without a Secret Service daemon) falls back to a `0600` encrypted file store (`chacha20poly1305`).
  - Set `MALTOR_FORCE_FILE_SECRETS=1` to force the encrypted file fallback deterministically (e.g., CI, containers, or headless servers).
- **Desktop Shell Boundaries (`apps/desktop`)**:
  - Zero business logic, zero business IPC, and zero native Node addons in `apps/desktop`: the preload exposes only the thin OS-shell bridge (`window.__MALTOR_DESKTOP__` from `@maltor/contract/desktop-bridge`) over `contextBridge` with `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, and `webSecurity: true`.
  - Bundled assets are served over a traversal-guarded privileged `app://maltor` protocol with explicit CSP (never `file://`); navigation/popup allowlists are strict; packaged builds enable Electron Fuses (`RunAsNode: false`, `EnableNodeCliInspectArguments: false`, `OnlyLoadAppFromAsar: true`).
  - Unified hidden titlebars across desktop OSes with Chromium CSS drag regions (`-webkit-app-region`): macOS `hiddenInset` with calibrated traffic lights, Windows/Linux `titleBarStyle: "hidden"` with theme-synced native `titleBarOverlay` preserving Windows 11 Snap Layouts.
  - Single-instance lock, close-to-tray lifecycle, validated `maltor://` deep links and file-open targets (reject ASCII control characters and oversized URLs before parsing), external link interception opening only sanitized `http(s)`/`mailto` URLs in the OS browser, and background-only native notifications.
  - Managed sidecar shutdown runs through stdin EOF (`--parent-stdin-eof`) so `maltord` completes its bounded graceful shutdown on macOS, Linux, and Windows; attached external runtimes are never terminated on desktop exit.
- **Media Storage**:
  - Store compressed images under `blobs/<sha256>.webp` and serve them over a host-scoped HTTP endpoint (`/api/blobs/<sha256>`). Never use `blob://` as a persisted URI scheme.
- **Power Keep-Alive**:
  - `maltord` owns cross-platform power keep-alive for active runs: macOS `caffeinate -i`, Linux `systemd-inhibit`, and Windows execution-state keep-alive without third-party Win32 FFI sprawl.
- **Layered Licensing ([ADR 005](../adrs/005-licensing-and-cloud-delivery.md))**:
  - **`Apache-2.0`**: `apps/mobile`, `apps/design-system`, `packages/contract`, and `packages/ui` (clean client/SDK boundary, compliant with mobile app stores and external integrations).
  - **`AGPL-3.0`**: `crates/*`, `apps/daemon`, `apps/desktop`, and `apps/web` (copyleft protection for the host runtime, embedded desktop distribution, and full workbench UI).
  - Never copy `AGPL-3.0` daemon/desktop/web implementation code into `Apache-2.0` packages or `apps/mobile`.
