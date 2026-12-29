---
name: tdd
description: Test-driven development workflow. MUST read BEFORE coding state machines, protocols, contracts, security guards, or bug fixes — enforces vertical Red-Green slices, failure-mode coverage, and a verifiable Red-Green receipt.
---

# Test-Driven Development

TDD is the red → green loop. This skill is the reference that makes that loop produce tests worth keeping: what a good test is, where tests go, the anti-patterns, and the rules of the loop. Every section applies on every cycle: consult them before and during the loop, not after.

When exploring the codebase, read `GLOSSARY.md` (if it exists) so test names and interface vocabulary match the project's domain language, and respect ADRs in the area you're touching.

<!-- Maltor customization: explicit scope boundary so agents skip ceremony on pure visual/doc edits -->
## Scope: when to use vs. skip

- **Mandatory test-first**: state machines, concurrency/lifecycle coordinators, wire protocols, public contracts/schemas, auth/path/security guards, and all bug or P0/P1 review fixes.
- **Skip test-first**: pure visual styling/layout polish, copy/i18n strings, documentation, and throwaway spikes.
<!-- End Maltor customization -->

## What a good test is

Tests verify behavior through public interfaces, not implementation details. Code can change entirely; tests shouldn't. A good test reads like a specification: "user can checkout with valid cart" tells you exactly what capability exists, and it survives refactors because it doesn't care about internal structure.

See [tests.md](tests.md) for examples and [mocking.md](mocking.md) for mocking guidelines.

## Seams: where tests go

A **seam** is the public boundary you test at: the interface where you observe behavior without reaching inside. Tests live at seams, never against internals.

**Test only at pre-agreed seams.** Before writing any test, write down the seams under test and confirm them with the user. No test is written at an unconfirmed seam. You can't test everything, so agreeing the seams up front is how testing effort lands on the critical paths and complex logic instead of every edge case.

Ask: "What's the public interface, and which seams should we test?" Give each proposed seam a one-line note on what it catches and what it misses.

When the shape of that interface is itself in question (how deep the module is, where the seam belongs, what the interface should expose), call the Skill tool with "codebase-design" for the vocabulary. It is the shared source of the module, interface, depth, seam, adapter, leverage and locality terms, and it is a reference to consult, not a session to run.

<!-- Maltor customization: non-blocking seam confirmation for background subagents + mandatory failure-mode checklist -->
- **Delegated / locked-spec execution**: If an ADR, spec, or task brief already defines the interface seam (or you are reproducing a bug), do **not** stall waiting for interactive confirmation — state the seam and proceed. Ask the user only when inventing an ambiguous new public interface.
- **Beyond the happy path**: At every stateful or boundary seam, check which of these 5 failure classes apply and cover them in vertical slices: (1) malformed/oversized/hostile input, (2) downstream timeout/crash/disconnect (fail-closed), (3) concurrent or duplicate calls, (4) restart/reconnect recovery, and (5) resource cleanup.
<!-- End Maltor customization -->

## Anti-patterns

- **Implementation-coupled**: mocks internal collaborators, tests private methods, or verifies through a side channel (querying the database instead of using the interface). The tell: the test breaks when you refactor but behavior hasn't changed.
- **Tautological**: the assertion recomputes the expected value the way the code does (`expect(add(a, b)).toBe(a + b)`, a snapshot derived by hand the same way, a constant asserted equal to itself), so it passes by construction and can never disagree with the code. Expected values must come from an independent source of truth: a known-good literal, a worked example, the spec.
- **Mock drift**: a boundary mock returns, raises or writes something the real dependency never would, so the test passes against behaviour that doesn't exist. Take the mock's behaviour from an independent source of truth too: a recorded response, the dependency's docs or types, a contract test.
- **Horizontal slicing**: writing all tests first, then all implementation. Bulk tests verify _imagined_ behavior: you test the _shape_ of things rather than user-facing behavior, the tests go insensitive to real changes, and you commit to test structure before understanding the implementation. Work in **vertical slices** instead: one test → one implementation → repeat, each test a **tracer bullet** that responds to what the last cycle taught you.
<!-- Maltor customization: write-time equivalence table habit (suite-wide pruning stays in separate review/refactor passes) -->
- **Append-only incident logs**: copy-pasting a near-duplicate test per bug fix or naming tests after ticket IDs (`"fixes bug #42"`). Name tests by contractual invariant, and when adding edge cases to an existing seam, add rows to a parameterized/table-driven test (or property test) instead of duplicating setup blocks.
<!-- End Maltor customization -->

## Rules of the loop

- **Red before green.** Write the failing test first, then only enough code to pass it. Don't anticipate future tests or add speculative features.
- **One slice at a time.** One seam, one test, one minimal implementation per cycle.
- **Refactoring is not part of the loop.** It belongs to the review stage (see the `code-review` skill), not the red → green implementation cycle.

<!-- Maltor customization: observable proof-of-work receipt so skipped TDD is immediately visible -->
## Verification Receipt

Include a 3-line `[TDD Receipt]` in your completion summary whenever this skill applies:

1. **Seam & failures covered**: public interface tested + non-happy-path cases exercised.
2. **Red**: exact failing test name and failure reason observed *before* production code edits (if you edited production code first by mistake, temporarily revert the production fix, observe Red, then restore Green).
3. **Green**: exact test command run and passing result.
<!-- End Maltor customization -->
