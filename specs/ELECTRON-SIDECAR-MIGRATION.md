# Maltor Electron 薄壳 + Rust `maltord` Sidecar 迁移规格与执行蓝图

- **Status**: Verified（`WAVE-E1` → `WAVE-E4` 全部完成独立审计、Step 5 精简与销账，详见 `specs/LEDGER.md`）
- **关联决策**：[ADR 006 (Accepted)](../docs/adrs/006-electron-thin-shell-and-rust-sidecar.md)（替代 [ADR 002](../docs/adrs/002-desktop-and-runtime.md)）
- **定位**：定义将桌面端 `apps/desktop` 从 **Tauri v2 + 同进程 `daemon-core`** 切换至 **Electron 零原生插件薄壳 + Rust `maltord` 单二进制 Sidecar** 的完整契约、差异清单、安全红线、更新与 Agent 连续性设计、三端打包签名方案及分波次验收标准。

---

## 1. 目标架构拓扑与不变式

```mermaid
flowchart TB
    subgraph Cargo["Cargo Workspace (AGPL-3.0-only) — 纯 Rust 运行时"]
        C_CONTRACT["crates/contract\nDTO / OpenAPI 3.1 / WS Schema"]
        C_PROCESS["crates/process\nPGID / Win32 Job Object / Incarnation"]
        C_AGENTS["crates/agents\nACP + Native Drivers / Framer"]
        C_CORE["crates/daemon-core\nSQLite WAL / PTY / Git / Keyring / Domains"]
        A_DAEMON["apps/daemon (maltord)\naxum HTTP+WS / rmcp / --parent-stdin-eof / optional embed-web"]
    end

    subgraph Pnpm["pnpm Workspace — 全量 TS/React 客户端与桌面薄壳"]
        P_CONTRACT["packages/contract (Apache-2.0)\nGenerated SDK + Zod v4 + HostConnectionPool + MaltorDesktopBridge"]
        P_UI["packages/ui (Apache-2.0)\nPure Presentational UI (-webkit-app-region)"]
        A_WEB["apps/web (AGPL-3.0-only)\nReact 19 Workbench (>= 768px)"]
        A_DESKTOP["apps/desktop (AGPL-3.0-only)\nElectron Thin Shell (Zero Native Addons)\napp://maltor + Preload Bridge + Sidecar Manager"]
        A_DS["apps/design-system (Apache-2.0)"]
        A_MOBILE["apps/mobile (Apache-2.0, Expo)"]
    end

    C_CORE --> C_CONTRACT
    C_CORE --> C_PROCESS
    C_CORE --> C_AGENTS
    A_DAEMON --> C_CORE
    C_CONTRACT -. "pnpm contract:gen" .-> P_CONTRACT
    A_WEB --> P_CONTRACT
    A_WEB --> P_UI
    A_DESKTOP --> P_CONTRACT
    A_DESKTOP -. "extraResources/bin/maltord[.exe]\n(no embed-web) + stdin EOF / runtime.json" .-> A_DAEMON
    A_DESKTOP -. "app://maltor 静态托管 apps/web/dist" .-> A_WEB
    A_DS --> P_UI
    A_MOBILE --> P_CONTRACT
```

### 不可退让的 6 条架构红线

1. **零原生 Node 插件**：`apps/desktop` 主进程保持 100% 纯 TS/JS，严禁引入 `node-pty`、`better-sqlite3`、`keytar`、`node-gyp` 或任何原生 `.node` 模块；所有 OS 底层能力（PTY、SQLite、Git、Keyring、进程树、ACP、MCP）100% 留在 Rust `maltord`。
2. **零业务 IPC**：Electron `ipcMain` / `preload` 仅暴露 `packages/contract/src/desktop-bridge.ts` 中的薄壳原语（`window.__MALTOR_DESKTOP__`）；业务 HTTP/WS 流量一律经 `127.0.0.1` 与 `maltord` 通信，`apps/web` 保持 0 个 `electron` 直接导入。
3. **单二进制复用与零资源重复**：桌面随包 `maltord` 关闭 `embed-web` feature（前端由 Electron `app://maltor` 直接从 `apps/web/dist` 提供）；独立发行的 `maltord` CLI 继续启用 `embed-web` 以支持离线 `maltord start --web`。
4. **分层开源协议不变**：`apps/desktop` 移回 `pnpm` workspace 后仍声明 `"license": "AGPL-3.0-only"`，与根 `LICENSE` 矩阵一致；`packages/{contract,ui}` 与 `apps/{mobile,design-system}` 保持 `Apache-2.0` 且禁止依赖 `AGPL-3.0-only` 包。
5. **零跨 `apps/*` 代码导入**：`apps/desktop` 仅通过构建产物复制打包 `apps/web/dist` 和 `maltord` 二进制，不得在 TS 源码中 `import` `apps/web` 模块（继续由 `oxlint.config.ts` `BAN_CROSS_APPS` 强制拦截）。
6. **Electron 最小权限安全基线**：`contextIsolation: true`、`sandbox: true`、`nodeIntegration: false`、`webSecurity: true`、自定义协议 `app://maltor`（禁止 `file://`）、严格导航/弹窗白名单，生产包开启 Electron Fuses（禁用 `RunAsNode` 与 `EnableNodeCliInspectArguments`、强制 `OnlyLoadAppFromAsar`）。

