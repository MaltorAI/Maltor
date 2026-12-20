# `@maltor/agents` & `@maltor/process` Substrate Roadmap

> [!NOTE]
> **Scope**: This roadmap tracks **only** the stateless agent compute substrate (`packages/agents`), the process lifecycle substrate (`packages/process`), and the minimal host seams in `apps/daemon` required to run them reliably. It is **not** a whole-product Maltor roadmap.
>
> **Doc-Code Sync**: Update item status and the verification tracker in this file (and its `zh/` mirror) in the same PR whenever a milestone lands or a live probe resolves an open unknown.

```mermaid
flowchart LR
    P0["Phase 0: Package Extraction & Boundaries (DONE)"]
    P1["Phase 1: ACP v1 Hardening, Runtime Substrate & Native Pi (TODO)"]
    P2["Phase 2: Native Claude/Codex, Fork & Subagent Hooks (TODO)"]
    P3["Phase 3: Chaos Suite, Windows CI & Drift Probes (TODO)"]

    P0 --> P1 --> P2 --> P3
```

---

## Phase 0 — Package Extraction & Boundaries (`DONE`)

Goal: Establish clean, parallel-decoupled packages with zero empty scaffolding and verify the full build, lint, test, and Desktop staging pipeline.

- [x] **Extract `@maltor/process` (`packages/process`)**: Pure Node.js built-ins only (zero third-party dependencies), implementing `ProcessRegistry`, `killProcessTree` (POSIX process-group `SIGTERM` → `SIGKILL` escalation and Windows `taskkill` path), `spawnManagedProcess`, and `createProcessSpawner`, with all 4 real OS process-tree reaping tests passing.
- [x] **Extract `@maltor/agents` (`packages/agents`)**: Single `.` public entrypoint, canonical protocol-neutral seam (`AgentDriver`, `AgentConnection`, `AgentSession`, `CanonicalAgentEvent`), initial ACP v1 driver (`createAcpV1Driver`) with `clientCapabilities: {}` (`fs` & `terminal` disabled), and Layer-2 fake-agent conformance tests.
- [x] **Enforce parallel decoupling via `oxlint.config.ts`**: All 24 boundary lint paths verified with negative probes:
  - `@maltor/agents` and `@maltor/contract` are completely parallel (neither may import the other).
  - `@maltor/agents` forbids `node-pty`, Drizzle/SQLite, direct `@maltor/process` imports, and raw `@agentclientprotocol/sdk` imports outside the ACP driver boundary.
  - `@maltor/process` forbids all external packages and internal `@maltor/*` imports.
  - `apps/web` and `apps/desktop` may import only `@maltor/contract`.
- [x] **Strict `ProcessSpawner` dependency injection**: `@maltor/agents` accepts an injected `ProcessSpawner` port with zero hidden fallback to `node:child_process`.
- [x] **Bundling & quality gate verified**: `apps/daemon` bundling contract locked via `alwaysBundle: [/^@maltor\//u]`; `pnpm check` and Desktop `stage:prod` smoke pass end to end.

> [!NOTE]
> **Optional Phase-0 Dev-Ergonomics Follow-up**: Add a custom `@maltor/source` export condition to `packages/agents/package.json` and `packages/process/package.json` once multi-package development frequency warrants zero-rebuild type resolution.

---

## Phase 1 — ACP v1 Hardening, Runtime Substrate & First Native Driver (`TODO`)

Goal: Make `acp-v1` production-grade for overnight and interactive runs, stand up the core runtime guardrails, and prove the multi-driver `AgentDriver` seam with Maltor's first non-ACP native driver (`native-pi`).

