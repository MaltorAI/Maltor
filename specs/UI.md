# Maltor UI · 设计决策与接续

## 语义状态色 Option A（已确认）

- **决定**：四个状态族统一使用固定 hue 的 `solid` / `subtle` / `border` / `foreground` 四槽位。`solid` 只用于图形标记和图标，`foreground` 用于 `subtle`、中性与半透明表面上的文字，`border` 用于边界。`--destructive` 与 `--status-danger-foreground` 解耦，恢复 shadcn 官方上游字面值（亮 `oklch(0.577 0.245 27.325)`，暗 `oklch(0.704 0.191 22.216)`），不再级联继承；主题包仅覆盖 `status-danger-foreground` 时不影响 `destructive`。
- **理由**：同一状态族保持色相一致，同时把实底图形与文本对比度职责分开。Toast、状态卡片、Composer 托盘和 S0 侧栏的真实渲染表面都纳入 WCAG 2.2 对比度检查。
- **否决 Option B**：让 `solid` 同时承担实底和白色文字配对，会把图形色强行当作文本背景，并与实际组件渲染不符，增加主题包的对比度缺口。
- **验证**：Default、Parchment、Pine Mist 三个内置主题包在亮色和暗色下均为 0 条 WCAG 违规。
- **下一步检查**：随状态组件和主题包变更继续运行 `pnpm check`、`pnpm spec:check`，并复核 Toast、状态卡片、Composer 托盘与侧栏的浅深色截图。

## 回到这里

**交付模式：纯 Code-First。** 仓库代码是 `L0–L4` 的唯一事实来源（纯展示包 `packages/ui`，`@maltor/ui`），视觉与令牌规范见 [设计系统宪章](./DESIGN.md)；L1/L2「控件 8 种微观交互态」与 L3 动态区块验证（`state-machine` `?__state` + `variant` `?__variant` + `break` 极端压测）统一在独立画廊应用 `apps/design-system`（`pnpm dev:design`，默认 `127.0.0.1:14311`）验收；L5–L6 默认在 `apps/web` 的 `dev:mock` 里用 `?__variant` 临时切换比较，确认后立即删除未选分支。质量由 4 门基线把关：架构不变量与 `pnpm check` → 纯 Props `packages/ui` 组件 + 独立 `apps/design-system` 工作台 → `better-*` 七域自检修复 HIGH/MEDIUM → 1280×800 / 390×844 × 浅深真实浏览器截图与独立只读视觉评审。

**Figma 组件扩展已冻结，Code Connect 已移除。** 详见文末归档链接。

**当前已确认、实现中（`FEAT-06`）**：将 `@maltor/ui` 全部 19 个官方原语从 `base-rhea` **回切至 `base-nova`**（不开启 `--pointer`，完整保留全部 Maltor OKLCH 语义令牌与状态色 Option A），并在 `globals.css` 中建立唯一 `@utility focus-ring`（含 `data-focus-ring="inset"` 内嵌变体）统一补齐无边框可聚焦控件（Toggle `default` / ToggleGroup / SegmentedControl、Button `sidebar`、`sidebar-rail` 导航行、ScrollArea viewport）的 `1px` 不透明 `--ring` 核心 + `3px` 柔晕；有边框控件沿用上游 `focus-visible:border-ring`，静止态零变化；`RENDERED_CONTRAST_PAIRS` 对齐 `base-nova` 真实渲染（`dark:bg-input/30` 与 `/50`、焦点 `ring` 覆盖 6 个承载面、删除零消费的 `sidebar-ring`）。前置 `FEAT-02` / `FEAT-03` / `FEAT-04` 已处于 `In Audit`。

**当前进度**：`FEAT-06`（`base-nova` 回切 + 统一 `focus-ring`）与 `BUG-01`（零视觉缺陷批）已合入并处于 `In Audit`；`FEAT-07`（代码、Diff 与终端统一采用 Shiki 内置主题并接入 `@pierre/diffs`）与 `FEAT-08`（Streamdown 全 4 插件纯展示 `Markdown` 区块 + 7 个官方 shadcn `base-nova` 聊天底层原语 `message-scroller`/`message`/`bubble`/`marker`/`trace`/`attachment`/`collapsible`，以 `@shadcn/react` `message-scroller` 替代 `use-stick-to-bottom`）已落地并进入 `In Audit`；`FEAT-09`（`Markdown` 流式 `animated`/`caret` 纯 Props 与受控 `file://` 文件行号徽章回调 + `apps/design-system` 轻量化按需定位与强同步门禁解耦）已实现并进入 `In Audit`；设计系统签字后再进入 `FEAT-05` 的 `apps/web` + `apps/desktop` 迁移。