---

## 2. 壳更新与运行中 Agent 连续性设计（对标 `pingdotgg/t3code`）

### 2.1 `pingdotgg/t3code` 实况调研结论

公开仓库 `pingdotgg/t3code` 在“桌面壳更新 / 重启时保持 Agent 继续运行”上实际分为两层，而非单靠 Electron 子进程脱缰实现：

1. **外部系统服务模式（`t3 service install`）**：将后端注册为 OS 用户级后台服务（`launchd` / `systemd` / Task Scheduler），Electron 桌面仅为无状态遥控壳。壳更新重启时后台服务不中断，Agent 持续运行。
2. **桌面自带本地后端模式**：调用 `autoUpdater.quitAndInstall()` 时**同样会停掉随包后端**（其仓库甚至出现过未等 turn 完成就触发 `quitAndInstall()` 强断工具调用的 Issue）。其补救机制是：
   - 更新前避免在活跃 turn 中静默重启；
   - 提供可选开关 **`Continue threads after restarts`**（默认关闭）：重启前持久化 thread 与 provider session resume 状态，重启后尝试自动续接下一轮（但正在执行中的长耗时 bash/tool 子进程在硬重启时仍会被打断）。

### 2.2 Maltor 的三态连续性契约（本次迁移 MVP vs 后续演进）

| 场景 | 本次迁移（MVP）行为 | 原因与工程约束 |
| --- | --- | --- |
| **渲染进程崩溃 / 页面 Reload** | **100% 零中断** | `maltord` 在独立进程运行，渲染重连后凭 `(daemonInstanceId, lastSeq)` 无损回放追平 |
| **Close-to-tray（关窗口不退出）** | **100% 零中断** | 三端统一隐藏窗口驻留托盘，`maltord` 与全部 Agent/PTY 持续运行 |
| **`AttachedExternal` 模式壳更新重启**（连接独立启动的本地 `maltord` 或远程主机） | **100% 零中断** | Electron 退出绝不终止外部 `maltord`；新壳启动重新探活附着并增量追平 |
| **`ManagedSidecar` 模式壳更新重启**（桌面自带 `resources/bin/maltord`） | **绝不静默打断；空闲或确认后优雅重启** | Windows 文件锁禁止覆盖正在运行的 `maltord.exe`，且放生旧进程会造成壳/内核协议版本漂移与孤儿泄漏。下载完成后若 `hasBlockingWork === true` 仅展示非打断更新横幅，待空闲或用户显式确认后先经 `stdin.end()` 优雅停机 `maltord`，再执行 `quitAndInstall()` |

> **后续演进路线（Out of Scope，本次迁移不阻塞，后续可在 `specs/LEDGER.md` 立项）**：
>
> - **Phase S1（`maltord service install`）**：一键将 `maltord` 安装到用户目录版本化路径并注册 `launchd` / `systemd --user` / Windows Task Scheduler 后台服务。桌面自动以 `AttachedExternal` 附着，从而让**本地单机用户升级桌面壳也能 100% 零中断保活 Agent**，且 `maltord` 自身在任务空闲时平滑换版。
> - **Phase S2（`Continue threads after restarts`）**：基于 `crates/daemon-core` SQLite 持久化与启动崩溃对账机制，记录 provider `session_id` 与断点上下文，支持 `maltord` 重启后按开关自动续跑线程。

---

## 3. 核心契约锁定（实施前冻结）

### 3.1 `maltord` Sidecar CLI 与生命周期协议（`apps/daemon` + `crates/daemon-core`）

在保留现有 `maltord start` 全部参数兼容的前提下，新增 3 个只面向 Sidecar 托管的 CLI 标志（[apps/daemon/src/cli.rs](../apps/daemon/src/cli.rs)）：

