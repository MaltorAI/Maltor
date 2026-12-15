# 架构决策记录（ADR）

记录 Maltor 结构与运行时决策的编号文档。

## 索引

- [001-monorepo-4-packages.md](./001-monorepo-4-packages.md) — 4 包 monorepo 布局、daemon 内部边界，以及构建/任务运行器策略。
- [002-desktop-and-runtime.md](./002-desktop-and-runtime.md) — Electron 45 + Node 24（`node:sqlite`）、`utilityProcess.fork()`、单一 C++ 插件规则，以及 `pnpm deploy` 打包。
- [003-multi-host-shell-and-auth.md](./003-multi-host-shell-and-auth.md) — 三层解耦交付、并发 `HostConnectionPool`、按 `hostId` 划分作用域的状态，以及安全边界。
