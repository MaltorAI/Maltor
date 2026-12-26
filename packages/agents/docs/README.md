# `@maltor/agents` Documentation

`@maltor/agents` (`crates/agents`) is Maltor's stateless multi-driver agent compute substrate. It unifies ACP v1 CLIs and selective native protocol drivers (`native-pi`, `native-claude`, `native-codex`) behind a single canonical `AgentDriver` interface with zero PTY, SQLite, or public contract coupling.

## Documentation Map

| Document | Single-Source Ownership |
| --- | --- |
| [`architecture.md`](./architecture.md) | Macro substrate boundaries, driver abstraction, and orchestration split |
| [`runtime-policies.md`](./runtime-policies.md) | Authoritative runtime policy contracts and numerical thresholds (idle eviction, probe guards, fork/handoff, backpressure/redaction, orchestrator MCP baseline, anti-hang watchdog) |
| [`protocol-and-drivers.md`](./protocol-and-drivers.md) | Dual-track protocol strategy, ACP v1 baseline, cross-driver transport invariants, multiplexing policy, and 4-layer test pyramid |
| [`roadmap.md`](./roadmap.md) | Delivery milestones, implementation backlog, and verification tracker |

## Research & Package Rules

- [CLI Protocol Probes Dossier (2026-12)](../../../docs/research/2026-12-cli-protocol-probes.md) — Dated CLI version matrices, empirical probe timings, and per-CLI flag notes
- [Package Agent Rules](../AGENTS.md) — Hard invariants, forbidden imports, and doc-code sync gate
