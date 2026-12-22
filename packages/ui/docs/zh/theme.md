# `@maltor/ui` 主题架构

Maltor 将视觉外观拆分为三条彼此独立的通道：**界面主题包（UI ThemePack）**、**代码与终端配色（Code & Terminal Palette）**与**字体通道（Font Channels）**。全部色值在 `@maltor/ui` 内使用纯 `oklch(...)` 定义，`apps/web` 与 `apps/design-system` 直接共享同一套表面、语法高亮、Diff 与终端外观。

---

## 1. 总体架构

```mermaid
flowchart LR
  subgraph State["浏览器偏好（localStorage + themeStore / fontStore）"]
    A["外观模式 + 界面主题包<br/>（system | light | dark + 44 令牌）"]
    B["代码与终端配色<br/>（default | github | catppuccin | vitesse）"]
    C["字体通道与内容字号<br/>（Sans + Mono + 正文/代码 px）"]
  end

  subgraph Root["document.documentElement"]
    R1["class='dark' + data-theme-switching<br/>内联 --background / --card / ..."]
    R2["data-code-theme='...'<br/>35 个纯 OKLCH CSS 令牌"]
    R3["data-font-sans / data-font-mono<br/>data-prose-size / data-code-size / data-code-ligatures"]
  end

  subgraph Targets["渲染引擎"]
    T1["Tailwind CSS v4 界面与长文"]
    T2["@xterm/xterm<br/>经 resolveTerminalTheme()"]
    T3["Shiki v4<br/>（streamdown / @pierre/diffs）"]
    T4["CodeMirror 6<br/>（HighlightStyle）"]
  end

  A --> R1
  B --> R2
  C --> R3

  R1 --> T1
  R1 -->|"底板（--card、--primary）"| T2
  R1 -->|"底板（--card、--hairline）"| T3
  R1 -->|"底板（--card、--muted）"| T4

  R2 --> T1
  R2 -->|"17 个 ANSI 与选区令牌"| T2
  R2 -->|"14 个 --shiki-* 别名"| T3
  R2 -->|"12 个 --code-* 令牌"| T4

  R3 --> T1
  R3 -->|"等宽字体栈（强制禁连字）"| T2
  R3 --> T3
  R3 --> T4
```

| 层级 | 控制范围 | 唯一事实源 | 持久化键 |
| --- | --- | --- | --- |
| **界面主题包（UI ThemePack）** | 表面海拔（`S0–S2`）、正文、微描边、按钮、聚焦环、状态色（44 令牌）+ `--radius` | `styles/globals.css` + `theme/catalog.ts` | `maltor.theme.v1`、`maltor.themePack.v1`、`maltor.customThemePacks.v1` |
| **代码与终端配色（Code & Terminal Palette）** | 语法高亮（12）、Diff 差异（6）、终端 ANSI 16 色与选区（17）——共 **35 令牌** | `theme/code-themes.ts` + `styles/code-themes.css` | `maltor.codeTheme.v1` |
| **字体通道（Font Channels）** | 界面与正文（`Sans`）、代码与终端（`Mono`）、正文字号（`13–16px`）、代码/终端字号（`12–16px`）、代码连字开关（无默认组合概念） | `fonts/presets.ts` + `styles/globals.css` | `maltor.fontPreferences.v1` |

---

## 2. 表面继承规则

代码块、Diff、轻量编辑器与终端**绝不自带独立背景色**。它们的底板直接继承当前激活的界面主题包，仅前景语法、差异色与 ANSI 16 色来自代码与终端配色。

| 职责 | 归属层 | 使用令牌 |
| --- | --- | --- |
| 面板背景、默认前景、页头浅底、分隔线、光标 | **界面主题包** | `--card`、`--card-foreground`、`--muted`、`--hairline`、`--primary` |
| 语法着色、Diff 行/词高亮、ANSI 16 色、终端选区 | **代码与终端配色** | `--code-*`、`--diff-*`、`--terminal-*` |

这样无论用户切到「案头暖纸（Warm Parchment）」「松烟墨（Pine & Mist）」还是自定义主题包，代码与终端区域始终贴合整体纸感与暗色海拔，不会出现生硬的孤立色块。

### CSS 优先级规则

`[data-code-theme="..."]` 与 `.dark` 权重相同，因此 `styles/code-themes.css` 严格按下列选择器层级声明，防止亮色属性选择器覆盖暗色分支：