**产品下一刀（Slice 1）**：在 `apps/web`（`dev:mock`）里完成 `AppShell + 项目认知恢复概览 + 任务/会话主次互换与双层 Composer`。

## 产品与认知不变量

- 项目管理是一等能力，Agent 只是执行手段。
- 六维认知恢复：产品现状、需求动机、选择理由、工程关系、工作进度、风险与未了解的变化。
- 严格状态分离：`查看动作 ≠ 已了解 ≠ 已验收`；`已实现 / 机器验证 / 用户验收 / 用户已了解` 分开记录。AI 推荐与人的决定分清，已确认决策可回到证据。
- 想法可先低成本捕获：一句话、截图或链接，暂时无项目，稍后转讨论、调研或任务。
- 恢复入口不以几十份文档或一串数字呈现；图形表达结构与变化，短动画解释顺序与原因，可停、可跳、减少动态效果。

## 外壳与布局

- 优先级：`Desktop = Mobile > Web`。桌面与移动同优先，按容器空间、输入能力与平台能力分别适配；手机独立考虑触控、返回、软键盘与安全区。
- 隐藏原生标题栏，保留系统按钮。Γ 形内嵌外壳：外区 `--sidebar`（Light `oklch(0.9702 0 0)` / Dark `oklch(0.16 0 0)`，与控件/托盘填充 `--muted` 的 Light `oklch(0.945 0 0)` / Dark `oklch(0.255 0 0)` 分离）、工作区 `--background`（Light `oklch(1 0 0)` / Dark `oklch(0.195 0 0)`）、选中基线 `--accent`（Light `oklch(0.9249 0 0)` / Dark `oklch(0.275 0 0)`），均经 `packages/ui/src/styles/globals.css` 的 `oklch` 语义 token 映射，不保留原始色值。仅工作区设置外圆角，内部分区用 `1px` 分隔线（侧栏与圆角工作区交界使用 `ResizableHandle appearance="seamless"`，静息无切线）。`@xterm/xterm` 画布共享工作区背景 token。
- 原型尺寸：`38px` 标题栏、`240px` 可调左栏（`216–400px`，支持拖拽与方向键调宽，双击复位）。当前 `apps/web` 漂移为 `44px` 标题栏、`288px` 侧栏、`#FAFAFA` 侧栏，Slice 1 对齐。
- 终端 **A 已选定**：停靠中栏下方，默认试高约 `234px`，只推高中栏对话与输入区，窄屏可改为占满工作区再返回。
  - **否决 B**：独立圆角卡片留缝，浪费纵向空间并割裂工作区框架。
  - **否决 C**：右栏再分「变更 / 预览 / 终端」标签，一级标签过多易迷失；右栏保持变更常驻。
- 底栏与个性化（主题、强调色、密度、字号、缩放、布局、底栏）为候选，默认无状态栏；跨设备同步待议。

## 独立工作台与字体偏好（设计已确认，待实现）

- **1:1 同源铁律**：`packages/ui`（`@maltor/ui`）是 `apps/web` 与 `apps/design-system` 的唯一共同基石；`apps/design-system` 所渲染的一切控件、布局、主题、字体与端形态行为必须与 `apps/web` 完全一致，零本地重复造控件、零私有样式覆写。通过 `pnpm --filter @maltor/ui exec shadcn add` 补齐壳层与全局设置所需的官方 Base UI 原语（`popover`、`select`、`sheet`、`switch`、`toggle-group`、`tabs`、`tooltip`、`scroll-area`），并清除工作台内零星原生手写控件。
- **Geist 风格建筑感网格文档壳层（已选定，替代早期无边框方案）**：复刻 `vercel.com/geist/introduction` 的 `1220px` 居中 `1px` hairline 细线网格框架、`64px` 粘性顶栏与 `260px` 粘性左栏，首页为 `Foundations / Introduction` Bento 概览页；详情页采用多段式文档结构与底部 `Previous / Next` 跨页导航。
  - **否决早期 `shadcn / ui.elevenlabs.io` 无边框 + 全页单 `iframe` 布局**：单 `iframe` 写死高度容易裁切浮层并阻断组件页多维度流畅阅读；无边框大宽幅缺少清晰的结构锚点。
  - **否决顶栏 `Search ⌘K`**：内部工作台无需引入重型命令搜索原语（`command`）；未来条目超过 40–50 个时仅在左栏顶部加轻量过滤框即可。
  - **否决 `Show code / Copy` 示例代码块**：`apps/design-system` 面向内部验收与 Coding Agent，非对外抄码官网，静态示例代码会制造易漂移的第二事实来源；页头改为展示只读真实包导出路径与客观规格表。
