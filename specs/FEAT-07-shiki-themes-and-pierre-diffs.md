# FEAT-07: 代码、Diff 与终端统一采用 Shiki 内置主题（移除自定义 OKLCH 代码配色）并接入 `@pierre/diffs`

- Status: Spec Ready
- Tier: T3
- Packages: `@maltor/ui`, `@maltor/web`, `@maltor/design-system`, `docs/`, `specs/`
- Out of Scope: Streamdown/Markdown 渲染组件与 Prose 精简（待组件库调研后另立项）、CodeMirror 6 编辑器高亮、`base-nova` 回切（`FEAT-06`）、`BUG-01` 各项、`apps/web` 中真实 Diff 业务页面

## Acceptance Criteria

- [ ] **AC-1（移除自定义代码配色）**：删除 `code-themes.css` 中全部手写调色板、`CODE_THEME_PRESETS` 的 35 令牌 × 亮暗数据、`globals.css` `@theme` 中的 `code-*`/`diff-*`/`terminal-*` 映射与 `--shiki-*` CSS 变量桥；全仓库不再存在这些令牌的定义或消费（`rg` 零命中，测试与文档同步删除或改写）。
- [ ] **AC-2（Shiki 主题选择与迁移）**：代码主题设置改为 Shiki 内置主题对（默认 `github-light`/`github-dark`，另保留少量可选对），亮暗随界面外观自动切换；已持久化的旧 `codeThemeId`（如 `default`）读取时迁移到合法新值而不报错；瞬态预览与持久化语义保持不变。
- [ ] **AC-3（终端取自同一主题）**：`resolveTerminalTheme` 的 ANSI 16 色、前景/背景、光标与选区取自当前 Shiki 主题 JSON 的 `terminal.*`/编辑器颜色（缺项时有确定性回退），外观或代码主题切换时实时更新；`apps/web` xterm 设置 `minimumContrastRatio: 4.5`。
- [ ] **AC-4（Diff 与代码块真实渲染）**：`@pierre/diffs` 作为依赖接入（纯展示、主题由 props 传入、无应用状态耦合），design-system「Code & Terminal」页用真实 Shiki 代码块、真实 `@pierre/diffs` Diff 与终端配色预览替换手工着色示例；Shiki 主题与语言按需懒加载，不进入首屏 chunk。
- [ ] **AC-5（文档同步）**：`docs/tech-stack/README.md` 第 3 节把 `@git-diff-view/react` 替换为 `@pierre/diffs` 并注明 Shiki 统一主题；`packages/ui/docs/theme.md` 与 `zh/theme.md` 1:1 改写代码主题章节；`specs/DESIGN.md` 第二配色通道描述同步。
- [ ] **AC-6（门禁）**：`pnpm check` 与 `pnpm spec:check --id FEAT-07` 零错误通过。

## Verification Evidence

- **AC-1**: TBD
- **AC-2**: TBD
- **AC-3**: TBD
- **AC-4**: TBD
- **AC-5**: TBD
- **AC-6**: TBD
- **TDD Receipt**: TBD
- **Compromises / Uncovered**: None
