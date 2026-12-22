# `@maltor/ui` 主题架构

Maltor 将视觉外观拆分为三条彼此独立的通道：**界面主题包（UI ThemePack）**、**代码、Diff 与终端主题（Shiki 内置主题对）**与**字体通道（Font Channels）**。界面令牌在 `@maltor/ui` 内保持纯 `oklch(...)` 定义，代码块、`@pierre/diffs` 差异视图与 `@xterm/xterm` 终端则共享同一套按需懒加载的 Shiki 官方内置亮/暗主题对，`apps/web` 与 `apps/design-system` 保持 1:1 一致。

---

## 1. 总体架构

```mermaid
flowchart LR
  subgraph State["浏览器偏好（localStorage + themeStore / fontStore）"]
    A["外观模式 + 界面主题包<br/>（system | light | dark + 44 个 OKLCH 令牌）"]
    B["代码与终端主题<br/>（github | vitesse | catppuccin | rose-pine）"]
    C["字体通道与内容字号<br/>（Sans + Mono + 正文/代码 px）"]
  end

  subgraph Root["document.documentElement"]
    R1["class='dark' + data-theme-switching<br/>内联 --background / --card / ..."]
    R2["data-code-theme='...'<br/>按需懒加载 Shiki 主题 JSON 对"]
    R3["data-font-sans / data-font-mono<br/>data-prose-size / data-code-size / data-code-ligatures<br/>--diffs-font-* Shadow DOM 变量"]
  end

  subgraph Targets["渲染引擎"]
    T1["Tailwind CSS v4 界面与长文"]
    T2["@xterm/xterm<br/>经 resolveTerminalTheme() + minimumContrastRatio: 4.5"]
    T3["@maltor/ui/blocks/code/*<br/>（懒加载 @pierre/diffs + Shiki）"]
  end

  A --> R1
  B --> R2
  C --> R3

  R1 --> T1
  R1 -->|"缺项回退表面令牌（--card、--primary）"| T2
  R1 -->|"生效外观（light | dark）"| T3

  R2 -->|"terminal.* / editor.* JSON 字段"| T2
  R2 -->|"显式 { light, dark } 与 themeType props"| T3

  R3 --> T1
  R3 -->|"等宽字体栈（强制禁连字）"| T2
  R3 -->|"--diffs-font-family / --diffs-font-size / --diffs-font-features"| T3
```

| 层级 | 控制范围 | 唯一事实源 | 持久化键 |
| --- | --- | --- | --- |
| **界面主题包（UI ThemePack）** | 表面海拔（`S0–S2`）、正文、微描边、按钮、聚焦环、状态色（44 个纯 OKLCH 令牌）+ `--radius` | `styles/globals.css` + `theme/catalog.ts` | `maltor.web.theme`、`maltor.web.theme.pack`、`maltor.web.theme.custom` |
| **代码、Diff 与终端主题** | 语法高亮、`@pierre/diffs` 统一/分栏差异着色以及终端表面/光标/选区/ANSI 16 色 | `theme/code-themes.ts` + `shiki/themes/*.mjs`（按需懒加载） | `maltor.web.theme.code` |
| **字体通道（Font Channels）** | 界面与正文（`Sans`）、代码与终端（`Mono`）、正文字号（`13–16px`）、代码/终端字号（`12–16px`）、代码连字开关（无默认组合概念） | `fonts/presets.ts` + `styles/globals.css` | `maltor.fontPreferences.v1` |

---

## 2. 精选 Shiki 内置主题对与旧值迁移

Maltor 不再在 CSS 中维护手写语法/差异/终端调色板。每个代码主题 ID 直接绑定一对 Shiki 官方内置亮/暗主题，并随 `themeStore` 当前生效外观（`light` | `dark`）自动切换：

| ID           | 展示名     | 浅色 Shiki 主题    | 深色 Shiki 主题    | 默认   |
| ------------ | ---------- | ------------------ | ------------------ | ------ |
| `github`     | GitHub     | `github-light`     | `github-dark`      | **是** |
| `vitesse`    | Vitesse    | `vitesse-light`    | `vitesse-dark`     | 否     |
| `catppuccin` | Catppuccin | `catppuccin-latte` | `catppuccin-mocha` | 否     |
| `rose-pine`  | Rosé Pine  | `rose-pine-dawn`   | `rose-pine`        | 否     |

