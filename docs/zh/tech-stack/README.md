# 技术栈基线

> **持续更新的参考基线**：本文档记录 Maltor 当前推荐的技术栈。它**不是**冻结的契约。需求变化时，经用户确认后可以新增、移除或替换任何依赖与工具。当具体约束确有需要时，Agent 应主动提出变更，而不是把这份清单当作不可变的规定。

---

## 1. 运行时、Monorepo 与质量门禁

| 领域 | 选型与目标版本 | 原因 | 说明 |
| --- | --- | --- | --- |
| **运行时** | Node.js `>= 24.15 LTS` | 与 Electron 41–45 内置 Node 对齐（`24.18–24.23`），且满足 `ultracite` 最低要求 `>= 24.15.0`；支持内置 `node:sqlite` | 开发 daemon 与生产 `utilityProcess` 行为一致所必需 |
| **包管理器** | `pnpm` `v12+` | 严格的工作区依赖链接、`pnpm-workspace.yaml` 的 `catalog:` 版本锁定，以及显式的 `allowBuilds` 构建审批 | 不用 Turborepo/Nx；不用 Makefile；根 `package.json` 统一 `pnpm check` 脚本 |
| **语言** | TypeScript `5.8+` | `strict`、`noUncheckedIndexedAccess`、`exactOptionalPropertyTypes`、`verbatimModuleSyntax` | 在 Drizzle RC 期间需要 `skipLibCheck: true` |
| **Lint 与格式化** | `oxlint` + `oxlint-tsgolint`（`typeAware: true, typeCheck: true`）+ `oxfmt` | 快速单遍的类型感知 lint 与格式化 | 扩展模块化的 `ultracite/oxlint/*`（`core`、`react`、`vitest`、`playwright`、`drizzle`）与 `ultracite/oxfmt` 预设，并在 `apps/web/**` 的 `overrides` 中接入 `outtrue`（`recommended` + `semantic-tokens-only`、`no-theme-overrides`、`no-cross-surface-imports`、`dev-only-imports`、`one-way-imports`），再叠加 Maltor 的 `overrides` 与纯 `oklch` CSS 检查（`pnpm css:check`）。**不要**在仓库的 `AGENTS.md`/`CLAUDE.md` 上运行 `ultracite init` |
| **死代码与依赖卫生** | `knip`（`6.56.0`） | 检测 4 包工作区中未使用的文件、导出和依赖 | 内联配置于根 `package.json`；在 `pnpm check` 与 CI 中运行 |
| **Git Hooks** | `lefthook` + `@commitlint/cli`（`@commitlint/config-conventional`） | 在 `pre-commit` 运行 `oxfmt`/`oxlint`，在 `commit-msg` 校验 Conventional Commits，在 `pre-push` 运行测试 | 在 CI 之前守住本地卫生 |
| **打包** | `tsx`、`tsdown`、`electron-vite` `6.x` + `vite` `8.x`、`electron-builder` `26.x` | 快速的 watch/dev 与整洁的工作区打包 | `tsdown` 只打包工作区代码；保持 `node-pty`、`pino`/`pino-roll` 及运行时依赖为 `external`。通过 `pnpm --filter @maltor/desktop --prod deploy` 暂存桌面端生产产物 |
| **测试** | 静态门禁 + `vitest` `5.x` + `@playwright/test` | 三层 Testing Trophy | 静态（`oxfmt` + `oxlint --type-aware --type-check`）-> Node（`contract` + `daemon` 真实 SQLite/HTTP/WS/git/`fake-acp-agent` + `web` 纯逻辑）-> E2E（Web 桌面/移动视口 + 真实 Electron `_electron.launch()`）。Vitest Browser Mode 为可选候选 |

---

## 2. 共享契约与 Daemon（`packages/contract`、`apps/daemon`）

