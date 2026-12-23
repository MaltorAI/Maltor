# Maltor Feature Ledger

> Tracked in Git as Maltor's local-first daily product/engineering ledger (Chinese-friendly working document; exempt from `docs/` EN/ZH mirror rules).
>
> Flat layout: `specs/LEDGER.md` + `specs/FEAT-XX-<slug>.md` + `specs/BUG-XX-<slug>.md` (immutable paths across the entire lifecycle; never move files into subfolders).

## 1. Inbox

<!-- 随口想法 & 待确认 Bug —— 默认先进这里，不立刻开发 -->

- `IDEA-01`（2026-12-18）：侧聊支持一键总结，经人工确认后转发回主会话。

## 2. Active

<!-- 已立项真 FEAT & 确认排期修复的复杂 Bug -->

| ID | Type | Title | Status | Tier | Spec |
| --- | --- | --- | --- | --- | --- |
| `FEAT-01` | FEAT | Maltor 设计系统宪章、纯展示 `@maltor/ui` 包与独立 `@maltor/design-system` 应用 | In Audit | T3 | [FEAT-01-design-system-and-showcase.md](./FEAT-01-design-system-and-showcase.md) |
| `FEAT-02` | FEAT | Geist 风格 `apps/design-system` 重构、`@maltor/ui` 自引用原语扩展与统一 OKLCH 代码/终端主题子系统 | In Audit | T3 | [FEAT-02-geist-design-system-and-code-themes.md](./FEAT-02-geist-design-system-and-code-themes.md) |
| `FEAT-03` | FEAT | `base-rhea` 柔底体系切换、Motion 动效基础、字号偏好、GFM 排版与 Geist 规范表升级 | In Audit | T3 | [FEAT-03-rhea-motion-prose-and-spec-clarity.md](./FEAT-03-rhea-motion-prose-and-spec-clarity.md) |
| `FEAT-04` | FEAT | 零业务三端 Γ 形布局骨架、多面板零卸载舞台与 Design System 展台 | In Audit | T3 | [FEAT-04-layout-skeleton-and-multi-pane-shell.md](./FEAT-04-layout-skeleton-and-multi-pane-shell.md) |
| `FEAT-06` | FEAT | 回切 `base-nova` 原语基座与无边框控件统一焦点环 | In Audit | T3 | [FEAT-06-base-nova-and-unified-focus-ring.md](./FEAT-06-base-nova-and-unified-focus-ring.md) |
| `FEAT-07` | FEAT | 代码、Diff 与终端统一采用 Shiki 内置主题并接入 `@pierre/diffs` | In Audit | T3 | [FEAT-07-shiki-themes-and-pierre-diffs.md](./FEAT-07-shiki-themes-and-pierre-diffs.md) |
| `FEAT-08` | FEAT | Streamdown 全插件 Markdown 区块与 shadcn `base-nova` 聊天底层原语 | In Audit | T3 | [FEAT-08-streamdown-markdown-and-chat-primitives.md](./FEAT-08-streamdown-markdown-and-chat-primitives.md) |
| `FEAT-09` | FEAT | Markdown 流式动效/受控 `file://` 文件徽章与 `apps/design-system` 轻量化解耦 | Spec Ready | T3 | [FEAT-09-markdown-streaming-file-links-and-showcase-decoupling.md](./FEAT-09-markdown-streaming-file-links-and-showcase-decoupling.md) |
| `BUG-01` | BUG | 零视觉缺陷修复批（color-scheme、斜体字面、ColorChip 焦点缝、destructive 解耦） | In Audit | T2 | [BUG-01-zero-visual-defect-batch.md](./BUG-01-zero-visual-defect-batch.md) |

## 3. Verified

<!-- 已通过门禁、独立审计与人工黑盒终验，封存销账 -->