| 标志 | 语义与安全约束 |
| --- | --- |
| `--parent-stdin-eof` | 监听 `stdin` 读取至 `EOF`（`Ok(0)` 或断管错误），在 `wait_for_shutdown_signal()` 的 `tokio::select!` 中与 `SIGINT`/`SIGTERM` 并列触发同一个 `daemon.stop().await` 优雅停机链（`mark_not_ready` → `shutdown_ws_hub` → `stop_http_server(5s)` → `shutdown_domains(3s)` → `destroy_all_ptys` → `reap_processes(2s)` → `close_storage` → `cleanup_runtime_json` → `release_daemon_lock`）。**跨 macOS/Linux/Windows 统一优雅退出**，且在 Electron 崩溃 / `SIGKILL` / 任务管理器强杀时由 OS 内核自动关闭管道触发清理，杜绝僵尸/孤儿进程。 |
| `--fallback-ephemeral-port` | 当首选端口（dev `14310` / prod `4310`）被非 Maltor 进程占用触发 `AddrInUse` 时，自动回退绑定 `127.0.0.1:0`（仅当 `host` 为回环地址且端口非 `0` 时生效；复用 `crates/daemon-core/src/transport/host.rs` 既有回退语义）。 |
| `--ready-stdout` | `start_maltord` 就绪并完成 `runtime.json` 原子落盘后，向 `stdout` 写入**单行** NDJSON 并 flush：`{"type":"maltord:ready","host":"127.0.0.1","port":4310,"baseUrl":"http://127.0.0.1:4310","wsUrl":"ws://127.0.0.1:4310/ws","mcpUrl":"http://127.0.0.1:4310/mcp","daemonInstanceId":"...","runtimeFile":"..."}`。**严禁输出 `token` 字段**；所有 `tracing` 日志维持严格走 `stderr`（已由 `init_stderr_tracing()` 保证）。 |

### 3.2 Electron `DaemonManager` 启动、附着与凭据流

1. **优先外部附着（`AttachedExternal`）**：
   - 解析目标 `runtimeFile`（优先 `MALTOR_DEV_RUNTIME_FILE`，否则 `<dataDir>/runtime.json`）。
   - 若文件存在（大小 `<= 64 KB`、合法 JSON），发起带 `Authorization: Bearer <token>` 的数字回环 `GET <baseUrl>/api/v1/system/info` 探针（超时 `2000 ms`），校验响应体 `daemonInstanceId` 与 `runtime.json` 一致。
   - 校验通过 → 进入 `AttachedExternal` 模式，保存凭据，`stop()` 为 no-op。
2. **拉起受管 Sidecar（`ManagedSidecar`）**：
   - 二进制路径解析：
     - 生产包：`path.join(process.resourcesPath, "bin", process.platform === "win32" ? "maltord.exe" : "maltord")`；
     - 开发态：优先 `MALTOR_DAEMON_BIN` 环境变量，回退至 `<repoRoot>/target/debug/maltord[.exe]`。
   - 启动命令：
     ```ts
     spawn(
       maltordBin,
       [
         "start",
         "--env",
         mode,
         "--host",
         "127.0.0.1",
         "--port",
         preferredPort,
         "--data-dir",
         dataDir,
         "--fallback-ephemeral-port",
         "--parent-stdin-eof",
         "--ready-stdout",
         ...extraAllowedOrigins.flatMap((o) => ["--allowed-origin", o]),
       ],
       {
         stdio: ["pipe", "pipe", "pipe"],
         windowsHide: true,
         env: sanitizedEnv, // 移除 ELECTRON_RUN_AS_NODE，不传明文 token 到 argv
       }
     );
     ```
   - 并发锁竞争容错：若子进程因 `AlreadyRunning`（另一实例刚抢到 `maltord.lock`）退出，重探一次 `runtime.json`；若探活成功平滑切入 `AttachedExternal`，否则返回清晰错误。
   - 凭据交接：解析 `stdout` 的 `maltord:ready` 行 → 读取 `runtimeFile`（`0600`）校验 `daemonInstanceId` 与 `baseUrl` 一致 → 探活 `GET /api/v1/system/info` 确认鉴权通过 → 缓存 `LocalDaemonCredentials` 供 `bridge.getLocalDaemonCredentials()` 返回。
   - 优雅停机：`child.stdin.end()` 触发 `--parent-stdin-eof` 优雅停机，等待上限 **`12_000 ms`**（覆盖 `maltord` `5s HTTP + 3s domains + 2s reap = 10s` 总预算，修正旧 Electron 仅 `5s` 过短的隐患）；超时后再发 `SIGTERM`（POSIX）或强杀 `child.kill()`。
   - 崩溃观测：若 `ManagedSidecar` 在非停机状态下意外退出，记录脱敏后的末尾 4 KB `stderr` 并触发受控重连/报错提示（不静默吞错）。

### 3.3 `OriginHostPolicy` 更新（`crates/daemon-core/src/runtime/auth.rs`）