| 模式         | 选择器写法                            | 权重        |
| ------------ | ------------------------------------- | ----------- |
| 默认亮 / 暗  | `:root` / `.dark`                     | `(0, 1, 0)` |
| 命名配色亮色 | `html[data-code-theme="github"]`      | `(0, 1, 1)` |
| 命名配色暗色 | `html.dark[data-code-theme="github"]` | `(0, 2, 1)` |

`html.dark[data-code-theme="..."]` 的权重恒高于亮色规则，避免暗色模式下的令牌串色。

---

## 3. 代码与终端令牌清单（35 个 OKLCH 令牌）

### 内置配色

四套内置配色均同时提供亮/暗两套纯 `oklch(...)` 定义，并在 CI 中针对 3 套内置界面主题包 × 4 套代码配色 × 亮/暗（共 24 种组合）完成 WCAG AA（`>= 4.5:1`）自动化对比度测试。

| ID           | 展示名         | 风格特点                                    |
| ------------ | -------------- | ------------------------------------------- |
| `default`    | Maltor Neutral | 兼顾纯净灰与暖/冷纸感表面的均衡墨色系       |
| `github`     | GitHub         | 清晰高辨识度的蓝/绯红/紫/绿经典代码语义     |
| `catppuccin` | Catppuccin     | 柔和平衡的 Latte（亮）/ Mocha（暗）色相体系 |
| `vitesse`    | Vitesse        | 低疲劳青绿、橄榄与赭石色调                  |

### 语法令牌（`12 个 --code-*`）

| CSS 变量             | Tailwind 工具类         | 语义角色                  |
| -------------------- | ----------------------- | ------------------------- |
| `--code-comment`     | `text-code-comment`     | 注释、文档字符串          |
| `--code-keyword`     | `text-code-keyword`     | 关键字、控制流、修饰符    |
| `--code-string`      | `text-code-string`      | 字符串字面量、模板文本    |
| `--code-number`      | `text-code-number`      | 数字字面量、单位          |
| `--code-function`    | `text-code-function`    | 函数与方法标识符          |
| `--code-type`        | `text-code-type`        | 类型、类、接口            |
| `--code-variable`    | `text-code-variable`    | 变量与参数                |
| `--code-constant`    | `text-code-constant`    | 常量、布尔值、枚举        |
| `--code-operator`    | `text-code-operator`    | 运算符（`=>`、`&&`、`?`） |
| `--code-punctuation` | `text-code-punctuation` | 括号、花括号、逗号、分号  |
| `--code-tag`         | `text-code-tag`         | HTML / JSX / XML 标签名   |
| `--code-property`    | `text-code-property`    | 对象键、属性名、CSS 属性  |

### Diff 令牌（`6 个 --diff-*`）

| CSS 变量             | Tailwind 工具类       | 语义角色              |
| -------------------- | --------------------- | --------------------- |
| `--diff-add-bg`      | `bg-diff-add-bg`      | 新增行半透明底色      |
| `--diff-add-word-bg` | `bg-diff-add-word-bg` | 行内新增词级高亮底色  |
| `--diff-add-fg`      | `text-diff-add-fg`    | 新增行文本 / `+` 标记 |
| `--diff-del-bg`      | `bg-diff-del-bg`      | 删除行半透明底色      |
| `--diff-del-word-bg` | `bg-diff-del-word-bg` | 行内删除词级高亮底色  |
| `--diff-del-fg`      | `text-diff-del-fg`    | 删除行文本 / `-` 标记 |

### 终端令牌（`17 个 --terminal-*`）

| CSS 变量组 | 数量 | 用途 / `ITheme` 映射 |
| --- | --- | --- |
| `--terminal-ansi-{black,red,green,yellow,blue,magenta,cyan,white}` | 8 | 标准 ANSI 0–7 色 |
| `--terminal-ansi-bright-{black,red,green,yellow,blue,magenta,cyan,white}` | 8 | 高亮 ANSI 8–15 色 |
| `--terminal-selection-bg` | 1 | 聚焦选区底色（`selectionBackground`，半透明 OKLCH）；失焦选区将其透明度乘以 `0.6` |

---

## 4. 多引擎桥接

