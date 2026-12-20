# Runtime Policies

> [!IMPORTANT]
> **Doc-Code Sync Requirement**: Single canonical specification for Maltor's runtime policies across `@maltor/agents`, `@maltor/process`, and `apps/daemon`. Any code change modifying a policy, state transition, security invariant, or numeric threshold MUST update this document and `zh/runtime-policies.md` in the same PR.

For delivery sequencing, see [Delivery Roadmap](./roadmap.md).

## 1. Process Lifecycle, Multiplexing & 3-Tier Idle Eviction

`@maltor/process` owns detached process-group spawning and tree reaping; `apps/daemon` owns the warm pool, multiplexing mode (`isolated_per_session` default **1 session = 1 OS process**; `shared_per_profile` opt-in only for verified drivers — see [Protocol & Drivers](./protocol-and-drivers.md)), and 3-tier idle eviction:

| Tier / Scenario | Idle Eviction Threshold | Behavior |
| --- | --- | --- |
| **Unattended / background steps** | **Immediate (`0 ms`)** | Tear down as soon as the turn settles and no background tasks remain pending |
| **Tier A: Resumable interactive** (`resumeSession: true` / native resume) | **2–3 min** (default `150 s`) | Graceful close (`session/close` or stdin EOF); next message revives via `session/resume` |
| **Tier B: Non-resumable interactive** (`resumeSession: false`) | **15–30 min** (default `20 min`) | Hold longer to preserve in-memory context; revives via daemon Context Handoff |
| **Tier C: Hard absolute cap** | **4 hours (`4 h`)** | Mandatory eviction regardless of resumability to prevent memory creep and stale auth |
| **Global warm pool LRU cap** | **Max 6–8 warm idle processes** (default `8`) | Evict LRU Tier A first, then Tier B; never evict a process running an active turn |

```mermaid
stateDiagram-v2
    [*] --> Cold
    Cold --> ActiveTurn: "connect + create/resume session + startTurn"
    ActiveTurn --> WaitingApproval: "permission_request or elicitation"
    WaitingApproval --> ActiveTurn: "approved / answered"
    WaitingApproval --> Evicting: "approvalLeaseMs expired (Fail-Closed)"
    ActiveTurn --> Evicting: "unattended step settled (0ms teardown)"
    ActiveTurn --> WarmIdle: "interactive turn settled"
    WarmIdle --> ActiveTurn: "next user message (warm hit)"
    WarmIdle --> Evicting: "Tier A (2-3m) / Tier B (15-30m) / Tier C (4h) / LRU (6-8)"
    ActiveTurn --> Evicting: "cancel / fatal error / crash"
    Evicting --> Terminated: "graceful close -> SIGTERM -> SIGKILL group"
    Terminated --> Cold: "next turn revives via resume or handoff"
```

> **Doc-Code Sync Requirement**: Any change to this policy or its thresholds MUST update this document and its `zh/` mirror in the same PR.

## 2. Binary Discovery vs. Profile Capability Probe

Maltor separates fast binary discovery from protocol-level capability probing so daemon startup and UI navigation never spawn heavyweight runtimes:

| Layer | Mechanism | Latency & Cost | Output |
| --- | --- | --- | --- |
| **Layer 1: Binary Discovery** | Resolve login `PATH` (`shell-env`), vendor dirs, and `systemCommandAliases` (e.g., `["agy", "antigravity"]`); append Maltor-managed dirs last. **Anti-shim guard**: run `<binary> --version` and require **exit code `0`** | ~0 ms to tens of ms; zero protocol spawn, network, or tokens | Binary path, version, availability |
| **Layer 2: Capability Probe** | Zero-token handshake (`initialize`/`session/new`, `get_state`, `model/list`) across all 3 metadata sites (`initialize._meta`, `session/new.configOptions`, async `available_commands_update`) | 100 ms–2.5 s; zero tokens; cached in SQLite (`Probe + LiveConfiguration`) | Capabilities, models, thinking tiers, modes, CLI native slash commands |

- **Three Layer 2 probe guards**: (1) **On-demand only** (profile creation, manual refresh, post-login — never in boot loops, timers, or UI switches); (2) **Auto re-probe after `auth_required` login**; (3) **OAuth token-rotation race prevention** (pass `--offline`/`--no-approve` where supported and terminate via graceful stdin EOF, never abrupt `SIGKILL`).
- **3-tier `/` slash-command routing**: (1) **Maltor built-ins** (`/handoff`, `/rewind`, `/spec`, `/compact`) intercepted by `apps/daemon`; (2) **Local Skills** (`.agents/skills/*/SKILL.md`, scanned in ~10 ms); (3) **CLI native commands** served from the Layer 2 cache verbatim.

