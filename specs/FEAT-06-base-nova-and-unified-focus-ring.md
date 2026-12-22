# FEAT-06: 回切 `base-nova` 原语基座与无边框控件统一焦点环

- Status: Spec Ready
- Tier: T3
- Packages: `@maltor/ui`, `@maltor/design-system`, `specs/`
- Out of Scope: 代码/Diff/终端配色（`FEAT-07`）、零视觉缺陷批（`BUG-01`）、Streamdown/Markdown 渲染组件、`apps/web` 页面迁移（`FEAT-05` 预留）、给静止态原本无边框的控件新增边框、在 `contrast.ts` 中新增任何豁免白名单

## Acceptance Criteria

- [ ] **AC-1（base-nova 原语回切与扩展 1:1）**：`packages/ui/components.json` 的 `style` 为 `base-nova`；`packages/ui/src/components/ui/` 下全部原语按官方 `base-nova`（Base UI）重新落盘，现存每个 `@maltor-extension <id>` 要么在 nova 版本上等价重新应用，要么在 `apps/design-system/src/catalog/registry.ts` 中显式移除并说明理由；`scripts/ui-primitives-sync.test.ts` 与 `registry.test.ts` 全绿。
- [ ] **AC-2（Maltor 令牌不被冲掉）**：回切后 `packages/ui/src/styles/globals.css` 中 Maltor 自有令牌（语义状态 Option A 四槽位、`--sidebar`/`--muted` 阶梯、shell/motion/字体令牌、亮暗取值）与回切前提交 `785ebd5` 逐值一致，shadcn 写入的变量不产生重复声明；`contrast.ts` 的 `DEFAULT_*_TOKENS` 与 CSS 逐键一致，三个内置主题包亮暗 0 违规。
- [ ] **AC-3（唯一焦点环定义）**：`globals.css` 中只定义一个 `@utility focus-ring`，键盘聚焦外观等同有边框控件（1px 不透明 `--ring` 核心 + 3px `--ring` 50% 柔晕），并提供不被父级 `overflow-hidden` 裁切的内嵌变体；它只应用在 upstream 焦点缺少不透明核心的无边框可聚焦元素上（Toggle default 变体及其 ToggleGroup/SegmentedControl、Button `sidebar` 变体、`sidebar-rail` 导航行、ScrollArea viewport），有边框控件保留 upstream `border-ring` 焦点不改。
- [ ] **AC-4（静止态零变化）**：上述控件静止态（非聚焦）渲染的 class 与 nova upstream 一致，未新增任何静止态边框；`RENDERED_CONTRAST_PAIRS` 按 nova 实际渲染更新，焦点核心 `ring` 覆盖 `background`/`card`/`popover`/`muted`/`accent`/`sidebar` 六个真实承载面，删除零消费的 `sidebar-ring` 门禁项；不新增任何豁免白名单。
- [ ] **AC-5（设计记录与展台同步）**：`specs/UI.md` 记录「回切 base-nova」决定（理由：主流 Agent 应用的设置页/侧栏惯例；对话框与对话流去边框 + 聚焦呼吸感），并把 `base-rhea` 记为否决方案及原因；`specs/DESIGN.md` 修正焦点环描述与 `#F5F5F5`/`bg-muted` 漂移，并以「已登记偏差」小节列出接受但未达 3:1 的项（Switch 关闭态、输入框边界、SelectItem 焦点填充、选中态填充、Composer 聚焦）；`pnpm dev:design` 中全部原语以 nova 外观正确展示。
- [ ] **AC-6（门禁）**：`pnpm check` 与 `pnpm spec:check --id FEAT-06` 零错误通过。

## Verification Evidence

- **AC-1**: TBD
- **AC-2**: TBD
- **AC-3**: TBD
- **AC-4**: TBD
- **AC-5**: TBD
- **AC-6**: TBD
- **TDD Receipt**: TBD
- **Compromises / Uncovered**: None
