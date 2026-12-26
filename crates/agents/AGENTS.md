# `crates/agents` (`maltor-agents`)

Stateless multi-protocol agent substrate, pure UTF-8 `\n` JSONL framer, environment/profile hygiene, secret redaction, and ACP v1 Client driver.

## Package Invariants

1. **Zero sibling/stateful deps**: Never depend on `maltor-process`, `maltor-contract`, `rusqlite`, `portable-pty`, or `axum`. Spawn processes only through the injected `ProcessSpawner` trait (`shell: false`).
2. **ACP SDK quarantine**: Keep all `agent_client_protocol` types private inside `src/drivers/acp_v1/**`; never re-export them from `src/lib.rs` or public modules.
3. **Framing & bounds**: Route wire reads through `JsonLineFramer` (`0x0A` split, optional single `\r` strip, preserves `U+2028`/`U+2029`, immediate byte cap). Cap redacted stderr at 4 KB (`SanitizedStderrTail`) and `tool_update.raw_output` at 256 KB (`truncated: true`).
4. **Env, Keychain & `agy`**: Strip `ELECTRON_RUN_AS_NODE`, `CLAUDECODE`, and inherited `CLAUDE_*`; merge `NO_PROXY`/`no_proxy` appending literal `127.0.0.1,localhost,::1,.ts.net` (no CIDR); expand `~` without mutating `HOME` or `canonicalize` on `CLAUDE_CONFIG_DIR`; require absolute `--gemini-dir` and relative `--app-data-dir`.
5. **Safety**: `unsafe_code = "forbid"`, zero `.unwrap()`/`.expect()` outside tests, fail-closed `PermissionDecision::Cancelled`, single-flight `AgentError::SessionBusy`.

## Verify

```bash
cargo fmt -p maltor-agents -- --check && cargo clippy -p maltor-agents --all-targets -- -D warnings && cargo test -p maltor-agents -- --nocapture
```