> **Doc-Code Sync Requirement**: Any change to this policy or its thresholds MUST update this document and its `zh/` mirror in the same PR.

## 3. Session Continuation, Restart Recovery & Session Fork

### Daemon Restart Recovery (`RestartContinuation`)

In-flight turns cannot hot-migrate across a daemon crash. On restart, `@maltor/process` reaps surviving orphan groups **only** after verifying OS process identity (`{ pid, pgid, executable, startedAt, spawnToken }`). `apps/daemon` reconciles orphaned `running`/`waiting` runs and auto-continues only if all **5 safety gates** pass:

1. Thread and run are neither archived nor deleted.
2. Run was not explicitly stopped by the user.
3. Run was **NOT** blocked on human `permission_request` or secret/URL elicitation.
4. Consecutive restart continuations within a **5-minute window <= 3** (crash-loop circuit breaker).
5. Target workspace/worktree path still exists and resolves cleanly.

Passing all 5 gates resumes via native `session/resume` or Context Handoff with a side-effect-safe `CONTINUE_PROMPT`; failing any gate converges to `interrupted_unknown`.

### Dual-Path Session Fork & Context Rewind

Maltor separates lossless same-engine branching from bounded cross-engine handoff and **never presents cross-engine replay as lossless**:

| Path | Selection | Invariants |
| --- | --- | --- |
| **Native Exact Fork** | Same driver/profile + driver supports native fork | Copy **settled history only** (exclude running turns/pending tools); **drop child/background ownership**; preserve **prompt-cache prefix order**; keep Git worktree branching explicit and orthogonal |
| **Cross-Engine Handoff Fork** | Switching driver OR no native fork support | Hard memo cap **`<= 30%` target context window AND `<= 64K` (`64,000`) tokens** (after subtracting current prompt; Tier 1 anchors always intact); protect **5 most recent tool exchanges** and redact older tool outputs with retrievable IDs; keep tool request+response pairs **atomic**; emit **explicit omission markers**; use **first-prompt claim + rollback** on failure/cancel; label explicitly in UI with memo preview/edit and **"Clean Slate + Worktree only"** option |

- **Context Rewind fallback**: When `nativeContextRewind` is unavailable (all ACP v1 drivers), restore the Git checkpoint (`git write-tree` / `commitSha`), terminate the old process, and revive via bounded Context Handoff.

> **Doc-Code Sync Requirement**: Any change to this policy or its thresholds MUST update this document and its `zh/` mirror in the same PR.

## 4. Approval Lease, Permission Ceilings & Backpressure

- **Approval lease & elicitation**: Pending `permission_request` / `elicitation_requested` pauses the silence watchdog under an explicit `approvalLeaseMs` ceiling (**30–120 min** for unattended runs). Expiry is **Fail-Closed** (deny/cancel, abort turn, mark `BLOCKED` — never auto-approve). `mode: "url"` elicitations require explicit click confirmation and expire after **10 minutes**.
- **Permission ceiling & 3 honest boundary layers**: Child tasks inherit a ceiling equal to or stricter than their parent (`runtime_mode_escalation_denied` on escalation). Never mislabel Layer 1 as an OS sandbox: (1) **Runtime `clientPolicy`** (`realpathSync.native` fail-closed = approval UX & accident prevention); (2) **Post-stage Git check** (`git diff --name-only` = forbidden-file enforcement); (3) **OS sandbox** (Seatbelt / Bubblewrap / container = true untrusted-code boundary).

| Mechanism | Threshold / Invariant |
| --- | --- |
| **Single-flight turn guard** | Concurrent `startTurn` / `sendPrompt` on an active `AgentSession` MUST throw `SESSION_BUSY` |
| **Tool output truncation** | Truncate single `tool_update.rawOutput` / stdout payloads above **256 KB** (`truncated: true`) |
| **Event queue & WS backpressure** | Bounded per-session queue; disconnect slow WS consumers on `bufferedAmount` for snapshot/cursor resync; separate durable `control` events from truncatable `trace` streams |
| **Stderr ring buffer** | Bounded **4 KB** `sanitizedStderrTail` per process, guaranteed flush on EOF |
| **Unified secret redaction** | Single `redactSecrets(text)` pipeline MUST sanitize **BOTH** `onWireTrace` / `acp-trace/*.ndjson` **AND** `stderr` / `sanitizedStderrTail` |