| 领域 | 选型与目标版本 | 原因 | 说明 |
| --- | --- | --- | --- |
| **校验** | `zod` `4.x`（`4.6+`） | Standard Schema v1；RPC、DB JSON、MCP 与 WS schema 的唯一来源 | `packages/contract` 零运行时依赖 |
| **RPC** | `@orpc/contract`、`@orpc/server`、`@orpc/client`、`@orpc/tanstack-query`（`1.17.x`） | 契约优先的类型化 RPC，让 `apps/web` 与 `apps/daemon` 解耦 | 锁定稳定的 `1.17.x`；**不要**安装 `@orpc/msw`（它要求 `2.0.0-beta.*`） |
| **HTTP 与 WS** | `hono` `5.x`、`ws` | 轻量 HTTP/OpenAPI/MCP 路由与每宿主机多路复用 WS | 单调 `seq`，作用域为 `(daemonInstanceId, stream)`，环形缓冲区，32ms 合并 |
| **数据库** | `node:sqlite`（`DatabaseSync`）+ `drizzle-orm@1.0.0-rc.6` + `drizzle-kit@1.0.0-rc.6` | 内置 SQLite，无需第二个 C++ 原生模块 | Pragmas：`journal_mode=WAL`、`synchronous=NORMAL`、`busy_timeout=5000`、`foreign_keys=ON`。迁移前运行 `backup()`。精确锁定 `1.0.0-rc.6`（`0.45.4` 缺少 `node-sqlite` 导出） |
| **ACP 与 MCP** | `@agentclientprotocol/sdk@2.15.x`、`@modelcontextprotocol/server`（`2.4+`） | 标准 ACP v1 stdio NDJSON + 进程内 MCP v2 Streamable HTTP（`/mcp`） | 从 ACP SDK 的根入口 `.` 导入（v1 稳定）；将原始 SDK 类型隔离在 `@maltor/agents` 的 ACP 驱动边界内 |
| **终端** | `node-pty@1.1.0` | 唯一允许的 C++ 原生插件（N-API） | 预编译产物仅覆盖 macOS/Windows；在 `1.2.0` GA 之前 Linux 需要编译器（见 [node-pty-and-packaging.md](../notes/node-pty-and-packaging.md)） |
| **Git 与进程** | `execa`、`chokidar`（`6.x`）、`shell-env` | Worktree、文件监听、GUI `PATH` 补全 | ACP 启动使用 `shell: false`；分离进程组 + 进程树回收 |
| **日志** | `pino` `10.x` + `pino-roll` | 结构化 `daemon.log` + 有界 `acp-trace/*.ndjson` | 在 `tsdown` 中保持 `external` |
| **工作流定义** | `yaml` | 工作流 DAG 定义 | 按需（On-demand） |
| **后台通知** | `web-push` | 后台通知 | 按需（On-demand）；见[多主机 VAPID 注意事项](../notes/dependencies-and-caveats.md#4-多主机-web-pushvapid) |
| **MCP Apps 桥接** | `@modelcontextprotocol/ext-apps`（`2.x`） | 沙箱化 HTML 产物桥接 | 按需（On-demand） |

---

## 3. Web 壳（`apps/web`）

| 领域 | 选型与目标版本 | 原因 | 说明 |
| --- | --- | --- | --- |
| **核心 UI** | React `19`、Vite `8`、Tailwind CSS `v4`、`shadcn`（`4.24.1`，Base UI `base-nova`，配置见 `packages/ui/components.json`）、`cn`、本地打包的 Fontsource 官方预设字体 | 保留桌面 32px 紧凑高度（`base-nova` 经典设置页/侧栏基础组件；对话框与对话流保持去边框与柔和聚焦），不依赖 Radix | 通过 `pnpm --filter @maltor/ui exec shadcn add <component>` 添加组件（`packages/ui` 使用 `@maltor/ui/*` 自引用）；保持 `"rsc": false` 与关闭 `--pointer`；任何项目级扩展均须在原语源码中标注单行 `// @maltor-extension <id>: <原因>`（`scripts/ui-primitives-sync.test.ts` 守卫零 `@radix-ui/*`/`lucide-react`/`@ai-sdk/*` 导入、注释规范与文件内去重，以及 `apps/design-system` 可选目录项的真实子集校验——新增原语零展台同步税）；使用 `render` prop 而非 `asChild`；通过 `pnpm css:check` 校验纯 `oklch` token。独立的 Sans（界面与正文）与 Mono（代码与终端）字体预设及正文（`13–16px`，默认 `14`）/ 代码与终端（`12–16px`，默认 `13`）字号偏好（无默认组合；Web 端直接用浏览器原生缩放，桌面端 `webFrame.setZoomFactor()` 留待 `apps/desktop` 切片）：默认静态导入 `@fontsource-variable/inter`（`opsz`）+ `@fontsource-variable/jetbrains-mono`；按需动态加载 `geist`、`geist-mono`、`ibm-plex-sans`（仅拉丁子集）与 `ibm-plex-mono`（`400/500/600`）。全部本地打包离线可用；V1 禁用外部 CDN 与本机字体枚举 |
| **路由与状态** | `@tanstack/react-router`、`@tanstack/react-query` `v5`、`zustand` | URL 状态 + 服务端缓存 + 高频流 store | 所有 Query 键（`["host", hostId, ...]`）与 Zustand store（`storesByHost.get(hostId)`）**必须**按 `hostId` 划分作用域 |
| **i18n** | `i18next`（`27.x`）+ `react-i18next`（`18.x`） | 类型化的英文 + `zh-CN` UI 资源 | 在源码中保持 key 类型化 |
| **终端** | `@xterm/xterm`（`6.x`）+ `@xterm/addon-fit` + `@xterm/addon-web-links` + `@xterm/addon-unicode11` | 高吞吐终端渲染 | 移动端使用 Canvas 渲染器；仅通过 ref 直连管道（绝不把 PTY 分块存入 React state）；通过 `@maltor/ui/theme` 的 `resolveTerminalTheme()` 从当前 Shiki 内置主题 JSON 提取 ANSI 16 色、表面、光标与保留透明度的选区（开启 `minimumContrastRatio: 4.5`），并实时联动 `fontStore.codeFontSize` |
| **基础组件与反馈** | 已配置的 `iconLibrary`（见 `packages/ui/components.json`）、Base UI `toast`（`@maltor/ui/components/ui/toast`）、`react-error-boundary`、Base UI Command/Combobox/Dialog & Sheet | 一致的图标、toast、错误边界、命令面板与抽屉 | 使用原生 Base UI `toast`/Command/Dialog/Sheet；避免 `sonner` 与 `cmdk` 的焦点/portal 冲突 |
| **布局、列表与拖放** | `react-resizable-panels`、`@tanstack/react-virtual`、shadcn `message-scroller`（`@shadcn/react` `0.3.1`）、`@xyflow/react` + `@dagrejs/dagre`、`@dnd-kit` | 桌面端多面板布局（仅 `>= 768px`）、已完成消息虚拟化、对话滚动锚定 / 自动跟随 / 回到底部、工作流 DAG 编辑器/查看器与看板 | `message-scroller`（含 `message`、`bubble`、`marker`、`trace`、`attachment`、`collapsible`）已安装于 `@maltor/ui`；其余库按需引入（采用时核对 `@dnd-kit/react` API） |
| **流式 Markdown、图表、Diff 与轻量编辑** | `streamdown`（`2.8.3`）、`@streamdown/code`、`@streamdown/mermaid`、`@streamdown/math`（`katex`）、`@streamdown/cjk`、`@pierre/diffs` + `shiki`（`4.x`，已安装于 `@maltor/ui`）、`@codemirror/*`（CM6）、`@pierre/trees` | 流式与静态 Markdown（Shiki 4 代码高亮、代码围栏闭合后懒加载 Mermaid、KaTeX 数学公式、CJK 支持、流式 `animated`/`caret` 纯 Props、受控 `file://` 文件行号徽章）、分栏与统一 Diff、轻量代码编辑与文件树 | `@maltor/ui/blocks/markdown/*`（按需懒加载 Streamdown + `streamdown/styles.css` + 全 4 插件 + 流式 `animated`/`caret` Props + 通过 `onFileOpen` 启用的受控本地 `file://` `<button>` 徽章 + Base UI 链接安全确认弹窗 + 严格 `rehype-harden` 默认策略）与 `@maltor/ui/blocks/code/*`（`@pierre/diffs` + Shiki）确保 `streamdown`、`sd-fadeIn`、`mermaid`、`katex` 及 Shiki 主题/语法不进入首屏 chunk；CM6 与 `@pierre/trees` 按需引入 |
| **表单、GenUI 与数据可视化** | `@tanstack/react-form`、`@json-render/react` + `@json-render/shadcn` + `partial-json`、Recharts（`shadcn Charts`）、`@number-flow/react` | 配置中心表单 + 原始 JSON/YAML 切换、Schema 约束的内联 GenUI、分析图表与计数器 | 按需（On-demand） |
| **动效与图标** | `motion`（`15.x`，已安装于 `@maltor/ui`）、`@lobehub/icons` | 无回弹弹簧、共享布局指示器与供应商图标 | 通过 `@maltor/ui/motion/provider` 在根部统一挂载（`LazyMotion features={domMax} strict` + `MotionConfig reducedMotion="user"`）；`@lobehub/icons` 按需引入 |
| **PWA** | `vite-plugin-pwa` | 可安装的 PWA 壳（绝不缓存已认证的 API 响应） | 按需（On-demand） |
| **开发 Mock** | `msw`（`3.x`） | 前后端并行开发（`dev:mock`） | 使用普通 HTTP + `ws.link`，并用 `@maltor/contract` Zod schema 标注类型；由 `import.meta.env.DEV && import.meta.env.VITE_MSW === "true"` 控制（`outtrue/dev-only-imports`）；在 Playwright E2E 中禁用 |

### UI 工程基础

1. **多宿主机连接池与状态横幅**：`HostConnectionPool`，并提供显式的每宿主机横幅状态（`connecting | connected | degraded | reconnecting | offline | auth-expired | host-unavailable | replay-too-old`）。
2. **语义化 `oklch` UI 令牌与统一 Shiki 代码/Diff/终端通道**：在 `packages/ui/src/styles/globals.css` 中使用官方 `shadcn` Base UI（`neutral`，与 `packages/ui/components.json` 中当前预设一致）明/暗 `oklch(...)` 界面语义 token，并配合独立的精选 Shiki 内置主题通道（`github`、`vitesse`、`catppuccin`、`rose-pine`）统一驱动 `@maltor/ui/blocks/code/*`（`@pierre/diffs` + Shiki）与 `@xterm/xterm`（`resolveTerminalTheme()` 配合 `minimumContrastRatio: 4.5`，详见 [packages/ui/docs/zh/theme.md](../../../packages/ui/docs/zh/theme.md)），由 `pnpm css:check` 以及 `outtrue/semantic-tokens-only` / `outtrue/no-theme-overrides` 门禁守护。
3. **分层键盘焦点作用域**：显式的焦点层（`global`、`route`、`dialog-drawer`、`editor`、`terminal`），确保快捷键不会泄漏到活动的终端或编辑器中。
4. **移动端视口处理**：使用 `dvh`、`window.visualViewport` 和 `env(safe-area-inset-*)`，避免虚拟键盘和刘海遮挡控件。
5. **流式 Markdown 边界**：只虚拟化已完成的消息；保持正在流式生成的那一轮在虚拟化容器之外。

---

## 4. 桌面壳（`apps/desktop`）

| 领域 | 选型与目标版本 | 角色 |
| --- | --- | --- |
| **壳** | `electron`（`45.x`，内置 Node `24.23`） | 窗口、托盘、原生对话框、`powerSaveBlocker`、`safeStorage`、`utilityProcess.fork()` |
| **构建与打包** | `electron-vite`（`6.x`）、`electron-builder`（`26.x`）、`electron-log` | Main/Preload/Renderer 构建 + `.dmg`/`.exe`/`.AppImage`，通过 `pnpm --filter @maltor/desktop --prod deploy` 暂存 |