- **左栏正式信息架构（界面禁止暴露 `L0–L5` 内部编号）**：自上而下固定 4 组 `Foundations`（首位含 `Introduction`、以及 `Colors`、`Typography`、`Sizing & Space`、`Materials`、`Statuses`）→ `Components`（统一承接基础控件与复合组件，内部按需仅用 `Primitive` / `Composite` 正式称呼）→ `Blocks` → `Layouts`；架构注册表原生预留第 5 组 `Scenarios`（跨 Block + Layout 的完整场景，空组自动隐藏，首个场景注册即自动显现）。
- **混合双模式渲染与多端形态差异验收**：
  - `Foundations` 与 `Components` 采用原生内联多段画布（零 iframe 开销、0ms 热响应全局主题与字体）。
  - `Blocks`、`Layouts` 与 `Scenarios` 将端形态切换（`Desktop | Tablet 768px | Mobile 390×844` 真视口 `iframe` 沙箱，支持未来透传 `@maltor/ui` 触控/移动端独立布局与交互分支）提升为一等主控，与状态机分支（`?__state=`）、结构候选（`?__variant=`）及极端压测（`?__break=1`）正交组合，并保留 `/preview/<slug>` 独立全屏验收入口。
- **全局设置（常驻顶栏右侧，原地热生效，移除 `/themes` 与 `/fonts` 独立页面）**：
  - **Appearance**：`System / Light / Dark` 三态分段开关。
  - **Font（界面与正文 + 代码与终端，移除 `Official Font Pairs` 组合概念）**：顶栏 `Popover` 提供两个独立下拉——**界面字体（UI & Prose / `--app-font-sans`）**（`Inter` 默认 / `Geist` / `IBM Plex Sans` / `System`）与**代码与终端字体（Code & Terminal / `--app-font-mono`）**（`JetBrains Mono` 默认 / `Geist Mono` / `IBM Plex Mono` / `System`），配独立代码连字开关（终端通过 `[data-terminal-surface="true"]` 永远关闭连字）与恢复默认；同步清理 `@maltor/ui/fonts` 底层未被引用的 `OFFICIAL_FONT_PAIRS` / `setFontPair` / `activePairId`。
  - **Theme、代码/终端配色与自定义主题（已在 `FEAT-07` 升级为统一 Shiki 内置主题 + `@pierre/diffs`）**：
  - 顶栏 `Popover` 同时承载 **Interface Theme Pack**（内置与已保存自定义包）与独立的 **Code & Terminal Theme**（精选 Shiki 内置亮/暗主题对：默认 `GitHub` `github-light`/`github-dark`，另含 `Vitesse`、`Catppuccin`、`Rosé Pine`，随亮/暗外观自动切换；旧值 `default` 读取时迁移至 `github`），底部入口呼出基于 Base UI `modal={false}` 的**桌面非阻塞右侧抽屉**（移动端降级为模态 `Sheet`），支持核心 OKLCH 可视化调色、实时 WCAG 对比度警告检测、JSON 导入/导出与破坏性二次确认删除；草稿编辑走 `themeStore` 瞬态覆盖（零 `localStorage` 写入、取消即还原）。
  - 代码块与 Diff 通过纯展示懒加载组件 `@maltor/ui/blocks/code/{code-block,diff-view}` 接入 `@pierre/diffs` + `shiki`（主题与语言按需懒加载、不进首屏 chunk），终端通过 `resolveTerminalTheme()` 从同一份 Shiki 主题 JSON 提取 ANSI 16 色、表面、光标与保留 alpha 的选区（`apps/web` xterm 设置 `minimumContrastRatio: 4.5`）；移除了早期 `FEAT-02` 手写的 35 令牌 CSS 调色板与 CSS 变量桥。独立文档沉淀在 [packages/ui/docs/theme.md](../packages/ui/docs/theme.md)（中文镜像见 [packages/ui/docs/zh/theme.md](../packages/ui/docs/zh/theme.md)）。
  - **否决继续手写维护 35 令牌 OKLCH 代码调色板**：手写语法映射无法覆盖多语言 TextMate 细粒度作用域，且与 `@pierre/diffs` / Shiki 内置主题脱节；改为统一采用 Shiki 官方内置亮/暗主题对并按需懒加载，同时保留 UI `ThemePack` 纯 OKLCH 体系。
  - **Language**：`EN / 中文` 即时切换（验收中英混排与 CJK fallback）。