> **Doc-Code Sync Requirement**: Any change to this policy or its thresholds MUST update this document and its `zh/` mirror in the same PR.

## 5. Multimodal Token Optimization & Prompt Framing

Enforced in `apps/daemon` before dispatching prompts to `@maltor/agents`:

- **Lazy attachment materialization**: Store compressed images in content-addressed `blobs/<sha256>.webp` (`/api/blobs/<sha256>`, never `blob://`). Write oversized text/logs/PDFs to a workspace temp directory and inject only **file path + total line count + head 30 / tail 50 lines preview** (>90% token savings).
- **Image sizing & multi-turn decay**: Resize pre-dispatch images to a default max long edge of **1568 px** (~1,600 tokens) while keeping originals locally. Retain full inline images only for the most recent **1–2 turns**; replace earlier images with compact tombstones (`[Archived image: attachmentId + brief description]`).
- **Prompt section budget**: Keep injected orchestration, instruction, and framing sections **`<= 4,000` UTF-8 bytes** so CLIs with ~4 KB section caps never silently truncate critical rules.

> **Doc-Code Sync Requirement**: Any change to this policy or its thresholds MUST update this document and its `zh/` mirror in the same PR.

## 6. Cross-Driver Safety & Profile Isolation

Low-level cross-driver transport, `JsonLineFramer`, `~`/Keychain literal path, loopback HTTP MCP, and canonical token-accounting invariants are specified authoritatively in [Protocol & Drivers](./protocol-and-drivers.md#4-five-cross-driver-substrate-invariants). At the policy layer, Maltor labels profile isolation honestly across three tiers:

| Tier | Description | Hard Policy Rules |
| --- | --- | --- |
| **`L0 shared_user_env`** | Reuses host OS user's default CLI config directory | One-click profile directory deletion is **forbidden** |
| **`L1 isolated_config_dir`** | Same OS user with isolated config dir + `.maltor-profile-marker` safety file | Never copy/parse private OAuth credential files; never override `HOME` (breaks macOS Keychain); prefer `--bare` for headless API-key Claude runs |
| **`L2 os_sandbox`** | OS-level isolation (Seatbelt / Bubblewrap / container) | True defense against malicious prompt injection and unauthorized host access |

> **Doc-Code Sync Requirement**: Any change to this policy or its thresholds MUST update this document and its `zh/` mirror in the same PR.

## 7. Cross-Agent Subagent Orchestration Policy Baseline

`@maltor/daemon` owns the shared stateful orchestration core (calling stateless `@maltor/agents` for MCP, prompt, and native subagent event hooks), exposed via three thin shells: the **UI (`oRPC`/WS)**, an **in-process workflow/board scheduler (zero MCP)**, and the agent-facing **Orchestrator MCP Server** (keeping MCP minimal for external running agents).

### Core 5-Tool MCP Surface, Deferred Discovery (`<= 8 KB`) & 3-Tier Transport

| Tool | Visibility | Responsibility |
| --- | --- | --- |
| `orchestrator_capabilities` | Direct core | Probe drivers, profiles, models, options, and runtime modes (`canRunChildTask`, `canRunCrossProviderChildTask`, `constraints[]`) |
| `delegate_task` | Direct core | Spawn a child task (`task`, optional `target`, `isolation: "shared" \| "worktree"`, `mode`, `role`, `runtimeMode`) |
| `task_status` | Direct core | Read child status/result (`readOnly: false`, acknowledges terminal delivery) |
| `task_send` | Direct core | Deliver an instruction to a child task with explicit `delivery: "steer" \| "follow_up"` semantics |
| `task_cancel` | Direct core | Cancel a child task and cascade cancellation to descendants and watches |
| `tool_search` (+ optional `tool_call`) | Deferred discovery | On-demand non-core tool lookup enforcing a hard **`<= 8 KB` (`8,000` bytes)** inline MCP schema payload cap |

- **3-tier MCP transport routing**:
  1. **Direct loopback Streamable HTTP** (`127.0.0.1`, applying driver eager-loading hints such as `_meta.antigravity.eagerMcpServers` when available);
  2. **Auto-injected `stdio → HTTP` bridge** (`maltord mcp-bridge`, passing the per-session Bearer Token via **environment variable rather than CLI argv** to prevent process-list exposure) whenever a CLI does not declare `mcpCapabilities.http: true`;
  3. **Terminal fallback** strictly reserved for allowlisted CLIs known to accept MCP config yet silently drop MCP tool exposure.

### Identity, Human Takeover, Concurrency & 5-Class Retry Policy

- **Identity & depth fence**: Per-session `randomBytes(32)` bearer token stored **only as SHA-256 hash** mapped to `{ threadId, providerSessionId, profileId, isSubagent, depth }`. Never accept `callerThreadId` or `depth` in tool args. Enforce a dual wall-clock + monotonic **24-hour** liveness window, reject browser `Origin` (`403`), enforce parent permission ceilings (`runtime_mode_escalation_denied`), and enforce a DB-derived hard depth fence **`maxDepth = 4`** (malformed config falls back to `4`; delegation tools hidden from leaf subagents).
- **Reactive wakeup, anti-polling & fair parent lanes**: Async returns carry explicit anti-polling `next` guidance. Use `completionWake: "always"` for async work and `"settled_only"` for bounded waits (`<= 45 s`, escalating to `"always"` on timeout/cancel). Coalesce sibling completions (`taskIds[]` + monotonic `generation`) under a keyed per-parent lock, retracting stale wakes; inline excerpts use a lightweight byte budget degrading to `"Use task_status with taskId <id>"`. The parent thread input queue enforces **3 fair lanes** (`human_message`, `child_completion_wake`, `system_notification`) so concurrent child completions never starve user input.
- **Tiered escalation, human intervention & explicit takeover**: Clarification/design questions (`user_input`/`question`) route to the **parent agent**; `permission_request` & URL elicitations route strictly to the **human user** (never bypassed by a parent). Orchestrator-owned (`app_owned`) subagents are interactive threads (a mid-turn human message maps to `steer`; a human answering a pending child question auto-cancels the queued parent wake), while `provider_native` subagents remain **`readOnly: true`**. An explicit `controlOwner: "parent" | "human"` takeover toggle (default `"parent"`) pauses parent-side watchdog timeouts and rejects parent `task_cancel`/`task_send` while `"human"` (notifying the parent that the user holds control), offering explicit exit actions to **hand back result to parent** or **detach as standalone thread**.
- **3-tier configurable concurrency caps**: Default limits are **4** active subagents per parent session, **4** per provider account/instance (fair round-robin across parent sessions), and **8** globally.
- **5-class retry / quota policy & circuit breaker** (**never** silently switch to a different or costlier model; **3 consecutive non-transient failures** trip `circuit_broken`):

| Failure Class | Handling Policy |
| --- | --- |
| **Transient network / 5xx / stream timeout** | Bounded exponential backoff + jitter (**3–5** retries; timeout retries capped at **3**) |
| **Short `429`** (`Retry-After <=` configurable threshold, default **15 min**) | Wait in place and retry |
| **Long `429`** (`Retry-After >` threshold) or **subscription quota exhaustion** (`usage_limit` with `resetAt`) | Release concurrency slot immediately, mark `paused_usage_limit`, wait for reset or explicit user/parent model switch |
| **Deterministic hard errors** (`401`/`403`, `400`, `context_length_exceeded`, `404`, `budget_exceeded`) | Stop immediately without retry |
| **Mid-turn process crash** | Never blindly replay side-effecting turns; mark interrupted for explicit recovery |

### Worktree Handoff, Restart Reconciliation & Unified Projection

- **Worktree isolation & handoff closing loop**: `isolation: "worktree"` MUST branch from the parent's exact `commitSha` (`startFromOrigin: false`), record lineage, report base drift, and **never auto-merge implicitly**. On completion, if uncommitted edits exist, `@maltor/daemon` seals a recognizable **handoff commit** on the child's dedicated branch (never touching the parent branch or pushing) and reports `branch`, `changedFiles`, `diffStat`, and `baseCommit -> headCommit` in `task_status`. Deferred MCP tools + UI expose read-only zero-dirty-tree conflict preflight (`worktree_diff` via `git merge-tree --write-tree`) and explicit controlled integration (`worktree_integrate` supporting squash/cherry-pick, aborting cleanly on conflict without dirtying the parent checkout) or direct PR creation. Tie cleanup to thread deletion/pruning; release child processes only when `result_available` AND zero `pendingBackgroundTasks` remain.
- **Daemon restart reconciliation**: On daemon boot, reconcile persisted in-flight subagent runs via `@maltor/process` identity checks (reaping any surviving orphans), mark interrupted subagents as `interrupted_by_restart` preserving history and child branches (**never auto-resume silently on restart**), emit a coalesced parent status notice, and provide explicit **Resume / Discard** controls.
- **Unified projection & routing**: Store both `origin: "provider_native" | "app_owned"` in one `subagents` table (`working | waiting_for_children | result_available`, with `endOrphanedNativeSubagent` orphan cleanup). Mark `provider_native` subagents **`readOnly: true`**. Prefer native subagents for same-provider, same-model, shared-checkout work; use `delegate_task` for cross-provider, custom settings, `isolation: "worktree"`, or async work.

> **Doc-Code Sync Requirement**: Any change to this policy or its thresholds MUST update this document and its `zh/` mirror in the same PR.

## 8. Anti-Hang Watchdog, Bounded Execution & Stuck-Loop Protection

### Layer 1 — Non-Interactive Defaults, Command Timeout & Bounded Pipe Drain

| Guardrail | Policy / Threshold | Rationale |
| --- | --- | --- |
| **Non-interactive env** | Inject `GIT_TERMINAL_PROMPT=0`, empty `GIT_ASKPASS=""`/`SSH_ASKPASS=""`, `GCM_INTERACTIVE=never`, `PAGER=cat`, `EDITOR=true`, `stdin: "ignore"`/`null` | Eliminates common credential/pager/editor prompts (`/dev/tty` hangs still require outer timeouts) |
| **Per-tool command timeout** | Default **`300 s`** timeout (configurable) wherever Maltor controls execution — explicitly including Maltor's injected Pi `--extension` bridge | Prevents unbounded shell hangs (Pi's built-in `bash` and RPC `prompt` lack default deadlines) |
| **Post-exit pipe drain** | Cap stdout/stderr drain to **`100–500 ms`** after exit; close inherited pipes and set `output_truncated: true` | Prevents daemonized descendants holding inherited pipes from hanging completion forever |

