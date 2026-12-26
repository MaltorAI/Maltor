# ADR 003: Multi-Host Topology, Contract Codegen, E2EE Relay, and Dual-Region Networking

- **Status**: Accepted (amended by [ADR 004](./004-client-surface-separation.md) for client surfaces and mobile push)

## Context

Users run Maltor on a local workstation while connecting to one or more remote `maltord` hosts (LAN, Tailscale, or behind a relay). Requirements span Desktop and mobile clients sharing one protocol, zero-account pairing without storing PII across China Mainland and global regions, and reliable networking when host proxy settings or TUN DNS behavior vary.

## Decision

1. **Concurrent multi-host connection model**: Keep `HostConnectionPool` + `activeHostId`, `hostId`-scoped query/store state, `(daemonInstanceId, stream)` `lastSeq` replay, and client-generated `idempotencyKey` for mutating RPCs. Binding remains `127.0.0.1` by default with strict `Origin` and `Host` allowlist validation on HTTP and WS.
2. **Static web delivery**: `apps/web` remains static assets. `maltord start --web` serves assets embedded via `embed-web` in a single binary; `--web <path>` serves a custom directory. Optional Cloudflare Pages hosting provides a zero-backend static workbench for desktop/wide-screen browsers.
3. **Rust-first contract single source of truth**: `crates/contract` defines schemas (`serde`) and OpenAPI 3.1 (`utoipa`, covering HTTP endpoints, WS discriminated-union frames, and desktop bridge DTOs), generating TypeScript types, client SDK, and Zod v4 runtime schemas into `packages/contract` (`@hey-api/openapi-ts`). `apps/web` and `apps/mobile` consume the same generated contract; CI verifies generated output produces no diff.
4. **Zero-account cryptographic pairing and E2EE relay**: Hosts and clients exchange `X25519` public keys via QR code instead of accounts, avoiding PII/account database compliance in both regions. Direct LAN/Tailscale connection is Phase 1. Optional stateless zero-knowledge E2EE outbound WebSocket relay forwards opaque ciphertext blobs only (official or self-hosted).
5. **Dual-region networking**:
   - `daemon-core` supports host-level HTTP/SOCKS5 proxy injection for GUI apps lacking terminal proxy environment variables, with multi-profile CLI env/BaseURL switching and user-editable overrides.
   - Proxy merge appends literal `127.0.0.1,localhost,::1,.ts.net` to `NO_PROXY`/`no_proxy` (never incompatible CIDR blocks).
   - MCP loopback endpoints bind numeric `http://127.0.0.1:<port>/mcp` to remain immune to TUN Fake-IP DNS hijacking.

## Consequences

- One generated protocol serves web, desktop, and mobile clients; server schema changes surface as compile-time client errors.
- No central account database is required for pairing or relay operation.
- Stateless relay cannot inspect payloads; managed relay remains an optional commercial service.

## Revisit Triggers

- Revisit relay topology or E2EE suite if key rotation, multi-device sync, or audit requirements demand stateful server logic.
- Revisit proxy injection rules if OS-level proxy discovery becomes reliable across target platforms.