- **字体加载策略沿用 Option A**：`main.tsx` 首次绘制前同步应用偏好，仅静态导入 `Inter` 与 `JetBrains Mono`，其余预设本地按需动态加载，零 CDN、无内联脚本；V1 不含本地字体枚举/上传或 OpenMono。
- **回切 `base-nova` 原语基座与无边框统一焦点环（已确认，`FEAT-06`）**：
  - **决定**：将 `packages/ui/components.json` 切回 **`base-nova`**（Base UI，不开启 `--pointer`），官方 CLI 重新落盘全部 19 个原语，保留 `h-8` 32px 紧凑高度与 Maltor 全部 OKLCH 令牌；通过 `globals.css` 唯一 `@utility focus-ring`（含 `data-focus-ring="inset"` 内嵌变体）统一修复无边框可聚焦控件（Toggle `default` 及 ToggleGroup / SegmentedControl、Button `sidebar`、`sidebar-rail` 导航行、ScrollArea viewport）缺少不透明核心的问题，不新增任何静止态边框；全包 19 个原语共保留 10 处带 `// @maltor-extension <id>:` 注释的显式项目扩展（`button.tsx` `sidebar-item-variant`、`toggle.tsx` `unified-focus-ring`、`scroll-area.tsx` `edge-fade-and-viewport-ref` + `inset-focus-ring`、`resizable.tsx` `expanded-hit-target` + `seamless-handle-appearance` + `imperative-ref-exports`、`sheet.tsx` `non-modal-overlay-toggle`、`tabs.tsx` `sliding-tabs-indicator`、`toast.tsx` `semantic-status-toast-icons`），由根级 `scripts/ui-primitives-sync.test.ts` 校验（原 100% 覆盖规则已于 `FEAT-09` 放宽为原语卫生与子集真实性校验）。
  - **理由**：`base-nova` 的克制描边输入框与紧凑层级更贴合主流 Agent 应用的设置页与侧栏惯例；同时在对话框与对话流场景保持去边框轻盈感，并借助 `1px` 不透明核心 + `3px` 50% 柔晕获得一致的聚焦呼吸感。
  - **否决 `base-rhea`**：曾于 `FEAT-03` 试用的 `base-rhea` 柔底无框大圆角胶囊（`rounded-2xl bg-input/50`、`ring-ring/30`）在设置页与密集控件区缺乏清晰边界锚点，与主流 Agent 应用桌面惯例割裂，且无边框控件的 `/30` 焦点柔晕对比度仅约 `1.44:1`（不足 3:1），故回切并否决。
  - 引入 L0 动效令牌、`data-theme-switching` 1 帧主题切换防拖影抑制、`motion`（`LazyMotion` + `domMax` + `MotionConfig reducedMotion="user"`）及 L2 纯 Props 组件 `SegmentedControl` 与 `ColorChip`。
  - 在 `@maltor/ui/fonts` 新增正文（`13–16px`，默认 `14px`）与代码/终端（`12–16px`，默认 `13px`）双字号并完善全量 GFM `prose.css`；**否决 Web 端自建 CSS 界面缩放**（浏览器自带 `Cmd +/-/0`，CSS `transform`/`zoom` 会破坏浮层和 xterm 坐标；Electron 整窗缩放归属后续 `apps/desktop` `webFrame.setZoomFactor()`）。
  - `apps/design-system` 按内容分层呈现：Foundations 采用 Geist 三栏查表（视觉实物 | Token/类名 | 白话用途），Components 保持交互画布为主、按需配简洁规格/Token 表并显式展示 `Maltor Extensions`，`ViewportSandbox` 收拢为一体化单框舞台。
