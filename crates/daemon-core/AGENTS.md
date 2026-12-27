# `crates/daemon-core` (`maltor-daemon-core`)

Core domains, runtime lifecycle, loopback HTTP/WS/MCP transport, storage, and host adapters (`AGPL-3.0-only`).

## Module Layout (`semantic-paths`)

- `domains/{system,projects,threads,approvals,runs}.rs`: State machines, idempotency, fail-closed approvals, `DomainBroadcastEvent` bus, ACP run coordinator.
- `runtime/{config,lock,auth,warm_pool,lifecycle,errors}.rs`: Loopback ports (`14310`/`4310`/`0`), `ESRCH` `maltord.lock`, `0600` `runtime.json`, SHA-256 `TokenStore`, `OriginHostPolicy`, `WarmConnectionPool`, startup recovery, FIFO shutdown.
- `transport/{mod,state,error,http,ws,mcp,host}.rs`: Reusable loopback `axum` (`/api/v1/*`, `/healthz`, `/readyz`), `/ws` (`WsHub`), `rmcp` `/mcp` + `mcp-bridge`, headless `start_maltord`, and `attach_or_start_local_daemon` (external loopback probe vs embedded with port-0 fallback).
- `storage/`, `pty/`, `git/`, `secrets/`, `proxy/`, `spawner.rs`, `time.rs`: OS-thread `rusqlite` WAL, bounded `portable-pty`, `git` CLI worktrees, `keyring` + ChaCha20Poly1305 fallback, safe `NO_PROXY`.

## Hard Rules

1. **Async & locks**: Keep `rusqlite`, `portable-pty`, `keyring`, and FS I/O off Tokio workers; never hold `std::sync::MutexGuard` across `.await`.
2. **Whitelist & safety**: Only `rusqlite` (`bundled`), `portable-pty`, `keyring` native deps; zero `clap`, `rust-embed`, `mime_guess`, `reqwest`, `tauri`, or `libgit2`; `unsafe_code = "forbid"`, zero `.unwrap()`/`.expect()` in prod.
