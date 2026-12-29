# Tech Stack Baseline

> **Living Reference Baseline**: This document records the approved target tech stack for Maltor. It is **not** a frozen contract. As requirements change, any dependency or tool may be added, removed, or replaced after user confirmation. Agents should propose changes when concrete constraints warrant them rather than treating this list as immutable.

---

## 1. Runtime, Hybrid Monorepo, and Quality Gates

| Area | Choice & Target Version | Why | Notes |
| --- | --- | --- | --- |
| **Rust Toolchain** | Rust stable (`2024` edition) + `sccache` / `cargo-sweep` | Native single-binary `maltord` runtime without multi-worktree disk bloat | Workspace lints: `clippy::unwrap_used = "deny"`, `clippy::expect_used = "deny"`, `unsafe_code = "forbid"` (except `crates/process` OS bindings); `[profile.dev]` `debug = "line-tables-only"` + dep `debug = false, opt-level = 1` (~3 GB `target/`); use `RUSTC_WRAPPER=sccache` across git worktrees (never share one `CARGO_TARGET_DIR`) |
| **Node Runtime** | Node.js `>= 24.15 LTS` | Web, mobile, and contract codegen tooling | Pinned in `.nvmrc` |
| **Package Manager** | `pnpm` `v12+` + Cargo workspace | Strict JS workspace linking (`catalog:`) paired with a single root Cargo workspace | No Turborepo/Nx; no Makefile; unified `pnpm check` script in root `package.json` |
| **TypeScript** | TypeScript `^7.0.2` | `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax` | Shared across client and UI packages |
| **Lint & Format** | `oxlint` + `oxlint-tsgolint` (`typeAware: true, typeCheck: true`) + `oxfmt` | Fast single-pass type-aware linting and formatting for TS/TSX | Extend modular `ultracite/oxlint/*` (`core`, `react`, `vitest`, `playwright`) and `ultracite/oxfmt` presets, `oxlint-tailwindcss`, plus `outtrue` architectural rules, layered with Maltor `overrides` (`no-restricted-imports` boundaries). Do **not** run `ultracite init` over repo `AGENTS.md`/`CLAUDE.md` |
| **Contract Drift Gate** | `pnpm contract:check` | Guarantees `packages/contract` stays synchronized with `crates/contract` OpenAPI 3.1 output | Runs inside unified `pnpm check` |
| **Dead Code & Dep Hygiene** | `knip` (`6.56.0`) | Detects unused files, exports, and dependencies across the pnpm workspace | Runs in `pnpm check` and CI |
| **Git Hooks** | `lefthook` + `@commitlint/cli` (`@commitlint/config-conventional`) | Runs `oxfmt`/`oxlint` on `pre-commit`, Conventional Commits validation on `commit-msg`, and tests on `pre-push` | Enforces local hygiene before CI |
| **Bundling** | `vite` `8.x` (web), `electron-vite` + `electron-builder` (`apps/desktop`), `cargo` (`maltord`), Expo EAS/Metro (`apps/mobile`) | Fast dev builds and reproducible single-binary / app-bundle packaging | Unified build scripts via `pnpm` and `cargo` |
| **Testing** | Static gate + `cargo nextest`/`cargo test` + `vitest` `5.x` + `@playwright/test` (`_electron`) | Multi-layer Testing Trophy across Rust, TS/UI, and real desktop windows | Static (`cargo fmt`/`clippy`, `oxfmt`/`oxlint`, `contract:gen` drift) -> Unit/Integration (Rust `daemon-core` + `fake-acp-agent`, Vitest for `web`/`contract`/`desktop`, Electron main-process unit tests) -> E2E (Playwright desktop/tablet + Playwright `_electron` real-window E2E against the real `maltord` binary) |

---

## 2. Rust Backend & Contract Codegen (`crates/*`, `apps/daemon`)

