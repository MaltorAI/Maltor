# Maltor Design System Specification

> 本文档是 Maltor（`MaltorAI/Maltor`）的设计系统参考手册，定义 `packages/ui`（`@maltor/ui`）的分层架构、基础视觉令牌（Foundations）、主题换肤（Theming）、组件交互状态（Interaction States）、区块压力验证（Block Verification）与无障碍质量门禁。
> 令牌与组件的唯一事实来源为仓库源码（`packages/ui/src/styles/globals.css` 与 `packages/ui/src/theme/`）；界面形态演进与页面级决策记录见 [UI.md](./UI.md)。 **护栏定位**：WCAG 2.2 AA 是防止实现回归的工程护栏，不是取代观感判断的审计合规目标。优先打磨视觉，静态 `--hairline` / `--input` 在大面积成框卡片与输入框上允许轻量；placeholder 允许柔和但至少 `3:1` 且不叠加低不透明度；主题包对比度问题只产生非阻塞警告。多字段表单与交互控件焦点采用由 `1px` 不透明核心边框锚定的双层柔和光晕；主舞台常驻输入器（`TrayWellComposer`）豁免外扩 `ring`，仅做 `1px` 微描边提亮。

---

## 1. 系统分层与包结构（Architecture & Layer Map）

Maltor 将纯展示设计系统封装在零工作区依赖的 `@maltor/ui` 包内，由 `@maltor/web` 与独立画廊工作台 `@maltor/design-system` 消费。

| 层级 | 包与路径 | 职责与边界 |
| --- | --- | --- |
| **L0 Foundations** | `packages/ui/src/styles/`、`packages/ui/src/theme/`、`packages/ui/src/fonts/`、`packages/ui/src/motion/` | 全局 Tailwind v4 `@theme inline` 与 Streamdown `@source` 扫描规则（纯 `oklch`）、字体栈与内容字号、`prose.css` 全量 GFM + 长 URL/宽表格圆角溢出防护排版、动效令牌与 `MotionProvider`、`MaltorThemePack` 与代码/终端配色引擎。 |
| **L1 Primitives** | `packages/ui/src/components/ui/` | 官方 `shadcn`（Base UI / `base-nova`，不开启 `--pointer`，含 `message-scroller`、`message`、`bubble`、`marker`、`trace`、`attachment`、`collapsible` 聊天底层原语）原子原语；通过 `pnpm --filter @maltor/ui exec shadcn add <component>` 维护，仅允许带 `// @maltor-extension <id>: <why>` 注释的显式项目扩展，由 `scripts/ui-primitives-sync.test.ts` 守卫零 `@radix-ui/*`/`lucide-react`/`@ai-sdk/*` 导入、注释规范/文件内去重及工作台目录子集真实性（新增原语零展台同步税）。 |
| **L2 Components** | `packages/ui/src/components/` | 领域无关的复合组件（如 `SegmentedControl`、`ColorChip`），严格基于 L1 Primitives 组合。 |
| **L3 Blocks** | `packages/ui/src/blocks/{slice}/` | 纯 Props 产品能力块（如 `blocks/composer/tray-well.tsx`、懒加载 `@pierre/diffs` + Shiki 的 `blocks/code/{code-block,diff-view}.tsx` 与懒加载 Streamdown 全插件 `blocks/markdown/markdown.tsx`，支持 Settings 就绪的 `animated`/`caret` 流式纯 Props 与通过 `onFileOpen` 启用的受控本地 `file://` 文件徽章）；所有文案通过 typed props 传入，零 `i18next` 或状态库耦合。 |
| **L4 Layouts** | `packages/ui/src/layouts/` | 三个正交纯插槽布局模块：`app-shell.tsx`、`workspace-panes.tsx`、`sidebar-rail.tsx`，负责顶栏、侧栏折展、移动端抽屉与多面板舞台。 |
| **Web Shell** | `apps/web/src/features/`、`apps/web/src/pages/` | 消费 `@maltor/ui` 与 `@maltor/contract`；`features/` 负责业务数据适配，`pages/` 负责路由组装，多特性组合场景在 `dev:mock` 联调，不包含内部设计系统画廊代码。 |
| **Showcase Workbench** | `apps/design-system/src/` | 轻量化、按需使用的 Web 集成前组件与区块验证工作台（`pnpm dev:design`，默认 `127.0.0.1:14311`，支持 `MALTOR_DESIGN_PORT` 覆盖），仅消费 `@maltor/ui`；采用 Geist 风格 `1220px` 微发丝线建筑网格文档布局（`64px` 粘性顶栏 + `260px` 粘性左栏，正式分组 `Foundations / Components / Blocks / Layouts`，不暴露内部 `L0–L5` 编号），全局外观/字体/主题控制常驻顶栏原地热生效，Blocks/Layouts 通过隔离 `iframe` 提供 `Desktop / Tablet / Mobile 390×844` 真视口沙箱；不强求对新增上游原语做 100% 展台覆盖。 |

### 依赖方向与包隔离

- **单向分层依赖**：`packages/ui` 内严格执行 `components/ui -> components -> blocks -> layouts`；`apps/web` 内严格执行 `features -> pages`（由 `outtrue/one-way-imports` 静态拦截）。
- **纯展示边界**：`packages/ui` 不得依赖其他工作区包，且 `src/` 禁止引入 `i18next`、`react-i18next`、`zustand`、`@tanstack/*`、`@orpc/*`、`msw`、`electron`、`drizzle-orm` 或 `node:*`。

---

## 2. 核心设计原则（Design Principles）

1. **表面明度差与微描边优先于厚重边框**：使用三级中性表面高度（S0 Recessed → S1 Canvas/Card → S2 Interactive）搭配低不透明度微发丝边（`7%` / `8%`）建立层级，减少高饱和装饰与重投影。L0–L4 只表示包架构层级。
2. **快速确定性过渡**：CSS 时长收敛于 `100ms` / `150ms` / `250ms` / `350ms` 四档，并配合 `motion/react` 无回弹弹簧（`bounce: 0`）与主题切换 1 帧防拖影抑制；不阻塞连续点击与键盘导航，全局尊重 `prefers-reduced-motion: reduce`。
3. **双端原生人体工学**：桌面端保持紧凑的指针与键盘密度（`32px` 交互行），移动端独立保障 `44px` 最小触控热区、`16px` 输入框字号下限与安全区留白（safe-area insets）。

---

