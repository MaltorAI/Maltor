---
name: rust-async
description: Tokio async, SQLite blocking isolation, and zero-unwrap error guardrails for Maltor Rust crates (crates/*, apps/daemon, apps/desktop). Use when writing or reviewing Rust code.
---

# Rust Async & Error Guardrails

Complement `cargo clippy` with architecture-level async and error invariants that the borrow checker alone does not design for you.

## Hard Rules

1. **Zero `.unwrap()` / `.expect()` in production code**: Workspace lints enforce `clippy::unwrap_used = "deny"` and `clippy::expect_used = "deny"` outside `#[cfg(test)]`. Propagate typed domain/infrastructure errors with `thiserror` and `?`.
2. **Never hold synchronous locks across `.await`**: Never keep a `std::sync::MutexGuard` or `RwLockGuard` alive across an `.await` point ( extract data or clone an `Arc` inside a short block, drop the guard, then `.await`). Prefer message-passing actors (`tokio::sync::mpsc` / `oneshot`) for stateful coordinators (`runs`, `pty`, `approvals`).
3. **Isolate blocking I/O from Tokio worker threads**: `rusqlite` queries, `portable-pty` synchronous reads/writes, and filesystem scans MUST run on a dedicated OS worker thread (via channel) or `tokio::task::spawn_blocking` — never directly on an async `axum` / WS handler task.
4. **Forbid `unsafe` outside OS process boundaries**: Workspace enforces `unsafe_code = "forbid"`. Only `crates/process` may selectively allow `unsafe` for POSIX process-group / Win32 Job Object syscalls, and every block requires an explicit `// SAFETY:` invariant comment.
5. **Verify crate APIs via `context7`**: When unsure about `rmcp`, `agent-client-protocol`, `utoipa`, `specta`, or `axum` signatures, query `context7` (or inspect `Cargo.lock` docs) rather than guessing stale APIs.
