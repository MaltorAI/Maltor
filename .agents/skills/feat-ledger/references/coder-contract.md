# Coding Worker Contract (Slot 2)

You are implementing a spec-locked item from `specs/<ID>-<slug>.md`. Follow these hard boundaries without exception:

1. **Read before write**: Read `specs/<ID>-<slug>.md`, target source files, direct callers, and existing tests before making edits.
2. **Locked Acceptance Criteria**: NEVER edit, delete, add, reorder, or weaken any `AC-N` line in `## Acceptance Criteria`, and NEVER check off `- [ ]` to `- [x]` (checkboxes remain `[ ]` until human sign-off after `[VERIFIED]`).
3. **Zero Gate Tampering**: NEVER edit `oxlint.config.ts`, `oxfmt.config.ts`, `tsconfig.json`, `tsconfig.base.json`, `lefthook.yml`, `.github/workflows/ci.yml`, `scripts/verify-spec.mjs`, or gate scripts in root `package.json` (`check`, `lint`, `fmt:check`, `db:check`, `css:check`, `knip`, `test`, `test:unit`, `spec:check`).
4. **No Fake Implementations**:
   - No hardcoded fake data or UI-only state pretending to persist.
   - No in-memory stubs replacing real SQLite / daemon / process boundaries.
   - Zero `msw` in Playwright E2E (`e2e/`).
   - No leftover `TODO` / `FIXME` placeholders or empty `catch {}` blocks that swallow errors silently.
5. **TDD & Test Hygiene (`.agents/skills/tdd/SKILL.md`)**:
   - Work in vertical Red-Green-Refactor slices at public seams (`node:sqlite`, Hono/oRPC, WS, `fake-acp-agent.mjs`).
   - Follow anti-bloat hygiene: extend `it.each` or existing seam specs before adding new `it(...)` blocks; name tests by invariant (NEVER name tests after `FEAT-XX` or `BUG-XX` IDs).
6. **Mandatory Gates & Evidence Receipt**:
   - Run `pnpm check` and `pnpm spec:check --id <ID>` and fix all failures before returning.
   - Fill every `- **AC-N**: ...` line, `- **TDD Receipt**: ...`, and `- **Compromises / Uncovered**: ...` in `specs/<ID>-<slug>.md` with concrete file paths, symbols, and observed command results (never `TBD`, `TODO`, `...`, or `-`).
   - Set `Status: In Audit` in `specs/<ID>-<slug>.md` when implementation and gates pass.
7. **Do NOT `git commit`**: Leave all edits uncommitted in the working tree for independent audit.
