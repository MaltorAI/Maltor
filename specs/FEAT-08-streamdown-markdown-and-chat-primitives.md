# FEAT-08: Streamdown 全插件 Markdown 区块与 shadcn `base-nova` 聊天底层原语

- Status: Spec Ready
- Tier: T3
- Packages: `@maltor/ui`, `@maltor/design-system`, `docs/`, `specs/`
- Out of Scope: 上层完整 Agent 对话流组合区块（多步工具聚合/思维链/子代理/报错编排，留待 `FEAT-09`）、`apps/web` 页面与业务状态机接线（`FEAT-05` 之后）、shadcn `code-block`（继续沿用 `FEAT-07` 与 `@streamdown/code` 单一 Shiki 4 链路）、`CodeMirror 6` 编辑器集成

## Acceptance Criteria

- [ ] **AC-1（依赖锁定与 Tailwind v4 扫描）**：`pnpm-workspace.yaml` `catalog:` 与 `packages/ui/package.json` 锁定接入 `streamdown`、`@streamdown/code`、`@streamdown/mermaid`、`@streamdown/math`、`@streamdown/cjk`（及必要的 `katex` 样式依赖）与精确版本 `@shadcn/react: "0.3.1"`；`packages/ui/src/styles/globals.css` 配置对应的 Tailwind v4 `@source` 扫描规则，生产构建 CSS 包含 Streamdown 所需工具类，且 `mermaid`、`katex` 与 Shiki 语法/主题按需懒加载、不进入首屏入口 chunk。
- [ ] **AC-2（纯展示 `Markdown` 区块与安全/一致性契约）**：在 `packages/ui/src/blocks/markdown/` 实现零 store、零 i18n 耦合的纯 Props `Markdown` 区块，同时支持流式（`mode="streaming"`）与文件系统静态预览（`mode="static"`）；代码高亮复用 `FEAT-07` 的 Shiki 4 主题对并随亮/暗外观与 `codeThemeId` 实时切换；集成 Mermaid（围栏闭合后懒加载渲染）、CJK 与 KaTeX 数学公式；图标映射至 Hugeicons，保留代码复制按钮并关闭非 Base UI 的表格下载/全屏等杂项控件，`linkSafety.renderModal` 接入 Base UI `Dialog`；严格默认安全策略（默认禁止自动加载外链与 `data:` 图片、拦截 `javascript:` 等危险协议、显式提供 `defaultOrigin` 防止 `rehype-harden` 抛错，静态模式按 props 放开本地相对图片）；流式节点不附带 `aria-live`。
- [ ] **AC-3（Prose 长内容与表格溢出修复）**：精简并协调 `packages/ui/src/styles/prose.css` 与 Streamdown 渲染结构，修复长 URL/长词横向溢出（`overflow-wrap`）与窄屏宽表格横向滚动及圆角渲染（解决 `border-collapse: collapse` 导致 `border-radius` 失效问题），且不引入任何非 OKLCH 字面色（通过 `pnpm css:check`）。
- [ ] **AC-4（7 个 shadcn `base-nova` 聊天底层原语与 1:1 目录覆盖）**：通过官方 `shadcn add` 在 `packages/ui/src/components/ui/` 落盘 `message-scroller`、`message`、`bubble`、`marker`、`trace`、`attachment`、`collapsible`（纯 Base UI + Hugeicons，零 Radix、零 Lucide、零 `@ai-sdk/*`，任何项目改动均标 `// @maltor-extension <id>:`）；100% 登记至 `apps/design-system/src/catalog/registry.ts`，通过 `scripts/ui-primitives-sync.test.ts` 与 `registry.test.ts`。
- [ ] **AC-5（Design System 展台与双语文档同步）**：`apps/design-system` 新增 7 个原语展台页与真实 `Markdown` 区块展台（演示流式/静态双模式、Shiki 实时换肤、Mermaid、KaTeX 公式、CJK、长 URL 与宽表格、被拦截外链图片安全演示），同步 EN/`zh-CN` 词条；1:1 更新 `docs/tech-stack/README.md` 与 `docs/zh/tech-stack/README.md` 第 3 节（`use-stick-to-bottom` → `message-scroller` / `@shadcn/react`，补齐 `@streamdown/{code,mermaid,math,cjk}`）及 `specs/UI.md`、`specs/DESIGN.md`、`packages/ui/AGENTS*.md`、`apps/design-system/AGENTS*.md`。
- [ ] **AC-6（门禁与测试）**：补齐 `Markdown` 安全策略（默认禁外链/`data:` 图片与 `javascript:` 链接、静态模式放开策略、`rehype-harden` 零抛错）、主题映射与懒加载边界测试；全仓 `pnpm check` 与 `pnpm spec:check --id FEAT-08` 零错误通过。

## Verification Evidence

- **AC-1**: TBD
- **AC-2**: TBD
- **AC-3**: TBD
- **AC-4**: TBD
- **AC-5**: TBD
- **AC-6**: TBD
- **TDD Receipt**: TBD
- **Compromises / Uncovered**: None
