# Maltor Documentation

Canonical English documentation index for Maltor (`MaltorAI/Maltor`).

## Sections

- [Architecture](./architecture/README.md) — physical topology, concurrent multi-host connection model, bounded monorepo package DAG (see also [ADR 001](./adrs/001-monorepo-package-boundaries.md) and [`@maltor/process` rules](../packages/process/AGENTS.md)), and security boundaries.
- [Architectural Decision Records (ADRs)](./adrs/README.md) — numbered records for core structural tradeoffs.
- [Tech Stack Baseline](./tech-stack/README.md) — living reference for runtime, monorepo tooling, and daemon/web/desktop dependencies and candidates.
- [Engineering Notes](./notes/README.md) — known maintenance watchlist and dependency upgrade triggers.
- [Research](./research/README.md) — dated first-party CLI probes and protocol/SDK teardowns (single-language Chinese).
- [Agent Substrate (`@maltor/agents`)](../packages/agents/docs/README.md) — co-located index for Maltor's stateless multi-protocol agent compute substrate: [Architecture](../packages/agents/docs/architecture.md), [Runtime Policies](../packages/agents/docs/runtime-policies.md), [Protocol & Drivers](../packages/agents/docs/protocol-and-drivers.md), and [Roadmap](../packages/agents/docs/roadmap.md).