- **Button / 表单高度治理节奏**：`base-nova` 延续 `24 / 28 / 32 / 36px`（`xs / sm / default / lg`）并在 `Foundations / Sizing & Space` 文档化；统一的共享控制高度语义令牌（`--control-height-*`）、`Input` 多尺码、UI Density 与移动端 `44px` 触控热区作为后续独立 `@maltor/ui` 切片推进。
- **流式 Markdown 与聊天底层原语基座（`FEAT-08` + `FEAT-09`，已落地）**：
  - 在 `@maltor/ui/blocks/markdown/markdown` 落地按需懒加载的纯 Props `Markdown` 区块，统一支撑流式对话（`mode="streaming"`）与文件系统静态预览（`mode="static"`），复用 `FEAT-07` 的 Shiki 4 精选亮/暗主题对，按需动态加载 `@streamdown/mermaid`（围栏闭合后渲染）与 `@streamdown/math` + `katex/dist/katex.min.css`，并启用 `@streamdown/cjk`；图标全部映射至 Hugeicons，仅保留代码复制按钮、关闭非 Base UI 的表格/图表下拉控件，`linkSafety.renderModal` 接入 Base UI `Dialog`，严格配置 `rehype-harden` 默认策略（始终提供合法 `defaultOrigin` 防抛错，默认拦截外链/`data:`/`blob:`/相对图片与危险协议，仅静态模式显式 `allowRelativeImages` 放行本地相对图片）；同步修复 `prose.css` 长 URL 溢出（`overflow-wrap: anywhere`）与宽表格横向滚动/圆角失效（`border-collapse: separate`）。
  - `FEAT-09` 新增 Settings 就绪的纯 Props `animated?: "fade" | "blur" | "none"`（默认 `"fade"`）与 `caret?: "none" | "circle" | "block"`（默认 `"none"`），在懒加载的 `streamdown-view.tsx` 内引入 `streamdown/styles.css`（不进首屏入口 CSS 且遵守 `prefers-reduced-motion`），仅 `mode="streaming" && isAnimating` 时生效；新增受控本地 `file://` 解析与徽章渲染链路（`parseControlledFileLink` + remark + `rehype-sanitize` 仅放行 `maltor-file-link[dataFileHref]` + `FileLinkBadge` 二次校验），保持 `rehype-harden` 对 `file:` 封禁不变，仅传入 `onFileOpen` 时将合法本地 `file://`（含 `#L` 范围与 `:line:col`）渲染为可键盘聚焦 `<button type="button">` 徽章（基于 `button.tsx` 新增的 `@maltor-extension inline-badge-variant` 变体与 `focus-ring`），DOM 永不输出 `<a href="file://...">`。
  - 通过官方 `shadcn add` 在 `packages/ui/src/components/ui/` 落盘 7 个 `base-nova` 聊天底层原语（`message-scroller`、`message`、`bubble`、`marker`、`trace`、`attachment`、`collapsible`），以 `@shadcn/react` `message-scroller` 正式替代 `use-stick-to-bottom`，不引入 `shadcn code-block`（继续沿用 `FEAT-07` 与 `@streamdown/code` 单一 Shiki 4 链路）。
- **`apps/design-system` 轻量化按需工作台定位（`FEAT-09`，已落地）**：
  - `apps/design-system` 收敛为轻量化、按需使用的 Web 集成前组件与区块验证工作台：未来新增上游 `shadcn` 原语**不再**承担 100% 展台目录与双语文档同步税；可复用设置/应用区块沉淀在 `packages/ui/src/blocks/`，跨特性组合场景统一在 `apps/web` `dev:mock` 联调。
  - `scripts/ui-primitives-sync.test.ts` 改为校验 `packages/ui/src/components/ui/*.tsx` 零 `@radix-ui/*`/`lucide-react`/`@ai-sdk/*` 导入、`// @maltor-extension <id>: <why>` 规范与单文件内 `<id>` 去重，以及 `apps/design-system/src/catalog/registry.ts` 登记项为磁盘真实子集（不再强制 100% 相等）。