## 3. 基础视觉令牌（Foundations & Tokens）

### 3.1 表面海拔与微描边（Surface Elevation & Hairlines）

令牌均在 `packages/ui/src/styles/globals.css` 中使用纯 `oklch(...)` 声明，不重复声明原始中性色阶。

| 表面层 | 语义令牌 | Light 模式 | Dark 模式 | 典型用途 |
| --- | --- | --- | --- | --- |
| **S0 Recessed**（Γ 形外框凹槽层） | `--sidebar` | `oklch(0.9702 0 0)` | `oklch(0.16 0 0)` | Γ 形融合顶栏与停靠侧边栏底板（与 `--muted` 分离以保持上游 `ghost`/`Toggle` 悬停对比度） |
| **S1 Canvas & Card**（主画布与浮卡） | `--background`、`--card`、`--popover` | `oklch(1 0 0)`（`#FFFFFF`） | `background: oklch(0.195 0 0)`；`card: oklch(0.23 0 0)`；`popover: oklch(0.235 0 0)` | 主工作区画布、卡片容器、Composer 内输入槽、弹窗浮层 |
| **Subtle Control & Tray**（轻量控件与托盘填充） | `--muted`、`--secondary` | `oklch(0.945 0 0)` | `muted: oklch(0.255 0 0)`；`secondary: oklch(0.275 0 0)` | 上游 `ghost`/`Toggle` 悬停与按压态、Composer 外托盘、弱化分组底板与次级按钮填充 |
| **S2 Interactive**（交互叠加） | `--accent`、`--sidebar-accent` | `oklch(0.9249 0 0)`（`#E6E6E6`） | `oklch(0.275 0 0)` | 侧栏选中行、悬停高亮项、激活态控件 |

`--sidebar` 与 `--muted` 保持明确语义分离：Light 下 `--sidebar`（`0.9702` / `#F5F5F5`）位于纯白画布（`1.0`）与 `--muted`（`0.945` / `#EDEDED`）之间，构成均匀阶梯（`1.000 → 0.9702 → 0.945 → 0.9249`），Dark 下 `--sidebar` 保持深凹槽（`0.16`）而 `--muted` 抬升至 `0.255`（高于 `background 0.195` 与 `card 0.23`，略低于 `accent 0.275`），确保在 S0 顶栏与侧栏上悬停/按压上游未改动的 `Button variant="ghost"` 与 `Toggle` 时天然具备清晰层次。区分静态边界与交互边界时执行移除可见性测试：若移除后尺寸、分组或背景上下文仍可辨识，可视为装饰；大面积框卡片和输入框的静态 `--hairline` / `--input` 可豁免。多字段表单聚焦、错误/无效状态和 Checkbox、Radio、Switch 等无上下文小控件边界均须至少 `3:1`；主舞台常驻输入器（`TrayWellComposer`）输入槽豁免外扩 `ring`，仅在 `<textarea>` 聚焦时微抬 `1px` 描边，内部按钮各自保留独立聚焦环。

- **暗色海拔递增**：暗色模式按近处略亮递增（Γ 外框 `sidebar 0.16` → 画布 `0.195` → 卡片 `0.23` → 浮层 `0.235` → 轻量控件 `muted 0.255` → 交互叠加 `accent/secondary 0.275`）。
- **微描边令牌（Hairline）**：
  - `--hairline`：Light `oklch(0 0 0 / 7%)` · Dark `oklch(1 0 0 / 8%)` — 用于浮卡、输入槽默认边界与弱分隔容器。
  - `--hairline-strong`：Light `oklch(0 0 0 / 18%)` · Dark `oklch(1 0 0 / 20%)` — 用于一般 hover、激活容器轮廓及主舞台常驻输入器（`TrayWellComposer`）输入态微提亮；多字段表单聚焦仍由不透明核心边框承载。
  - 外托盘容器保留 `border border-transparent` 以兼容 Forced Colors 模式。
- **纯 OKLCH CSS 约束**：`packages/ui/src`、`apps/web/src` 与 `apps/design-system/src` 下所有 `.css` 文件禁止 `#hex`、`rgb()`、`rgba()`、`hsl()`、`hsla()`、`hwb()`、`lab()`、`lch()`，由 `pnpm css:check` 校验。
- **默认无色系（No Brand Hue）**：默认主题为纯黑白中性色系，`--primary` 与 `--accent` 均为 chroma 0 的中性明度阶；项目不设品牌 hue 或 accent 色阶，交互强调由中性明度与状态色承担。

### 3.2 状态语义色（Status Semantic Colors）

状态色与中性交互态分离，四组状态各自包含 `solid` / `subtle` / `border` / `foreground` 四个槽位：

| 状态族 | 语义用途 | 令牌组 |
| --- | --- | --- |
| **Info** | 进行中、同步中、只读提示 | `--status-info` / `--status-info-subtle` / `--status-info-border` / `--status-info-foreground` |
| **Success** | 已完成、校验通过、健康在线 | `--status-success` / `--status-success-subtle` / `--status-success-border` / `--status-success-foreground` |
| **Warning** | 待审批、待用户确认、连接降级 | `--status-warning` / `--status-warning-subtle` / `--status-warning-border` / `--status-warning-foreground` |
| **Danger** | 失败、不可达、破坏性操作（`--destructive` 与 `--status-danger-foreground` 解耦，取 shadcn 官方上游字面值：亮 `oklch(0.577 0.245 27.325)`、暗 `oklch(0.704 0.191 22.216)`；`--status-danger` 是鲜明实底图形色，两者互不继承） | `--status-danger` / `--status-danger-subtle` / `--status-danger-border` / `--status-danger-foreground` |

