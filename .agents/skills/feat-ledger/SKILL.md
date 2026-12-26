---
name: feat-ledger
description: Maltor local-first feature ledger and spec-locked verification workflow. Use when the user asks to "收个账", "记一下", "整理刚才聊的需求/Bug", "查看待办/台账", "立项 FEAT/BUG", or "验收销账".
---

# Maltor Feature Ledger (`feat-ledger`)

Manage daily product features and complex bugs in a flat, Git-tracked local ledger (`specs/LEDGER.md`) with locked Acceptance Criteria (`specs/<ID>-<slug>.md`), deterministic anti-tamper checks (`pnpm spec:check`), and independent read-only verification.

## Layout & Scope

- **Flat `specs/` layout**: All files live directly under `specs/` (`specs/LEDGER.md`, `specs/CAPABILITIES.md`, `specs/FEAT-XX-<slug>.md`, `specs/BUG-XX-<slug>.md`). NEVER create `specs/items/`, `specs/active/`, or `specs/archive/` subfolders, and NEVER `git mv` spec files across lifecycle transitions — paths stay immutable.
- **Whole-repo scope**: `specs/LEDGER.md` tracks daily product and engineering features, migration waves, ideas, and bugs across the repository.
- **No `docs/` translation overhead**: `specs/` is a Chinese-friendly working area outside `docs/` and does not require `zh/` mirrors.

## Tiered Fast-Track

| Tier | Criteria | Ledger & Spec Requirement |
| --- | --- | --- |
| **T0** | ≤3 files, typo, pure CSS/visual polish, doc sync, or obvious 1-line fix | Exempt from mandatory `specs/*.md` file. Still run `pnpm check`; optionally append 1 line to `## 3. Verified`. |
| **T2 / T3** | New FEAT, cross-package change, state machine / persistence / protocol / security / UI-to-daemon wiring, or complex bug | Full 4-Step Workflow below is mandatory. |

## 4-Step Workflow

### Step 1: Capture & Triage (`收个账` / `记一下`)

1. Default every new idea or unverified bug to `## 1. Inbox` as a 1-line `IDEA-XX` or `BUG-XX` entry.
2. NEVER auto-promote casual conversation ideas to `## 2. Active` and NEVER start coding without explicit user confirmation.
3. **Zero mid-task derailment**: When an unrelated idea surfaces mid-task, keep executing the current task; log it only if asked, or offer a 1-line capture prompt at the end of your reply.
4. Show a concise 3-line preview before writing `specs/LEDGER.md` (after user confirmation), then run `pnpm fmt` so `specs/LEDGER.md` stays `oxfmt`-clean.

### Step 2: Promote & Freeze (`Spec Ready`)

1. Ask at most **2–3 critique questions** covering missing boundaries (empty state, error path, persistence/reload, cross-package/security/worktree boundaries).
2. Create `specs/<ID>-<slug>.md` from [references/spec-template.md](./references/spec-template.md) with:
   - `Status: Spec Ready`, `Tier`, `Packages`, and explicit `Out of Scope`
   - **3–6 black-box, testable ACs** (`- [ ] **AC-1（...）**：...`). If >6 ACs are needed, split into smaller FEATs.
3. Move the entry from `## 1. Inbox` to the `## 2. Active` table (`| ID | Type | Title | Status | Tier | Spec |`) with Status `Spec Ready`.

### Step 3: Implement (`In Progress`)

1. Update status to `In Progress` in `specs/LEDGER.md` and `specs/<ID>-<slug>.md`.
2. **AC Lock**: NEVER delete, reorder, or weaken Acceptance Criteria text without explicit user approval.
3. Inject [references/coder-contract.md](./references/coder-contract.md), the `specs/<ID>-<slug>.md` path, explicit **Push-routed `Read first` skill paths** (`tdd`, `semantic-paths`, plus `codebase-design` for new interfaces or `diagnosing-bugs` for bug fixes), and the applicable **5 failure classes** (malformed input, timeout/crash fail-closed, concurrency/re-entrancy, restart/reconnect recovery, resource cleanup) into the Coding Worker brief.
4. Worker executes vertical Red → Green slices ([.agents/skills/tdd/SKILL.md](../tdd/SKILL.md)) against real local ephemeral boundaries (zero network-mocking interceptors in E2E), passes `pnpm check` + `pnpm spec:check`, fills `Verification Evidence` + the 3-line `[TDD Receipt]`, and sets `Status: In Audit`.

### Step 4: Independent Read-Only Audit & Sign-Off (`In Audit` → `Verified`)

1. Launch a **fresh-context read-only Reviewer** (never the coding context) with:
   - [references/verifier-checklist.md](./references/verifier-checklist.md)
   - `specs/<ID>-<slug>.md`
   - `git diff`
   - `pnpm spec:check` output
2. Reviewer re-runs targeted evidence test suites (`cargo test -p <crate> <test>` / `pnpm vitest run <files>`), audits runtime/gate performance and dependency/bundle/binary footprint, and outputs strictly `[VERIFIED]` or `[REJECTED]` with exact `file:line` citations (flagging missing failure-mode tests, copy-pasted duplicate incident tests, slow subprocess-spawning unit tests, or dependency/size bloat as P1).
3. After `[VERIFIED]` plus the user's ~30s black-box smoke check:
   - Check off `- [x]` on all ACs in `specs/<ID>-<slug>.md` and set `Status: Verified`.
   - Move the entry from `## 2. Active` to `## 3. Verified` in `specs/LEDGER.md`.
   - Run `pnpm fmt`.

### Step 5: Dedicated Simplify & Test-Prune Pass (Wave / Milestone Cadence)

Keep refactoring and test-suite pruning **separate** from Red → Green feature coding:

- At the end of each migration wave (or every 3–5 merged features touching the same module), dispatch a dedicated green-to-green **Simplify & Prune** task (`Contract: zero external behavior change, tests stay green after every edit`):
  1. **Deepen shallow modules**: Apply [`.agents/skills/codebase-design/SKILL.md`](../codebase-design/SKILL.md) (`DEEPENING.md` deletion test) to collapse pass-through layers and extract test builders repeated ≥3 times.
  2. **Prune redundant tests (Kill-Switch rule)**: Fold duplicate edge-case tests into table-driven equivalence tests, and delete any lower-level test where reintroducing the bug already fails a cleaner test at the same or higher public seam.