- 将 `TAURI_WEBVIEW_ORIGINS`（`tauri://localhost`、`http://tauri.localhost`、`https://tauri.localhost`）替换为 `ELECTRON_DESKTOP_ORIGINS = ["app://maltor"]`（在 `is_loopback` 分支自动加入 `allowed_origins`，保证独立运行的本地 `maltord` 天然接受桌面端 `AttachedExternal` 连接）。
- `normalize_origin()` 移除 `tauri://localhost` 分支，保留 `http` / `https` 与 `app://maltor`（无端口、无通配符、无路径/凭据/尾斜杠）。
- 保留开发态 `http://127.0.0.1:5173` / `http://localhost:5173` 与 `--allowed-origin` / `MALTOR_ALLOWED_ORIGINS`（用于 Cloudflare Pages `https://app.maltorai.com` 或远程主机白名单）。

---

## 4. 旧 Electron (`877f108~1`) → 新 Electron 薄壳的功能差量与回迁清单

> 仓库 Git 历史 `877f108~1:apps/desktop` 保留了完整的旧 Electron 薄壳骨架（`window`、`window-chrome`、`window-state`、`tray`、`menu`、`security`、`lifecycle`、`open-targets`、`protocol`、`shell-prefs`、`preload` 及单测），**可直接择优复活并结合当前 Tauri 壳已强化的 9 项能力升级**，避免重复造轮子：

| 模块 | 复活自 `877f108~1` | 必须从当前 Tauri `apps/desktop` 回迁/升级的增量 |
| --- | --- | --- |
| **`preload/index.ts` & `ipc.ts`** | 全部 21 个桥接方法 + `platform` / `isPackaged` | 补齐 6 个新增只读/就绪契约字段（`titlebarInset`、`draggableTitlebar`、`initialFullscreen`、`initialWindowFocused`、`menuOwnsWorkspaceShortcuts`、`notifyReady`）；在首屏前同步写入 `documentElement.dataset.{platform,host,titlebarInset,fullscreen,windowFocused}`；保持 `shell:get-local-daemon-credentials` 等仅通过 `ipcRenderer.invoke` 暴露且零业务 IPC |
| **`window.ts` & `window-chrome.ts`** | `hiddenInset`、窗口状态记忆、`before-input-event` 生产快捷键拦截、Win32 `FluentOverlayScrollbar` | ① **三端统一隐藏标题栏**：macOS `titleBarStyle: "hiddenInset"` + 实测校准红绿灯 `{ x: 16, y: 14 }`（`titlebarInset: "leading"`），**Windows 与 Linux 统一启用 `titleBarStyle: "hidden"` + 原生 `titleBarOverlay`（`height: 44`、随主题/底色动态调用 `setTitleBarOverlay` 同步 `color`/`symbolColor`、保留 Win11 Snap Layouts，`titlebarInset: "trailing"`）**，三端全量 `draggableTitlebar: true`；② 首屏 `notifyReady` 揭幕 + **2 秒超时兜底显窗**防白屏/永不显窗；③ macOS 同步设置 `"<name> — Edited"` / `"Maltor — Edited"` 标题与 `setRepresentedFilename`/`setDocumentEdited`；④ 显式设置最小窗口 `640×480` |
| **`security.ts` & `protocol.ts`** | `app://maltor` 抗路径遍历静态托管、250ms 防重复外部打开 | 完整对齐当前 Tauri `security.rs` 导航/弹窗分类器：内部仅放行 `app://maltor`、精确 dev origin、`about:blank`；外部仅允许无凭据/无控制字符的 `http(s)` 与 `mailto`；显式拦截 `file:`、`data:`、`javascript:`、`tel:`、非空 `about:` 与超长 URL；配置显式生产 CSP（仅允许 `app://maltor` 与 loopback HTTP/WS 连接，远端主机允许 `https:`/`wss:`） |
| **`lifecycle.ts` & `tray.ts`** | 托盘图标、阻塞退出守卫 | **全平台统一 Close-to-tray**（对齐 Tauri：macOS/Windows/Linux 点击关闭按钮一律隐藏窗口驻留托盘，仅显式 Quit 才走 `QuitCoordinator` 阻塞确认守卫；修正旧 Electron 在 Win/Linux 点关闭直接退出的差异）；支持静态模板托盘图标 + Show / Settings / Check for Updates… / Quit 菜单 |
| **`open-targets.ts`** | 32 条 FIFO 队列与单实例转发 | 补齐 **500 ms 同目标去重窗口** + 控制字符/超长负载拒绝（对齐 `apps/desktop/src/open_targets.rs`） |
| **`shell-prefs.ts`** | `shell-prefs.json` 读写 | 补齐 **`zoomFactor` 持久化（`0.75..=1.75`）**、64 KB 上限、`0700` 目录 + `0600` 原子写入，移除旧 `backgroundPolarity` 覆盖限制 |
| **`updater.ts`（全新模块）** | 无 | 封装 `electron-updater`：复用 `MALTOR_UPDATER_ENDPOINTS`（HTTPS-only、无凭据、`<= 8` 条、`<= 2048 B`、默认 `https://releases.maltorai.com` + GitHub Releases 回退）；接入 `"Check for Updates…"` 菜单；实现 **`hasBlockingWork` 非打断守卫**与**无签名 macOS 优雅降级为检测+外链下载** |
| **`daemon-manager.ts`（重写）** | 接口结构与脱敏日志 | 彻底移除 `utilityProcess` / 旧 JS daemon；改为上文 §3.2 的 Rust `maltord` sidecar 管理 + `AttachedExternal` 外部附着 + `12s` 优雅停机 |
| **明确不复活的旧模块** | `secrets.ts`（`safeStorage`）、`power.ts`（`powerSaveBlocker`） | Keyring / 加密文件密钥与跨平台防休眠已由 Rust `maltord` 统一拥有，不在 Electron 重复实现 |