| Area | Choice & Target Version | Why | Notes |
| --- | --- | --- | --- |
| **Async Runtime** | `tokio` | Standard async I/O runtime for HTTP, WS, subprocesses, and timers | Shared across `crates/daemon-core` and `apps/daemon` |
| **HTTP & WS** | `axum` + `tokio-tungstenite` | Ergonomic router, middleware, and multiplexed WebSocket transport | Monotonic `seq` scoped to `(daemonInstanceId, stream)`, ring buffer, coalescing, `Origin`/`Host` validation |
| **Contract & Codegen** | `serde` + `utoipa` (OpenAPI 3.1) → `@hey-api/openapi-ts` | Single Rust contract source generating TS types, Fetch SDK, and Zod v4 validators in `packages/contract` | Drift-checked via `pnpm contract:check` (`openapi-ts.config.ts`) |
| **Database** | `rusqlite` (`bundled`, WAL) + `rusqlite_migration` | Zero external SQLite install; deterministic bundled WAL persistence | Pragmas: `journal_mode=WAL`, `synchronous=NORMAL`, `busy_timeout=5000`, `foreign_keys=ON`. Backup before migrations |
| **ACP & Native Drivers** | `agent-client-protocol` (`5.10+`) + selective native drivers | Standard ACP v1 stdio NDJSON plus native protocol fidelity where needed | Quarantine raw ACP types inside `crates/agents`; `native-codex` generates schemas via `codex app-server generate-json-schema`; `native-claude` uses `stream-json` + automated `.d.ts` drift probes |
| **MCP Server** | `rmcp` (`3.17+`) | In-process Streamable HTTP `/mcp` server | Bind and advertise numeric `http://127.0.0.1:<port>/mcp` (immune to TUN Fake-IP proxies) |
| **Terminal** | `portable-pty` | Cross-platform PTY pool in Rust | macOS/Linux PTY and Windows ConPTY without external C++ compiler prerequisites |
| **Git & Process** | System `git` CLI subprocesses (`shell: false`) + `crates/process` | Worktrees, snapshots, detached process groups, and cross-platform tree reaping | No `libgit2` C FFI sprawl; safe `NO_PROXY`/`no_proxy` merge appending literal `127.0.0.1,localhost,::1,.ts.net` |
| **Embedded Web** | `rust-embed` (`embed-web` feature) | Optional single-binary offline `maltord start --web` serving | Compressed `apps/web` bundle; `--web <path>` overrides with any local directory. Desktop sidecar builds omit `embed-web` because Electron serves `apps/web/dist` over `app://maltor` |
| **Secrets & Keyring** | `keyring` + `chacha20poly1305` `0600` file fallback | OS-native credential storage on desktop with safe headless Linux fallback | `MALTOR_FORCE_FILE_SECRETS=1` forces encrypted file fallback deterministically |
| **Observability** | `tracing` | Structured async-aware logging, spans, and bounded ACP trace capture | File rotation + bounded `acp-trace/*.ndjson` |
| **Push & E2EE Relay** | `exp.host` wake alerts + outbound IM plugins + `X25519` WS relay | Dual-region wake notifications and accountless NAT traversal | Redacted push payloads only; China Mainland Android uses foreground service + outbound WeChat iLink/WeCom/Feishu plugins |

---

## 3. Web and Wide-Screen Tablet Shell (`apps/web`, `packages/ui`)

