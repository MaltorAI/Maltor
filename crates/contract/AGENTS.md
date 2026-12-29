# `crates/contract` (`maltor-contract`)

Pure, runtime-free single source of truth (`AGPL-3.0-only`) for Maltor OpenAPI 3.1 (`utoipa`) HTTP/RPC specs, WebSocket control/event frames, desktop shell payloads, and cross-language parity fixtures.

## Module Layout (`semantic-paths`)

- `ids.rs`: Trimmed, bounded (`1..=128`) branded domain IDs.
- `errors.rs`: Wire `ErrorCode`, `DomainErrorEnvelope`, and typed validation/export errors.
- `desktop.rs`: Runtime-neutral desktop shell DTOs (`macos|windows|linux`), `#rrggbb` color, zoom clamping.
- `events/{thread,ws}.rs`: Sequenced `ThreadEvent` union, `WsClientFrame` (`lastSeq` only; `deny_unknown_fields`), and `WsServerControlFrame`.
- `rpc/{system,projects,threads,approvals}.rs`: HTTP request/response DTOs and `utoipa` path specs.
- `openapi.rs`: `MaltorApiDoc`, strict-schema & safe-integer (`0..=2^53-1`) modifiers, OpenAPI exporter, and parity fixtures.
- `bin/export_contract.rs`: CLI writing `openapi.json` and `parity-fixtures.json`.

## Hard Rules

1. **Zero runtime/IO crates**: Never depend on `tokio`, `rusqlite`, `axum`, `portable-pty`, `crates/process`, or `crates/agents`.
2. **Deterministic output**: Use `BTreeMap` (never `HashMap`) in wire types and keep exports byte-for-byte stable.
3. **Fail-closed & safe ints**: Zero `.unwrap()`/`.expect()` outside `#[cfg(test)]`; reject unknown variants, legacy `afterSeq`, and wire integers `> 9_007_199_254_740_991`.
