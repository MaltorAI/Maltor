# `@maltor/agents` 文档索引

`@maltor/agents` 是 Maltor 的无状态多驱动 Agent 算力底座。它将 ACP v1 CLI 与选择性原生协议驱动（`native-pi`、`native-claude`、`native-codex`）统一收口在单一标准 `AgentDriver` 接口之后，且与 `node-pty`、SQLite 及 `@maltor/contract` 零耦合。

## 文档导航

| 文档 | 唯一真源职责 |
| --- | --- |
| [`architecture.md`](./architecture.md) | 宏观底座边界、驱动抽象与编排职责切分 |
| [`runtime-policies.md`](./runtime-policies.md) | 权威运行时策略契约与数值阈值（空闲回收、探针守卫、分叉/交接、背压/脱敏、编排器 MCP 基线、防挂死看门狗） |
| [`protocol-and-drivers.md`](./protocol-and-drivers.md) | 双轨协议策略、ACP v1 基线、跨驱动传输不变量、多路复用策略与四层测试金字塔 |
| [`roadmap.md`](./roadmap.md) | 交付里程碑、实现待办与验证追踪表 |

## 实证调研与包级规范

- [CLI 协议探针实证档案（2026-12）](../../../../docs/research/2026-12-cli-protocol-probes.md) — 带日期的 CLI 版本兼容矩阵、实测探针耗时与各 CLI 参数细则
- [包级 Agent 规范](../../AGENTS.md) — 硬架构不变量、禁止导入项与文档代码同步门禁
