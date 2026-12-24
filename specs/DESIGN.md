# Maltor Design System Specification

> 本文档是 Maltor（`MaltorAI/Maltor`）的设计系统参考手册，定义 `packages/ui`（`@maltor/ui`）的分层边界、视觉令牌、主题与强调色分层、组件交互与质量门禁。
> 唯一事实来源为仓库源码（`packages/ui/src/styles/globals.css` 与 `packages/ui/src/theme/`）；产品与页面级形态决策见 [UI.md](./UI.md)。

---

## 1. 分层架构与边界

Maltor 将纯展示设计系统封装在零工作区依赖的 `@maltor/ui` 包内，由 `@maltor/web` 与独立工作台 `@maltor/design-system` 共同消费。

| 层级 | 路径 | 职责与硬约束 |
| --- | --- | --- |
| **Foundations** | `packages/ui/src/{styles,theme,fonts,motion}/` | Tailwind v4 `@theme inline`、Retina 子像素 `--hairline`、纯净 OKLCH 中性色与状态色、双通道字体与 `prose.css` 全量 GFM 排版、物理动效曲线与 `MotionProvider`、`MaltorThemePack` / `Accent` / Shiki 代码终端引擎。 |
| **Primitives** | `packages/ui/src/components/ui/` | 官方 `shadcn`（Base UI / `base-nova`，含 `message-scroller`、`message`、`bubble`、`marker`、`trace`、`attachment`、`collapsible`）原子原语；刻意扩展须附 `// @maltor-extension <id>: <why>` 注释；`oxlint` 守卫零 `@radix-ui/*` / `lucide-react` / `@ai-sdk/*` 导入。 |
| **Components** | `packages/ui/src/components/` | 领域无关复合组件（如 `SegmentedControl`、`ColorChip`），严格基于 Primitives 组合。 |
| **Blocks** | `packages/ui/src/blocks/{slice}/` | 纯 Props 产品能力块（`composer/tray-well.tsx`、懒加载 `@pierre/diffs` `code/{code-block,diff-view}.tsx`、懒加载 Streamdown 全插件 `markdown/markdown.tsx`）；零 `i18next` 或状态库耦合。 |
| **Layouts** | `packages/ui/src/layouts/` | 纯插槽空间外壳：`app-shell.tsx`、`workspace-panes.tsx`、`sidebar-rail.tsx`。 |
| **Workbench** | `apps/design-system/src/` | 零注册表自动发现工作台（`pnpm dev:design`，`127.0.0.1:14311`），开放留白 Grid 视图 + Retina 细线分隔，按需切入 Focus 隔离 `iframe` 视口（`Desktop / Tablet 768px / Mobile 390×844`），内置交互式 Token 解剖图与顶栏 Accent/明暗实时切换。 |

- **单向依赖**：`packages/ui` 内强制 `components/ui -> components -> blocks -> layouts`；`apps/web` 内强制 `features -> pages`。
- **纯展示隔离**：`packages/ui/src/` 禁止引入其他工作区包及 `i18next`、`zustand`、`@tanstack/*`、`@orpc/*`、`msw`、`electron`、`drizzle-orm`、`node:*`。

---

## 2. 核心设计原则

1. **利落明度对比与 Retina 发丝线**：采用高辨识度中性明度阶（白底 `#ffffff` / 深底 `#0a0a0a`）与物理像素级 `--hairline` 边宽，摒弃灰雾低对比与层层套框。
2. **物理感微动效与零拖影切换**：采用 `--ease-out-quint`、`--ease-drawer`、`--ease-spring` 与零回弹弹簧（`bounce: 0`）；主题切换通过 `html[data-theme-switching="true"]` 抑制 1 帧过渡；终端 PTY 日志零动画；全局尊重 `prefers-reduced-motion: reduce`。
3. **双端原生人体工学**：桌面端保持紧凑精密字阶与 `32px` 默认控件高度；触控设备在 `Button`、`SelectTrigger`、`Toggle` 上通过 `pointer-coarse:after:min-h-11` 隐形扩展 `44px` 触控热区，移动端输入框固定 `16px` 下限防 iOS Safari 自动放大。

---

## 3. 基础视觉令牌（Foundations）

### 3.1 中性表面与语义色

所有颜色令牌以纯 `oklch(...)` 声明于 `packages/ui/src/styles/globals.css`，业务代码严禁原始调色板类名或 `dark:*` 覆写。