---

## 5. 共享 UI (`packages/ui`) 与历史 WebView 补丁清理

### 5.1 标题栏拖拽区切换（3 个源码文件 + 单测）

Electron 不识别 Tauri 专属的 `data-tauri-drag-region` 属性，需切换为标准语义化数据属性 + CSS `-webkit-app-region`：

- 受影响文件：
  - [packages/ui/src/layouts/workspace-shell.tsx](../packages/ui/src/layouts/workspace-shell.tsx)（`draggableTitlebar` 控制区域）
  - [packages/ui/src/components/segmented-control.tsx](../packages/ui/src/components/segmented-control.tsx)（no-drag 豁免）
  - [packages/ui/src/layouts/pane-resizer.tsx](../packages/ui/src/layouts/pane-resizer.tsx)（no-drag 豁免）
  - [packages/ui/src/styles/globals.css](../packages/ui/src/styles/globals.css)（新增 `[data-window-drag="true"] { -webkit-app-region: drag; }` 与 `[data-window-drag="false"], [data-window-drag="true"] :is(button, a, input, textarea, select, [role="button"], [role="tab"], [role="combobox"]) { -webkit-app-region: no-drag; }`，避免子交互控件被拖拽区吞点击）
  - [packages/ui/src/layouts/workspace-shell.test.tsx](../packages/ui/src/layouts/workspace-shell.test.tsx)（更新断言）

### 5.2 WAVE-3B WebView 兼容补丁去留判定

| 补丁项 | 位置 | 处置决策 | 理由 |
| --- | --- | --- | --- |
| Linux `WEBKIT_DISABLE_DMABUF_RENDERER` re-exec | `apps/desktop/src/platform.rs` | **随 Tauri 壳删除** | 纯 WebKitGTK 缺陷，Chromium 无此问题 |
| Linux `backdrop-filter: none` & `composer-controls` 禁模糊 | `packages/ui/src/styles/globals.css:331-336`、`composer-controls.tsx:604-640` | **彻底删除** | Electron Linux 为 Chromium，不再受 WebKitGTK 模糊卡顿制约，彻底移除平台特判分支与对应降级逻辑 |
| `WKWebView` 后台心跳暂停 & `notifyForegroundWake` | `packages/contract/src/hosts/*`、`apps/web` | **保留** | 对 macOS Safari Web 端与 Electron 后台节能均有收益，零副作用 |
| `DN-23` 冒泡期未处理文件拖放守卫 | `apps/web/src/lib/platform/runtime.ts` | **保留** | Electron 默认拖入文件也会触发页面导航，此守卫依然必须保留 |
| `titlebarInset` CSS token（`78px` 左 / `138px` 右）与全屏归零 | `packages/ui/src/styles/globals.css:1257-1288` | **保留并按 Electron 实测微调** | 与 Electron macOS `hiddenInset` / Windows `titleBarOverlay` 完全同构 |

---

## 6. 三端打包、双二进制签名与 `$0` 自动更新流水线

### 6.1 目标产物矩阵（沿用 6 目标 / 5 Runner 布局）

- **桌面安装包（`electron-builder`）**：
  - macOS `arm64`（Apple Silicon）：`.dmg` + `.zip`（Squirrel.Mac 更新包）+ `latest-mac.yml`
  - macOS `x64`（Intel）：`.dmg` + `.zip` + `latest-mac.yml`（**分包发布，不打 >220 MB Universal 包**）
  - Windows `x64` / `arm64`：NSIS `-setup.exe` + `.blockmap` + `latest.yml`
  - Linux `x64` / `arm64`：`.AppImage` + `.deb` + `latest-linux.yml`
