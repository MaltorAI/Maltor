import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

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

const expectPosixModes = (dirPath: string, filePath: string): void => {
  if (process.platform === "win32") {
    return;
  }
  expect({
    fileMode: fs.statSync(filePath).mode % 0o1000,
    dirMode: fs.statSync(dirPath).mode % 0o1000,
  }).toStrictEqual({
    fileMode: 0o600,
    dirMode: 0o700,
  });
};

describe("window-state", () => {
  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("enforces 640x480 minimum window bounds and clamps off-screen or oversized rects to workArea", () => {
    expect({ MIN_WINDOW_WIDTH, MIN_WINDOW_HEIGHT }).toStrictEqual({
      MIN_WINDOW_WIDTH: 640,
      MIN_WINDOW_HEIGHT: 480,
    });

    expect([
      clampWindowBoundsToWorkArea(
        {
          x: 10,
          y: 20,
          width: 320,
          height: 200,
          isMaximized: false,
          isFullScreen: false,
        },
        getFullHdWorkArea()
      ),
      clampWindowBoundsToWorkArea(
        {
          x: 3400,
          y: -500,
          width: 1100,
          height: 760,
          isMaximized: false,
        },
        { x: 0, y: 25, width: 1440, height: 875 }
      ),
      clampWindowBoundsToWorkArea(
        {
          x: -200,
          y: 10,
          width: 2400,
          height: 1600,
          isMaximized: true,
          isFullScreen: true,
        },
        { x: 0, y: 25, width: 1280, height: 800 }
      ),
    ]).toStrictEqual([
      {
        x: 10,
        y: 20,
        width: 640,
        height: 480,
        isMaximized: false,
        isFullScreen: false,
      },
      {
        x: 340,
        y: 25,
        width: 1100,
        height: 760,
        isMaximized: false,
        isFullScreen: false,
      },
      {
        x: 0,
        y: 25,
        width: 1280,
        height: 800,
        isMaximized: true,
        isFullScreen: true,
      },
    ]);
  });

  it("falls back to default 1280x820 bounds when window-state.json is missing, corrupt, invalid, oversized, or symlinked", () => {
    const expectedDefault = {
      width: DEFAULT_WINDOW_WIDTH,
      height: DEFAULT_WINDOW_HEIGHT,
      isMaximized: false,
      isFullScreen: false,
    };

    expect(
      loadWindowState({
        userDataPath: makeTempDir(),
        getWorkArea: getFullHdWorkArea,
      })
    ).toStrictEqual(expectedDefault);

    const warn = vi.fn<(...args: unknown[]) => void>();
    const setupInvalid = (setup: (dir: string, filePath: string) => void) => {
      const dir = makeTempDir();
      setup(dir, resolveWindowStatePath(dir));
      return loadWindowState({
        userDataPath: dir,
        getWorkArea: getFullHdWorkArea,
        logger: { warn },
      });
    };

    const results = [
      setupInvalid((_dir, filePath) => {
        fs.writeFileSync(filePath, "{not valid json");
      }),
      setupInvalid((_dir, filePath) => {
        fs.writeFileSync(
          filePath,
          JSON.stringify({ x: "bad", y: 0, width: -5, height: 600 })
        );
      }),
      setupInvalid((_dir, filePath) => {
        fs.writeFileSync(
          filePath,
          JSON.stringify({ padding: "x".repeat(65 * 1024) })
        );
      }),
      setupInvalid((dir, filePath) => {
        const target = path.join(dir, "target.json");
        fs.writeFileSync(
          target,
          JSON.stringify({
            x: 0,
            y: 0,
            width: 1000,
            height: 700,
            isMaximized: false,
          })
        );
        fs.symlinkSync(target, filePath);
      }),
    ];

    expect(results).toStrictEqual([
      expectedDefault,
      expectedDefault,
      expectedDefault,
      expectedDefault,
    ]);
    expect(warn).toHaveBeenCalledTimes(4);
  });

  it("round-trips saved window bounds atomically with 0600 mode including isFullScreen", () => {
    const userDataPath = path.join(makeTempDir(), "profile");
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
    expectPosixModes(userDataPath, resolveWindowStatePath(userDataPath));
  });
});
