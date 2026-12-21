# FEAT-02: Geist 风格 `apps/design-system` 重构、`@maltor/ui` 自引用原语扩展与统一 OKLCH 代码/终端主题子系统

- Status: In Progress
- Tier: T3
- Packages: `@maltor/ui`, `@maltor/design-system`, `@maltor/web`
- Out of Scope: 引入 `streamdown`/`@pierre/diffs`/`@codemirror/*` 运行时依赖、引入全局 `Search ⌘K` 或 `Show code / Copy` 示例复制块、本地字体枚举/上传或 OpenMono、统一 `--control-height-*` 表单高度与 UI Density 偏好、服务端主题市场分发

## Acceptance Criteria

- [ ] **AC-1（`@maltor/ui` monorepo 自引用配置修齐与官方 Base UI 原语补齐）**：一次性修齐 `packages/ui` 的 `shadcn` monorepo 包自引用链路（`packages/ui/package.json` `exports` 补全 `./lib/*` 与 `./hooks/*`、`packages/ui/tsconfig.json` `paths` 配置 `@maltor/ui/*`、`oxlint.config.ts` 允许 `@maltor/ui` 仅自引用 `@maltor/ui/*` 同时继续封禁所有其他工作区包），通过 `pnpm --filter @maltor/ui exec shadcn add` 补齐官方 `base-nova` 原语（`popover`、`select`、`sheet`、`switch`、`tabs`、`toggle`、`toggle-group`、`tooltip`、`scroll-area`，全包合计 18 个原语文件零手改别名）；同步彻底移除 `@maltor/ui/fonts` 中不再使用的 `OFFICIAL_FONT_PAIRS` / `OfficialFontPairId` / `setFontPair` / `activePairId` 及对应单测。
- [ ] **AC-2（方案 A 统一 OKLCH 代码/Diff/编辑器/终端主题子系统、`themeStore` 瞬态生命周期与 `apps/web` 同源接入）**：在 `@maltor/ui` 落地纯 `oklch(...)` 35 令牌（12 个 `--code-*`、6 个 `--diff-*`、17 个 `--terminal-*`）及 4 套亮/暗成对内置配色（`default`、`github`、`catppuccin`、`vitesse`，选择器满足 `html.dark[data-code-theme]` 优先级高于亮色且底板自动继承 UI `ThemePack` 表面）；提供 CSS Color 4 色域降色度与 linear-light 合成数学工具、完整对齐 Shiki v4 `createCssVariablesTheme` 的 14 项变量映射、CodeMirror 6 角色映射与 alpha 保留选区的 `resolveTerminalTheme()`；在 `themeStore` 实现 `applyTransientThemeState` / `clearTransientThemeState` / `reloadFromStorage`（瞬态预览与 iframe 同步零 `localStorage` 写入、取消/卸载零内联样式残留）；`apps/web/src/pages/diagnostics/terminal.tsx` 改用 `@maltor/ui/theme` 导出的 `resolveTerminalTheme()` 并随主题/代码配色热更新。
- [ ] **AC-3（`apps/design-system` Geist 建筑感网格壳层、全局设置、非阻塞主题定制器与全量正式目录）**：复刻 `1220px`（`max-w-305`）`1px` hairline 网格框架、`64px`（`h-16`）粘性顶栏（仅保留外观三态、字体双下拉 `Popover`、UI 主题包与代码/终端配色 `Popover`、语言切换；移除 `/themes` `/fonts` 独立页、无 `⌘K`、无 `Show code / Copy`）；提供基于 Base UI `modal={false}`（桌面非阻塞、移动模态 `Sheet`）的实时主题定制抽屉（核心 OKLCH 可视化调色 + 实时 WCAG 对比度告警 + JSON 导入导出与破坏性二次确认删除）；左栏采用正式名称且零 `L0–L5` 编号（`Foundations` 含 `Introduction` Bento 首页与 `Code & Terminal` 实时预览、`Components` 16 项全覆盖 18 个 `@maltor/ui` 原语、`Blocks`、`Layouts`，预留空时自动隐藏的 `Scenarios`）；`Foundations`/`Components` 采用多段内联画布，`Blocks`/`Layouts` 提供一等端形态真视口沙箱（`Desktop | Tablet | Mobile` 正交 `?__state` / `?__variant` / `?__break`）与独立 `/preview/*` 路由。
- [ ] **AC-4（独立 `theme.md` 文档、EN/ZH 镜像同步与全仓质量门禁）**：新增面向人类阅读、总分结构、图表为主的独立主题子系统文档 `packages/ui/docs/theme.md` 及其 1:1 中文镜像 `packages/ui/docs/zh/theme.md`，同步更新 `specs/UI.md`、`specs/DESIGN.md`、`docs/tech-stack/README.md` 与 `docs/zh/tech-stack/README.md`、`packages/ui/AGENTS.md`（及 `AGENTS.zh-CN.md`）、`apps/design-system/AGENTS.md`（及 `AGENTS.zh-CN.md`）与根 `AGENTS.md` 路由索引；`pnpm check`（含 `oxfmt`、`build`、`oxlint`、`db:check`、`css:check`、`knip`、全仓 `vitest run`）与 `pnpm spec:check --id FEAT-02 --allow-gate-edit` 零错误零警告全绿，并完成 `1280×800` / `390×844` × 浅/深 4 象限真实浏览器验收。

## Verification Evidence

- **AC-1**: TBD
- **AC-2**: TBD
- **AC-3**: TBD
- **AC-4**: TBD
- **TDD Receipt**: TBD
- **Compromises / Uncovered**: None
