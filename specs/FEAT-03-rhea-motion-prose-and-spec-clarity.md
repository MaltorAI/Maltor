# FEAT-03: `base-rhea` 柔底体系切换、Motion 动效基础、字号偏好、GFM 排版与 Geist 规范表升级

- Status: In Progress
- Tier: T3
- Packages: `@maltor/ui`, `@maltor/design-system`, `@maltor/web`
- Out of Scope: Web 端自建 CSS 界面缩放（浏览器自带 `Cmd +/-/0`）、Electron `webFrame.setZoomFactor()` 壳层缩放菜单（留给后续 `apps/desktop` 切片）、`--pointer` 按钮全局小手指针、本地字体枚举/上传或 OpenMono、`select.tsx` 自定义图标替换（保持 `base-rhea` 上游原版）

## Acceptance Criteria

- [ ] **AC-1（`base-rhea` 柔底体系迁移、显式 `@maltor-extension` 标记与对比度守护）**：将 `packages/ui/components.json` 从 `base-nova` 切换至 `base-rhea` 并通过 `pnpm --filter @maltor/ui exec shadcn add --overwrite` 刷新全部 18 个官方 Base UI 原语；仅保留 3 处显式带 `/** @maltor-extension <id>: ... */` 标签的项目扩展（`button.tsx` 的 `oklch-secondary-hover`、`sheet.tsx` 的 `non-modal-overlay-toggle`、`tabs.tsx` 基于 Base UI 原生 `Tabs.Indicator` 的 `sliding-tabs-indicator`），`select.tsx` 等其余 15 个原语保持上游原版；在 `packages/ui/src/theme/contrast.test.ts` 中新增 `bg-input/50` 柔底表面在 3 套内置 `ThemePack` × 亮/暗模式下的自动化 WCAG 对比度守护测试。
- [ ] **AC-2（L0 动效令牌、主题切换防拖影、`MotionProvider` 与 L2 复用复合组件）**：在 `packages/ui/src/styles/globals.css` 定义语义动效令牌（`--duration-*` / `--ease-*`）与 1 帧主题切换防拖影规则（`html[data-theme-switching="true"]`，接入 `themeStore` 并附单测）；引入 `motion` 并新增无 barrel 的 `@maltor/ui/motion/provider`（`LazyMotion features={domMax} strict` + `MotionConfig reducedMotion="user"`，接入 `apps/design-system` 与 `apps/web`）及 `@maltor/ui/motion/presets`；在 `packages/ui/src/components/` 新增纯 Props L2 复用组件 `SegmentedControl`（胶囊底轨 + `layoutId` 无回弹弹簧滑块 + 键盘方向键漫游）与 `ColorChip`（一体化柔底色值胶囊，透明原生 `<input type="color">` 直接覆于色块并带可见键盘聚焦环，移动端输入保持 `text-base md:text-xs`）。
- [ ] **AC-3（内容级正文/代码双字号偏好、全量 GFM `prose.css` 与 `apps/web` 终端热联动）**：在 `@maltor/ui/fonts` 新增向后兼容的 `proseFontSize`（`13 | 14 | 15 | 16`，默认 `14`）与 `codeFontSize`（`12 | 13 | 14 | 15 | 16`，默认 `13`），确保 `normalizeFontPreferences`、全部 setter、`applyExternalPreferences` 及 `resetFonts()` 均完整保留并同步两项字号至 `html[data-prose-size]` / `html[data-code-size]`（CSS 变量 `--app-prose-size` / `--app-code-size`）；补全 `packages/ui/src/styles/prose.css` 对完整 GFM 语法（比例标题、嵌套有序/无序列表、任务列表、引用块、删除线、分割线、多列对齐表格、代码块与链接）的支持；更新 `apps/web/src/pages/diagnostics/terminal.tsx` 实时消费 `codeFontSize` 并在变更时重排 `fitAddon.fit()`。
- [ ] **AC-4（`apps/design-system` 体验升级：Foundations 三栏规范表、Motion/GFM/Mono 清晰展示、一体化沙箱与防漂移测试）**：顶栏品牌字号提升至 `text-base`、外观三态切换改用 `SegmentedControl`、字体弹窗新增正文/代码双字号并完整贯通 `sandbox.tsx` → `sync.ts` → `frame.tsx` 预览同步、主题定制器改用 `ColorChip`；新增 `Foundations / Motion`、`Components / Segmented Control` 与 `Components / Color Chip` 页面；`Foundations` 升级为 Geist 三栏规范表（视觉实物 | Token/类名 | 白话用途），`Typography` 重写为三栏字阶表 + 全量 GFM 实时样张 + 3 块清晰拆分的 Mono 探针（等宽数字、易混字符与连字开关联动、终端 CLI 对齐）；`Components` 保持画布为主并按需配精简规格/Token 表，彻底清除通用模板废话并在 `DocPage` 页头明确标注 `shadcn base-rhea (Base UI)` 来源与 `Maltor Extensions` 明细；将 `ViewportSandbox` 合并为单一外框的一体化舞台；新增根级自动化一致性测试 `scripts/ui-primitives-sync.test.ts`，在 `pnpm check` 中强制校验 `packages/ui/src/components/ui/*.tsx` 100% 覆盖与 `@maltor-extension` ID 1:1 对齐。
- [ ] **AC-5（文档/镜像与 `AGENTS.md` 防漂移约束同步、全仓门禁与四象限浏览器验收）**：更新 `packages/ui/AGENTS.md`（及本地 `AGENTS.zh-CN.md`）、`apps/design-system/AGENTS.md`（及本地 `AGENTS.zh-CN.md`）、`packages/ui/docs/theme.md`（及 `zh/theme.md` 1:1 镜像）、`specs/DESIGN.md`、`specs/UI.md` 与 `docs/tech-stack/README.md`（及 `zh/` 镜像），固化原语与扩展同步规则；全仓 `pnpm check` 与 `pnpm spec:check --id FEAT-03` 零错误零警告全绿，并完成 `1280×800` / `390×844` × 浅/深 4 象限真实浏览器截图验收。

## Verification Evidence

- **AC-1**: TBD
- **AC-2**: TBD
- **AC-3**: TBD
- **AC-4**: TBD
- **AC-5**: TBD
- **TDD Receipt**: TBD
- **Compromises / Uncovered**: None