- [ ] **Pure UTF-8 `JsonLineFramer` (No `readline`)**: Implement a shared byte-level NDJSON/JSONL framer splitting strictly on `\n` (trimming optional `\r`) with a hard per-line byte ceiling so `U+2028`/`U+2029` inside JSON strings never corrupt frames.
- [ ] **Unified Wire & `stderr` Redaction + Backpressure**: Apply one `redactSecrets(text)` pipeline to both `onWireTrace` hooks and a bounded 4 KB `sanitizedStderrTail` (guaranteed flush on EOF); enforce 256 KB `tool_update.rawOutput` truncation (`truncated: true`), bounded per-session queues, control-vs-trace event separation, and 6-class exit diagnostics.
- [ ] **Electron Environment Hygiene & Path Normalization**: Strip `ELECTRON_RUN_AS_NODE` and inherited parent session variables before spawn; inject `NO_PROXY=127.0.0.1,localhost,::1`; run `expandHomePath` + `path.resolve` on injected paths while preserving literal expanded paths for macOS Keychain-sensitive CLIs.
- [ ] **ACP v1 Vertical Hardening**: Wire `auth_required` / `authenticate` + mid-turn `auth_expired`, single-flight `SESSION_BUSY` rejection, explicit `turn_started` event and `{ sessionId, turnId?, seq, timestampMs, providerEventId? }` envelope evolution, split `context_usage_updated` + `turn_usage_reported` (`scope: "turn" | "session_cumulative"`), `systemPrompt` injection (with first-turn prepend fallback), `clientPolicy` fail-closed `realpathSync.native` check, `approvalLeaseMs` fail-closed timeout, and silent-turn watchdog.
- [ ] **Binary Discovery & SQLite-Cached Capability Probe**:
  - Combine `shell-env` login `PATH`, vendor paths, and `systemCommandAliases` (e.g., `["agy", "antigravity"]`), verifying package managers (`npm`/`pnpm`/`uv`) by executing `--version` with exit code `0`.
  - Extract model/reasoning/command metadata from all three sources (`initialize._meta`, `session/new.configOptions`, async `session/update`) into daemon SQLite `Probe + LiveConfiguration` cache.
  - Enforce 3 probe safety guards: hard timeout + tree reap, non-interactive / `--no-approve` flags, and `--offline` where supported to prevent OAuth refresh-token races.
- [ ] **3-Tier Idle Eviction & Global Warm-Process LRU Cap**:
  - Background unattended phases: destroy child process immediately on completion (`0 ms`).
  - Interactive sessions: 2–3 min idle eviction for `resume`-capable CLIs, 15–30 min for non-resume CLIs, 4 h hard lifetime ceiling, bounded by a global warm-process LRU cap (6–8).
- [ ] **`RestartContinuation` & Process Incarnation Guards**:
  - Persist `{ pid, pgid, executable, startedAt, spawnToken }` in `@maltor/process` registry so restart orphan sweeps verify OS process identity and avoid PID-reuse mis-kills.
  - Implement daemon 5-gate automatic continuation on unexpected restarts (active/unarchived/not manually stopped, **never** past pending human approval or secret prompts, circuit breaker `<= 3` continuations per 5 minutes) via `session/resume` or Context Handoff + side-effect-safe `CONTINUE_PROMPT`.
