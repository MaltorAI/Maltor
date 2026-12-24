import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  clampWindowBoundsToWorkArea,
  DEFAULT_WINDOW_HEIGHT,
  DEFAULT_WINDOW_WIDTH,
  loadWindowState,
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

describe("desktop window state persistence", () => {
  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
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
      },
      clampedOversized: {
        x: 0,
        y: 25,
        width: 1280,
        height: 800,
        isMaximized: true,
      },
    });
  });

  it("round-trips saved window bounds through loadWindowState", () => {
    const userDataPath = makeTempDir();
    saveWindowState(userDataPath, {
      x: 120,
      y: 80,
      width: 1360,
      height: 840,
      isMaximized: true,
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
      isMaximized: true,
    });
  });
});
