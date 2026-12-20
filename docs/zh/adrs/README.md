# 架构决策记录（ADR）

只有“跨模块、高逆转成本、存在明确被拒备选方案”的长期结构性取舍才写 ADR；每篇保持结构简洁，只记录稳定原则与边界（不写死易变路径、包数量或投机规划），已发布 ADR 变更时通过追加新 ADR 替代（标记 `由 ADR NNN 替代`）。

## 索引

- [001-monorepo-package-boundaries.md](./001-monorepo-package-boundaries.md) — 应用壳与有界无状态能力包分层、平行解耦、daemon 内部分层，以及精简工作区工具链。
- [002-desktop-and-runtime.md](./002-desktop-and-runtime.md) — Electron 45 + Node 24（`node:sqlite`）、`utilityProcess.fork()`、单一 C++ 插件规则，以及 `pnpm deploy` 打包。
- [003-multi-host-shell-and-auth.md](./003-multi-host-shell-and-auth.md) — 三层解耦交付、并发 `HostConnectionPool`、按 `hostId` 划分作用域的状态，以及安全边界。
