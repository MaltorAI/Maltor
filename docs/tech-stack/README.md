# Tech Stack Baseline

> **Living Reference Baseline**: This document records the current recommended tech stack for Maltor. It is **not** a frozen contract. As requirements change, any dependency or tool may be added, removed, or replaced after user confirmation. Agents should propose changes when concrete constraints warrant them rather than treating this list as immutable.

---

## 1. Runtime, Monorepo, and Quality Gates

| Area | Choice & Target Version | Why | Notes |
| --- | --- | --- | --- |
| **Runtime** | Node.js `>= 24.15 LTS` | Aligned with Electron 41–45 bundled Node (`24.18–24.23`) and `ultracite` minimum `>= 24.15.0`; enables built-in `node:sqlite` | Required for both dev daemon and prod `utilityProcess` parity |
| **Package Manager** | `pnpm` `v12+` | Strict workspace linking, `pnpm-workspace.yaml` `catalog:` pinning, and explicit `allowBuilds` approvals | No Turborepo/Nx; no Makefile; unified `pnpm check` script in root `package.json` |
| **Language** | TypeScript `^7.0.2` | `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax` | `skipLibCheck: true` required while on Drizzle RC |
| **Lint & Format** | `oxlint` + `oxlint-tsgolint` (`typeAware: true, typeCheck: true`) + `oxfmt` | Fast single-pass type-aware linting and formatting | Extend modular `ultracite/oxlint/*` (`core`, `react`, `vitest`, `playwright`) and `ultracite/oxfmt` presets, `oxlint-tailwindcss` for Tailwind class checks, plus `outtrue` (`recommended` plus the architectural rules `semantic-tokens-only`, `no-theme-overrides`, `no-cross-surface-imports`, `dev-only-imports`, and `one-way-imports`), layered with Maltor `overrides` (including custom `no-restricted-imports` boundary rules such as banning `electron`/`drizzle-orm` in shared packages and web/design-system shells). Do **not** run `ultracite init` over repo `AGENTS.md`/`CLAUDE.md` |
| **Dead Code & Dep Hygiene** | `knip` (`6.56.0`) | Detects unused files, exports, and dependencies across the 4-package workspace | Configured inline in root `package.json`; runs in `pnpm check` and CI |
| **Git Hooks** | `lefthook` + `@commitlint/cli` (`@commitlint/config-conventional`) | Runs `oxfmt`/`oxlint` on `pre-commit`, Conventional Commits validation on `commit-msg`, and tests on `pre-push` | Enforces local hygiene before CI |
| **Bundling** | `tsx`, `tsdown`, `electron-vite` `6.x` + `vite` `8.x`, `electron-builder` `26.x` | Fast watch/dev and clean workspace bundling | `tsdown` bundles workspace code only; keep `node-pty`, `pino`/`pino-roll`, and runtime deps `external`. Stage desktop prod via `pnpm --filter @maltor/desktop --prod deploy` |
| **Testing** | Static gate + `vitest` `5.x` + `@playwright/test` | 3-layer Testing Trophy | Static (`oxfmt` + `oxlint --type-aware --type-check`) -> Node (`contract` + `daemon` real SQLite/HTTP/WS/git/`fake-acp-agent` + `web` pure logic) -> E2E (Web desktop + narrow/compact fallback viewports + real Electron `_electron.launch()`). Vitest Browser Mode is an optional candidate |

---

## 2. Shared Contract & Daemon (`packages/contract`, `apps/daemon`)