- **对比度基线**：按 WCAG 2.2 的内容类别分档，只校验真实渲染的配对。文本类按 **1.4.3**（正文 `≥ 4.5:1`，大文本 `≥ 3:1`）：常规正文、次要文本、`readonly` 字段正文与状态 `foreground` 在 `*-subtle` / `--background` / `--card` / `--popover` / `--muted` 上（含 `base-nova` 深色输入框 `dark:bg-input/30` 与悬停 `dark:hover:bg-input/50` 叠层）；`--destructive` 作为文本色需在 `--background` / `--card` 上达标。Toast 图标在 `popover` 上使用 `status-*` 实底图形色，状态卡片与提示条图标在 `*-subtle` 上使用 `status-*`，文字使用 `status-*-foreground`。非文本图形、控件边界与聚焦环按 **1.4.11**（`≥ 3:1`）：状态 `solid` 对中性表面、亮色实底 `aria-invalid` 边框以及焦点核心 `--ring` 对 `background` / `card` / `popover` / `muted` / `accent` / `sidebar` 六个真实承载面（不再为无消费方的 `sidebar-ring` 设门禁）。状态 `solid` 不再承担“实底配 `primary-foreground` 达 `4.5:1`”的伪契约（产品无该渲染）。`placeholder` 属柔性护栏，允许较正文略柔但底线 `3:1`，禁止叠加低不透明度。
- **已接受上游偏差（`--destructive`）**：为与 shadcn 官方上游默认色保持一致，以下三项偏离记录为已接受工程偏差并移出阻断门禁：（1）`oklch(0.577 0.245 27.325)` 与 `oklch(0.704 0.191 22.216)` 略超 sRGB 色域边界（浏览器色域映射后约为 `#e40016` / `#ff6568`）；（2）`Button`/`Badge` 柔底 `bg-destructive/{10,20,30}` 叠加态（亮 `/10` `3.99:1`、`/20` `3.31:1`；暗 `/20` `4.34:1`、`/30` `3.61:1`）；（3）暗色 `aria-invalid:border-destructive/50` 边界（对 `--background` `2.44:1`、对 `--card` `2.39:1`）。
- **实测核心矩阵**：默认令牌在编码 sRGB 中合成半透明叠层后计算 WCAG 相对亮度比（由 `packages/ui/src/theme/contrast.ts` 与 CI 单测守卫），单位 `:1`。

| 对比对（适用准则） | Default Light | Default Dark |
| --- | --: | --: |
| `foreground / background`（1.4.3） | 19.79 | 16.77 |
| `muted-foreground / accent`（1.4.3） | 5.71 | 5.98 |
| `status-warning-foreground / status-warning-subtle`（1.4.3） | 6.15 | 9.02 |
| `status-success / background`（1.4.11） | 3.84 | 8.41 |
| `destructive / background`（1.4.3） | 4.76 | 6.32 |
| `ring / background`（1.4.11） | 4.28 | 4.27 |
| `ring / accent`（1.4.11） | 3.43 | 3.46 |
| `ring / sidebar`（1.4.11） | 3.93 | 4.53 |

- **非纯色传达**：状态徽标、提示条与错误反馈必须同时提供图标与文字标签，禁止仅靠颜色区分状态。

### 3.3 字体预设与字阶（Typography & Font Presets）

V1 字体系统由 `packages/ui/src/fonts/` 管理，采用**两条独立通道**，不设「官方默认组合（Official Font Pairs）」概念；用户在全局字体设置中分别通过下拉选择 **界面与正文（UI & Prose / Sans）** 和 **代码与终端（Code & Terminal / Mono）**，并提供代码连字开关与「恢复默认（Restore Defaults）」操作。

| 通道 | 预设 ID | 展示名 | 字体来源 |
| --- | --- | --- | --- |
| **Sans**（界面与正文） | `inter`（默认） | Inter | `@fontsource-variable/inter`（`opsz`，首屏静态导入） |
| **Sans**（界面与正文） | `geist` | Geist | `@fontsource-variable/geist`（按需动态加载） |
| **Sans**（界面与正文） | `ibm-plex-sans` | IBM Plex Sans | `@fontsource-variable/ibm-plex-sans`（仅 Latin，按需动态加载） |
| **Sans**（界面与正文） | `system` | System Sans | 系统字体栈（零字体文件） |
| **Mono**（代码与终端） | `jetbrains-mono`（默认） | JetBrains Mono | `@fontsource-variable/jetbrains-mono`（首屏静态导入） |
| **Mono**（代码与终端） | `geist-mono` | Geist Mono | `@fontsource-variable/geist-mono`（按需动态加载） |
| **Mono**（代码与终端） | `ibm-plex-mono` | IBM Plex Mono | `@fontsource/ibm-plex-mono`（仅静态 `400/500/600`，按需动态加载） |
| **Mono**（代码与终端） | `system` | System Mono | 系统等宽栈（零字体文件） |

- **令牌映射**：`html[data-font-sans]` / `html[data-font-mono]` 分别设置 `--app-font-sans` / `--app-font-mono`；Tailwind v4 的 `@theme inline` 将 `--font-sans: var(--app-font-sans)`、`--font-mono: var(--app-font-mono)` 映射为工具类，禁止变量自引用形成循环。组件仅使用 `font-sans` / `font-mono`，不写死字体名。
- **Sans 必备回退**：所选字体后接 `"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`，保证 CJK 文本回退。
- **Mono 必备回退**：所选字体后接 `ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Noto Sans Mono CJK SC", monospace`。
- **加载与启动（Option A）**：初始静态导入仅含 `Inter Variable` 与 `JetBrains Mono Variable`；其余预设按选择动态导入本地资源，Web/Electron 均离线打包，零 CDN。System 不引入字体文件。各应用在 `main.tsx` 首次绘制前同步应用偏好，再异步加载所需字体，不等待字体下载才渲染；遵守 CSP，不使用内联脚本。
- **独立偏好与内容字号**：`FontPreferences { sansPresetId: string; monoPresetId: string; codeLigatures?: boolean; proseFontSize?: 13 | 14 | 15 | 16; codeFontSize?: 12 | 13 | 14 | 15 | 16 }` 与颜色主题解耦；默认 `proseFontSize: 14`（`--app-prose-size`）、`codeFontSize: 13`（`--app-code-size`，实时联动 `@xterm/xterm` 终端字号）；未知值静默回退至默认。Web 端不自建 CSS 界面缩放（直接使用浏览器原生 `Cmd +/-/0`）；Electron 原生壳层缩放（`webFrame.setZoomFactor()`）留给后续桌面端切片。
- **全量 GFM Markdown 正文（`prose.css`）**：使用 `400 / 500 / 600` 三档字重，正文、嵌套有序/无序列表、GFM 任务清单、嵌套引用块、删除线、分隔线与多列表格均继承 `--app-prose-size`（默认 `14px`）、行高 `1.65`、宽度上限 `65ch`；正文段落、链接与行内代码启用 `overflow-wrap: anywhere` 防止长 URL/长哈希在窄屏溢出；表格采用 `border-collapse: separate; border-spacing: 0` 保证外框圆角完整渲染，并与 Streamdown 的 `[data-streamdown="table-wrapper"]` 横向滚动容器、`[data-streamdown="code-block-body"]` 及 `.katex-display` 协调无双重边框；`strong` / `b` 为 `600` 并覆盖 UA 与 Tailwind Preflight 的 `bolder`。`em` / `i` 为 `400` 斜体并设置 `font-synthesis-style: none`，避免 CJK 伪斜体；CJK 强调保留直立体并使用粗体。链接、表头 `500`，行内代码与围栏代码块 `400`（围栏代码块继承 `--app-code-size`），语法粗体及终端 ANSI bold 均封顶 `600`。
- **Markdown 标题阶**：H1–H6 按 `--app-prose-size` 等比缩放（默认 `14px` 下依次约为 `20 / 17 / 15 / 14 / 13 / 13px`），字重均为 `600`，H6 使用 `muted-foreground`。按消息容器语义层级偏移标题：`#` 至少使用 `<h2>`；容器已拥有 `<h2>` 时从 `<h3>` 开始；最多 `<h6>`。用 `.prose-h1`–`.prose-h6` 脱离 HTML 标签级别控制显示阶。
- **连字**：代码连字独立开关；终端表面通过 `[data-terminal-surface="true"]` 永远关闭连字，优先于 `codeLigatures`。
- **V1 边界**：不提供本地字体选择器、手动字体输入、字体上传或本地字体枚举，不修改 Electron preload，不包含 OpenMono。