### 旧持久化值迁移规则

`normalizeCodeThemeId()` 接受任意持久化或未知字符串并兜底归一回 `"github"`（`DEFAULT_CODE_THEME_ID`）。历史版本写入 `localStorage` 的 `"default"` 在读取时无痛迁移至 `"github"`，不会报错，也不会丢失其他已持久化的外观或主题包设置。

### 按需懒加载与首屏分包边界

- `packages/ui/src/theme/code-themes.ts` 中的 `loadShikiTheme(themeName)` 使用显式的逐主题动态 `import("shiki/themes/<name>.mjs")` 映射，并内置内存缓存、并发去重与 `subscribeShikiThemeCache()` 变更通知。
- `@maltor/ui/blocks/code/code-block` 与 `@maltor/ui/blocks/code/diff-view` 通过 `React.lazy(...)` + `<Suspense>` 懒加载 `@pierre/diffs/react`（`pierre-file.tsx` / `pierre-diff.tsx`）。
- 因此 `@pierre/diffs`、Shiki 主题 JSON 与语言语法均保留在独立懒加载 chunk 中，绝不进入 `apps/web` 或 `apps/design-system` 的首屏入口 chunk（`index-*.js`）。

---

## 3. 代码、Diff 与终端渲染器

```mermaid
flowchart TD
  PAIR["CodeThemeId + resolvedTheme<br/>resolveShikiThemePair() / resolveShikiThemeName()"]
  PAIR --> CODE["@maltor/ui/blocks/code/code-block<br/>懒加载 @pierre/diffs File（Shiki）"]
  PAIR --> DIFF["@maltor/ui/blocks/code/diff-view<br/>懒加载 @pierre/diffs MultiFileDiff（Shiki）"]
  PAIR --> LOADER["loadShikiTheme(themeName)<br/>懒加载 shiki/themes/*.mjs JSON"]
  LOADER --> XTERM["resolveTerminalTheme()<br/>terminal.* / editor.* + UI 回退 -> #rrggbb / #rrggbbaa"]
  XTERM --> XApp["@xterm/xterm（apps/web，minimumContrastRatio: 4.5）"]
```

### 代码块与 Diff（`@pierre/diffs` + Shiki）

`@maltor/ui/blocks/code/code-block`（`CodeBlock`）与 `@maltor/ui/blocks/code/diff-view`（`DiffView`）均为零状态库、零 i18n 耦合的纯展示 `L3` 区块：

- **显式 Shadow DOM 主题同步**：`@pierre/diffs` 默认使用 `pierre-light`/`pierre-dark` 且 `themeType: "system"`。两个区块始终通过 props 显式传入 `options.theme = { light: pair.light, dark: pair.dark }` 与 `options.themeType = appearance`（由 `buildPierreFileOptions` / `buildPierreDiffOptions` 构造），确保即使 Maltor 应用外观与操作系统深浅色不一致，代码块与 Diff 也始终实时跟随应用外观与代码主题。
- **Shadow DOM 字体与字号继承**：`packages/ui/src/styles/globals.css` 在 `:root` 绑定 `--diffs-font-family: var(--app-font-mono)`、`--diffs-header-font-family: var(--app-font-sans)`、`--diffs-font-size: var(--app-code-size)` 以及联动 `html[data-code-ligatures="on"]` 的 `--diffs-font-features`，使 `@pierre/diffs` Shadow DOM 自动遵循 Maltor 的字体、字号与连字偏好。

### 终端（`@xterm/xterm`）

`@maltor/ui/theme` 导出的 `resolveTerminalTheme()` 直接从当前激活的 Shiki 内置主题 JSON 提取完整的 22 键 `@xterm/xterm` `ITheme` 对象：

| xterm `ITheme` 字段 | Shiki JSON 读取优先级 | 确定性回退 |
| --- | --- | --- |
| `background` | `terminal.background` → `editor.background` | UI `--card` |
| `foreground` | `terminal.foreground` → `editor.foreground` | UI `--card-foreground` |
| `cursor` | `terminalCursor.foreground` → `editorCursor.foreground` | UI `--primary` |
| `cursorAccent` | `terminalCursor.background` | UI `--primary-foreground` |
| `selectionBackground` | `terminal.selectionBackground` → `editor.selectionBackground` | 匹配明暗的半透明 `#rrggbbaa` |
| `selectionInactiveBackground` | `terminal.inactiveSelectionBackground` → `editor.inactiveSelectionBackground` | 聚焦选区透明度乘以 `0.6` |
| `black` .. `brightWhite`（16 项） | `terminal.ansiBlack` .. `terminal.ansiBrightWhite` | 匹配明暗的标准 ANSI 16 色回退表 |