```mermaid
flowchart TD
  CSS["35 个纯 OKLCH CSS 令牌<br/>（--code-*、--diff-*、--terminal-*）"]
  CSS --> TW["Tailwind v4 @theme inline<br/>text-code-*、bg-diff-*、bg-terminal-ansi-*"]
  CSS --> XTERM["resolveTerminalTheme()<br/>CSS Color 4 色域裁切 -> #rrggbb / #rrggbbaa"]
  CSS --> SHIKI["14 个 --shiki-* CSS 别名<br/>MALTOR_SHIKI_CSS_VARS"]
  CSS --> CM["12 项 Lezer 标签映射<br/>MALTOR_CODEMIRROR_SYNTAX_VARS"]

  XTERM --> XApp["@xterm/xterm（apps/web）"]
  SHIKI --> SApp["Shiki v4 createCssVariablesTheme<br/>（streamdown、@pierre/diffs）"]
  CM --> CApp["CodeMirror 6 HighlightStyle"]
```

### 终端（`@xterm/xterm`）

`@maltor/ui/theme` 导出的 `resolveTerminalTheme()` 将当前生效的 CSS 令牌直接转为完整的 22 键 xterm `ITheme` 对象（`background`、`foreground`、`cursor`、`cursorAccent`、`selectionBackground`、`selectionInactiveBackground` 及 16 个 ANSI 色）：

- **告别 `<canvas>` 采样**：纯 TypeScript OKLCH → sRGB 换算，浏览器与 Node 单测行为一致。
- **保留 Alpha 的选区色（`#rrggbbaa`）**：xterm.js 遇到不透明 `#rrggbb` 选区会自动再乘以 `0.3` 透明度，但遇到 `#rrggbbaa` 则原样渲染。`resolveTerminalTheme()` 对 `selectionBackground` 输出 8 位含透明度十六进制色，并将 `selectionInactiveBackground` 的透明度按 `0.6` 衰减，避免双重透明发灰。
- **连字硬隔离**：终端根容器标记 `data-terminal-surface="true"`，无论全局 `codeLigatures` 是否开启，终端内均强制禁用连字。

### Shiki v4（`streamdown` / `@pierre/diffs`）

`styles/code-themes.css` 已完整声明 14 个 Shiki v4 `createCssVariablesTheme` 官方变量（并与 `MALTOR_SHIKI_CSS_VARS` 1:1 对齐），切换配色时无需重新分词渲染：

| Shiki CSS 变量 | Maltor 目标令牌 |
| --- | --- |
| `--shiki-foreground` | `var(--card-foreground)` |
| `--shiki-background` | `var(--card)` |
| `--shiki-token-constant` | `var(--code-constant)` |
| `--shiki-token-string` | `var(--code-string)` |
| `--shiki-token-comment` | `var(--code-comment)` |
| `--shiki-token-keyword` | `var(--code-keyword)` |
| `--shiki-token-parameter` | `var(--code-variable)` |
| `--shiki-token-function` | `var(--code-function)` |
| `--shiki-token-string-expression` | `var(--code-string)` |
| `--shiki-token-punctuation` | `var(--code-punctuation)` |
| `--shiki-token-link` | `var(--code-tag)` |
| `--shiki-ansi-black` / `--shiki-ansi-red` / `--shiki-ansi-green` | 对应 `var(--terminal-ansi-*)` 令牌 |

### CodeMirror 6（`@lezer/highlight`）

`MALTOR_CODEMIRROR_SYNTAX_VARS` 将全部 12 项语法角色（`comment`、`keyword`、`string`、`number`、`function`、`type`、`variable`、`constant`、`operator`、`punctuation`、`tag`、`property`）映射至 `var(--code-*)`，供 `HighlightStyle.define(...)` 直接消费。

---

## 5. 界面主题包与瞬态实时预览生命周期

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

切换浅/深外观、界面主题包或代码配色瞬间，`themeStore` 会在根元素挂载 `html[data-theme-switching="true"]`，触发强制样式回流后经双帧 `requestAnimationFrame` 自动卸载。`globals.css` 在该属性存在期间将全站 CSS `transition` 与 `animation` 设为 `none`，确保所有表面在同一帧内利落齐刷切换，避免不同元素过渡速率不一导致的画面发糊。

---

## 6. 色彩数学与对比度护栏

