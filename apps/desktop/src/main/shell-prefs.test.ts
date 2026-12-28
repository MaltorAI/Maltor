import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  DESKTOP_WINDOW_BACKGROUND,
  DESKTOP_ZOOM_FACTOR_DEFAULT,
  DESKTOP_ZOOM_FACTOR_MAX,
  DESKTOP_ZOOM_FACTOR_MIN,
} from "@maltor/contract/desktop-bridge";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  loadShellPrefs,
  MAX_SHELL_PREFS_BYTES,
  resolveShellBackgroundColor,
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

  it("persists themeSource, backgroundColor, and clamped zoomFactor with 0700 dir and 0600 file", () => {
    const userDataPath = path.join(makeTempDir(), "profile");
    saveShellPrefs(userDataPath, {
      themeSource: "dark",
      backgroundColor: "#1a1b26",
      zoomFactor: 3.5,
    });

    const loaded = loadShellPrefs(userDataPath);
    expect(loaded).toStrictEqual({
      themeSource: "dark",
      backgroundColor: "#1a1b26",
      zoomFactor: DESKTOP_ZOOM_FACTOR_MAX,
    });
    expect(resolveShellZoomFactor(loaded)).toBe(DESKTOP_ZOOM_FACTOR_MAX);
    expectPosixModes(userDataPath, resolveShellPrefsPath(userDataPath));
  });

  it("falls back to OS polarity default when system theme backgroundColor has mismatched polarity", () => {
    const cases = [
      [{ themeSource: "system", backgroundColor: "#1a1b26" }, true, "#1a1b26"],
      [
        { themeSource: "system", backgroundColor: "#1a1b26" },
        false,
        DESKTOP_WINDOW_BACKGROUND.light,
      ],
      [{ themeSource: "system", backgroundColor: "#f5f5f5" }, false, "#f5f5f5"],
      [
        { themeSource: "system", backgroundColor: "#f5f5f5" },
        true,
        DESKTOP_WINDOW_BACKGROUND.dark,
      ],
      [{ themeSource: "dark", backgroundColor: "#1a1b26" }, false, "#1a1b26"],
      [{ themeSource: "light", backgroundColor: "#f5f5f5" }, true, "#f5f5f5"],
      [{ themeSource: "system" }, true, DESKTOP_WINDOW_BACKGROUND.dark],
      [{ themeSource: "system" }, false, DESKTOP_WINDOW_BACKGROUND.light],
    ] as const;

    expect(
      cases.map(([prefs, dark]) => resolveShellBackgroundColor(prefs, dark))
    ).toStrictEqual(cases.map((entry) => entry[2]));
  });

  it("clears persisted backgroundColor when overwritten without backgroundColor", () => {
    const userDataPath = path.join(makeTempDir(), "profile");
    saveShellPrefs(userDataPath, {
      themeSource: "dark",
      backgroundColor: "#1a1b26",
      zoomFactor: 1.2,
    });
    saveShellPrefs(userDataPath, { themeSource: "system", zoomFactor: 1.2 });

    const loaded = loadShellPrefs(userDataPath);
    expect(loaded).toStrictEqual({ themeSource: "system", zoomFactor: 1.2 });
    expect(Object.hasOwn(loaded, "backgroundColor")).toBeFalsy();
  });

  it("clamps loaded zoomFactor and falls back cleanly on missing, corrupt, oversized, or symlinked files", () => {
    const lowZoomDir = makeTempDir();
    fs.writeFileSync(
      resolveShellPrefsPath(lowZoomDir),
      JSON.stringify({ themeSource: "light", zoomFactor: 0.2 })
    );
    expect(loadShellPrefs(lowZoomDir)).toStrictEqual({
      themeSource: "light",
      zoomFactor: DESKTOP_ZOOM_FACTOR_MIN,
    });

    const missingDir = makeTempDir();
    expect(loadShellPrefs(missingDir)).toStrictEqual({ themeSource: "system" });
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
        fs.writeFileSync(
          filePath,
          JSON.stringify({
            themeSource: "dark",
            padding: "x".repeat(MAX_SHELL_PREFS_BYTES + 1024),
          })
        );
      }),
      setupInvalid((dir, filePath) => {
        const target = path.join(dir, "target.json");
        fs.writeFileSync(target, JSON.stringify({ themeSource: "dark" }));
        fs.symlinkSync(target, filePath);
      }),
    ];

    expect(fallbacks).toStrictEqual([
      { themeSource: "system" },
      { themeSource: "system" },
      { themeSource: "system" },
    ]);
    expect(warn).toHaveBeenCalledTimes(3);
  });
});
