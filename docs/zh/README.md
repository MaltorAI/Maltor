# Maltor 文档

Maltor（`MaltorAI/Maltor`）的中文镜像文档总索引。

## 文档分部

- [架构](./architecture/README.md) — 物理拓扑、并发多宿主机连接模型、有界 monorepo 包依赖 DAG（另见 [ADR 001](./adrs/001-monorepo-package-boundaries.md) 与 [`@maltor/process` 规范](../../packages/process/AGENTS.md)），以及安全边界。
- [架构决策记录（ADR）](./adrs/README.md) — 记录核心结构取舍的编号文档。
- [技术栈基线](./tech-stack/README.md) — 运行时、monorepo 工具链、daemon/web/desktop 的依赖与候选选型，持续更新的参考基线。
- [工程笔记](./notes/README.md) — 已知维护关注清单与依赖升级触发条件。
- [外部调研缓存](../research/README.md) — 带日期的第一方 CLI 实测与协议/SDK 拆解（单语中文维护）。
- [Agent 算力底座（`@maltor/agents`）](../../packages/agents/docs/zh/README.md) — 随包维护的无状态多协议 Agent 算力底座索引：[架构](../../packages/agents/docs/zh/architecture.md)、[运行策略](../../packages/agents/docs/zh/runtime-policies.md)、[协议与驱动](../../packages/agents/docs/zh/protocol-and-drivers.md)以及[路线图](../../packages/agents/docs/zh/roadmap.md)。