- **独立无头后端（保持不变）**：6 平台 `maltord` 单二进制（`--features embed-web`），附 `SHA256SUMS`。
- **分发基础设施（沿用 `$0` 基线）**：
  - GitHub Releases：权威版本存档 + 回退更新源；
  - Cloudflare Pages（`https://app.maltorai.com`）：静态 `apps/web/dist`；
  - Cloudflare R2（`https://releases.maltorai.com`）：版本化产物 `<tag>/*` 配 `public, max-age=31536000, immutable`，根清单 `latest*.yml` / `SHA256SUMS` 配 `public, max-age=60, must-revalidate`。

### 6.2 关键运维差异：Tauri Minisign vs Electron OS 代码签名

> [!IMPORTANT]
> **必须提前知悉的行为变化**：
>
> - 原 Tauri Updater 使用独立的 `minisign` 密钥对（`TAURI_SIGNING_PRIVATE_KEY` / `TAURI_UPDATER_PUBKEY`），在未购买 Apple 开发者证书前也可原地验证更新。
> - 切换至 **`electron-updater`** 后：
>   - **macOS**：Squirrel.Mac **强制要求 Developer ID 签名与 Apple 公证**才能执行原地自动更新。未配置 `APPLE_CERTIFICATE` 时，自动更新检查器降级为“拉取 `latest-mac.yml` 比对版本 → 弹出更新提示并引导外部浏览器打开下载页”，绝不静默失败或报错。
>   - **Windows / Linux**：支持基于 `latest.yml` / `latest-linux.yml` 的 SHA-512 校验（Windows 配置 Authenticode 证书后额外校验签名者并消除 SmartScreen 警告）。
> - **双二进制签名硬要求**：
>   - **macOS**：`electron-builder` 的 `afterSign` / `@electron/osx-sign` 必须确保先对 `Contents/Resources/bin/maltord` 签上 **Hardened Runtime + Secure Timestamp**，再签外层 `.app` 并提交 `notarytool` 公证，否则 Gatekeeper/公证会拒收。
>   - **Windows**：签名钩子需依次签 `resources/bin/maltord.exe`、Electron 主可执行文件与最终 NSIS 安装包。

### 6.3 需同步调整的 Secrets / Variables 清单

- **退役**：`TAURI_SIGNING_PRIVATE_KEY`、`TAURI_SIGNING_PRIVATE_KEY_PASSWORD`、`TAURI_UPDATER_PUBKEY`。
- **继续沿用**：`APPLE_CERTIFICATE`、`APPLE_CERTIFICATE_PASSWORD`、`APPLE_SIGNING_IDENTITY`、`APPLE_API_KEY` / `APPLE_API_ISSUER` / `APPLE_API_KEY_ID`（或 `APPLE_ID`/`APPLE_PASSWORD`/`APPLE_TEAM_ID`）、`WINDOWS_CERTIFICATE`、`WINDOWS_CERTIFICATE_PASSWORD`、`R2_*`、`CLOUDFLARE_*`、`GITHUB_TOKEN`（只需在 `release.yml` 映射到 `electron-builder` 对应环境变量如 `CSC_LINK` / `CSC_KEY_PASSWORD` / `WIN_CSC_LINK`）。

---

## 7. 分波次并行实施计划与全流程质量闭环

按 [feat-ledger](../.agents/skills/feat-ledger/SKILL.md) 规范拆分为 4 个独立 Spec（`specs/WAVE-E1` – `WAVE-E4`）登记到 `specs/LEDGER.md` 顺序推进。**每个波次（`WAVE-E1`、`WAVE-E2`、`WAVE-E3`、`WAVE-E4`）都强制完整执行 5 步闭环，绝不跳过任何环节**：

1. **立项冻结（`Spec Ready`）**：写入 `specs/WAVE-E*.md` 并在 `specs/LEDGER.md` 转入 `Active`。
2. **垂直 Red-Green TDD 实现（`In Progress` → `In Audit`）**：覆盖 5 类失败边界，回填 `Verification Evidence` 与 3 行 `[TDD Receipt]`，通过 `pnpm check` + `pnpm spec:check`。
3. **独立全新上下文只读 Reviewer 审计（Step 4）**：按 [verifier-checklist.md](../.agents/skills/feat-ledger/references/verifier-checklist.md) 异构审查假绿测试、遗漏失败分支、重复粘贴测试与性能/体积回归，严格输出 `[VERIFIED]` / `[REJECTED]`。
4. **波次收官专项 Simplify & Test-Prune Pass（Step 5）**：在审计通过后执行一轮**纯绿到绿重构与测试修剪**（严禁改外部行为：按 `codebase-design/DEEPENING.md` 删除测试法深化浅模块 + 按 Kill-Switch 原则裁剪被上层/表驱动覆盖的冗余测试，每删一处复跑测试全绿）。
5. **验收销账（`Verified`）**：勾选全量 AC、归档至 `specs/LEDGER.md` `## 3. Verified`、`pnpm fmt` 后再开启下一波次。