| 护栏 | 实现方式 | 门禁 |
| --- | --- | --- |
| **纯 OKLCH CSS** | 扫描 `packages/ui/src`、`apps/web/src`、`apps/design-system/src`，禁止 `#hex`、`rgb()`、`hsl()`、`hwb()`、`lab()`、`lch()` | `pnpm css:check` |
| **感知色域裁切** | 通过二分搜索压低 OKLCH 彩度（`oklchToHex`）直至线性 sRGB 落入 `[0, 1]`，再做 gamma 编码，避免色相偏移 | `theme/color-math.ts` + 单元测试 |
| **WCAG 对比度守卫** | 仅测量真实渲染的配对，按内容类别套用阈值（1.4.3 正文 `>= 4.5:1`、1.4.3 大文本 `>= 3:1`、1.4.11 非文本图形/边界/聚焦环 `>= 3:1`）；在编码 sRGB 中合成暗色 `bg-input/30` / `bg-input/50` 等半透明叠层后再计算相对亮度；焦点核心 `ring` 覆盖 6 个真实承载面（`background`、`card`、`popover`、`muted`、`accent`、`sidebar`）；`DEFAULT_*` 令牌镜像与 `globals.css` 全部白名单令牌 1:1 断言 | `theme/contrast.ts`、`theme/contrast.test.ts`、`test/conformance/check-css.test.ts`（内置包 CI 阻断；自定义包非阻断提醒） |

全部内置主题包在亮色与暗色下均产生零条对比度违规。状态 solid 图标覆盖 `subtle`、`background`、`card`、`popover`、`muted` 与 `sidebar` 表面。`--destructive` 与 `--status-danger-foreground` 解耦，使用 shadcn 上游字面值（亮色 `oklch(0.577 0.245 27.325)` / 暗色 `oklch(0.704 0.191 22.216)`）；`evaluateThemePackContrast` 不再做继承解析，仅对 `--destructive` 执行 `background`/`card` 文本与亮色实边框门禁（半透明 `/10`/`/20`/`/30` 柔底、暗色 `/50` 无效边框及 `--destructive` 的 sRGB 色域均为已接受的上游偏差）。WCAG 对比度使用编码 sRGB 合成，线性光转换仅用于色域转换辅助函数。

---

## 7. 持久化与 DOM 属性速查

| 键 / 属性 | 作用域 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `maltor.theme.v1` | `localStorage` | `"system"` | `"system" \| "light" \| "dark"` |
| `maltor.themePack.v1` | `localStorage` | `"default"` | 当前界面 `MaltorThemePack.id` |
| `maltor.customThemePacks.v1` | `localStorage` | `[]` | 已校验的自定义/社区主题包数组 |
| `maltor.codeTheme.v1` | `localStorage` | `"default"` | `"default" \| "github" \| "catppuccin" \| "vitesse"` |
| `maltor.fontPreferences.v1` | `localStorage` | `inter` + `jetbrains-mono` + `14`/`13` | `{ sansPresetId, monoPresetId, codeLigatures, proseFontSize, codeFontSize }` |
| `html.dark` | DOM 类名 | 跟随系统媒体查询 | 驱动 Tailwind `@custom-variant dark` 与 `.dark` 令牌块 |
| `html[data-theme-switching]` | DOM 属性 | 未设置 | 主题切换期间短暂置为 `"true"` 持续 1 帧，消除颜色过渡拖影 |
| `html[data-code-theme]` | DOM 属性 | `"default"` | 激活对应的 35 令牌代码/Diff/终端配色 |
| `html[data-font-sans]` | DOM 属性 | `"inter"` | 设置 `--app-font-sans`（界面与长文） |
| `html[data-font-mono]` | DOM 属性 | `"jetbrains-mono"` | 设置 `--app-font-mono`（代码与终端） |
| `html[data-prose-size]` | DOM 属性 | `"14"` | 设置 `--app-prose-size`（`13`–`16px`），控制 `.maltor-prose` 长文与标题比例缩放 |
| `html[data-code-size]` | DOM 属性 | `"13"` | 设置 `--app-code-size`（`12`–`16px`），同步代码块与 `@xterm/xterm` 终端字号 |
| `html[data-code-ligatures]` | DOM 属性 | `"off"` | `"on" \| "off"`；终端内恒被 `[data-terminal-surface="true"]` 覆盖关闭 |

## 相关文档

- [包级约束规则](../../AGENTS.zh-CN.md)
- [设计系统规范](../../../../specs/DESIGN.md)
- [技术栈基线](../../../../docs/zh/tech-stack/README.md)