| Area | Choice & Target Version | Why | Notes |
| --- | --- | --- | --- |
| **Core UI** | React `19`, Vite `8`, Tailwind CSS `v4`, `shadcn` (`4.24.1`, Base UI `base-nova` in `packages/ui/components.json`), `cn`, native OS system fonts by default + on-demand Fontsource presets | Dense desktop controls (28px inputs/selects, `sm`/`xs` buttons 28/24px, default button 32px; `base-nova` primitives with a 4-step platform-adaptive type scale `12/13/14/16px` macOS vs `12/14/15/17px` Windows/Linux via `html[data-platform]`, 3-tier surface luminance ladder, global `0.5px` `--hairline` dividers, unified Scheme A `1.5px` zero-overflow inset focus ring via `--focus-ring` = 75% `--ring`, Tier 1 `[data-focus-tier="ambient"]` zero-ring work surfaces, and `1.5px` centered splitters) with zero Radix dependency | Add primitives via `pnpm --filter @maltor/ui exec shadcn add <component>` (`packages/ui` uses `@maltor/ui/*` self-referencing); keep `"rsc": false`; prefer expressing desktop feel via `globals.css`, token derivation, or L2–L4 composition first, with minimal documented edits to `packages/ui/src/components/ui/*.tsx` allowed when cleaner than brittle CSS overrides (`oxlint.config.ts` still enforces zero `@radix-ui/*`/`lucide-react`/`@ai-sdk/*` imports in `packages/ui/src/components/ui/**`); use `render` prop instead of `asChild`; keep pure `oklch` tokens via `outtrue/semantic-tokens-only` and `outtrue/no-theme-overrides`. Independent Sans (UI & Prose) and Mono (Code & Terminal) presets default to `"system"` (`0 KB` first-paint web font load) plus Prose (`13–16px`, default `14`) and Code/Terminal (`12–16px`, default `13`) font sizes; lazy-load `inter`, `jetbrains-mono`, `geist`, `geist-mono`, `ibm-plex-sans` (Latin only), and `ibm-plex-mono` (`400/500/600`) on demand |
| **Routing & State** | `@tanstack/react-router`, `@tanstack/react-query` `v5`, `zustand`, `@tanstack/react-hotkeys` | URL state + server cache + high-frequency stream stores + declarative platform-aware shortcuts | All Query keys (`["host", hostId, ...]`) and Zustand stores (`storesByHost.get(hostId)`) **must** be scoped by `hostId`. `@tanstack/react-hotkeys` (`1.1.x`, installed in `apps/web`) is the single shortcut source in `apps/web/src/lib/shortcuts.ts`, gated by focus layers |
| **i18n** | `i18next` (`27.x`) + `react-i18next` (`18.x`) | Typed EN + `zh-CN` UI resources | Keep keys typed in source |
| **Terminal** | `@xterm/xterm` (`6.x`) + `@xterm/addon-fit` + `@xterm/addon-web-links` + `@xterm/addon-unicode11` | High-throughput terminal rendering | Canvas renderer in narrow-window (`< 768px`) compact fallback; direct ref piping only (never store PTY chunks in React state); themed via `@maltor/ui/theme` `resolveTerminalTheme()` from the active Shiki built-in theme JSON (`minimumContrastRatio: 4.5`, alpha-preserving selection) and live-synced to `fontStore.codeFontSize` |
| **Primitives & Feedback** | Configured `iconLibrary` (in `packages/ui/components.json`), Base UI `toast` (`@maltor/ui/components/ui/toast`), `react-error-boundary`, Base UI Command/Combobox/Dialog & Sheet | Consistent icons, toasts, boundaries, command palette, and narrow-window compact drawers | Use native Base UI `toast`/Command/Dialog/Sheet; avoid `sonner` and `cmdk` focus/portal conflicts |
| **Layout, Lists & Drag-and-Drop** | `react-resizable-panels`, `@tanstack/react-virtual`, shadcn `message-scroller` (`@shadcn/react` `0.3.1`), `@xyflow/react` + `@dagrejs/dagre`, `@dnd-kit` | Desktop & wide-screen tablet multi-pane layout (`>= 768px` only), completed-message virtualization, chat scroll anchoring / auto-scroll / jump-to-latest, workflow DAG editor/viewer, and Kanban | `message-scroller` (+ `message`, `bubble`, `marker`, `trace`, `attachment`, `collapsible`) installed in `@maltor/ui`; remaining libs on-demand (verify `@dnd-kit/react` API when adopted) |
| **Streaming Markdown, Diagrams, Diffs & Light Editing** | `streamdown` (`2.8.3`), `@streamdown/code`, `@streamdown/mermaid`, `@streamdown/math` (`katex`), `@streamdown/cjk`, `@pierre/diffs` + `shiki` (`4.x`, installed in `@maltor/ui`), `@codemirror/*` (CM6), `@pierre/trees` | Streaming & static markdown with Shiki 4 syntax highlighting, lazy Mermaid rendering (after fence close), KaTeX math, CJK support, streaming `animated`/`caret` pure props, controlled `file://` file+line badges, split/unified diffs, light code edits, and file tree | `@maltor/ui/blocks/markdown/*` (lazy-loaded Streamdown + `streamdown/styles.css` + all 4 plugins + streaming `animated`/`caret` props + controlled local `file://` `<button>` badges via `onFileOpen` + Base UI link-safety dialog + strict `rehype-harden` defaults) and `@maltor/ui/blocks/code/*` (`@pierre/diffs` + Shiki) keep `streamdown`, `sd-fadeIn`, `mermaid`, `katex`, and Shiki themes/grammars out of first-paint chunks; CM6 and `@pierre/trees` on-demand |
| **Forms, GenUI & Data Visualization** | `@tanstack/react-form`, `@json-render/react` + `@json-render/shadcn` + `partial-json`, Recharts (`shadcn Charts`), `@number-flow/react` | Config center forms + raw JSON/YAML toggle, schema-bound inline GenUI, analytics charts, and animated numeric readouts | `@number-flow/react` (`0.6.x`) is installed and active via `@maltor/ui/components/ui/number-flow` (ADE Composer metrics); remaining libs on-demand |
| **MCP Apps Bridge** | `@modelcontextprotocol/ext-apps` (`2.x`) | Sandboxed HTML artifact bridge (`AppBridge` iframe host) | Lives in `apps/web` UI Host rather than the `maltord` backend; on-demand |
| **Visual Polish & Icons** | `motion` (`15.x`, installed in `@maltor/ui`), `@lobehub/icons` | Zero-bounce springs, layout-shared indicators, and provider icons | `motion/react` mounted once via `@maltor/ui/motion/provider` (`LazyMotion features={domMax} strict` + `MotionConfig reducedMotion="user"`); `@lobehub/icons` on-demand |
| **PWA** | `vite-plugin-pwa` | Installable PWA shell (optional; never cache authenticated API responses) | On-demand; deferred/superseded for mobile by native `apps/mobile` ([ADR 004](../adrs/004-client-surface-separation.md)) |
| **Dev Mocking** | `msw` (`3.x`) | Parallel frontend development (`dev:mock`) | Plain HTTP + `ws.link` typed with `@maltor/contract` Zod schemas; gated on `import.meta.env.DEV && import.meta.env.VITE_MSW === "true"` (`outtrue/dev-only-imports`); disabled in Playwright E2E |

