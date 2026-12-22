# BUG-01: 零视觉缺陷修复批（color-scheme、斜体字面、ColorChip 焦点缝、destructive 解耦）

- Status: Spec Ready
- Tier: T2
- Packages: `@maltor/ui`, `@maltor/web`, `@maltor/design-system`, `specs/`
- Out of Scope: `base-nova` 回切与焦点环（`FEAT-06`）、代码/Diff/终端配色（`FEAT-07`）、令牌排序与冗余清理、Prose 表格/长内容（随 Markdown 组件处理）、中文 `<em>` 强调样式、ColorChip 尺寸调整

## Acceptance Criteria

- [ ] **AC-1（原生控件配色方案）**：`:root` 声明 `color-scheme: light`、`.dark` 声明 `color-scheme: dark`，单配色主题包（`colorScheme: "light"|"dark"`）激活时根元素的 `color-scheme` 与之同步；亮色下渲染结果不变，暗色下原生滚动条、复选框、`<input type="color">` 使用暗色外观。
- [ ] **AC-2（首帧无闪烁）**：`apps/web/index.html` 与 `apps/design-system/index.html` 在首个样式表应用前，用与 `themeStore`/`fontStore` 相同的存储键同步设置 `dark` 类与 `data-font-*` 属性；存储缺失、损坏或不可访问时静默回退到默认值且不抛错；该逻辑与 store 的解析规则有共享或对拍测试，不出现两套漂移的解析。
- [ ] **AC-3（拉丁斜体字面）**：选择 `geist` 或 `ibm-plex-sans` 预设时，懒加载同时加载对应 italic 字面（IBM Plex Sans 仍只加载 latin/latin-ext 子集），`.maltor-prose em` 在这两种字体下渲染为真斜体；默认 Inter 与等宽预设行为不变；有测试断言每个 sans 预设都提供 italic。
- [ ] **AC-4（ColorChip 暗色焦点缝）**：`packages/ui/src/components/color-chip.tsx` 的焦点环 offset 使用主题背景色而非 Tailwind 默认 `#fff`；色块尺寸与亮色外观不变。
- [ ] **AC-5（destructive 与 status-danger 解耦）**：`--destructive` 不再引用 `--status-danger-foreground`，取独立字面值（亮 `oklch(0.55 0.22 27)`，暗 `oklch(0.704 0.191 22.216)`）；主题包只覆盖 `status-danger-foreground` 时 `destructive` 不随之变化（`evaluateThemePackContrast` 与 store 均无继承逻辑）；`DEFAULT_*_TOKENS` 镜像、`specs/UI.md` Option A 说明同步更新；三个内置主题包亮暗 0 违规。
- [ ] **AC-6（门禁）**：`pnpm check` 与 `pnpm spec:check --id BUG-01` 零错误通过。

## Verification Evidence

- **AC-1**: TBD
- **AC-2**: TBD
- **AC-3**: TBD
- **AC-4**: TBD
- **AC-5**: TBD
- **AC-6**: TBD
- **TDD Receipt**: TBD
- **Compromises / Uncovered**: None
