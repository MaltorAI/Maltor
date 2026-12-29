import os from "node:os";
import path from "node:path";

import type { DesktopOpenTarget } from "@maltor/contract/desktop-bridge";
import { describe, expect, it, vi } from "vitest";

import {
  createOpenTargetQueue,
  extractOpenTargetsFromArgv,
  MAX_PENDING_OPEN_TARGETS,
  OPEN_TARGET_DEDUPE_MS,
} from "./open-targets";

describe("open-targets", () => {
  it("extracts validated maltor:// deep links and existing file paths while skipping flags and entry script", () => {
    const readmePath = path.resolve(os.tmpdir(), "project", "README.md");
    const missingPath = path.resolve(os.tmpdir(), "project", "missing.md");
    const electronPath = path.resolve(os.tmpdir(), "bin", "electron");
    const mainScriptPath = path.resolve(
      os.tmpdir(),
      "app",
      "out",
      "main",
      "index.mjs"
    );
    const existing = new Set([readmePath]);
    const disallowedScheme = ["java", "script:alert(1)"].join("");
    const targets = extractOpenTargetsFromArgv(
      [
        electronPath,
        "out/main/index.mjs",
        "--flag",
        "maltor://threads/123",
        disallowedScheme,
        readmePath,
        missingPath,
      ],
      {
        isPackaged: false,
        mainScriptPath,
        existsSync: (targetPath) => existing.has(targetPath),
      }
    );

    expect(targets).toStrictEqual([
      { kind: "url", url: "maltor://threads/123" },
      { kind: "path", filePath: readmePath },
    ]);
  });

  it("buffers targets in FIFO order up to 32 items and flushes when renderer becomes ready", () => {
    let nowMs = 1000;
    const queue = createOpenTargetQueue({ now: () => nowMs });

    for (let index = 0; index < MAX_PENDING_OPEN_TARGETS + 4; index += 1) {
      nowMs += OPEN_TARGET_DEDUPE_MS + 1;
      queue.enqueue({ kind: "url", url: `maltor://item/${index}` });
    }

    expect(queue.pendingCount()).toBe(MAX_PENDING_OPEN_TARGETS);

    const delivered: string[] = [];
    queue.markRendererReady((target) => {
      if (target.kind === "url") {
        delivered.push(target.url);
      }
    });

    expect(delivered).toHaveLength(MAX_PENDING_OPEN_TARGETS);
    expect(delivered[0]).toBe("maltor://item/4");
    expect(delivered.at(-1)).toBe("maltor://item/35");
    expect(queue.pendingCount()).toBe(0);
  });

  it("suppresses duplicate targets within the 500ms dedupe window and allows them afterwards", () => {
    let nowMs = 10_000;
    const queue = createOpenTargetQueue({ now: () => nowMs });
    const deliver = vi.fn<(target: DesktopOpenTarget) => void>();

    queue.markRendererReady(deliver);
    queue.enqueue({ kind: "url", url: "maltor://open/alpha" });
    nowMs += OPEN_TARGET_DEDUPE_MS - 1;
    queue.enqueue({ kind: "url", url: "maltor://open/alpha" });
    nowMs += 1;
    queue.enqueue({ kind: "url", url: "maltor://open/alpha" });

    expect(deliver).toHaveBeenCalledTimes(2);
  });

  it("rejects control characters, oversized targets, and disallowed URL schemes", () => {
    const queue = createOpenTargetQueue();
    const deliver = vi.fn<(target: DesktopOpenTarget) => void>();
    queue.markRendererReady(deliver);

    queue.enqueue({ kind: "url", url: "maltor://bad\u0000url" });
    queue.enqueue({ kind: "url", url: "https://evil.example/steal" });
    queue.enqueue({ kind: "url", url: `maltor://x/${"a".repeat(4100)}` });
    queue.enqueue({
      kind: "path",
      filePath: path.resolve(os.tmpdir(), "bad\npath"),
    });
    queue.enqueue({
      kind: "path",
      filePath: path.resolve(os.tmpdir(), "b".repeat(4100)),
    });

    expect(deliver).not.toHaveBeenCalled();
  });
});