- [ ] **ACP Registry Metadata & Thin Dialects**: Bundle official ACP `registry.json` snapshot + online refresh, `systemCommandAliases`, and pure-function dialect hooks (starting with `agy`'s `_meta.antigravity.{systemPrompt.append, eagerMcpServers, forceAllToolsEager, turnUsage}`, absolute `--gemini-dir` / relative `--app-data-dir`, and `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1` / `AGY_CLI_DISABLE_AUTO_UPDATE=1`).
- [ ] **Anti-Hang Liveness Watchdog, Non-Interactive Defaults & Bounded Pipe Draining (Policy 8 Layers 1–2)**:
  - Inject non-interactive subprocess env defaults (`GIT_TERMINAL_PROMPT=0`, empty `GIT_ASKPASS`/`SSH_ASKPASS`, `GCM_INTERACTIVE=never`, `PAGER=cat`, `EDITOR=true`, `stdin: "ignore"`/`null`), enforce a default `300 s` per-command timeout wherever Maltor controls execution, and cap post-exit stdout/stderr draining to `100–500 ms` (`output_truncated: true`).
  - Enforce a dual-timer turn Liveness Watchdog independent of idle eviction (`10–15 min` silence threshold + `+5 min` auto-abort for unattended subagents returning `timed_out_stalled` + 4 KB stderr tail + child PID tree; `60–90 min` user-extensible hard wall-clock cap; bounded HTTP stream-idle & retry caps).
- [ ] **First Native Driver — `native-pi` (`pi --mode rpc`)**:
  - Replaces broken community `pi-acp` and validates multi-driver extensions (`steer`, `follow_up`, `compact`, `agent_settled` completion, `clear_queue` → `abort`, exact turn usage, `--offline`/`--no-approve` probes, split argv options).
  - Bundle a lightweight injected `--extension` bridge for `tool_call` approvals (`extension_ui_request`/`response`), dynamic `pi.registerMcpServer` HTTP MCP registration, `before_agent_start` system prompt injection, and a **default `300 s` bash command timeout**.

---

## Phase 2 — Flagship Native Drivers, Session Fork & Subagent Substrate Hooks (`TODO`)

Goal: Deliver high-leverage native drivers for flagship subscription CLIs, unify session branching/rewind, and provide the driver-level primitives required by cross-provider subagent orchestration.

- [ ] **`native-claude` (`claude --output-format stream-json`)**:
  - Bidirectional `control_request`/`control_response`, mid-turn `steer` (`priority: "now|next|later"`), `rate_limit_event` (5h/7d quota bar), `--bare` headless API-key mode, `CLAUDE_CONFIG_DIR` isolation (never mutating `HOME`), `can_use_tool` callbacks, hot `set_model`/`set_permission_mode`/`set_max_thinking_tokens`, `mcp_set_servers`, forward-compatible unknown `system/*` tolerance, and segmented/delta usage normalization.
- [ ] **`native-codex` (`codex app-server`)**:
  - Generate types from target binary via `codex app-server generate-ts --experimental`, consume curated **22 core notifications + 10 server-to-client requests**, enable 1-process-N-threads multiplexing, `turn/steer` (`expectedTurnId` + `clientUserMessageId`), `thread/revert` (paginated `thread/turns/list` + rehydration) & `thread/fork`, `account/rateLimits/read`, `chatgptDeviceCode` SSH login, `read-only` `thread/resume` sandbox guard, `granular` approval policy keeping `mcp_elicitations: true`, `cli_auth_credentials_store="file"`, and `[analytics] enabled = false`.
- [ ] **`forkSession` Driver Capability & Bounded Cross-Engine Handoff Fork (Policy 3)**:
  - Expose **Native Exact Fork** across ACP (when advertised), Pi, Claude, and Codex (settled history only, drop child ownership, preserve prompt-cache prefix order, explicit orthogonal Git worktree choice).
  - Implement **Cross-Engine Handoff Fork** (and Context Rewind fallback) with a bounded handoff memo (`<= 30%` target context window and `<= 64K` tokens), protecting the 5 most recent tool exchanges, atomic tool request+response pairs, explicit omission markers, first-prompt claim + rollback, and UI preview/edit or **"Clean Slate + Worktree only"**.
- [ ] **`StuckDetector` Sliding-Window Loop Guard, Sleep Clock-Jump Guard & Recursive Stop Tree (Policy 8 Layers 2–3)**:
  - Add a **system sleep / clock-jump guard** to the Layer 2 Liveness Watchdog (detect heartbeat tick wall-clock jumps `> 60 s` and exclude sleep duration / reset silence grace on wake).
  - Implement a 20-event sliding-window `StuckDetector` (`4×`, `3×`, `3×`, `6×`) with one actionable nudge before `STUCK`.
  - Implement recursive stop-tree teardown with stop-mark coverage, queued wakeup/job cancellation, late-report suppression, and escalation to `@maltor/process` `killProcessTree`.
- [ ] **Subagent & Orchestrator Substrate Hooks (Policy 7)**:
  - **3-tier MCP injection & `maltord mcp-bridge`**: Host-agnostic loopback Streamable HTTP MCP (using eager hints such as `_meta.antigravity.eagerMcpServers`), built-in `maltord mcp-bridge` (`stdio → HTTP` with per-session Bearer Token passed via **env var**, never CLI argv) for CLIs without `mcpCapabilities.http: true`, `<= 8 KB` deferred-proxy budget, and prompt injection hooks (`<= 4,000 bytes`).
  - **Core + thin shells, `controlOwner` takeover & 3-lane parent queue**: Shared daemon orchestration core (UI `oRPC`/WS, in-process workflow/board scheduler with zero MCP, and minimal 5-tool Orchestrator MCP), normalized `origin: "provider_native"` lifecycle events (`readOnly: true` + orphan guard), explicit `controlOwner: "parent" | "human"` takeover toggle, and 3-lane parent input queue (`human_message`, `child_completion_wake`, `system_notification`).
  - **3-tier concurrency & 5-class retry/quota circuit breaker**: Configurable concurrency caps (`4` per parent / `4` per provider account round-robin / `8` global), 5-class retry/quota policy (short `429` in-place wait vs. long `429`/`usage_limit` slot release + `paused_usage_limit`, never silent model switch), and `3`-strike `circuit_broken`.
  - **Worktree handoff & restart reconciliation**: Auto **handoff commit** on isolated child branch on completion, deferred `worktree_diff` (`git merge-tree --write-tree`) / `worktree_integrate` (squash/cherry-pick), and daemon restart reconciliation marking in-flight subagents `interrupted_by_restart` (never silent auto-resume) with coalesced parent notice and explicit Resume/Discard controls.
- [ ] **Supply-Chain-Safe Managed Installation**:
  - Implement `npm --ignore-scripts`, `uv tool install`, system `tar`/`unzip` with 500 MB cap + Zip-Slip/`realpath` checks, SHA-256 / GitHub Release digest / receipt TOFU, and `@maltor/process` allowlisted Windows `.cmd` launcher.

---

## Phase 3 — Ecosystem Hardening & Drift Protection (`TODO`)

Goal: Harden cross-platform reliability under adversarial conditions and automate protocol-drift detection across Tier-1 CLIs.

- [ ] **Chaos Test Suite (`packages/agents/test/chaos/`)**: Wire all 5 fault-injection scenarios (mid-stream crash / `SIGTERM`-ignoring zombies, malformed JSONL & `U+2028`/`U+2029`, 20 MB output + secret `stderr` flood, hung handshake & expired approval lease, OAuth probe race & mid-turn `auth_expired`) into automated CI.
- [ ] **Windows `.cmd` & ConPTY Live CI Verification**: Run live Windows CI validation covering `@maltor/process` process-tree reaping, allowlisted `ComSpec /d /s /c` `.cmd` escaping, path quoting, and package-manager shim fallbacks (`nub`, `corepack`, `volta`).
- [ ] **Automated CLI Version-Drift Probes**: Add scheduled / release-gate probes that diff live Tier-1 CLI contracts (`codex app-server generate-ts`, `claude` `system/init` capabilities, `pi` RPC commands, `agy` `_meta.antigravity`, official ACP `.protocol-matrix/latest.json`) against driver expectations and flag breaking drift early.

---

## Honest Verification & Unknowns Tracker

> Detailed dated probe evidence lives in [CLI Protocol Probes Dossier (2026-12)](../../../docs/research/2026-12-cli-protocol-probes.md); evergreen protocol contracts live in [Protocol & Drivers](./protocol-and-drivers.md).

| Empirically Verified | Designed Pending Implementation | Still Requires Live Verification |
| --- | --- | --- |
| `@agentclientprotocol/sdk@2.15.0` schema (root = v1, no `env_var`), official 46-agent ACP `registry.json` & `.protocol-matrix/latest.json` (42/43 negotiated v1; `pi-acp@0.0.36` fails `session/new`), and **2026-12-18 46-agent Registry HTTP MCP probe** (`44/46` initialized, `2` broken upstream `uvx` packages; `34/44` declare `http: true`, `claude-acp` & `codex-acp` also declare `mcpCapabilities.acp: true`, and `10/44` including `kiro` and `cline` need `stdio → HTTP` bridge) | `JsonLineFramer` (pure UTF-8, no `readline`, per-line byte cap) & unified `redactSecrets` across wire trace + 4 KB `sanitizedStderrTail` | **Live LLM prompt-turn checks on `agy 1.5.32`**: populated `session/list` (zero-step returns `[]`), non-zero `turnUsage`, and live ACP `elicitation/create` trigger during a real prompt/tool turn |
| **Antigravity (`agy 1.5.32`) zero-token local probes (2026-12-17)**: `loadSession` (including cross-restart persistence ~21 ms), `session/resume` (~6–11 ms), `session/fork` (new `sessionId`; `unstable_forkSession` returns `-32601`), live Streamable HTTP & `stdio` MCP handshake in both default & `--process-per-session` modes (`Authorization` + custom headers; `type: "sse"` routes over Streamable HTTP POST), default multiplexed `agy acp` (~16 ms warm) vs `--process-per-session` (~3.4–3.9 s), `_meta.antigravity.{systemPrompt.append, eagerMcpServers, forceAllToolsEager, turnUsage}` (plus `authMethods`: `oauth-personal`/`gemini-api-key`/`agent-platform`, CLI flags `agy login --no-browser` & `agy acp --login`, no `terminal-login` id), and `--gemini-dir` (abs) / `--app-data-dir` (rel) + `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1` / `AGY_CLI_DISABLE_AUTO_UPDATE=1` isolation quirks | `native-pi` (`pi --mode rpc` + injected `--extension` bridge), `native-claude` (`stream-json`), and `native-codex` (`app-server`, 22 core notifications + 10 server requests) | **Windows native process reaping & ConPTY / `.cmd` paths**: live Windows CI verification of `taskkill` / Job Objects, `ComSpec` escaping, ConPTY, and shim fallbacks (`nub`, `corepack`, `volta`) |
| Local read-only CLI probes (2026-12-16): `cursor-agent` (2,105 ms, `initialize._meta`), `pi 1.10.0`, `claude 2.1.322`, `codex 0.177.4`, `nub` shim blocking `npm --version` | 3-tier warm-process idle eviction + global LRU cap + 5-gate `RestartContinuation` + persisted PID/PGID incarnation checks | **Strict-sandbox loopback HTTP MCP on non-Codex CLIs** (Claude Code, `agy`, OpenCode) |
| Codex `workspace-write` sandbox blocks shell `curl` to `127.0.0.1` via macOS Seatbelt while Codex host Rust HTTP MCP connects cleanly (20 ms `ready`) | Anti-Hang Liveness Watchdog (+ sleep clock-jump guard) + bounded pipe drain + Pi default bash timeout, `forkSession` + bounded Cross-Engine Handoff Fork (`<= 30%` / `64K` tokens), `StuckDetector` + recursive stop-tree, Orchestrator MCP hooks + `maltord mcp-bridge` + `controlOwner`/3-lane queue/3-tier concurrency/5-class retry + `worktree_diff`/`worktree_integrate` + `interrupted_by_restart` reconciliation, managed installer, and 4-layer chaos suite | **Live Pi extension MCP registration under load** (`pi.registerMcpServer` concurrency, reconnects, and `extension_ui_request` latency) |
| Phase-0 `@maltor/process` & `@maltor/agents` extraction, all 24 boundary lint paths (negative-probed), all 4 real OS process-tree reaping tests, `ProcessSpawner` injection, locked daemon bundling, `pnpm check`, and Desktop `stage:prod` | Automated Tier-1 CLI version-drift probes against live contracts and registry snapshots | **Live multi-profile macOS Keychain & OAuth renewal** across Claude Code, Codex, and `agy` upgrades + **real Codex `thread/revert` multi-page pagination** and state rehydration races |

## Related Documents

- [Documentation Index](./README.md)
- [Substrate Architecture](./architecture.md)
- [Runtime Policies](./runtime-policies.md)
- [Protocol & Drivers](./protocol-and-drivers.md)
- [CLI Protocol Probes Dossier (2026-12)](../../../docs/research/2026-12-cli-protocol-probes.md)
