# Coding Worker Contract (Slot 2)

You are implementing a spec-locked or brief-locked slice. Follow these hard boundaries without exception:

1. **Read before write**: Read every `SKILL.md` and file listed in `Read first` (including target source files, direct callers, and existing tests) before making edits.
2. **Locked Acceptance Criteria**: NEVER edit, delete, add, reorder, or weaken any `AC-N` line in `## Acceptance Criteria`, and NEVER check off `- [ ]` to `- [x]`.
3. **Zero Gate Tampering**: NEVER weaken or edit `Cargo.toml` (`[workspace.lints]`), `clippy.toml`, `rust-toolchain.toml`, `oxlint.config.ts`, `oxfmt.config.ts`, `tsconfig*.json`, `lefthook.yml`, `.github/workflows/*`, `scripts/verify-spec.mjs`, or gate scripts in root `package.json`.
4. **No Fake Implementations**:
   - No hardcoded fake data or UI-only state pretending to persist.
   - No in-memory mocks replacing real local ephemeral boundaries (temp embedded DBs, loopback servers on port `0`, temp Git repos, fake protocol subprocesses).
   - Zero network-mocking interceptors (`msw`) in Playwright E2E (`e2e/`).
   - No leftover orphan `TODO`s, bare `.unwrap()` / `.expect()` in production Rust, or silent error-swallowing blocks.
5. **TDD & Failure Coverage (`.agents/skills/tdd/SKILL.md`)**:
   - Work in vertical Red → Green slices at public seams, covering both the happy path and the brief's applicable failure modes.
   - Name tests by contractual invariant (never ticket IDs), add new edge cases on an existing seam as rows in a table-driven/parameterized test rather than copy-pasting duplicate setup blocks, and never spawn full `cargo` / `pnpm` builds repeatedly inside unit tests.
   - Keep dependencies and footprint minimal: avoid redundant crates/packages, overly broad Cargo features, unbounded hot-path buffers, or `O(N^2)` stream processing.
6. **Mandatory Gates & Evidence Receipt**:
   - Run the slice's verification commands (`pnpm check` / `cargo test` / `cargo clippy`) and fix all failures before returning.
   - Always include the 3-line `[TDD Receipt]` (`Seam & failures covered`, `Red` observed before implementation, `Green` passing command) in your completion summary and spec evidence.
7. **Do NOT `git commit`**: Leave all edits uncommitted in the working tree for independent audit.
