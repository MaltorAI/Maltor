import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  DESKTOP_ZOOM_FACTOR_DEFAULT,
  DESKTOP_ZOOM_FACTOR_MAX,
  DESKTOP_ZOOM_FACTOR_MIN,
} from "@maltor/contract/desktop-bridge";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  loadShellPrefs,
  MAX_SHELL_PREFS_BYTES,
  resolveShellPrefsPath,
  resolveShellZoomFactor,
  saveShellPrefs,
} from "./shell-prefs";

const tempDirs: string[] = [];

const makeTempDir = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "maltor-shell-prefs-"));
  tempDirs.push(dir);
  return dir;
};

const expectPosixModes = (dirPath: string, filePath: string): void => {
  if (process.platform === "win32") {
    return;
  }
  expect({
    dirMode: fs.statSync(dirPath).mode % 0o1000,
    fileMode: fs.statSync(filePath).mode % 0o1000,
  }).toStrictEqual({
    dirMode: 0o700,
    fileMode: 0o600,
  });
};

describe("shell-prefs", () => {
  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("persists clamped zoomFactor with 0700 dir and 0600 file and ignores legacy theme keys", () => {
    const userDataPath = path.join(makeTempDir(), "profile");
    saveShellPrefs(userDataPath, {
      zoomFactor: 3.5,
    });

    const loaded = loadShellPrefs(userDataPath);
    expect(loaded).toStrictEqual({
      zoomFactor: DESKTOP_ZOOM_FACTOR_MAX,
    });
    expect(resolveShellZoomFactor(loaded)).toBe(DESKTOP_ZOOM_FACTOR_MAX);
    expectPosixModes(userDataPath, resolveShellPrefsPath(userDataPath));

    const legacyDir = makeTempDir();
    fs.writeFileSync(
      resolveShellPrefsPath(legacyDir),
      JSON.stringify({
        themeSource: "dark",
        backgroundColor: "#1a1b26",
        zoomFactor: 1.2,
      })
    );
    expect(loadShellPrefs(legacyDir)).toStrictEqual({ zoomFactor: 1.2 });
  });

  it("clamps loaded zoomFactor and falls back cleanly on missing, invalid, corrupt, oversized, or symlinked files", () => {
    const lowZoomDir = makeTempDir();
    fs.writeFileSync(
      resolveShellPrefsPath(lowZoomDir),
      JSON.stringify({ zoomFactor: 0.2 })
    );
    expect(loadShellPrefs(lowZoomDir)).toStrictEqual({
      zoomFactor: DESKTOP_ZOOM_FACTOR_MIN,
    });

    const missingDir = makeTempDir();
    expect(loadShellPrefs(missingDir)).toStrictEqual({});
    expect(resolveShellZoomFactor(loadShellPrefs(missingDir))).toBe(
      DESKTOP_ZOOM_FACTOR_DEFAULT
    );

    const warn = vi.fn<(...args: unknown[]) => void>();
    const setupInvalid = (setup: (dir: string, filePath: string) => void) => {
      const dir = makeTempDir();
      setup(dir, resolveShellPrefsPath(dir));
      return loadShellPrefs(dir, { warn });
    };

    const fallbacks = [
      setupInvalid((_dir, filePath) => {
        fs.writeFileSync(filePath, "{broken");
      }),
      setupInvalid((_dir, filePath) => {
        fs.writeFileSync(filePath, JSON.stringify({ zoomFactor: "bad" }));
      }),
      setupInvalid((_dir, filePath) => {
        fs.writeFileSync(
          filePath,
          JSON.stringify({
            padding: "x".repeat(MAX_SHELL_PREFS_BYTES + 1024),
          })
        );
      }),
      setupInvalid((dir, filePath) => {
        const target = path.join(dir, "target.json");
        fs.writeFileSync(target, JSON.stringify({ zoomFactor: 1.5 }));
        fs.symlinkSync(target, filePath);
      }),
    ];

    expect(fallbacks).toStrictEqual([{}, {}, {}, {}]);
    expect(warn).toHaveBeenCalledTimes(4);
  });
});