- **保留 Alpha 的选区色（`#rrggbbaa`）**：xterm.js 遇到不透明 `#rrggbb` 选区会自动乘以 `0.3` 透明度，但遇到 `#rrggbbaa` 则原样渲染。`resolveTerminalTheme()` 对聚焦与失焦选区始终输出 8 位 `#rrggbbaa`（当部分 Shiki 主题如 Catppuccin 提供不透明 6 位选区色时，转换为 `0.35` 透明度的 `#rrggbbaa`），避免实色遮挡或双重透明发灰。
- **`apps/web` 可读性保障**：`apps/web/src/pages/diagnostics/terminal.tsx` 在 `new Terminal(...)` 中配置 `minimumContrastRatio: 4.5`，并在外观或代码主题切换时先同步刷新，再在懒加载 `loadShikiTheme(...)` 完成后二次热更新。
- **连字硬隔离**：终端根容器标记 `data-terminal-surface="true"`，无论全局 `codeLigatures` 是否开启，终端内均强制禁用连字。

---

## 4. 界面主题包与瞬态实时预览生命周期

`MaltorThemePack` 受 44 键白名单与严格单行 `oklch(...)` 语法约束（完整 JSON Schema 与字段说明见 [DESIGN.md §4](../../../../specs/DESIGN.md#4-主题换肤与-themepack-规范theming)）。

为了支持在主题定制器中原地调节令牌而不污染 `localStorage`，且取消/关闭时彻底还原，`themeStore` 将**持久化状态**与**内存瞬态预览**严格分离：

```mermaid
stateDiagram-v2
  [*] --> Persisted: initialize()
  Persisted --> Persisted: setTheme() / setActivePack() / setCodeTheme()
  Persisted --> TransientPreview: applyTransientThemeState()
  TransientPreview --> TransientPreview: applyTransientThemeState()
  TransientPreview --> Persisted: clearTransientThemeState()（取消 / 关闭 / Esc）
  TransientPreview --> Persisted: importCustomPack() + setActivePack()（保存）
  Persisted --> Persisted: reloadFromStorage()（跨标签同步）
```

| `themeStore` 方法 | 是否写 `localStorage` | 行为说明 |
| --- | --- | --- |
| `setTheme` / `setActivePack` / `setCodeTheme` | 是 | 持久化用户偏好、清理冲突瞬态覆盖并更新 `<html>` |
| `applyTransientThemeState(override)` | **否** | 仅在内存中把 `theme`、`previewPack` 或 `codeThemeId` 应用到 `<html>`；标记 `hasTransientOverride = true` |
| `clearTransientThemeState()` | **否** | 清理草稿内联覆盖，精确恢复到持久化基线 |
| `reloadFromStorage()` | **否** | 重新读取全部持久化键并刷新 DOM（用于 `storage` 事件与 iframe 沙箱同步） |

### 主题切换 1 帧过渡抑制（防拖影）

切换浅/深外观、界面主题包或代码主题瞬间，`themeStore` 会在根元素挂载 `html[data-theme-switching="true"]`，触发强制样式回流后经双帧 `requestAnimationFrame` 自动卸载。`globals.css` 在该属性存在期间将全站 CSS `transition` 与 `animation` 设为 `none`，确保所有表面在同一帧内利落齐刷切换，避免不同元素过渡速率不一导致的画面发糊。

---

## 5. 色彩数学与对比度护栏

| 护栏 | 实现方式 | 门禁 |
| --- | --- | --- |
| **纯 OKLCH CSS** | 扫描 `packages/ui/src`、`apps/web/src`、`apps/design-system/src`，禁止 `#hex`、`rgb()`、`hsl()`、`hwb()`、`lab()`、`lch()` | `pnpm css:check` |
| **感知色域裁切** | 通过二分搜索压低 OKLCH 彩度（`oklchToHex`）直至线性 sRGB 落入 `[0, 1]`，再做 gamma 编码，避免色相偏移 | `theme/color-math.ts` + 单元测试 |
| **WCAG 对比度守卫** | 仅测量真实渲染的 UI 配对，按内容类别套用阈值（1.4.3 正文 `>= 4.5:1`、1.4.3 大文本 `>= 3:1`、1.4.11 非文本图形/边界/聚焦环 `>= 3:1`）；在编码 sRGB 中合成暗色 `bg-input/30` / `bg-input/50` 等半透明叠层后再计算相对亮度；焦点核心 `ring` 覆盖 6 个真实承载面（`background`、`card`、`popover`、`muted`、`accent`、`sidebar`）；`DEFAULT_*` 令牌镜像与 `globals.css` 全部白名单令牌 1:1 断言 | `theme/contrast.ts`、`theme/contrast.test.ts`、`test/conformance/check-css.test.ts`（内置包 CI 阻断；自定义包非阻断提醒） |

全部内置 UI 主题包在亮色与暗色下均产生零条对比度违规。状态 solid 图标覆盖 `subtle`、`background`、`card`、`popover`、`muted` 与 `sidebar` 表面。`--destructive` 与 `--status-danger-foreground` 解耦，使用 shadcn 上游字面值（亮色 `oklch(0.577 0.245 27.325)` / 暗色 `oklch(0.704 0.191 22.216)`）；`evaluateThemePackContrast` 不再做继承解析，仅对 `--destructive` 执行 `background`/`card` 文本与亮色实边框门禁（半透明 `/10`/`/20`/`/30` 柔底、暗色 `/50` 无效边框及 `--destructive` 的 sRGB 色域均为已接受的上游偏差）。WCAG 对比度使用编码 sRGB 合成，线性光转换仅用于色域转换辅助函数。

---

## 6. 持久化与 DOM 属性速查

| 键 / 属性 | 作用域 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `maltor.web.theme` | `localStorage` | `"system"` | `"system" \| "light" \| "dark"` |
| `maltor.web.theme.pack` | `localStorage` | `"default"` | 当前界面 `MaltorThemePack.id` |
| `maltor.web.theme.custom` | `localStorage` | `[]` | 已校验的自定义/社区主题包数组 |
| `maltor.web.theme.code` | `localStorage` | `"github"` | `"github" \| "vitesse" \| "catppuccin" \| "rose-pine"`（旧值 `"default"` 自动迁移至 `"github"`） |
| `maltor.fontPreferences.v1` | `localStorage` | `inter` + `jetbrains-mono` + `14`/`13` | `{ sansPresetId, monoPresetId, codeLigatures, proseFontSize, codeFontSize }` |
| `html.dark` | DOM 类名 | 跟随系统媒体查询 | 驱动 Tailwind `@custom-variant dark` 与 `.dark` 令牌块 |
| `html[data-theme-switching]` | DOM 属性 | 未设置 | 主题切换期间短暂置为 `"true"` 持续 1 帧，消除颜色过渡拖影 |
| `html[data-code-theme]` | DOM 属性 | `"github"` | 记录当前激活的精选 Shiki 主题对 ID |
| `html[data-font-sans]` | DOM 属性 | `"inter"` | 设置 `--app-font-sans`（界面与长文）与 `--diffs-header-font-family` |
| `html[data-font-mono]` | DOM 属性 | `"jetbrains-mono"` | 设置 `--app-font-mono`（代码与终端）与 `--diffs-font-family` |
| `html[data-prose-size]` | DOM 属性 | `"14"` | 设置 `--app-prose-size`（`13`–`16px`），控制 `.maltor-prose` 长文与标题比例缩放 |
| `html[data-code-size]` | DOM 属性 | `"13"` | 设置 `--app-code-size`（`12`–`16px`），同步 `@pierre/diffs`（`--diffs-font-size`）与 `@xterm/xterm` 终端字号 |
| `html[data-code-ligatures]` | DOM 属性 | `"off"` | `"on" \| "off"`；驱动 `--diffs-font-features`，终端内恒被 `[data-terminal-surface="true"]` 覆盖关闭 |

## 相关文档

- [包级约束规则](../../AGENTS.zh-CN.md)
- [设计系统规范](../../../../specs/DESIGN.md)
- [技术栈基线](../../../../docs/zh/tech-stack/README.md)