- **下一步检查**：完成 `FEAT-09` 门禁（`pnpm check`、`pnpm spec:check --id FEAT-09`、首屏 chunk 零泄漏核对）与独立审计，并在 `pnpm dev:design` 的 `/blocks/markdown` 中做浅/深色与 `390px` 移动端流式吐字动效/光标、半截未闭合语法、受控 `file://` 徽章回调与静态本地图片复核。

## 侧栏与会话树

- 水平对齐轴：选中背景 `x=8`，组头与首图标 `x=16`，会话标题 `x=40`；展开子代理树分支轴 `x=24`，子图标 `x=40`，子标题 `x=64`。
- 主责 Agent 图标常驻左侧 `16px`，未绑定或未知显示通用气泡；折叠时在标题后显示微标，最多展示两种其他执行者，窄栏只留箭头或总数 `N 项`。
  - **否决前置头像组**：会把标题从 `x=40` 推到 `x=59`，破坏标题对齐。
- 密度：默认单行，仅手动展开的任务组显示双行（父行汇总人数与状态，子行显示步骤、阻塞原因或产出；不逐字复刻流式输出）。离开后自动收起已完成子代理树；存在待审批、待输入或失败待处理时阻止自动收起。
- 分组列表截断：默认每组显示 `5` 行，保留当前选中的较旧会话且去重，提供「显示更多（N）」与再点收起。组头待审批徽标计入隐藏行，点击可展开并定位，但不劫持当前主会话。
- 指针悬停预览：`600ms` 打开 / `300ms` 关闭，严格只读——不切换活动会话、不标记已读、保留草稿与滚动位置，`Esc` 恢复焦点到触发器；预览与操作层互斥。触屏直接露出常驻更多按钮，打开底部详情展示完整标题、主责 CLI、状态、最后活动与阻塞原因，冲突时补充主机与分支。
- 候选：两级置顶（项目置顶优先于组内会话置顶）；筛选仅影响导航，不改变执行范围。折叠只影响展示，归档由用户另行决定。
- Side-chat / Fork / Handoff：侧聊入口在主会话内，支持总结后确认转发。Fork 在消息菜单发起，通过预览或详情展示来源。Handoff 失败时保留原 Agent；项目级跨引擎 Handoff 遵循分叉语义。

## 项目、Workspace、Composer、工作流与资源

- 项目是一等长期实体，支持 `0`（纯调研或产品定义）、`1` 或 `N` 个目录；Git worktree 是可选执行策略而非项目本体；保留无项目会话。
  - **否决独立多仓 `Workspace` 顶层实体**：早期 8 稿把跨项目、工作区、项目与目录并列，造成层级混乱；改为一个长期项目引用多个目录。
- 入口与导航：点项目名进入项目概览，点会话名进入对话。候选项目页签：`概览 / 想法 / 产品 / 工作 / 知识`；稳定页签与动态「从这里继续」模块的取舍在 Slice 1 验证。
- 任务视图 ↔ 会话视图可随时互换主次，切换保留阅读位置、草稿、附件、选中项与执行进度。先实现可调分栏（`react-resizable-panels`）；浮窗/独立窗口与 `Dockview` 在证明分栏不足前暂缓。
- 双层 `Composer` Block（遵循**单一白卡法则**与**防误触工具栏**）：
  - **单一白卡法则与融合托盘 `Composer Dock`（`dockSlot`）**：仅可编辑输入槽使用 `#FFFFFF`（`bg-card`）；顶部 `dockSlot` 与底部环境栏均直接融合于 `#EDEDED`（`bg-muted`，Light `0.945`；区别于 `#F5F5F5` 的 `--sidebar`）凹槽外托盘，取消所有高饱和彩色状态横幅（`Streaming` 与单轮 `Error` 归属对话流）。`dockSlot` 按优先级承载单一停靠态：**阻塞审批 / 提问 > 待发排队消息 > 单行 `m/n` 任务进度条**，空闲占 `0px`，审批/提问直接复用唯一主编辑框（动态切换 `placeholder`），严禁“框上叠框”。
  - **防误触工具栏**：语音听写 `[🎤]`（`idle` / `recording` / `transcribing`）全态常驻；右下角严格单一主操作按钮原地变形（空闲 `Send ↑`、运行中空草稿 `Stop ■`、运行中有草稿/附件 `Queue ↵`，永不并排渲染 `Send/Queue` 与 `Stop`；运行态 `Enter` 入队、`Cmd/Ctrl+Enter` 触发 `steer`）；移动端 `< 640px` 自动将中性权限策略折叠进 `[+]` 菜单底部的 `Permissions` 单选分组，仅 `warning`/`danger`（如 `Full Access`）保持外露警示。
  - 内输入槽支持草稿自动增高、拖放/粘贴与芯片附件、`+` 多功能菜单、行内 `/`（Maltor 内置 `/compact`、`/handoff` · Skills · CLI）与 `@` 引用菜单、模式与数据驱动权限策略及模型选择；外托盘底部栏左侧排布主机选择、目录与 `--add-dir` 作用域浮层（草稿无项目支持零目录纯对话，项目态预填默认 `--add-dir`；活跃会话锁定主目录，并在支持多目录的驱动上通过 `session/resume` 会话重载生效，不支持时展示禁用原因）及分支 / Worktree 隔离控制；右侧对齐 `Context Meter` 触发环与上下文遥测浮层（当前在 `apps/design-system` 中通过 `?__variant` 对照 `compact-gauge` / `segmented-ledger` / `cell-matrix` 三个结构候选）。
  - 三个扩展插槽：`dockSlot` 直接融合于外托盘顶部承载高优停靠态，`wellHeaderSlot` 在附件与编辑器之间承载引用，`editorSlot` 可替换默认文本框。
  - 💬 讨论中：可配置 `Enter` 或 `Cmd/Ctrl+Enter` 发送；引用 `file:lines` 选区和终端输出；用 CodeMirror 6 将 `@file:lines`、`@branch`、`/command` 作为可整体编辑的行内标签，由应用层序列化为 `PromptSegment[]`。
