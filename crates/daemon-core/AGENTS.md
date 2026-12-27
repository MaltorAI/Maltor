# `crates/daemon-core` (`maltor-daemon-core`)

Core domains, runtime lifecycle, storage, and host adapters (`AGPL-3.0-only`).

## Module Layout (`semantic-paths`)

- `domains/{system,projects,threads,approvals,runs}.rs`: State machines, `(thread_id, idempotency_key)` idempotency, fail-closed `approval_lease_timeout`, `DomainBroadcastEvent` bus, ACP run coordinator.
- `runtime/{config,lock,auth,warm_pool,lifecycle,errors}.rs`: Loopback ports (`14310`/`4310`/`0`), `ESRCH` `maltord.lock`, `0600` `runtime.json`, SHA-256 `TokenStore` (primary + MCP tokens), `OriginHostPolicy`, 3-tier LRU `WarmConnectionPool`, startup orphan sweep, FIFO shutdown.
- `storage/{client,migrations,records,errors}.rs` (`migrations/*`): OS-thread `rusqlite` (`bundled`) WAL, `0700` dir, `from-directory` + backup.
- `pty/{pool,errors}.rs`: Bounded `portable-pty` (`=0.8.1`) pool (`max=32`).
- `git/{runner,validation,worktree,errors}.rs`: `ManagedProcessGitRunner` worktrees & `merge-tree`.
- `secrets/{store,encrypted_file,errors}.rs`: OS `keyring` + `0600` ChaCha20Poly1305 fallback.
- `proxy/config.rs`, `spawner.rs`, `time.rs`: Zero-CIDR `NO_PROXY`, `RegistryAgentSpawner`, UTC RFC-3339 time.

## Hard Rules

1. **Async & locks**: Keep `rusqlite`, `portable-pty`, `keyring`, and FS I/O off Tokio workers; never hold `std::sync::MutexGuard` across `.await`.
2. **Whitelist & safety**: Only `rusqlite` (`bundled`), `portable-pty`, `keyring` native deps; no `libgit2`/Tauri/`axum`/`rmcp`; `unsafe_code = "forbid"`, zero `.unwrap()`/`.expect()` in prod.
