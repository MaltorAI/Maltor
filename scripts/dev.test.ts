import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  buildDesktopDevEnv,
  formatReadyBanner,
  resolveCfg,
  resolveMaltordBinaryPath,
} from "./dev.mjs";

const tempDirs: string[] = [];

const makeTempDir = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "maltor-dev-launcher-"));
  tempDirs.push(dir);
  return dir;
};

describe("scripts/dev.mjs desktop launcher helpers", () => {
  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  describe(resolveCfg, () => {
    it("uses default loopback ports and ~/.maltor-dev outside a worktree", () => {
      const root = makeTempDir();
      const cfg = resolveCfg("desktop", {}, { root, isWorktree: false });

      expect(cfg).toStrictEqual({
        mode: "desktop",
        host: "127.0.0.1",
        dPort: 14_310,
        wPort: 5173,
        offset: 0,
        wt: undefined,
        dataDir: path.join(os.homedir(), ".maltor-dev"),
        origins: "http://127.0.0.1:5173,http://localhost:5173",
      });
    });

    it("isolates ports and dataDir deterministically for a secondary git worktree", () => {
      const root = makeTempDir();
      const first = resolveCfg("desktop", {}, { root, isWorktree: true });
      const second = resolveCfg("desktop", {}, { root, isWorktree: true });

      expect(first).toStrictEqual(second);
      expect(first.wt).toMatch(/^[0-9a-f]{8}$/u);
      expect(first.offset).toBeGreaterThanOrEqual(1);
      expect(first.offset).toBeLessThanOrEqual(2000);
      expect({
        dPort: first.dPort,
        wPort: first.wPort,
        dataDir: first.dataDir,
      }).toStrictEqual({
        dPort: 14_310 + first.offset,
        wPort: 5173 + first.offset,
        dataDir: path.join(
          os.homedir(),
          ".maltor-dev",
          "worktrees",
          first.wt ?? ""
        ),
      });
    });

    it("respects custom env overrides and disables automatic worktree isolation", () => {
      const root = makeTempDir();
      const customDir = path.join(root, "custom-data");
      const cfg = resolveCfg(
        "desktop",
        {
          MALTOR_HOST: "localhost",
          MALTOR_PORT: "15555",
          MALTOR_WEB_PORT: "6123",
          MALTOR_DATA_DIR: customDir,
          MALTOR_ALLOWED_ORIGINS:
            "http://127.0.0.1:9999, http://localhost:6123",
        },
        { root, isWorktree: true }
      );

      expect(cfg).toStrictEqual({
        mode: "desktop",
        host: "127.0.0.1",
        dPort: 15_555,
        wPort: 6123,
        dataDir: path.resolve(customDir),
        wt: undefined,
        offset: 0,
        origins:
          "http://127.0.0.1:6123,http://localhost:6123,http://127.0.0.1:9999",
      });
    });

    it.each([
      { mode: "desktop" as const, rawHost: "localhost", expected: "127.0.0.1" },
      { mode: "desktop" as const, rawHost: "0.0.0.0", expected: "127.0.0.1" },
      {
        mode: "desktop" as const,
        rawHost: "192.168.1.10",
        expected: "127.0.0.1",
      },
      { mode: "desktop" as const, rawHost: "::1", expected: "::1" },
      { mode: "desktop" as const, rawHost: "[::1]", expected: "::1" },
      { mode: "web" as const, rawHost: "localhost", expected: "localhost" },
      { mode: "web" as const, rawHost: "0.0.0.0", expected: "0.0.0.0" },
    ])(
      "resolves $mode mode MALTOR_HOST=$rawHost to host=$expected",
      ({ mode, rawHost, expected }) => {
        const root = makeTempDir();
        const cfg = resolveCfg(
          mode,
          { MALTOR_HOST: rawHost },
          { root, isWorktree: false }
        );
        expect(cfg.host).toBe(expected);
      }
    );

    it.each([
      {
        label: "non-numeric MALTOR_PORT",
        env: { MALTOR_PORT: "abc" },
        expected: /Invalid MALTOR_PORT/u,
      },
      {
        label: "out-of-range MALTOR_PORT",
        env: { MALTOR_PORT: "70000" },
        expected: /Invalid MALTOR_PORT/u,
      },
      {
        label: "zero MALTOR_WEB_PORT",
        env: { MALTOR_WEB_PORT: "0" },
        expected: /Invalid MALTOR_WEB_PORT/u,
      },
      {
        label: "negative MALTOR_PORT_OFFSET",
        env: { MALTOR_PORT_OFFSET: "-5" },
        expected: /Invalid MALTOR_PORT_OFFSET/u,
      },
    ])("fails closed on $label", ({ env, expected }) => {
      const root = makeTempDir();
      expect(() =>
        resolveCfg("desktop", env, { root, isWorktree: false })
      ).toThrow(expected);
    });
  });

  describe(resolveMaltordBinaryPath, () => {
    it("resolves explicit MALTOR_DAEMON_BIN override when provided", () => {
      const overridePath = path.join(makeTempDir(), "custom-maltord");
      expect(
        resolveMaltordBinaryPath({ MALTOR_DAEMON_BIN: `  ${overridePath}  ` })
      ).toBe(path.resolve(overridePath));
    });

    it.each([
      { platform: "darwin" as const, binary: "maltord" },
      { platform: "linux" as const, binary: "maltord" },
      { platform: "win32" as const, binary: "maltord.exe" },
    ])(
      "resolves default debug binary $binary on $platform",
      ({ platform, binary }) => {
        const root = path.join(path.sep, "repo");
        expect(resolveMaltordBinaryPath({}, { root, platform })).toBe(
          path.join(root, "target", "debug", binary)
        );
      }
    );
  });

  describe(buildDesktopDevEnv, () => {
    it("sets all required desktop dev env vars, strips ELECTRON_RUN_AS_NODE, and includes Vite origin", () => {
      const baseEnv: NodeJS.ProcessEnv = {
        PATH: "/usr/bin",
        ELECTRON_RUN_AS_NODE: "1",
        MALTOR_DESKTOP_MODE: "production",
      };
      const cfg = {
        mode: "desktop" as const,
        host: "127.0.0.1",
        dPort: 14_400,
        wPort: 5263,
        dataDir: "/tmp/maltor-dev-data",
        origins: "http://localhost:5263",
        wt: "abcd1234",
        offset: 90,
      };
      const webUrl = "http://127.0.0.1:5263";
      const maltordBin = "/repo/target/debug/maltord";

      const deskEnv = buildDesktopDevEnv(baseEnv, cfg, webUrl, maltordBin);

      expect(deskEnv).not.toHaveProperty("ELECTRON_RUN_AS_NODE");
      expect(deskEnv).toStrictEqual({
        PATH: "/usr/bin",
        MALTOR_DESKTOP_MODE: "development",
        MALTOR_DEV_WEB_URL: webUrl,
        MALTOR_DAEMON_BIN: maltordBin,
        MALTOR_HOST: "127.0.0.1",
        MALTOR_PORT: "14400",
        MALTOR_DATA_DIR: "/tmp/maltor-dev-data",
        MALTOR_ALLOWED_ORIGINS: "http://localhost:5263,http://127.0.0.1:5263",
        MALTOR_FORCE_FILE_SECRETS: "1",
      });
      // Must not mutate caller env.
      expect(baseEnv.ELECTRON_RUN_AS_NODE).toBe("1");
    });

    it("deduplicates Vite origin when already present in cfg.origins", () => {
      const cfg = {
        mode: "desktop" as const,
        host: "127.0.0.1",
        dPort: 14_310,
        wPort: 5173,
        dataDir: "/tmp/maltor-dev",
        origins: "http://127.0.0.1:5173,http://localhost:5173",
        wt: undefined,
        offset: 0,
      };

      const deskEnv = buildDesktopDevEnv(
        {},
        cfg,
        "http://127.0.0.1:5173",
        "/repo/target/debug/maltord"
      );

      expect(deskEnv.MALTOR_ALLOWED_ORIGINS?.split(",")).toStrictEqual([
        "http://127.0.0.1:5173",
        "http://localhost:5173",
      ]);
    });
  });

  describe(formatReadyBanner, () => {
    it.each([
      {
        label: "desktop mode with worktree info and zero token leak",
        cfg: {
          mode: "desktop" as const,
          dataDir: "/home/dev/.maltor-dev/worktrees/deadbeef",
          wt: "deadbeef",
          offset: 42,
        },
        webUrl: "http://127.0.0.1:5215",
        daemonUrl: "http://127.0.0.1:14352",
        tokenFile: "",
        mustContain: [
          "Web UI:     http://127.0.0.1:5215",
          "Sidecar:    http://127.0.0.1:14352",
          "Data dir:   /home/dev/.maltor-dev/worktrees/deadbeef",
          "Worktree:   isolated #deadbeef (offset +42)",
        ],
        mustNotContain: ["Embedded:", "Token file:", "Daemon API:"],
      },
      {
        label: "web mode with Daemon API label and token file path",
        cfg: {
          mode: "web" as const,
          dataDir: "/home/dev/.maltor-dev",
          wt: undefined,
          offset: 0,
        },
        webUrl: "http://127.0.0.1:5173",
        daemonUrl: "http://127.0.0.1:14310",
        tokenFile: "/home/dev/.maltor-dev/.dev-token",
        mustContain: [
          "Daemon API: http://127.0.0.1:14310",
          "Token file: /home/dev/.maltor-dev/.dev-token",
        ],
        mustNotContain: ["Sidecar:", "Embedded:", "Worktree:"],
      },
    ])(
      "renders $label",
      ({ cfg, webUrl, daemonUrl, tokenFile, mustContain, mustNotContain }) => {
        const banner = formatReadyBanner(cfg, webUrl, daemonUrl, tokenFile);
        for (const snippet of mustContain) {
          expect(banner).toContain(snippet);
        }
        for (const forbidden of mustNotContain) {
          expect(banner).not.toContain(forbidden);
        }
        expect(banner).not.toMatch(/[0-9a-f]{64}/iu);
      }
    );
  });

  describe("source hygiene", () => {
    it("contains zero Tauri references in scripts/dev.mjs", () => {
      const source = fs.readFileSync(
        path.resolve(import.meta.dirname, "dev.mjs"),
        "utf-8"
      );
      expect(source).not.toMatch(/tauri/iu);
      expect(source).not.toContain("Embedded:");
      expect(source).toContain("import.meta.main");
    });
  });
});
