# FEAT-09: Markdown 流式动效/受控 `file://` 文件徽章与 `apps/design-system` 轻量化解耦

- Status: Spec Ready
- Tier: T3
- Packages: `@maltor/ui`, `@maltor/design-system`, `scripts/`, `docs/`, `specs/`
- Out of Scope: `apps/web` Settings 页面持久化接线（后续 Web Slice 1）、工作区根路径白名单与越界权限校验（由 `apps/web` + `apps/daemon` 在消费 `onFileOpen` 时负责）、`apps/design-system` 历史展台页大规模重构或删减、上层多步 Agent 对话流组合区块（留待 `FEAT-10`）

## Acceptance Criteria

- [ ] **AC-1（`Markdown` 流式吐字动效与光标纯 Props）**：`@maltor/ui/blocks/markdown/markdown`（及 `StreamdownView`）新增纯 Props `animated?: "fade" | "blur" | "none"`（默认 `"fade"`）与 `caret?: "none" | "circle" | "block"`（默认 `"none"`），为未来 Settings 透传做好接口；在懒加载的 `streamdown-view.tsx` 内引入 `streamdown/styles.css`（确认 `sd-fadeIn` 不进入 `apps/web` / `apps/design-system` 首屏入口 CSS，且遵守 `prefers-reduced-motion`）；动效与光标仅在 `mode="streaming" && isAnimating` 时生效，`mode="static"` 或 `isAnimating=false` 时一律关闭。
- [ ] **AC-2（受控 `file://` 文件与行号链接徽章及 `onFileOpen` 回调）**：在 `packages/ui/src/blocks/markdown/` 实现 `parseControlledFileLink(href)` 与受控 `remark` + `rehype-sanitize` + React 徽章渲染链路：支持 `file:///abs/path`、`file://localhost/abs/path`、Windows 盘符 `file:///C:/path`、percent-encoding 解码以及 `#L12`、`#L12-L34`、`#L12-34`、`#L12C5`、`:12`、`:12:5` 行列号解析，严格拒绝非本地主机（如 `file://evil.example/...`）、空路径、非法 percent 编码、控制字符与空字节；未传 `onFileOpen` 时 `file://` 链接维持 `rehype-harden` 默认拦截；传入 `onFileOpen` 时保持 `rehype-harden` 对 `file:` 的封禁不变，仅将校验通过的 Markdown `file://` 链接经单一惰性 `data-file-href` 属性交给组件层二次校验并渲染为可键盘聚焦（`focus-ring`）的行内 `<button type="button">` 文件徽章（Hugeicons 文件图标 + 标签 + 行号后缀 + 完整路径 `title`），DOM 永不渲染原生 `<a href="file://...">`，点击触发 `onFileOpen({ path, line?, endLine?, column?, rawHref })`；`http(s):`/`mailto:` 仍走 Base UI `Dialog` Link Safety 确认，`javascript:`/`data:`/远程 `file://`/原始 HTML `<a href="file://...">` 与伪造非法自定义标签均不渲染为可点击文件徽章。
- [ ] **AC-3（`/blocks/markdown` 展台真实吐字与工程能力沙箱）**：升级 `apps/design-system/src/entries/blocks/markdown.tsx` 沙箱，支持接近真实 Agent 体感的可暂停/继续/重放吐字，提供 `animated`（`fade`/`blur`/`none`）与 `caret`（`none`/`circle`/`block`）临时调试切换、提供「半截未闭合语法」对比态（直观呈现 `streaming` 自动补全 + Mermaid 围栏门控 vs `static` 原样残缺），并演示受控 `file://` 文件行号徽章点击回调 toast 及 `static` 模式本地相对图片放行与外链图片拦截对照，同步所需词条。
- [ ] **AC-4（解除 `apps/design-system` 强同步门禁税与双语文档定位同步）**：重构 `scripts/ui-primitives-sync.test.ts`，改为校验 `packages/ui/src/components/ui/*.tsx` 零 `@radix-ui/*` / `lucide-react` / `@ai-sdk/*` 导入、`// @maltor-extension <id>: <why>` 注释规范与文件内去重，以及 `apps/design-system/src/catalog/registry.ts` 中登记的原语/扩展为磁盘真实存在的子集（移除 100% 强制相等校验，新增 shadcn 原语零展台维护税）；解除 `apps/design-system/src/catalog/registry.test.ts` 对原语全量固定名单和固定条目总数的硬编码依赖；1:1 同步更新 `apps/design-system/AGENTS.md`（及本地 `AGENTS.zh-CN.md`）、`packages/ui/AGENTS.md`（及本地 `AGENTS.zh-CN.md`）、`specs/UI.md`、`specs/DESIGN.md`、`docs/tech-stack/README.md` 与 `docs/zh/tech-stack/README.md`。
- [ ] **AC-5（测试与全仓门禁）**：扩展 `packages/ui/src/blocks/markdown/security.test.ts` 覆盖 `parseControlledFileLink()`、受控 `file://` 开关与攻击向量（远程 host、空字节/控制字符、原始 HTML `file://`、伪造非法 `<maltor-file-link>`、`javascript:`）以及 `animated`/`caret` 流式与静态隔离；全仓 `pnpm check`、生产构建首屏入口 JS/CSS 零泄漏检查与 `pnpm spec:check --id FEAT-09` 零错误通过。

## Verification Evidence

- **AC-1**: <!-- 待实现后填写 -->
- **AC-2**: <!-- 待实现后填写 -->
- **AC-3**: <!-- 待实现后填写 -->
- **AC-4**: <!-- 待实现后填写 -->
- **AC-5**: <!-- 待实现后填写 -->
- **TDD Receipt**: <!-- 待实现后填写 -->
- **Compromises / Uncovered**: <!-- 待实现后填写 -->