| 轨道 | 令牌 / 工具类 | 字体栈 | 行高 | 适用范围 |
| --- | --- | --- | --- | --- |
| **Sans** | `font-sans` | 所选 Sans + 必备回退 | `1.25–1.4` | 导航、按钮、标签、表单与元数据 |
| **Prose** | `max-w-prose leading-relaxed` | 同 `--font-sans` | `1.6–1.7` | 对话正文、总结与文档阅读，行宽上限约 `65ch` |
| **Mono** | `font-mono` + `tabular-nums` | 所选 Mono + 必备回退 | `1.4–1.5` | ID、路径、分支、命令、日志与动态指标（强制 `tabular-nums` 防宽度抖动） |

- **字重约束**：仅使用 `400`（正文）、`500`（标签与次级强调）、`600`（标题与关键操作）；不使用 `700`，且 `< 18px` 不使用低于 `400` 的字重。
- **平滑渲染**：仅在 `html` 根元素统一设置 `antialiased`。

| 角色 | Tailwind 字阶 | 字重 | 行高 | 说明 |
| --- | --- | --- | --- | --- |
| H1 页面标题 | `text-2xl`（`1.5rem`） | `600` | `leading-tight` | `tracking-tight`，视图主标题 |
| H2 分区标题 | `text-lg`（`1.125rem`） | `600` | `leading-snug` | 章节与卡片组标题 |
| H3 卡片标题 | `text-base`（`1rem`） | `500` | `leading-snug` | 对齐 `CardTitle` |
| Body MD | `text-base`（`1rem`） | `400` | `leading-relaxed` | 长段落阅读，配合 `max-w-prose` |
| Body SM | `text-sm`（`0.875rem`） | `400` | `leading-normal` | 列表行、表单说明、侧栏项 |
| Input 表单输入 | `text-base md:text-sm` | `400` | `leading-normal` | 移动端强制 `16px`，防止 iOS Safari 聚焦自动放大 |
| Label MD / SM | `text-sm` / `text-xs` | `500` | `leading-none` | 标签、徽标、分段切换按钮 |
| Mono / Metrics | `font-mono text-xs` + `tabular-nums` | `400` / `500` | `leading-normal` | 主机地址、上下文百分比、耗时与计数 |

### 3.4 间距、外壳尺寸与同心圆角（Spacing, Shell Metrics & Concentric Radius）