### Layer 2 — Dual-Timer Liveness Watchdog (Independent of `busy`)

An active `busy` flag MUST NEVER mask a stalled turn:

1. **Activity tracking**: Refresh `lastActivityAt` on every streaming token, protocol event, or tool-output byte; pause silence timing **only** during `waiting_for_user` (bounded by Policy 4's `approvalLeaseMs`, or parent-side timeouts paused under Policy 7's `controlOwner: "human"`).
2. **Silence watchdog (`10–15 min` default while `working`)**: Trigger liveness probe (`get_state` / child PID tree), show UI **Interrupt / Kill / Extend** controls, and for unattended subagents auto-abort after **`+5 min`** grace returning `timed_out_stalled`, the **4 KB** redacted `stderr` tail, and active child PID tree.
3. **Hard wall-clock cap (`60–90 min` default for unattended subagents; user-extensible)**: Stops trickle-output or slow-polling agents from running indefinitely.
4. **Bounded HTTP stream-idle & retries**: Never map `0`/disabled to sentinel values like `2147483647 ms`; enforce explicit stream-idle caps (`300 s`), `Retry-After <= 15 min`, max `10` total retries, and max `2–3` timeout retries.
5. **System sleep / clock-jump guard**: Detect OS sleep/suspend via wall-clock jump on periodic heartbeat ticks (e.g., single tick jump `> 60 s`) and exclude sleep duration / reset silence grace on wake so closing a laptop lid never triggers mass false-positive stall kills.