### WAVE-E1：Rust `maltord` Sidecar 契约 & `packages/ui` 拖拽区/去模糊清理（Tier T2，双切片完全并行）

- **Slice E1-A（Rust 后端）**
  - Owned：`crates/daemon-core/src/runtime/auth.rs`、`crates/daemon-core/src/transport/host.rs`、`apps/daemon/src/{cli,main}.rs` 及对应测试
  - 工作量：新增 `--parent-stdin-eof`、`--fallback-ephemeral-port`、`--ready-stdout`；`OriginHostPolicy` 默认回环放行 `app://maltor` 并移除 `tauri://localhost` / `http(s)://tauri.localhost`。
- **Slice E1-B（前端 UI）**
  - Owned：`packages/ui/src/layouts/{workspace-shell,pane-resizer}.tsx`、`packages/ui/src/components/segmented-control.tsx`、`packages/ui/src/styles/globals.css`、`packages/ui/src/blocks/composer/composer-controls.tsx` 及对应单测
  - 工作量：`data-tauri-drag-region` 迁移至语义化 `data-window-drag` + CSS `-webkit-app-region`；**彻底删除** `globals.css` 与 `composer-controls.tsx` 中的 Linux `backdrop-filter` / `blur` 禁模糊分支。
- **锁定 AC**：见 [WAVE-E1-maltord-sidecar-and-ui-drag-regions.md](./WAVE-E1-maltord-sidecar-and-ui-drag-regions.md)（含 Step 4 独立只读审计 + Step 5 Simplify & Test-Prune Pass）。

### WAVE-E2：Electron `apps/desktop` 薄壳重建、三端统一隐藏标题栏与 `maltord` Sidecar 集成（Tier T3）

- **前置**：WAVE-E1 销账（`Verified`）。
- **Owned**：`apps/desktop/**`（新建 Electron 薄壳并替换现有 Tauri 目录，同时从根 `Cargo.toml` 移除 `apps/desktop` 与全部 `tauri*` 依赖）、`pnpm-workspace.yaml`、`package.json`、`oxlint.config.ts`、`apps/web/src/lib/platform/{host,runtime}.ts`（若默认回退规则需对齐三端隐藏标题栏）。
- **内部并行切片**：
  - **Slice E2-A（Runtime & Security）**：`daemon-manager.ts`（Rust `maltord` sidecar + 外部附着 + `12s` stdin EOF 停机）、`security.ts`、`protocol.ts`（`app://maltor`）、`updater.ts`（`electron-updater` + `MALTOR_UPDATER_ENDPOINTS` + 非打断守卫）及单测。
  - **Slice E2-B（Shell Chrome, Preload & Lifecycle）**：`preload/index.ts`（完整 21+6 `MaltorDesktopBridge`）、`ipc.ts`、`window.ts`、`window-chrome.ts`（**macOS `hiddenInset` + Windows/Linux 统一 `hidden` + `titleBarOverlay`**）、`window-state.ts`、`tray.ts`、`menu.ts`、`lifecycle.ts`、`open-targets.ts`、`shell-prefs.ts`、`index.ts` 及单测。
- **锁定 AC 草案**（含 Step 4 独立只读审计 + Step 5 Simplify & Test-Prune Pass）：
  - **AC-1（零原生插件与零业务 IPC 安全壳）**：`apps/desktop/package.json` 声明 `AGPL-3.0-only`、零原生 Node 依赖；启用 `contextIsolation`/`sandbox`/`nodeIntegration: false`/`app://maltor` CSP 与 Electron Fuses；`preload` 完整实现 `MaltorDesktopBridge`（含同步首屏元数据与 `notifyReady` 2s 兜底），自动化契约测试拦截任何业务 IPC 通道。
  - **AC-2（Sidecar 附着/托管与崩溃零孤儿）**：真实 `maltord` 二进制集成测试验证 5 场景——外部 `maltord` 探活附着且退出不误杀、无外部实例时自动拉起托管 `maltord`、端口占用回退、锁竞争重探附着、退出 `stdin.end()` 优雅停机与崩溃零残留回收。
  - **AC-3（三端统一隐藏标题栏、原生交互与非打断更新守卫）**：macOS `hiddenInset`（`{ x: 16, y: 14 }`、`titlebarInset: "leading"`）与 Windows/Linux 统一 `titleBarStyle: "hidden"` + `titleBarOverlay`（`height: 44`、动态同步亮暗色、`titlebarInset: "trailing"`、`draggableTitlebar: true`）；全平台 Close-to-tray、单实例唤醒 + 500ms 去重 `maltor://`/文件深链、0600 `shell-prefs.json` + 缩放持久化、macOS 编辑态标题、`MALTOR_UPDATER_ENDPOINTS` HTTPS-only 校验及 `hasBlockingWork` 拦截更新重启（含无签名 macOS 降级路径）。
  - **AC-4（Cargo/pnpm 边界门禁）**：根 `Cargo.toml` 清零 `apps/desktop` 与 `tauri*` 依赖，`cargo clippy/test --workspace` 仅编译纯后端且通过；`pnpm check`（含 `oxlint`、`knip`、`spec:check` 协议矩阵）全绿。

