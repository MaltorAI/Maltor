# `crates/daemon-core` (`maltor-daemon-core`)

Host storage and runtime adapters (`AGPL-3.0-only`) for Maltor daemon.

## Module Layout (`semantic-paths`)

- `storage/{client,migrations,records,errors}.rs`: Dedicated OS-thread `rusqlite` (`bundled`) WAL worker, `0700` dir, `rusqlite_migration` (6 tables + backup), turn idempotency, safe-int event replay, orphan recovery.
- `pty/{pool,errors}.rs`: Bounded `portable-pty` pool (`max=32`, `2..=500`×`1..=200`, `xterm-256color`) with dedicated I/O threads and exit cleanup.
- `git/{runner,validation,worktree,errors}.rs`: `ManagedProcessGitRunner` (tree kill, non-interactive env, bounded output), ref/path guards, worktrees, `merge-tree --write-tree`.
- `secrets/{store,encrypted_file,errors}.rs`: OS `keyring` + `0600` ChaCha20Poly1305 fallback (`MALTOR_FORCE_FILE_SECRETS=1`), fail-closed checks, redacted `SecretValue`.
- `proxy/config.rs`: `http(s)/socks5(h)` validation, redaction, CIDR-free `NO_PROXY` merge (`127.0.0.1,localhost,::1,.ts.net`).
- `spawner.rs`: `RegistryAgentSpawner` bridging `maltor-process` to `maltor-agents`.

## Hard Rules

1. **Blocking isolation**: Keep `rusqlite`, `portable-pty`, `keyring`, and blocking FS I/O off Tokio workers; never hold `std::sync::MutexGuard` across `.await`.
2. **Whitelist & safety**: Only `rusqlite` (`bundled`), `portable-pty`, `keyring` native deps; no `libgit2`/Tauri/`axum`; `unsafe_code = "forbid"`, zero `.unwrap()`/`.expect()` in prod.