### Layer 3 — Sliding-Window `StuckDetector` & Recursive Stop Tree

Monitor the **last 20 events** since the last user message or resume:

| Pattern | Threshold | Detection Rule |
| --- | --- | --- |
| **Repeating action + observation** | **`4×`** | Same normalized tool call + equivalent observation repeats consecutively |
| **Repeating action + error streak** | **`3×`** | Same failing action/error repeats (deduplicate parallel tool calls by batch ID) |
| **Consecutive monologue** | **`3×`** | Repeated assistant turns with no tool call, artifact change, or user handoff |
| **Alternating loop** | **`6×`** | `A -> B -> A -> B` oscillation across actions/observations |

- **One nudge before `STUCK`**: Inject **one** actionable nudge on first trigger; if the loop persists, transition to `STUCK` and notify the user or parent.
- **Recursive stop tree & stop-mark coverage**: Cancelling a parent recursively stops all descendants, cancels queued wakeups/jobs, suppresses late reports, stamps a stop mark so asynchronously arriving children terminate immediately, and escalates cooperative abort timeouts to `@maltor/process` `killProcessTree`.

> **Doc-Code Sync Requirement**: Any change to this policy or its thresholds MUST update this document and its `zh/` mirror in the same PR.

## Related Documents

- [Documentation Index](./README.md)
- [Substrate Architecture](./architecture.md)
- [Protocol & Drivers](./protocol-and-drivers.md)
- [Delivery Roadmap](./roadmap.md)
- [Maltor Architecture Overview](../../../docs/architecture/overview.md)