- **基础步进**：基于 `4px` 网格（`--spacing: 0.25rem`），常用 `gap-1` / `gap-2` / `gap-3` / `gap-4` / `gap-6`。
- **外壳基线尺寸**（参见 [UI.md](./UI.md#外壳与布局)）：
  - 顶栏高度：`38px`（保留系统窗口控制按钮安全区）。
  - 左栏宽度：默认 `240px`，可调范围 `216–400px`（支持拖拽、方向键微调与双击复位）。
  - 内嵌画布：`6px` 外槽露边，工作区外圆角 `12px`，内部分区使用 `1px` 分隔线。
  - 交互密度：桌面默认 `32px` 紧凑行高；移动端触控热区 `≥ 44px`。
  - Canonical CSS tokens：`--shell-titlebar-height: 38px`、`--shell-inset: 6px`、`--shell-radius: 12px`、`--shell-sidebar-width: 240px`（`216–400px`，键盘 `8px` 步进，双击复位）、`--shell-side-width: 288–320px`（最小 `260px`）、`--shell-terminal-height: 234px`；侧栏底部固定区约 `48px` 且无顶部分割线，水平红线为 `x=8/16/40/24/64`，桌面/触屏行密度为 `32px` / `44px`。
- **同心圆角公式**：`outerRadius = innerRadius + padding`（若内层存在可见描边，一并计入）。典型组合为外托盘 `rounded-2xl p-1` 包裹内浮卡 `rounded-xl`。当内外间距超过 `24px` 或四周明显不对称时，各自独立使用语义圆角。

### 3.5 层级阶梯（Z-Index Scale）

| 层级 | 用途 | 规范 |
| --- | --- | --- |
| `z-0` | 主画布与分栏 | 通过表面明度差（S0 ↔ S1）区分层级 |
| `z-10` | 粘性页头与上下文条 | 产品外壳使用单侧 `1px` `--hairline` / `--border` 分隔滚动内容；独立文档工作台页头无底部分隔线 |
| `z-30` | 悬停预览与浮动工具条 | 轻量阴影（`shadow-xs` / `shadow-sm`）+ `border-hairline` |
| `z-40` | 抽屉与下拉菜单 | 设置 `overscroll-behavior: contain` 防止滚动穿透 |
| `z-50` | Dialog 与 Toast 顶层浮层 | 设置是覆盖整个 Γ 形外壳的 Global Modal Dialog（桌面居中大弹窗，移动端全屏/高位 Sheet 并遵守 safe-area），底层工作区保持挂载；由 `shadcn`（Base UI）原语统一托管，不使用硬编码 `z-[999]` |

`packages/ui/src/components/ui/resizable.tsx`（含 `appearance="seamless"` 无缝 Γ 形边句柄）与 `packages/ui/src/components/ui/scroll-area.tsx`（含 Base UI 原生 `--scroll-area-overflow-y-*` 边缘渐隐 `edgeFade="vertical"`、内嵌 `focus-ring` 与无轨悬浮滚动条）作为官方 shadcn（`base-nova` / Base UI）L1 原语供上述三模块组合使用。

### 3.6 图标规范（Iconography）

- **通用 UI 图标**：使用 `@hugeicons/react` + `@hugeicons/core-free-icons`，默认尺寸 `16px`（折叠微标 `12px`），单色继承 `currentColor`，线宽 `strokeWidth={1.75}`（或按相邻字重匹配 `1.5–2`）。
- **供应商与模型标识**：使用 `@lobehub/icons`。
- **可访问性**：装饰性图标必须声明 `aria-hidden="true"`；同一图标通过 `currentColor` 与透明度适配交互状态，不为状态复制多份 SVG。

### 3.7 动效时序与编排（Motion Timings & Choreography）

| 档位 | CSS 令牌 / JS 常量 | 时长 / 参数 | 典型场景 |
| --- | --- | --- | --- |
| 微反馈与快退 | `--duration-instant` / `MOTION_DURATIONS.instant` | `100ms` | 悬停变色、按压回弹、浮层快速关闭 |
| 浮层与展开 | `--duration-fast` / `MOTION_DURATIONS.fast` | `150ms` | Popover、Select 展开、Tooltip、轻量折叠 |
| 弹窗与面板切换 | `--duration-base` / `MOTION_DURATIONS.base` | `250ms` | Dialog 模态显现、中等尺寸状态切换 |
| 抽屉与侧栏 | `--duration-slow` / `MOTION_DURATIONS.slow` | `350ms` | Sheet 边缘抽屉、侧栏空间折展 |
| 无回弹弹簧 | `MOTION_SPRING_SNAP` / `MOTION_SPRING_TAB` / `MOTION_SPRING_DRAWER` | `bounce: 0`（`0.30s` / `0.38s` / `0.45s`） | `SegmentedControl` 滑动胶囊、`Tabs` 原生滑块（GPU `translate`）、弹簧抽屉 |
| 触感按压 | `MOTION_PRESS_SCALE` | `scale: 0.96` | 按需启用（opt-in）的高权重交互按压反馈 |

- **全局运行时与降级**：`apps/web` 与 `apps/design-system` 根部统一挂载 `@maltor/ui/motion/provider`（`LazyMotion features={domMax} strict` + `MotionConfig reducedMotion="user"`）；全局 CSS 同时启用 `@media (prefers-reduced-motion: reduce)` 将过渡收敛为 `0.01ms`。
- **禁止加动效的场景**：浅/深色与主题包切换瞬间通过 `html[data-theme-switching="true"]` 抑制 1 帧过渡（防止画面发糊）；终端 PTY 日志零动画；禁止对 `width`/`height`/`top`/`left` 做布局属性动画（仅限 GPU 合成属性）。流式 `Markdown` 支持 Settings 就绪的可选词级淡入/微模糊（`animated?: "fade" | "blur" | "none"`，默认 `"fade"`）与尾标光标（`caret?: "none" | "circle" | "block"`，默认 `"none"`），经由懒加载 `streamdown/styles.css` 遵守 `prefers-reduced-motion` 且仅在 `mode="streaming" && isAnimating` 生效，`mode="static"` 或静止态一律关闭。

---

## 4. 主题换肤与 `ThemePack` 规范（Theming）

### 4.1 亮暗模式机制

- 全站暗色模式通过根元素 `html.dark` 切换，与 `globals.css` 中的 `@custom-variant dark (&:is(.dark *));` 一一对应。
- 业务组件与页面禁止内联编写 `dark:bg-*`、`dark:text-*`、`dark:border-*` 覆盖类（由 `outtrue/no-theme-overrides` 强制拦截），明暗差异统一通过 `:root` / `.dark` 语义令牌与 `ThemePack` 覆盖实现。

### 4.2 `MaltorThemePack` JSON 规范

`packages/ui/src/theme/` 提供声明式主题包定义、校验与运行时应用能力：

```json
{
  "id": "parchment",
  "name": "Warm Parchment · 案头暖纸",
  "colorScheme": "light dark",
  "tier": "builtin",
  "radius": "0.625rem",
  "tokens": {
    "light": {
      "background": "oklch(0.988 0.008 85)",
      "sidebar": "oklch(0.962 0.013 84)",
      "muted": "oklch(0.94 0.018 82)",
      "card": "oklch(1 0 0)",
      "primary": "oklch(0.35 0.055 62)"
    },
    "dark": {
      "background": "oklch(0.2 0.014 68)",
      "sidebar": "oklch(0.165 0.012 68)",
      "muted": "oklch(0.255 0.017 68)",
      "card": "oklch(0.238 0.016 68)",
      "primary": "oklch(0.86 0.045 80)"
    }
  },
  "decorations": {
    "previewTone": "oklch(0.94 0.018 82)",
    "emptyStateIllustration": "optional-asset-key",
    "composerCompanion": "optional-asset-key"
  }
}
```

#### 字段定义与安全校验

主题令牌白名单共 44 项：基础表面与文字 `background`、`foreground`、`card`、`card-foreground`、`popover`、`popover-foreground`；交互 `primary`、`primary-foreground`、`secondary`、`secondary-foreground`、`muted`、`muted-foreground`、`accent`、`accent-foreground`、`destructive`、`border`、`input`、`ring`；装饰 `hairline`、`hairline-strong`；侧栏 `sidebar`、`sidebar-foreground`、`sidebar-primary`、`sidebar-primary-foreground`、`sidebar-accent`、`sidebar-accent-foreground`、`sidebar-border`、`sidebar-ring`；状态 `status-info`、`status-info-subtle`、`status-info-border`、`status-info-foreground`、`status-success`、`status-success-subtle`、`status-success-border`、`status-success-foreground`、`status-warning`、`status-warning-subtle`、`status-warning-border`、`status-warning-foreground`、`status-danger`、`status-danger-subtle`、`status-danger-border`、`status-danger-foreground`。安全、语法及白名单校验严格拒绝违规输入；社区主题可应用，对比度不足时发出非阻塞警告。内置主题须通过 CI 核心 AA 矩阵。

| 字段 | 类型 | 必填 | 校验与行为规则 |
| --- | --- | --- | --- |
| `id` | `string` | 是 | 小写字母/数字/连字符，长度 `1–48`；自定义包不可覆盖内置 `id`。 |
| `name` | `string` | 是 | 非空展示名，长度 `1–64`。 |
| `colorScheme` | `"light dark" \| "light" \| "dark"` | 否 | 遵循 W3C CSS `color-scheme` 语义，缺省默认归一化为 `"light dark"`（同时支持浅色与深色并跟随用户 `System / Light / Dark` 切换）；`"light"` / `"dark"` 锁定单外观并要求对应 `tokens.light` / `tokens.dark` 非空。 |
| `tier` | `"builtin" \| "community" \| "sponsor"` | 否 | 自定义导入仅允许 `"community"` 或 `"sponsor"`，缺省为 `"community"`。 |
| `radius` | `string` | 否 | 仅允许 `0` 或 `<number>(rem\|px)`，禁止表达式与任意 CSS 值。 |
| `tokens` | `{ light?: ThemeTokenMap; dark?: ThemeTokenMap }` | 是 | 仅接受白名单内的语义令牌键；所有色值须通过严格单行 `oklch(...)` 校验，拒绝 `#hex`、`rgb()`、`hsl()`、`var()`、`url()`、换行符及分号注入。 |
| `decorations` | `ThemePackDecorations` | 否 | 可选扩展槽；`previewTone` 须为合法 `oklch(...)`，`emptyStateIllustration` 与 `composerCompanion` 仅允许安全资源标识符（`[a-z0-9._-]`）。 |

- **内联变量清理**：`ThemeStore` 追踪每次写入 `document.documentElement.style` 的自定义属性集合；切换主题包或重置为 `default` 时逐项调用 `removeProperty`，保证零残留变量。

#### 内置主题包

| ID | 名称 | `colorScheme` | 视觉基调 |
| --- | --- | --- | --- |
| `default` | Pure Neutral · 纯净灰 | `"light dark"` | 零内联覆盖，直接使用 `:root` / `.dark` 基准中性令牌 |
| `parchment` | Warm Parchment · 案头暖纸 | `"light dark"` | 暖砂凹槽与奶油画布配浓缩咖啡主色；暗色采用胡桃木明度阶梯 |
| `pine-mist` | Pine & Mist · 松烟墨 | `"light dark"` | 青灰凹槽与纸白画布配深松绿主色；暗色采用冷石板松青阶梯 |

### 4.3 代码、Diff 与终端主题子系统

代码语法高亮、Diff 差异视图与终端配色构成独立于界面 `ThemePack` 的第二条配色通道（`html[data-code-theme]`），统一采用精选的 **Shiki 内置亮/暗主题对**（默认 `github`：`github-light` / `github-dark`，另内置 `vitesse`、`catppuccin`、`rose-pine`；旧持久化值如 `default` 读取时自动迁移至 `github`），不再在 CSS 中维护手写代码/差异/终端调色板。代码块与 Diff 通过纯展示懒加载组件 `@maltor/ui/blocks/code/{code-block,diff-view}` 接入 `@pierre/diffs` 与 `shiki`（显式透传 `theme` 主题对与 `themeType` 外观，Shiki 主题与语法按需懒加载、不进首屏 chunk，并通过 `--diffs-font-*` 继承 Maltor 的 Mono/Sans 字体、字号与连字设置）；终端通过 `resolveTerminalTheme()` 从同一份当前 Shiki 主题 JSON 提取 `terminal.*` / `editor.*` 颜色（缺项确定性回退至 UI 表面令牌与标准 ANSI 16 色，选区保留 alpha），并在 `apps/web` 的 `@xterm/xterm` 中启用 `minimumContrastRatio: 4.5`。完整架构、懒加载策略与瞬态预览生命周期见 [`packages/ui/docs/zh/theme.md`](../packages/ui/docs/zh/theme.md)（规范英文版见 [`packages/ui/docs/theme.md`](../packages/ui/docs/theme.md)）。

---

## 5. 组件交互状态与区块验证（Component States & Block Verification）

组件验证分为微观控件层（L1/L2）与宏观区块层（L3），分别对应不同验收标准。

### 5.1 控件 8 种交互状态（L1/L2 Interaction States）

所有可交互 Primitives 与 Components 必须覆盖以下 8 种状态：

| 状态 | 视觉与交互要求 |
| --- | --- |
| **Default** | 语义表面与前景令牌对比清晰，边界明确 |
| **Hover** | 仅在指针设备（`@media (hover: hover)`）生效，避免触屏粘滞悬停 |
| **Active** | 按压产生明确反馈（微位移或明度压暗） |
| **Focus-Visible** | 有边框控件沿用 `base-nova` 上游 `focus-visible:border-ring`（`1px` 不透明 `--ring` 核心，≥ 3:1）+ `focus-visible:ring-3 focus-visible:ring-ring/50`（`3px` 50% 柔晕）；无边框可聚焦控件（Toggle `default` 及其 ToggleGroup / SegmentedControl、Button `sidebar`、`sidebar-rail` 导航行、ScrollArea viewport）统一使用 `globals.css` 唯一定义的 `@utility focus-ring`（默认 `outline-1 outline-offset-0 outline-ring` 外缘 1px 不透明核心 + `ring-4 ring-ring/50` 完整 3px 柔晕，彻底避免 `SegmentedControl` `absolute inset-0` 滑块遮挡；`overflow-hidden` 容器附加 `data-focus-ring="inset"` 切换内嵌 `-outline-offset-1 ring-4 ring-inset` 防止裁切），静止态不新增边框；禁止无替代移除 `outline` |
| **Selected** | S2 `bg-accent` 或 `primary` 实底，与未选中项有清晰视觉区分 |
| **Loading** | 锁定控件宽度防止布局跳动，同时禁用重复提交，尊重 `motion-reduce` |
| **Disabled** | `opacity-50`、`pointer-events-none` 与原生 `disabled` 属性，键盘不可误触 |
| **Error / Invalid** | 设置 `aria-invalid="true"`、关联 `aria-describedby`、应用 `destructive` 描边/聚焦环并展示明确错误文案 |

### 5.2 区块动态验证：`state-machine` + `variant` + `break`（L3 Block Verification）

产品能力块（Blocks）不再绑定固定数量的“5 种静态场景”，而是按以下三套互补能力在 `1280px` 桌面与 `390px` 移动端双视口、浅/深双外观下进行动态验证：

1. **`state-machine`（`?__state` 真实状态机枚举）**：枚举已声明状态并由 TypeScript 判别联合与穷举类型约束保证覆盖，辅以关键高风险交互组合验证（如会话作用域、运行态空草稿与入队、融合托盘停靠审批、行内 `/` & `@` 触发菜单、语音听写、上下文遥测分档等），通过独立于设计系统的暗色中性导轨一键步进，不为代码不可达的假设虚构分支。
2. **`variant`（`?__variant` 单轴候选对照）**：当区块或浮层存在结构/密度/强调等设计分歧时，在同一主轴上构建 3 个差异化候选并挂入 `?__variant` 切换器同屏全尺寸对照，选定后晋升正式实现并清理其余分支。
3. **`break`（极端边界与敌意输入压测）**：以中英混排长草稿、超长文件路径/分支名、多附件堆叠、越界上下文计数与 `390px` 窄屏触控热区对区块进行断链与溢出压力测试。

### 5.3 `TrayWellComposer` 基线规范

`packages/ui/src/blocks/composer/`（主入口 `tray-well.tsx`，辅以 `menus.tsx`、`dictation.tsx`、`directory-scope.tsx`、`context-telemetry.tsx`、`triggers.ts`）为纯 Props 双层输入框基线实现：

- **单一白卡法则（Rule of One White Card）与融合托盘 `Composer Dock`（`dockSlot`）**：外托盘（Tray）使用 `rounded-2xl bg-muted p-1 border border-transparent`；整个 Composer 内**仅可编辑内输入槽（Well）使用 `#FFFFFF`（`bg-card`）浮卡**（`rounded-xl border border-hairline shadow-2xs`，输入文本时仅做 `1px` 微描边提亮 `has-[>textarea:focus]:border-hairline-strong`，不叠加外扩 `ring` 以保住 `4px` 托盘缝隙并避免聚焦内部按钮时出现双层套环，内部按钮各自保留独立 `focus-visible` 焦点环，拖放附件时呈现高对比度拖放提示）。顶部 `dockSlot` 与底部环境栏均直接融合于外层 `#EDEDED`（`bg-muted`，Light `oklch(0.945 0 0)`；与 `#F5F5F5` 的 `--sidebar` `0.9702` 分离）凹槽托盘表面，禁止额外套白卡或高饱和彩色横幅。`dockSlot` 按优先级承载单一停靠态——**阻塞审批 / 提问（Blocking Approval / Ask-Question） > 待发排队消息（Queued Messages） > 单行 `m/n` 任务进度条（Tasks bar）**，空闲时占 `0px`；审批或提问场景直接复用唯一主编辑框（动态切换 `placeholder`），严禁“框上叠框”；`Streaming` 流式进度与单轮 `Error` 报错归属对话流（Chat Stream），不作为 Composer 顶部彩色横幅渲染。
- **输入安全与键盘意图**：自动增高 `<textarea>` 采用 `text-base md:text-sm`（移动端 `16px`），同时检查 `compositionstart` / `compositionend`、`nativeEvent.isComposing`、`key === "Process"` 与 `nativeEvent.keyCode === 229`，防止 Safari / WebKit 中文候选词回车误提交。空闲态下 `Enter` / `Cmd+Enter` / `Ctrl+Enter` 调用 `onSubmit("send")`；运行态（`isRunning`）下有草稿或附件时，`Enter` 调用 `onSubmit("queue")` 入队，`Cmd/Ctrl+Enter` 调用 `onSubmit("steer")` 即时纠偏，`Shift+Enter` 始终换行。
- **附件与行内触发菜单**：支持拖拽、剪贴板图片/文件粘贴与文件选择器，在输入域上方渲染可移除附件芯片条；支持 `+` 多功能下拉菜单（添加图片与文件、添加目录 `--add-dir`、引用文件或上下文 `@`、运行技能或命令 `/`），以及键盘可导航（`ArrowUp` / `ArrowDown` / `Enter` / `Escape`）的行内分组 `/`（Maltor 内置 `/compact`、`/handoff` · Skills · CLI 命令）与 `@`（文件与文档）建议浮层。
- **防误触工具栏（Anti-Mistap Toolbar）**：
  - **常驻语音听写**：`ComposerDictation`（`[🎤]`，`idle` / `recording` SVG 波形 + `Escape` 取消 / `transcribing` 锁宽态）在桌面与移动端、空草稿与输入中均常驻可见。
  - **右下角严格单一主操作按钮原地变形**：永不并排渲染 `Send/Queue` 与 `Stop`（统一锁宽 `Button size="icon-sm"`）。空闲态渲染 `[↑ Send]`（无草稿且无附件时禁用）；运行中且空草稿渲染 `[■ Stop]`（`destructive`）；运行中且有草稿或附件时原地变形为 `[↵ Queue]`（同时顶部任务停靠条保留低干扰 `Stop run` 入口）。
  - **移动端 `< 640px` 低频权限策略折叠**：`sm:`（`≥ 640px`）左侧并排显示 `[+]`、模式选择器（`Code` / `Plan` / `Ask`）与权限策略选择器；`< 640px` 窄屏自动隐藏中性权限选择器并将其收拢至 `[+]` 下拉菜单底部的 `Permissions` 单选分组（`DropdownMenuRadioGroup`），仅当当前策略为 `warning` / `danger`（如 `Auto-Accept Edits` / `Full Access`）时保留外露警示触发器，确保高危权限永不隐藏，同时为 `390px` 手机留出充裕的拇指安全间距（`[+]` `[Mode]` … `[Model]` `[🎤]` `[主操作]`）。
- **外托盘底部栏**：左侧依次排布主机选择器（`Local` / 远程主机）、目录与 `--add-dir` 作用域 Popover（草稿无项目支持零目录纯对话或选定主目录；草稿项目态预填主目录与可勾选的项目预设 `--add-dir`；活跃会话锁定只读主目录，并在支持多目录时显式提示会话中增删 `--add-dir` 将通过 `session/resume` 会话重载生效，不支持时展示禁用原因）及 Git 分支 / Worktree 隔离控制（草稿态切换 `In-place` / `Isolated worktree`，活跃态展示绑定分支与 `worktree` 标识）；右侧 `ms-auto` 预留 `contextMeter` 插槽（默认回退为 `16px` SVG 进度环 + `tabular-nums` 占比），适配 Claude `/context` 分类、Codex/Pi Token 构成、ACP v1 占用率与未上报驱动回退。

---

## 6. 无障碍、微文案与质量校验（Accessibility, Copy & Quality Gates）

### 6.1 交互与微文案规范

- **破坏性操作分级确认**：低风险可撤销操作直接执行并配合提示；不可逆高危操作（移除主机、删除自定义主题包、永久销毁会话或 worktree）必须经 `Dialog` 二次确认，主确认按钮使用 `destructive` 变体。
- **响应式降级**：桌面端（`md:` 及以上）保持侧栏与主工作区分栏；移动端降级为顶栏触发的 `Dialog` / 抽屉层。
- **动词 + 宾语标签**：按钮文案明确描述动作与对象（如“添加主机”“导入主题包”“删除主题包”“发送指令”“停止生成”），避免含糊的“确定”或“OK”。

### 6.2 WCAG 2.2 AA 与双语基线

WCAG AA 是工程护栏，不取代观感判断；静态边框保持轻盈，关键状态需清晰。

- 正文对比度 `≥ 4.5:1`，大字号与关键非文本控件边界 `≥ 3:1`。
- 所有纯图标按钮声明 `aria-label` 或 `sr-only` 可访问名称。原始流式 token 节点禁止 `aria-live` 与隐含 live 的 `role="log"`，不依赖 `aria-busy`。离散生命周期摘要通过脱离 token 流的 `sr-only` 节点声明 `role="status"` 或 `aria-live="polite" aria-atomic="true"`。
- 浮层与滚动容器保持 `overscroll-behavior: contain` 与焦点管理。
- `apps/web` 与 `apps/design-system` 各自维护 1:1 键对齐的 EN 与 `zh-CN` 词条资源。

#### 已登记偏差（Accepted Below-3:1 Deviations）

以下视觉项经产品与设计审慎权衡后接受低于 `3:1`，不引入代码层豁免白名单，仅在此显式登记理由并由对应交互态/高对比线索兜底：

| 偏差项 | 实测约值 | 接受理由与兜底方式 |
| --- | --: | --- |
| **Switch 关闭态**（轨道与滑块 `bg-input` / `bg-background`） | `≈ 1.27:1` | 保持 `base-nova` 轻盈中性开关静息态；开启态切换至高对比 `bg-primary` 且聚焦态由 `focus-visible:border-ring` 达 `≥ 3:1`。 |
| **输入框静息边界**（`border-input` 叠于画布/浮卡） | `≈ 1.31:1` | 静态输入框外框保持轻量不抢眼；聚焦态由 `focus-visible:border-ring`（`≈ 4.28:1`）、错误态由 `aria-invalid:border-destructive` 满足 `≥ 3:1`。 |
| **SelectItem 焦点填充**（`focus:bg-accent` 叠于 `bg-popover`） | `≈ 1.25:1` | 下拉菜单内采用低干扰中性底色高亮，配合高对比前景文字与右侧勾选图标清晰辨识。 |
| **选中态填充**（`bg-accent` / `bg-sidebar-accent` / `bg-muted` 叠于背景/侧栏） | `≈ 1.14–1.17:1` | 通过柔和底色叠加字重抬升（`font-medium`）、状态标记或内嵌滑块协同传达选中语义，避免厚重色块割裂长列表阅读。 |
| **Composer `<textarea>` 聚焦**（`has-[>textarea:focus]:border-hairline-strong`） | `≈ 1.53:1` | 主舞台常驻输入器豁免外扩 `ring` 以保住 `4px` 托盘缝隙并避免与内部按钮双层套环；内部所有可交互按钮保留独立 `≥ 3:1` 焦点环。 |

### 6.3 自动化校验门禁

变更合并前须通过 `pnpm check`，覆盖以下门禁：

- **格式化**：`oxfmt --check`。
- **CSS 纯度**：`pnpm css:check`（扫描 `packages/ui/src`、`apps/web/src`、`apps/design-system/src`，确保零非 `oklch` 色值）。
- **静态分析与架构规则**：`oxlint --type-aware --type-check` 与 `outtrue` 规则集（包边界、`semantic-tokens-only`、`no-theme-overrides`、`one-way-imports`、`no-cross-surface-imports`、`dark-variant-matches-theme`、`no-duplicate-primitives`、移动端 `16px` 输入框）。`outtrue/text-contrast` 是 warn 级静态 JSX 检查；`contrast.test.ts` 执行 CI 默认令牌矩阵门禁，内置主题应无违规，自定义主题对比问题由非阻塞警告呈现。
- **死代码、测试、原语卫生与构建**：`knip`、`vitest run`（含原语零 Radix/Lucide/AI-SDK、inline `@maltor-extension` 规范去重与展台子集真实性测试 `scripts/ui-primitives-sync.test.ts`）与全工作区生产构建。
- **轻量化按需工作台布局**：`apps/design-system` 作为 Web 集成前组件与区块按需验证工作台，采用 Geist 风格 `1220px` 微发丝线建筑网格文档布局：`64px` 粘性顶栏常驻 `SegmentedControl` 外观切换、字体与正文/代码字号浮层、主题浮层（含基于 `ColorChip` 的非阻塞桌面定制抽屉与移动端模态抽屉）与语言切换，不设顶栏 `Search ⌘K` 或 `Copy Code` 代码框；`260px` 粘性左侧目录栏按正式术语分为 `Foundations`（含 `Motion`）/ `Components`（按需精选展示 `base-nova` 原语 + `SegmentedControl` / `ColorChip`）/ `Blocks`（`Composer`、`Markdown`）/ `Layouts`。Foundations 采用 Geist 三栏规范表（`实物 | 令牌/类名 | 用途`），Components 保持画布为主并在页头明示上游来源与 `Maltor Extensions`；Blocks/Layouts 通过一体化单框隔离 `iframe` 切换 `Desktop / Tablet 768px / Mobile 390×844` 视口。
- **独立工作台验证**：通过 `pnpm dev:design`（`127.0.0.1:14311`）在隔离环境中按需验证外观切换防拖影、非阻塞主题定制器草稿预览与取消回退、正文/代码双字号实时联动、全量 GFM 排版、代码与终端 4 套配色、`Motion`、精选 `base-nova` 原语与复合组件，以及 `Composer` 与流式/静态双模式 `Markdown`（含吐字动效/光标、半截未闭合语法、受控 `file://` 徽章与静态本地图片）多端形态动态验证沙箱。
