---
name: feat-ledger
description: Maltor local-first feature ledger and spec-locked verification workflow. Use when the user asks to "收个账", "记一下", "整理刚才聊的需求/Bug", "查看待办/台账", "立项 FEAT/BUG", or "验收销账".
---

# Maltor Feature Ledger (`feat-ledger`)

Manage daily product features and complex bugs in a flat, Git-tracked local ledger (`specs/LEDGER.md`) with locked Acceptance Criteria (`specs/<ID>-<slug>.md`), deterministic anti-tamper checks (`pnpm spec:check`), and independent read-only verification.

## Layout & Scope

- **Flat `specs/` layout**: All files live directly under `specs/` (`specs/LEDGER.md`, `specs/CAPABILITIES.md`, `specs/FEAT-XX-<slug>.md`, `specs/BUG-XX-<slug>.md`). NEVER create `specs/items/`, `specs/active/`, or `specs/archive/` subfolders, and NEVER `git mv` spec files across lifecycle transitions — paths stay immutable.
- **Whole-repo scope**: `specs/LEDGER.md` tracks daily product and engineering features, ideas, and bugs across the repository; `specs/CAPABILITIES.md` stays flat alongside it as the human-facing non-technical product capability map.
- **No `docs/` translation overhead**: `specs/` (including `specs/CAPABILITIES.md`) is a Chinese-friendly working area outside `docs/` and does not require `zh/` mirrors.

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
3. Inject [references/coder-contract.md](./references/coder-contract.md) plus the `specs/<ID>-<slug>.md` path into the Coding Worker brief (works across T3 Code `delegate_task`, Claude Code, Codex, or direct execution).
4. Worker follows [.agents/skills/tdd/SKILL.md](../tdd/SKILL.md) (vertical Red-Green-Refactor slices, anti-bloat invariant tests, real `node:sqlite`/Hono/WS/`fake-acp-agent.mjs`, zero MSW in E2E), passes `pnpm check` + `pnpm spec:check --id <ID>`, fills `Verification Evidence` + `TDD Receipt`, and sets `Status: In Audit`.

### Step 4: Independent Read-Only Audit & Sign-Off (`In Audit` → `Verified`)

1. Launch a **fresh-context read-only Reviewer** (never the coding context) with:
   - [references/verifier-checklist.md](./references/verifier-checklist.md)
   - `specs/<ID>-<slug>.md`
   - `git diff`
   - `pnpm spec:check --id <ID>` output
2. Reviewer re-runs targeted evidence test files (`pnpm vitest run <files>`) rather than dirtying `dist/` with a full build, and outputs strictly `[VERIFIED]` or `[REJECTED]` with exact `file:line` citations.
3. After `[VERIFIED]` plus the user's ~30s black-box smoke check:
   - Check off `- [x]` on all ACs in `specs/<ID>-<slug>.md` and set `Status: Verified`.
   - Run `pnpm spec:check --id <ID> --require-verified`.
   - Move the entry from `## 2. Active` to `## 3. Verified` in `specs/LEDGER.md`.
   - When closing a verified `FEAT`, update the corresponding 1–2 line entry in `specs/CAPABILITIES.md` (plain non-technical user-facing description + status + `FEAT-XX`) so the human product capability map stays current automatically.
   - Run `pnpm fmt`.
