---
name: tdd
description: Test-driven development and anti-bloat test hygiene for Maltor. Use when building core state machines, contract/protocol/security boundaries, or fixing bugs test-first (red-green-refactor), or consolidating bloated/redundant tests.
---

# Maltor TDD & Test Hygiene

Test observable behavior at public seams using vertical Red-Green-Refactor slices, and keep the test suite lean by modeling invariants instead of appending incident logs.

## When TDD Applies vs. When to Skip

| Scope | Discipline |
| --- | --- |
| **Required**: Core business state machines (DAG/task transitions, approvals, WS reconnect/resync, worktree/process lifecycle), contract/protocol/security boundaries (`packages/contract`, oRPC, WS envelopes, auth/Origin/path traversal, ACP normalization), and all bug fixes or P0/P1 review fixes | **Test-first**: write a minimal failing test reproducing the requirement or bug before editing production code. |
| **Skip rigid test-first**: Pure CSS/visual layout polish, copy/i18n tweaks, docs, and throwaway spikes | Still verify with `pnpm check` and visual review before finishing. |

## What a Good Test Is

- Tests observable behavior at public **seams** (`@maltor/contract`, oRPC procedures, WS frames, `AgentDriver` / `PtyPool`, `HostConnectionPool`, desktop security/lifecycle helpers), never private internals.
- Consult `docs/architecture/overview.md`, `docs/adrs/`, and `packages/contract` so test vocabulary matches Maltor's domain language.
- See [tests.md](./tests.md) for Vitest seam and consolidation patterns, and [mocking.md](./mocking.md) for Maltor boundary rules.

## Seams Policy (No Unnecessary Stalls)

- State the seam under test briefly (what it catches and what it leaves out).
- For already-locked contracts, ADRs, or clear bug repros, proceed directly without halting to ask the user.
- Confirm seams with the user **only** when introducing an ambiguous new cross-package public contract or boundary.

## The Loop (Vertical Slicing: Red → Green → Refactor)

Work in **vertical slices (tracer bullets)**—never horizontal slicing (never dump 20 imagined tests before implementing).

1. **Red**: Write ONE minimal failing test at the seam and watch it fail for the right reason.
2. **Green**: Write only enough production code to pass that test.
3. **Refactor (while green)**: Clean up duplication in both production code and test code before starting the next slice.

## Anti-Patterns

- **Implementation-coupled**: Mocking internal collaborators, testing private helpers, or asserting call order that breaks on behavior-preserving refactors.
- **Tautological**: Recomputing expected values with the same formula as the code under test; expected values must come from independent known-good literals or specs.
- **Mock drift**: Hand-crafted mocks inventing shapes the real dependency never produces.
- **Horizontal slicing**: Bulk test generation ahead of implementation.
- **Append-only regression rot (test bloat)**: Adding a copy-pasted `it(...)` for every bug or PR instead of modeling invariants.

## Anti-Bloat & Test Hygiene Rules

1. **Extend or parameterize before appending**: For a new edge case or bug fix on an existing seam, first check if it belongs as a new row in `it.each(...)` or a strengthened assertion inside an existing spec. Add a new `it(...)` **only** for a distinct invariant or failure mode not yet represented.
2. **Name by invariant, never by incident**: Describe contractual behavior (`"rejects traversal, null-byte, and symlink escapes"`), never archaeology (`"fixes bug #42 when X was undefined"`). Cover equivalence classes rather than anecdotal inputs.
3. **Put tests at the cheapest layer that catches the bug (Testing Trophy)**:
   - Pure logic, state transitions, parsers, path guards → fast millisecond Vitest unit tests (zero I/O).
   - Persistence, HTTP, WS, PTY, ACP, process reaping → focused real integration tests (`node:sqlite`, Hono, `fake-acp-agent.mjs`) verifying wiring and concurrency invariants, not re-testing every input permutation.
   - Playwright E2E (`e2e/`) → small, high-value cross-layer journeys only (zero MSW, never a bug dumping ground).
4. **Tests are not sacred — prune and consolidate**: During Refactor and milestone Simplify reviews, merge overlapping tests covering the same invariant, delete obsolete tests subsumed by stronger seam tests, and extract shared test builders once setup repeats ≥3 times.
5. **Kill-switch check**: Ask *"If I delete this test and reintroduce the bug, would another test at the same or higher seam already fail?"* If yes, fold or delete it.

## Compliance & Verification Receipts

Prompts alone cannot guarantee test-first execution; enforce it structurally:

- **High-risk bugs, P0/P1 review fixes, and core state machines (Two-Step Split)**: Run Step 1 (`test/**` only, no `src/**` edits) to observe a real failing Red run, then Step 2 (`src/**` edits) to turn it Green.
- **Standard vertical slices (3-Line Receipt)**: Every implementation handoff must report:
  1. **Red**: failing test name and error observed before production edits;
  2. **Green**: passing command result after edits;
  3. **Hygiene**: which existing spec/`it.each` was extended, or why a new `it(...)` was necessary.
- **Fallback proof (`Revert-src` Red Check)**: If code was written before tests by mistake, temporarily revert/flip only the `src/` fix, run the targeted `vitest` file to prove it turns Red, then restore to Green.
- **Independent review gate**: Treat tautological/mock-drift tests (still green if the bug returns) and append-only duplicate test bloat as explicit P1 review findings.

---

*Adapted from `mattpocock/skills` (`skills/engineering/tdd`, MIT License), tailored for Maltor.*