### Core UI Engineering Foundations

1. **Multi-host connection pool & status banner**: `HostConnectionPool` with explicit per-host banner states (`connecting | connected | degraded | reconnecting | offline | auth-expired | host-unavailable | replay-too-old`).
2. **Semantic `oklch` UI tokens & unified Shiki code/diff/terminal channel**: Official `shadcn` Base UI (`neutral`, matching `packages/ui/components.json`) light/dark `oklch(...)` UI tokens in `packages/ui/src/styles/globals.css`, paired with an orthogonal curated Shiki built-in theme channel (`github`, `vitesse`, `catppuccin`, `rose-pine`) driving `@maltor/ui/blocks/code/*` (`@pierre/diffs` + Shiki) and `@xterm/xterm` (`resolveTerminalTheme()` with `minimumContrastRatio: 4.5` — see [packages/ui/docs/theme.md](../../packages/ui/docs/theme.md)), guarded by `outtrue/semantic-tokens-only` and `outtrue/no-theme-overrides`.
3. **Layered keyboard focus scoping**: Explicit focus layers (`global`, `route`, `dialog-drawer`, `editor`, `terminal`) so shortcuts never leak into active terminals or editors.
4. **Wide-screen tablet touch & narrow-window compact fallback**: Adapt hit targets and hover-only affordances for tablets via `@media (pointer: coarse)` while keeping desktop density on fine-pointer screens. Use `dvh`, `window.visualViewport`, and `env(safe-area-inset-*)` only for narrow windows (`< 768px`) and on-screen keyboards so controls are not clipped; `apps/web` targets desktop & wide-screen tablets (`>= 768px`), not phones (see [ADR 004](../adrs/004-client-surface-separation.md)).
5. **Streaming markdown boundary**: Virtualize completed messages only; keep the active streaming turn outside the virtualizer.