| Area | Choice & Target Version | Why | Notes |
| --- | --- | --- | --- |
| **Validation** | `zod` `4.x` (`4.6+`) | Standard Schema v1; single source for RPC, DB JSON, MCP, and WS schemas | Zero runtime deps in `packages/contract` |
| **RPC** | `@orpc/contract`, `@orpc/server`, `@orpc/client` (`1.17.x`) | Contract-first typed RPC decoupling `apps/web` from `apps/daemon` | Pin to stable `1.17.x`; do **not** install `@orpc/msw` (requires `2.0.0-beta.*`) |
| **HTTP & WS** | `hono` `5.x`, `ws` | Lightweight HTTP/OpenAPI/MCP router and per-host multiplexed WS | Monotonic `seq` scoped to `(daemonInstanceId, stream)`, ring buffer, 32ms coalescing |
| **Database** | `node:sqlite` (`DatabaseSync`) + `drizzle-orm@1.0.0-rc.6` + `drizzle-kit@1.0.0-rc.6` | Built-in SQLite without a second C++ native module | Pragmas: `journal_mode=WAL`, `synchronous=NORMAL`, `busy_timeout=5000`, `foreign_keys=ON`. Run `backup()` before migrations. Exact `1.0.0-rc.6` pin (`0.45.4` lacks `node-sqlite`) |
| **ACP & MCP** | `@agentclientprotocol/sdk@2.15.x`, `@modelcontextprotocol/server` (`2.4+`) | Standard ACP v1 stdio NDJSON + in-process MCP v2 Streamable HTTP (`/mcp`) | Import root `.` of ACP SDK (v1 stable); isolate raw SDK types behind the ACP driver boundary in `@maltor/agents` |
| **Terminal** | `node-pty@1.1.0` | Sole permitted C++ native addon (N-API) | Prebuilds on macOS/Windows only; Linux requires compiler until `1.2.0` GA (see [node-pty-and-packaging.md](../notes/node-pty-and-packaging.md)) |
| **Git & Process** | `shell-env` + Node 24 built-ins | Worktrees, process groups, GUI `PATH` hydration | `shell: false` for ACP spawns; detached process groups + tree reaping |
| **Logging** | `pino` `10.x` + `pino-roll` | Structured `daemon.log` + bounded `acp-trace/*.ndjson` | Keep `external` in `tsdown` |
| **Workflow definitions** | `yaml` | Workflow DAG definitions | On-demand |
| **Background notifications** | `web-push` | Background notifications | On-demand; deferred/superseded for mobile by planned native `apps/mobile` ([ADR 004](../adrs/004-client-surface-separation.md)). See [multi-host VAPID caveat](../notes/dependencies-and-caveats.md#4-multi-host-web-push-vapid) for the retained browser Web Push constraint |
| **MCP Apps bridge** | `@modelcontextprotocol/ext-apps` (`2.x`) | Sandboxed HTML artifact bridge | On-demand |

---

## 3. Web Shell (`apps/web`)

| Area | Choice & Target Version | Why | Notes |
| --- | --- | --- | --- |
| **Core UI** | React `19`, Vite `8`, Tailwind CSS `v4`, `shadcn` (`4.24.1`, Base UI `base-nova` in `packages/ui/components.json`), `cn`, native OS system fonts by default + on-demand Fontsource presets | Dense desktop controls (28px inputs/selects, `sm`/`xs` buttons 28/24px, default button 32px; `base-nova` primitives with a 4-step platform-adaptive type scale `12/13/14/16px` macOS vs `12/14/15/17px` Windows/Linux via `html[data-platform]`, 3-tier surface luminance ladder, global `0.5px` `--hairline` dividers, unified Scheme A `1.5px` zero-overflow inset focus ring via `--focus-ring` = 75% `--ring`, Tier 1 `[data-focus-tier="ambient"]` zero-ring work surfaces, and `1.5px` centered splitters) with zero Radix dependency | Add primitives via `pnpm --filter @maltor/ui exec shadcn add <component>` (`packages/ui` uses `@maltor/ui/*` self-referencing); keep `"rsc": false`; prefer expressing desktop feel via `globals.css`, token derivation, or L2–L4 composition first, with minimal documented edits to `packages/ui/src/components/ui/*.tsx` allowed when cleaner than brittle CSS overrides (`oxlint.config.ts` still enforces zero `@radix-ui/*`/`lucide-react`/`@ai-sdk/*` imports in `packages/ui/src/components/ui/**`); use `render` prop instead of `asChild`; keep pure `oklch` tokens via `outtrue/semantic-tokens-only` and `outtrue/no-theme-overrides`. Independent Sans (UI & Prose) and Mono (Code & Terminal) presets default to `"system"` (`0 KB` first-paint web font load) plus Prose (`13–16px`, default `14`) and Code/Terminal (`12–16px`, default `13`) font sizes; lazy-load `inter`, `jetbrains-mono`, `geist`, `geist-mono`, `ibm-plex-sans` (Latin only), and `ibm-plex-mono` (`400/500/600`) on demand |
| **Routing & State** | `@tanstack/react-router`, `@tanstack/react-query` `v5`, `zustand`, `@tanstack/react-hotkeys` | URL state + server cache + high-frequency stream stores + declarative platform-aware shortcuts | All Query keys (`["host", hostId, ...]`) and Zustand stores (`storesByHost.get(hostId)`) **must** be scoped by `hostId`. `@tanstack/react-hotkeys` (`1.1.x`, installed in `apps/web`) is the single shortcut source in `apps/web/src/lib/shortcuts.ts`, gated by focus layers |
| **i18n** | `i18next` (`27.x`) + `react-i18next` (`18.x`) | Typed EN + `zh-CN` UI resources | Keep keys typed in source |
| **Terminal** | `@xterm/xterm` (`6.x`) + `@xterm/addon-fit` + `@xterm/addon-web-links` + `@xterm/addon-unicode11` | High-throughput terminal rendering | Canvas renderer in narrow-window (`< 768px`) compact fallback; direct ref piping only (never store PTY chunks in React state); themed via `@maltor/ui/theme` `resolveTerminalTheme()` from the active Shiki built-in theme JSON (`minimumContrastRatio: 4.5`, alpha-preserving selection) and live-synced to `fontStore.codeFontSize` |
| **Primitives & Feedback** | Configured `iconLibrary` (in `packages/ui/components.json`), Base UI `toast` (`@maltor/ui/components/ui/toast`), `react-error-boundary`, Base UI Command/Combobox/Dialog & Sheet | Consistent icons, toasts, boundaries, command palette, and narrow-window compact drawers | Use native Base UI `toast`/Command/Dialog/Sheet; avoid `sonner` and `cmdk` focus/portal conflicts |
| **Layout, Lists & Drag-and-Drop** | `react-resizable-panels`, `@tanstack/react-virtual`, shadcn `message-scroller` (`@shadcn/react` `0.3.1`), `@xyflow/react` + `@dagrejs/dagre`, `@dnd-kit` | Desktop multi-pane layout (`>= 768px` only), completed-message virtualization, chat scroll anchoring / auto-scroll / jump-to-latest, workflow DAG editor/viewer, and Kanban | `message-scroller` (+ `message`, `bubble`, `marker`, `trace`, `attachment`, `collapsible`) installed in `@maltor/ui`; remaining libs on-demand (verify `@dnd-kit/react` API when adopted) |
| **Streaming Markdown, Diagrams, Diffs & Light Editing** | `streamdown` (`2.8.3`), `@streamdown/code`, `@streamdown/mermaid`, `@streamdown/math` (`katex`), `@streamdown/cjk`, `@pierre/diffs` + `shiki` (`4.x`, installed in `@maltor/ui`), `@codemirror/*` (CM6), `@pierre/trees` | Streaming & static markdown with Shiki 4 syntax highlighting, lazy Mermaid rendering (after fence close), KaTeX math, CJK support, streaming `animated`/`caret` pure props, controlled `file://` file+line badges, split/unified diffs, light code edits, and file tree | `@maltor/ui/blocks/markdown/*` (lazy-loaded Streamdown + `streamdown/styles.css` + all 4 plugins + streaming `animated`/`caret` props + controlled local `file://` `<button>` badges via `onFileOpen` + Base UI link-safety dialog + strict `rehype-harden` defaults) and `@maltor/ui/blocks/code/*` (`@pierre/diffs` + Shiki) keep `streamdown`, `sd-fadeIn`, `mermaid`, `katex`, and Shiki themes/grammars out of first-paint chunks; CM6 and `@pierre/trees` on-demand |
| **Forms, GenUI & Data Visualization** | `@tanstack/react-form`, `@json-render/react` + `@json-render/shadcn` + `partial-json`, Recharts (`shadcn Charts`), `@number-flow/react` | Config center forms + raw JSON/YAML toggle, schema-bound inline GenUI, analytics charts, and animated numeric readouts | `@number-flow/react` (`0.6.x`) is installed and active via `@maltor/ui/components/ui/number-flow` (ADE Composer metrics); remaining libs on-demand |
| **Visual Polish & Icons** | `motion` (`15.x`, installed in `@maltor/ui`), `@lobehub/icons` | Zero-bounce springs, layout-shared indicators, and provider icons | `motion/react` mounted once via `@maltor/ui/motion/provider` (`LazyMotion features={domMax} strict` + `MotionConfig reducedMotion="user"`); `@lobehub/icons` on-demand |
| **PWA** | `vite-plugin-pwa` | Installable PWA shell (optional; never cache authenticated API responses) | On-demand; deferred/superseded for mobile by planned native `apps/mobile` ([ADR 004](../adrs/004-client-surface-separation.md)) |
| **Dev Mocking** | `msw` (`3.x`) | Parallel frontend development (`dev:mock`) | Plain HTTP + `ws.link` typed with `@maltor/contract` Zod schemas; gated on `import.meta.env.DEV && import.meta.env.VITE_MSW === "true"` (`outtrue/dev-only-imports`); disabled in Playwright E2E |

### Core UI Engineering Foundations

1. **Multi-host connection pool & status banner**: `HostConnectionPool` with explicit per-host banner states (`connecting | connected | degraded | reconnecting | offline | auth-expired | host-unavailable | replay-too-old`).
2. **Semantic `oklch` UI tokens & unified Shiki code/diff/terminal channel**: Official `shadcn` Base UI (`neutral`, matching `packages/ui/components.json`) light/dark `oklch(...)` UI tokens in `packages/ui/src/styles/globals.css`, paired with an orthogonal curated Shiki built-in theme channel (`github`, `vitesse`, `catppuccin`, `rose-pine`) driving `@maltor/ui/blocks/code/*` (`@pierre/diffs` + Shiki) and `@xterm/xterm` (`resolveTerminalTheme()` with `minimumContrastRatio: 4.5` — see [packages/ui/docs/theme.md](../../packages/ui/docs/theme.md)), guarded by `outtrue/semantic-tokens-only` and `outtrue/no-theme-overrides`.
3. **Layered keyboard focus scoping**: Explicit focus layers (`global`, `route`, `dialog-drawer`, `editor`, `terminal`) so shortcuts never leak into active terminals or editors.
4. **Narrow-window compact fallback (`< 768px`)**: Use `dvh`, `window.visualViewport`, and `env(safe-area-inset-*)` only for narrow windows and on-screen keyboards so controls are not clipped; `apps/web` targets desktop & wide-screen browsers, not phones (see [ADR 004](../adrs/004-client-surface-separation.md)).
5. **Streaming markdown boundary**: Virtualize completed messages only; keep the active streaming turn outside the virtualizer.

---

## 4. Desktop Shell (`apps/desktop`)

| Area | Choice & Target Version | Role |
| --- | --- | --- |
| **Shell** | `electron` (`45.x`, bundles Node `24.23`) | Window, tray, native dialogs, `powerSaveBlocker`, `safeStorage`, `utilityProcess.fork()` |
| **Window Chrome** | Per-OS titlebar options (no custom frame) | macOS `hiddenInset` with calibrated traffic lights, Windows `titleBarOverlay` preserving Win11 Snap Layouts, Linux native WM decorations with `autoHideMenuBar` |
| **Shell Integration** | Main-process modules (`menu`, `tray`, `window-state`, `shell-prefs`, `open-targets`, `ipc`) | Native app menu + tray; `window-state.json` bounds persistence and `shell-prefs.json` theme/background persistence in `userData`; single-instance lock; validated `maltor://` deep links and file-open targets; background-only native notifications; badge count + taskbar progress; OS confirm dialogs with per-OS button order; opt-in login item |
| **Security Boundaries** | Privileged `app://maltor` scheme + IPC sender/URL validation | Serves the bundled renderer with root-containment/traversal checks; blocks in-app navigation and routes sanitized external links through `shell.openExternal`; validates IPC senders and payloads |
| **Build & Package** | `electron-vite` (`6.x`), `electron-builder` (`26.x`), `electron-log` | Main/Preload/Renderer build + `.dmg`/`.exe`/`.AppImage` staged via `pnpm --filter @maltor/desktop --prod deploy` |

---

## 5. Planned Mobile Companion (`apps/mobile` — Roadmap)

A dedicated native iOS/Android companion (`apps/mobile`, roadmap) serves phone workflows: native APNs/FCM push and Live Activities, lock-screen and one-tap approvals, camera QR pairing with `maltord pair`, OS Keychain/Keystore + biometric auth, and quick text/voice follow-up prompts. It consumes `@maltor/contract` directly against `maltord` (HTTP/oRPC + multiplexed WS, `daemonInstanceId` + `lastSeq` replay, `idempotencyKey`, SHA-256-hashed pairing tokens) and shares no UI surface with `apps/web`. Stack selection is deferred to its own spec — see [ADR 004](../adrs/004-client-surface-separation.md).
