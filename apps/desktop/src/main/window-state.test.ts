import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  loadShellPrefs,
  resolveShellBackgroundColor,
  resolveShellPrefsPath,
  saveShellPrefs,
} from "./shell-prefs";
import {
  clampWindowBoundsToWorkArea,
  DEFAULT_WINDOW_HEIGHT,
  DEFAULT_WINDOW_WIDTH,
  loadWindowState,
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
  resolveWindowStatePath,
  saveWindowState,
} from "./window-state";

const tempDirs: string[] = [];

const makeTempDir = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "maltor-win-state-"));
  tempDirs.push(dir);
  return dir;
};

const getFullHdWorkArea = () => ({ x: 0, y: 0, width: 1920, height: 1080 });

describe("desktop window state and shell preference persistence", () => {
  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("enforces 640x480 minimum window bounds for Windows 11 Snap Layouts and split panes", () => {
    expect({ MIN_WINDOW_WIDTH, MIN_WINDOW_HEIGHT }).toStrictEqual({
      MIN_WINDOW_WIDTH: 640,
      MIN_WINDOW_HEIGHT: 480,
    });

    const clampedTooSmall = clampWindowBoundsToWorkArea(
      {
        x: 10,
        y: 20,
        width: 320,
        height: 200,
        isMaximized: false,
        isFullScreen: false,
      },
      getFullHdWorkArea()
    );

    expect(clampedTooSmall).toStrictEqual({
      x: 10,
      y: 20,
      width: 640,
      height: 480,
      isMaximized: false,
      isFullScreen: false,
    });
  });

  it("falls back to default 1280x820 bounds when window-state.json is missing or corrupt", () => {
    const missingDir = makeTempDir();
    const corruptDir = makeTempDir();
    const badSchemaDir = makeTempDir();
    const warn = vi.fn<(...args: unknown[]) => void>();

    fs.writeFileSync(resolveWindowStatePath(corruptDir), "{not valid json");
    fs.writeFileSync(
      resolveWindowStatePath(badSchemaDir),
      JSON.stringify({ x: "bad", y: 0, width: -5, height: 600 })
    );

    const missing = loadWindowState({
      userDataPath: missingDir,
      getWorkArea: getFullHdWorkArea,
    });
    const corrupt = loadWindowState({
      userDataPath: corruptDir,
      getWorkArea: getFullHdWorkArea,
      logger: { warn },
    });
    const badSchema = loadWindowState({
      userDataPath: badSchemaDir,
      getWorkArea: getFullHdWorkArea,
      logger: { warn },
    });

    const expectedDefault = {
      width: DEFAULT_WINDOW_WIDTH,
      height: DEFAULT_WINDOW_HEIGHT,
      isMaximized: false,
      isFullScreen: false,
    };

    expect({
      missing,
      corrupt,
      badSchema,
      warnCount: warn.mock.calls.length,
    }).toStrictEqual({
      missing: expectedDefault,
      corrupt: expectedDefault,
      badSchema: expectedDefault,
      warnCount: 2,
    });
  });

  it("clamps off-screen and oversized bounds into the active display workArea", () => {
    const clampedOffScreen = clampWindowBoundsToWorkArea(
      {
        x: 3400,
        y: -500,
        width: 1100,
        height: 760,
        isMaximized: false,
      },
      { x: 0, y: 25, width: 1440, height: 875 }
    );

    const clampedOversized = clampWindowBoundsToWorkArea(
      {
        x: -200,
        y: 10,
        width: 2400,
        height: 1600,
        isMaximized: true,
        isFullScreen: true,
      },
      { x: 0, y: 25, width: 1280, height: 800 }
    );

    expect({
      clampedOffScreen,
      clampedOversized,
    }).toStrictEqual({
      clampedOffScreen: {
        x: 340,
        y: 25,
        width: 1100,
        height: 760,
        isMaximized: false,
        isFullScreen: false,
      },
      clampedOversized: {
        x: 0,
        y: 25,
        width: 1280,
        height: 800,
        isMaximized: true,
        isFullScreen: true,
      },
    });
  });

  it("round-trips saved window bounds including isFullScreen through loadWindowState", () => {
    const userDataPath = makeTempDir();
    saveWindowState(userDataPath, {
      x: 120,
      y: 80,
      width: 1360,
      height: 840,
      isMaximized: false,
      isFullScreen: true,
    });

    const loaded = loadWindowState({
      userDataPath,
      getWorkArea: getFullHdWorkArea,
    });

    expect(loaded).toStrictEqual({
      x: 120,
      y: 80,
      width: 1360,
      height: 840,
      isMaximized: false,
      isFullScreen: true,
    });
  });

  it("persists and resolves shell themeSource + custom backgroundColor polarity safely", () => {
    const userDataPath = makeTempDir();
    const corruptDir = makeTempDir();
    const warn = vi.fn<(...args: unknown[]) => void>();
    fs.writeFileSync(resolveShellPrefsPath(corruptDir), "{invalid");

    const missing = loadShellPrefs(userDataPath);
    const corrupt = loadShellPrefs(corruptDir, { warn });

    saveShellPrefs(userDataPath, {
      themeSource: "system",
      backgroundColor: "#1a1b26",
      backgroundPolarity: "dark",
    });
    const loaded = loadShellPrefs(userDataPath);

    expect({
      missing,
      corrupt,
      warnCount: warn.mock.calls.length,
      loaded,
      darkBackground: resolveShellBackgroundColor(loaded, true),
      lightFallbackWhenPolarityFlips: resolveShellBackgroundColor(
        loaded,
        false
      ),
    }).toStrictEqual({
      missing: { themeSource: "system" },
      corrupt: { themeSource: "system" },
      warnCount: 1,
      loaded: {
        themeSource: "system",
        backgroundColor: "#1a1b26",
        backgroundPolarity: "dark",
      },
      darkBackground: "#1a1b26",
      lightFallbackWhenPolarityFlips: "#ffffff",
    });
  });
});