| 语义角色 | 令牌 | Light | Dark | 用途说明 |
| --- | --- | --- | --- | --- |
| **Canvas** | `--background` / `--foreground` | `oklch(1 0 0)` / `0.145` | `oklch(0.145 0 0)` / `0.985` | 主画布与主文字（暗色对齐 Electron `#0a0a0a`） |
| **Card & Popover** | `--card`、`--popover` | `oklch(1 0 0)` | `oklch(0.205 0 0)` | 卡片、Composer 输入槽、浮动菜单与弹窗 |
| **Primary** | `--primary` / `--primary-foreground` | `0.205` / `0.985` | `0.922` / `0.205` | **主操作色**（发送、确认、开关激活），可被 Accent 层覆写 |
| **Secondary & Muted** | `--secondary`、`--muted` / `--muted-foreground` | `0.97` / `0.535` | `0.269` / `0.708` | 次级按钮、Composer 外托盘、次要元数据文本 |
| **Accent** | `--accent` / `--accent-foreground` | `0.97` / `0.205` | `0.269` / `0.985` | **悬停与选中柔和底色**（非品牌强调色） |
| **Sidebar** | `--sidebar` / `--sidebar-accent` | `0.985` / `0.97` | `0.175` / `0.269` | 侧栏底板与激活行；`--sidebar-{primary,primary-foreground,border,ring}` 默认 `var(...)` 别名继承，高对比侧栏主题可按需覆盖 |
| **Borders & Focus** | `--border`、`--input`、`--ring`、`--color-focus-ring` | `0.922` / `0.922` / `0.708` | `10%` / `15%` / `0.556` | 结构边线、输入框边框与 `color-mix(in oklab, var(--foreground) 40%, transparent)` 柔和焦点环 |

- **Retina 子像素发丝线**：`--hairline` 为**宽度令牌**（`1px` → `1.5x: calc(1px/1.5)` → `2x: 0.5px` → `3x: calc(1px/3)`），绑定 `--default-border-width: var(--hairline)` 与 `@utility border-hairline`；常规边框色用 `border-border`，强调描边用 `border-foreground/20`。
- **8 个生态标准状态令牌**：`--info` / `--info-foreground`、`--success` / `--success-foreground`、`--warning` / `--warning-foreground`、`--destructive` / `--destructive-foreground`。实底/图标用基础色，柔底与柔边用 `/10`、`/25` 透明度修饰符，文字使用 `*-foreground` 保证可读性；禁止仅靠颜色传达状态，须配图标与文案。
- **图表色阶**：`--chart-1` 至 `--chart-5` 分别对应蓝、翠绿、琥珀、紫罗兰、玫瑰红五档高辨识度色值。

### 3.2 字体通道与精密字阶

- **精密字阶（`@theme inline`）**：`text-xs` `11px`（`0.6875rem`）、`text-sm` `13px`（`0.8125rem`）、`text-base` `15px`（`0.9375rem`）、`text-lg` `17px`（`1.0625rem`）、`--font-weight-book: 520`；可编辑输入框采用 `text-[1rem] md:text-sm` 保障移动端 `16px`。仅用 `400 / 500 / 520 / 600` 字重，根元素统一 `antialiased`。
- **双通道与 Latin 首屏裁剪**：UI & 正文（Sans：`inter` 默认 / `geist` / `ibm-plex-sans` / `system`）与代码 & 终端（Mono：`jetbrains-mono` 默认 / `geist-mono` / `ibm-plex-mono` / `system`）完全独立，不设组合预设。首屏静态仅加载 `Inter Variable` 与 `JetBrains Mono Variable` 的 `latin` 子集 woff2，其余按需懒加载、零 CDN；CJK 与系统等宽回退写死在基础栈中。
- **内容字号与排版**：独立控制 `--app-prose-size`（`13–16px`，默认 `14px`）与 `--app-code-size`（`12–16px`，默认 `13px`）；代码连字可开关，终端表面 `[data-terminal-surface="true"]` 永远关闭连字。`.maltor-prose` 覆盖全量 GFM、长 URL `overflow-wrap: anywhere` 与 `border-collapse: separate` 圆角宽表；动态数字强制 `tabular-nums`。

### 3.3 圆角、层级、图标与动效

- **同心圆角**：`outerRadius = innerRadius + padding`。`Card` 基于 `--card-radius`（默认 `var(--radius-xl)`）自动推导顶/底栏、图片与嵌套 `Card`（`var(--radius-lg)`）圆角。
- **层级**：`z-0` 主画布、`z-10` 粘性页头、`z-30` 悬停浮条、`z-40` 抽屉/菜单（`overscroll-behavior: contain`）、`z-50` 顶层 Dialog / Toast（Base UI 统一托管）。
- **图标**：通用 UI 使用 `@hugeicons/react`（默认 `16px`，`strokeWidth={1.75}`，`currentColor`，装饰图标带 `aria-hidden="true"`）；供应商/模型使用 `@lobehub/icons`。
- **动效**：CSS 曲线 `--ease-out-quint`、`--ease-drawer`、`--ease-spring` 与微动效 `@utility text-shimmer`、`animate-message-in`、`animate-menu-blink`；React 动效统一经 `<MotionProvider>`（`LazyMotion features={domMax} strict` + `MotionConfig reducedMotion="user"`）驱动。

---

## 4. 主题包、强调色层与代码终端配色

appearance 与配色拆分为三条正交通道，全部在 `main.tsx` 首屏绘制前无内联脚本同步生效：