- 工作流：从成功协作提炼可复用研究/开发模板，程序调度确定性步骤（依赖、队列、退出码、重试、恢复），Agent 执行开放任务，人把控关键决策与验收。
- 全局 AI 资源中心：统一管理 Providers、Models、MCP、Skills；模型请求由对应 Agent 发出；全局 / Host / 项目 / 会话级覆盖优先级待定。全局导航需稳定入口。
- 跨项目通知与全局审批：覆盖桌面、macOS 刘海/菜单栏与移动端；跨设备已处理状态同步；复杂或高风险操作保留完整详情。

## 待验证与缺口

- **未来偏好缺料（💬 讨论中，不属于 V1 字体预设交付）**：全局字号（Global Font Size）、界面密度（UI Density）、界面缩放（UI Zoom / Scale）、终端字号（Terminal Font Size）以及统一的表单/按钮控件高度语义令牌（`--control-height-*` + 移动端 `44px` 热区）需分别定义偏好与作用范围，不能以字体预设切换代替。
- **已晋升至 `FEAT-02` 实施**：统一 OKLCH 代码/Diff/编辑器/终端主题子系统（方案 A）与 `@xterm/xterm` ANSI 16 色升级已从远期预留晋升为本次交付，完整设计见 [packages/ui/docs/theme.md](../packages/ui/docs/theme.md)。
- **OpenMono（💬 讨论中）**：未来仅作为代码字体单独选项评估，不新增第五套组合。
- Slice 1 后核对：项目概览首屏是否能在一分钟内恢复结论、理由与未决问题；稳定页签 vs 动态模块；两级置顶、筛选、视图与移动全宽列表。
- 真实设备、读屏、缩放、百条长列表、并发更新、触屏多项目切换与跨端已读语义。
- 终端 A 的焦点管理、持久化与实际会话数据；AI 资源作用域优先级；工作流编辑体验。

## 归档 · 早期 Figma 探索（已冻结）

[Maltor Design System](https://www.figma.com/design/WQjp129eqORDensMoClQsv/Maltor-Design-System?node-id=21-66) 保留早期探索参考：入口 `41-3395` · 变量 `22-68` · 组件 `22-249` · 流程 `23-1127` · Composer `23-719` · 桌面回顾 `23-1129` · 手机回顾 `23-1911`。仅作历史证据，不再维护或扩展。

## 下次更新

每次获准更新设计后，先改顶部接续与受影响决策，记录理由、证据、缺口与下一步；被否决方案保留原因。设计确认、可供开发、已实现、已验证分别标记。新对话仅凭本页与仓库指令应能回答「上次停在哪、沿用什么、否决过什么、还要决定什么」。
