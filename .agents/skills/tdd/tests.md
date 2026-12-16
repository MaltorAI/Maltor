# Vitest Seam & Consolidation Examples

Use Vitest (`vitest`) with TypeScript. Test public seams and invariants, not private call sequences.

## 1. Seam Test vs. Implementation-Coupled Test

```ts
// BAD: coupled to internal helper calls and mock call order
it("calls normalizePath before spawning worktree", async () => {
  const normalizeSpy = vi.spyOn(pathGuard, "normalizeRepoPath");
  const gitSpy = vi.spyOn(gitExec, "run").mockResolvedValue({ stdout: "" });

  await worktreeService.create({ repoRoot: "/repo", branch: "feat/a" });

  expect(normalizeSpy).toHaveBeenCalledBefore(gitSpy);
});

// GOOD: tests observable seam behavior against real temp repo / boundary
it("creates an isolated worktree and rejects paths escaping repoRoot", async () => {
  const created = await worktreeService.create({
    repoRoot,
    branch: "feat/a",
  });
  expect(created.worktreePath.startsWith(repoRoot)).toBe(true);

  await expect(
    worktreeService.create({ repoRoot, branch: "../../escape" }),
  ).rejects.toThrowError(/INVALID_PATH|traversal/i);
});
```

## 2. Independent-Literal Expectation vs. Tautology

```ts
// BAD: mirrors production formula, so bugs in both pass silently
it("computes next reconnect delay", () => {
  const attempt = 3;
  expect(nextBackoffMs(attempt, 500)).toBe(500 * 2 ** attempt);
});

// GOOD: independent literal spec values
it("caps exponential reconnect backoff at 30_000 ms", () => {
  expect(nextBackoffMs(0, 500)).toBe(500);
  expect(nextBackoffMs(3, 500)).toBe(4_000);
  expect(nextBackoffMs(10, 500)).toBe(30_000);
});
```

## 3. Invariant Consolidation (`it.each`) vs. Append-Only Incident Log

```ts
// BAD: append-only regression rot — copy-pasted tests per bug/PR
it("rejects .. traversal", () => {
  expect(() => assertSafeRelativePath("../etc/passwd")).toThrow();
});
it("fixes bug when path has null byte", () => {
  expect(() => assertSafeRelativePath("src/a.ts\0.png")).toThrow();
});
it("fixes review issue for absolute path on unix", () => {
  expect(() => assertSafeRelativePath("/etc/passwd")).toThrow();
});

// GOOD: single equivalence-class invariant table; add new edge cases as rows
it.each([
  { label: "parent traversal", input: "../etc/passwd" },
  { label: "nested traversal", input: "src/../../secret" },
  { label: "null byte", input: "src/a.ts\0.png" },
  { label: "absolute path", input: "/etc/passwd" },
])("rejects unsafe relative path ($label)", ({ input }) => {
  expect(() => assertSafeRelativePath(input)).toThrowError(/unsafe path/i);
});
```