### WAVE-E3：开发脚手架、Playwright `_electron` 真实桌面 E2E 与 CI 切换（Tier T2）

- **前置**：WAVE-E2 销账（`Verified`）。
- **Owned**：`scripts/dev.mjs`、`e2e/electron-smoke.spec.ts`（或等价真实桌面 E2E）、`.github/workflows/ci.yml`。
- **锁定 AC 草案**（含 Step 4 独立只读审计 + Step 5 Simplify & Test-Prune Pass）：
  - **AC-1**：`pnpm dev:desktop` 一键构建/复用本地 `maltord` + `apps/web` + `electron-vite dev` 并注入 `MALTOR_DAEMON_BIN` / dev origin，退出时完整回收 `maltord` 与 Vite 子进程。
  - **AC-2**：Playwright `_electron` 真实窗口 E2E 跑通真实 Rust `maltord` Sidecar：验证 `app://maltor` 首屏渲染、无白屏揭幕、`window.__MALTOR_DESKTOP__` 凭据注入、Host 连接建立、导航白名单拦截与退出清理。
  - **AC-3**：`.github/workflows/ci.yml` 移除 Ubuntu WebKitGTK/GTK3/AppIndicator 系统依赖安装，接入 Electron 单测与真实桌面 E2E 门禁，三端 CI 全绿。

### WAVE-E4：三端打包、双二进制签名、`release.yml` 与文档/Skill 收口（Tier T3）

- **前置**：WAVE-E3 销账（`Verified`）。
- **Owned**：`apps/desktop/electron-builder.yml`（及签名/Fuses 钩子脚本）、`scripts/release.mjs`、`.github/workflows/release.yml`、`docs/architecture/overview.md`、`docs/tech-stack/README.md`、`docs/notes/release-and-signing.md`、`AGENTS.md`、`.agents/skills/electron-shell/SKILL.md`（替代 `tauri-shell/`）。
- **锁定 AC 草案**（含 Step 4 独立只读审计 + Step 5 Simplify & Test-Prune Pass）：
  - **AC-1（6 目标 `electron-builder` 配置与防空壳守卫）**：打包前强校验真实 `apps/web/dist` 与目标架构 `maltord`（无 `embed-web`）存在，缺失即 fail-closed；配置 Electron Fuses 与 macOS/Windows 双二进制签名钩子（覆盖 `extraResources/bin/maltord[.exe]`）。
  - **AC-2（`$0` 发布脚本与清单单测）**：更新 `scripts/release.mjs` 及 Vitest 单测，支持 `electron-updater` 产出的 `latest*.yml`、6 平台桌面包 + 6 平台 `maltord (embed-web)` 单二进制校验与 `SHA256SUMS` 确定性生成，兼容 R2 主源与 GitHub Releases 回退。
  - **AC-3（`release.yml` 流水线与文档一致）**：`.github/workflows/release.yml` 所有 Action 保持 40 位 commit SHA 锁定，支持 `workflow_dispatch (dry_run: true)` 冒烟；完成全仓 Evergreen 文档同步与 `.agents/skills/` 更新（移除旧 `tauri-shell/`）。

---

## 8. 已锁定的用户拍板决策

1. **Linux 禁模糊分支**：彻底删除 `packages/ui/src/styles/globals.css` 与 `composer-controls.tsx` 中的 Linux 禁模糊降级逻辑。
2. **三端统一隐藏标题栏**：macOS 采用 `hiddenInset` + 校准红绿灯（`titlebarInset: "leading"`），Windows 与 Linux 统一采用 `titleBarStyle: "hidden"` + `titleBarOverlay`（`height: 44`，`titlebarInset: "trailing"`，三端全量 `draggableTitlebar: true`）。
3. **macOS 未签名自动更新**：接受未配置 Apple Developer 签名公证前降级为“版本检测 + 跳转下载页”，配置后自动开启原地更新。
4. **每波次严格执行 `feat-ledger` 完整闭环**：每个波次（`WAVE-E1` – `WAVE-E4`）实施后均执行 **独立只读 Reviewer 审计 + 专项 Simplify & Test-Prune Pass**，销账后再进入下一波次。