1. **UI `MaltorThemePack`**：声明式纯 `oklch(...)` JSON，白名单收敛为 **33 项**（29 核心语义色 + 4 项可选侧栏覆盖），严格校验 `id`、`colorScheme`、`radius` 与单行 `oklch(...)`；内置 `default`（Pure Neutral）、`parchment`（Warm Parchment）、`pine-mist`（Pine & Mist）。支持 `applyTransientThemeState` 无污染草稿预览与切回清理零残留。
2. **Accent 强调色层**：独立持久化于 `maltor.web.theme.accent` 并映射 `html[data-accent]`。默认 `theme`（跟随当前 ThemePack），另提供 `neutral`、`blue`、`violet`、`emerald`、`amber` 五套亮/暗 `--primary` + `--primary-foreground` 预设，在 ThemePack 之后叠加应用，切换主题包时保持用户所选强调色。
3. **Code / Diff / Terminal（Shiki 内置对）**：独立存储于 `maltor.web.theme.code`（`html[data-code-theme]`），内置 `github`（默认）、`vitesse`、`catppuccin`、`rose-pine` 四套亮/暗对；`@pierre/diffs` 代码/Diff 与 Streamdown 源码扫描均置于懒加载边界内，不进入首屏入口；终端经 `resolveTerminalTheme()` 提取 ANSI 16 色与保留 alpha 的选区色，在 `apps/web` 中开启 `minimumContrastRatio: 4.5`。

---

## 5. 交互状态、`TrayWellComposer` 与质量门禁

### 5.1 控件交互与焦点规范

- 所有可交互控件覆盖 `Default / Hover (@media hover:hover) / Active (Button motion-safe:not-disabled:active:scale-[0.97]) / Focus-Visible / Selected / Loading / Disabled / Error (aria-invalid + aria-describedby)`。
- 有边框控件使用 `focus-visible:border-focus-ring focus-visible:ring-focus-ring/45 focus-visible:ring-2`；无边框控件（Toggle、Sidebar 项、ScrollArea viewport 等）统一使用 `@utility focus-ring`（含 `data-focus-ring="inset"` 内嵌变体）。
- 不可逆高危操作（删主机、删主题包、销毁会话/worktree）须经 `Dialog` 二次确认且使用动词 + 宾语标签。流式原始 token 禁止 `aria-live`，离散状态摘要经独立 `sr-only` `role="status"` 播报。

### 5.2 `TrayWellComposer` 基线规范

- **单一白卡法则与融合托盘**：外托盘用 `rounded-2xl bg-muted p-1 border border-transparent`，整个输入器仅可编辑输入槽（Well）使用 `bg-card` 浮卡（聚焦时仅微提 `border-foreground/20`，不叠外扩 ring）；顶部 `dockSlot` 与底部环境栏融合于 `bg-muted`，按优先级承载单一停靠态——**阻塞审批/提问 > 待发排队消息 > 单行 `m/n` 任务进度条**（空闲 `0px`），审批/提问复用唯一主编辑框并动态切换 `placeholder`，严禁框上叠框；`Streaming` 与单轮 `Error` 归属对话流。
- **安全提交与防误触工具栏**：`<textarea>` 采用 `text-[1rem] md:text-sm` 并做完整 IME 组合键防误提交（`compositionstart/end`、`isComposing`、`Process`、`keyCode 229`）；空闲 `Enter` 发送，运行态 `Enter` 入队、`Cmd/Ctrl+Enter` `steer`，`Shift+Enter` 换行。语音听写 `[🎤]` 全态常驻；右下角严格单一锁宽主按钮原地变形（空闲 `Send ↑` / 运行中空草稿 `Stop ■` / 有草稿 `Queue ↵`）；`< 640px` 自动把中性权限策略收拢至 `[+]` 菜单，仅 `warning`/`destructive` 高危策略外露警示。
- **底栏与扩展插槽**：左侧排布主机、目录与 `--add-dir` 作用域、Git 分支/Worktree 隔离，右侧对齐 `Context Meter`；开放 `dockSlot`、`wellHeaderSlot`、`editorSlot` 三个插槽。

### 5.3 对比度护栏与 CI 门禁

- **文本对比度护栏**：`packages/ui/src/theme/contrast.ts` 仅校验**正文、次要文本、主按钮文字与状态文本 `>= 4.5:1`**（`SC 1.4.3`），不对轻量边框、焦点环或柔和表面填充制造误报；`scripts/pre-paint-sync.test.ts` 保障基线令牌与 `globals.css` 1:1 同步，所有内置主题包与 Accent 预设均为 0 违规，自定义包对比度不足时仅出非阻塞警告。
- **合并门禁**：`pnpm check`（`oxfmt --check` + `build` + `oxlint --type-aware --type-check` + `db:check` + `knip` + `vitest run`）、`pnpm build:design` 与 `pnpm spec:check`。