---

## 4. Desktop Shell (`apps/desktop`)

| Area | Choice & Target Version | Role |
| --- | --- | --- |
| **Shell** | Electron `45.x` + `electron-vite` + `electron-builder` | Zero-native-addon thin OS shell managing a bundled Rust `maltord` sidecar over `127.0.0.1` HTTP + WS ([ADR 006](../adrs/006-electron-thin-shell-and-rust-sidecar.md)) |
| **Daemon Attachment** | `AttachedExternal` + `ManagedSidecar` | Probes `MALTOR_DEV_RUNTIME_FILE` or data-dir `runtime.json` (`0600`) against `GET /api/v1/system/info` (`daemonInstanceId` parity) and attaches non-destructively when verified; otherwise spawns `extraResources/bin/maltord` with `--fallback-ephemeral-port --ready-stdout --parent-stdin-eof` and stops it via `stdin.end()` |
| **Shell Integration** | Tray, window state, deep links, notifications, login item, `electron-updater` | Close-to-tray lifecycle; single-instance lock; validated `maltor://` deep links and file-open targets; background-only native notifications; opt-in login item; preload exposes only `window.__MALTOR_DESKTOP__` (`@maltor/contract/desktop-bridge`) — zero business logic/IPC |
| **Security Boundary** | `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webSecurity: true`, `app://maltor`, Electron Fuses, deny-all session permissions | Bundled assets served over a traversal-guarded privileged `app://maltor` protocol with daemon-origin-scoped CSP (never `file://`); packaged builds disable DevTools and enforce `RunAsNode: false`, `EnableNodeCliInspectArguments: false`, `OnlyLoadAppFromAsar: true` |
| **Window Chrome** | Unified hidden titlebars on all desktop OSes | macOS `hiddenInset` + calibrated traffic lights (`leading`); Windows/Linux `titleBarStyle: "hidden"` + theme-synced native `titleBarOverlay` (`trailing`, preserving Windows 11 Snap Layouts, `draggableTitlebar: true`); standard CSS drag regions (`-webkit-app-region`) |
| **Rendering & E2E** | Single Chromium engine | One renderer engine across macOS, Windows, and Linux; real-window Playwright `_electron` E2E against the real `maltord` binary |
| **Distribution & Updater** | `electron-builder` + `electron-updater` | Per-arch signed platform installers (macOS `arm64`/`x64` `.dmg`/`.zip`, Windows `x64`/`arm64` NSIS, Linux `x64`/`arm64` AppImage/`.deb`), bundled `maltord` binary, dual-binary signing, `latest-mac.yml`/`latest.yml`/`latest-linux*.yml` manifests, and GitHub Releases + Cloudflare R2 delivery |

---

## 5. Mobile Companion (`apps/mobile`, Planned — Not Yet in Tree)

| Area | Choice & Target Version | Role |
| --- | --- | --- |
| **Framework** | Expo (React Native) | Native iOS/Android phone companion (`Apache-2.0`); shares no UI surface with `apps/web` |
| **Platform APIs** | `expo-notifications`, `expo-secure-store`, `expo-camera`, Live Activities | Redacted push alerts, OS Keychain/Keystore + biometrics, `maltord pair` QR camera pairing, live run status |
| **Contract & Sync** | `@maltor/contract` (`HostConnectionPool`) | Direct HTTP(S)/WS(S) against `maltord` with `(daemonInstanceId, stream)` `lastSeq` replay and `idempotencyKey` |
| **Connectivity** | LAN/Tailscale direct + opt-in zero-knowledge E2EE WS relay | `X25519` QR pairing, zero user accounts; stateless relay never sees plaintext |
| **Dual-Region Push** | `exp.host` wake alerts + China Mainland Android outbound IM plugins | iOS (global/CN) and global Android use redacted `exp.host` wake alerts; China Mainland Android pairs foreground service fallback with outbound WeChat iLink, WeCom, and Feishu plugins |

See [ADR 004](../adrs/004-client-surface-separation.md) for client surface separation and [ADR 005](../adrs/005-licensing-and-cloud-delivery.md) for licensing and cloud delivery boundaries.
