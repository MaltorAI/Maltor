import { setTimeout as delay } from "node:timers/promises";

import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  createDesktopUpdater,
  DEFAULT_UPDATER_ENDPOINTS,
  isDeveloperIdCodesignOutput,
  resolveUpdaterEndpoints,
} from "./updater";

type Listener = (...args: unknown[]) => void;

class FakeAutoUpdater {
  autoDownload = false;
  autoInstallOnAppQuit = true;
  logger: unknown = null;
  currentVersion = { version: "0.1.0" };
  setFeedURL = vi.fn<(options: unknown) => void>();
  checkForUpdates = vi.fn<
    () => Promise<{
      updateInfo: { version: string };
      downloadPromise?: Promise<string[]>;
    } | null>
  >();
  quitAndInstall = vi.fn<() => void>();
  private readonly listeners = new Map<string, Listener[]>();

  on(event: string, listener: Listener): this {
    const existing = this.listeners.get(event) ?? [];
    existing.push(listener);
    this.listeners.set(event, existing);
    return this;
  }

  listenerCount(event: string): number {
    return (this.listeners.get(event) ?? []).length;
  }

  emit(event: string, ...args: unknown[]): void {
    for (const listener of this.listeners.get(event) ?? []) {
      listener(...args);
    }
  }
}

const mockState = vi.hoisted(() => ({
  updater: null as FakeAutoUpdater | null,
  appVersion: "0.1.0",
}));

// Electron's runtime module cannot be imported in Node Vitest, and partial fakes avoid stubbing unused members.
// oxlint-disable-next-line vitest/prefer-import-in-mock
vi.mock("electron", () => ({
  app: {
    getVersion: () => mockState.appVersion,
  },
}));

// Partial `autoUpdater` fake avoids instantiating platform-specific electron-updater subclasses in Node Vitest.
// oxlint-disable-next-line vitest/prefer-import-in-mock
vi.mock("electron-updater", () => ({
  get autoUpdater() {
    if (mockState.updater === null) {
      throw new Error("FakeAutoUpdater not initialized");
    }
    return mockState.updater;
  },
}));

const createNoopAsyncMock = () =>
  vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
const createOpenExternalMock = () =>
  vi.fn<(url: string) => Promise<void>>().mockResolvedValue(undefined);
const createShowDialogMock = () =>
  vi.fn<(...args: unknown[]) => Promise<number>>().mockResolvedValue(0);

const requestInputToUrl = (input: Parameters<typeof fetch>[0]): string => {
  if (typeof input === "string") {
    return input;
  }
  if (input instanceof URL) {
    return input.toString();
  }
  return input.url;
};

describe("updater endpoint resolution", () => {
  it("returns default HTTPS endpoints when rawEnv is omitted or blank", () => {
    expect(resolveUpdaterEndpoints(undefined)).toStrictEqual([
      ...DEFAULT_UPDATER_ENDPOINTS,
    ]);
    expect(resolveUpdaterEndpoints(null)).toStrictEqual([
      ...DEFAULT_UPDATER_ENDPOINTS,
    ]);
    expect(resolveUpdaterEndpoints("   ")).toStrictEqual([
      ...DEFAULT_UPDATER_ENDPOINTS,
    ]);
  });

  it("parses comma and whitespace separated HTTPS endpoints and deduplicates", () => {
    const resolved = resolveUpdaterEndpoints(
      "https://updates.example.com/a, https://mirror.example.com/b\nhttps://updates.example.com/a/"
    );
    expect(resolved).toStrictEqual([
      "https://updates.example.com/a",
      "https://mirror.example.com/b",
    ]);
  });

  it.each([
    ["http non-TLS", "http://updates.example.com"],
    ["file scheme", "file:///tmp/updates"],
    ["embedded credentials", "https://user:pass@updates.example.com"],
    ["empty credentials @", "https://@updates.example.com"],
    ["control char", "https://updates.example.com/\u0007bad"],
    ["oversized >2048", `https://updates.example.com/${"a".repeat(2048)}`],
    [
      "more than 8 unique",
      Array.from({ length: 9 }, (_, i) => `https://u${i}.example.com`).join(
        ","
      ),
    ],
    ["only commas", ",,, ,"],
  ])("throws fail-closed on invalid endpoint override (%s)", (_label, raw) => {
    expect(() => resolveUpdaterEndpoints(raw)).toThrow(/endpoint/iu);
  });
});

describe("desktop updater lifecycle", () => {
  beforeEach(() => {
    mockState.updater = new FakeAutoUpdater();
    mockState.appVersion = "0.1.0";
  });

  it("stays idle in unpackaged development builds without contacting remote endpoints", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const updater = createDesktopUpdater({
      isPackaged: false,
      platform: "darwin",
      isCodeSigned: false,
      env: {},
      hasBlockingWork: () => false,
      beforeQuitAndInstall: createNoopAsyncMock(),
      openExternal: createOpenExternalMock(),
      showDialog: createShowDialogMock(),
      fetchImpl,
    });

    const status = await updater.checkForUpdates();
    expect(status.state).toBe("idle");
    expect(fetchImpl).not.toHaveBeenCalled();
    await expect(updater.requestInstallAndRestart()).resolves.toBeFalsy();
  });

  it("degrades gracefully on unsigned macOS via HTTPS latest-mac.yml check and openExternal prompt", async () => {
    const openExternal = createOpenExternalMock();
    const showDialog = createShowDialogMock();
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(
          [
            "version: 0.2.0",
            "path: Maltor-0.2.0-arm64.dmg",
            "sha512: abcdef",
          ].join("\n"),
          { status: 200 }
        )
      );

    const updater = createDesktopUpdater({
      isPackaged: true,
      platform: "darwin",
      isCodeSigned: false,
      env: { MALTOR_UPDATER_ENDPOINTS: "https://releases.maltorai.com" },
      hasBlockingWork: () => false,
      beforeQuitAndInstall: createNoopAsyncMock(),
      openExternal,
      showDialog,
      fetchImpl,
    });

    const status = await updater.checkForUpdates({ interactive: true });
    expect({
      state: status.state,
      version: status.version,
      downloadUrl: status.downloadUrl,
    }).toStrictEqual({
      state: "unsupported-unsigned",
      version: "0.2.0",
      downloadUrl: "https://releases.maltorai.com/Maltor-0.2.0-arm64.dmg",
    });
    expect(showDialog).toHaveBeenCalledOnce();
    expect(openExternal).toHaveBeenCalledWith(
      "https://releases.maltorai.com/Maltor-0.2.0-arm64.dmg"
    );
    await expect(updater.requestInstallAndRestart()).resolves.toBeFalsy();
    expect(mockState.updater?.quitAndInstall).not.toHaveBeenCalled();
  });

  it("configures electron-updater with autoDownload=true and autoInstallOnAppQuit=false", async () => {
    const fake = mockState.updater;
    if (fake === null) {
      throw new Error("Expected fake updater");
    }
    fake.checkForUpdates.mockImplementation(async () => {
      fake.emit("checking-for-update");
      fake.emit("update-available", { version: "0.3.0" });
      fake.emit("download-progress", { percent: 50 });
      fake.emit("update-downloaded", { version: "0.3.0" });
      return await Promise.resolve({ updateInfo: { version: "0.3.0" } });
    });

    const updater = createDesktopUpdater({
      isPackaged: true,
      platform: "darwin",
      isCodeSigned: true,
      env: { MALTOR_UPDATER_ENDPOINTS: "https://releases.maltorai.com" },
      hasBlockingWork: () => false,
      beforeQuitAndInstall: createNoopAsyncMock(),
      openExternal: createOpenExternalMock(),
      showDialog: createShowDialogMock(),
    });

    const status = await updater.checkForUpdates();
    expect({
      autoDownload: fake.autoDownload,
      autoInstallOnAppQuit: fake.autoInstallOnAppQuit,
      status,
      currentStatus: updater.getStatus(),
    }).toStrictEqual({
      autoDownload: true,
      autoInstallOnAppQuit: false,
      status: { state: "downloaded", version: "0.3.0" },
      currentStatus: { state: "downloaded", version: "0.3.0" },
    });
    expect(fake.setFeedURL).toHaveBeenCalledWith({
      provider: "generic",
      url: "https://releases.maltorai.com",
    });
  });

  it("guards requestInstallAndRestart when blocking work is active and runs beforeQuitAndInstall first", async () => {
    const events: string[] = [];
    const fake = mockState.updater;
    if (fake === null) {
      throw new Error("Expected fake updater");
    }
    fake.checkForUpdates.mockImplementation(async () => {
      fake.emit("update-downloaded", { version: "0.3.0" });
      return await Promise.resolve({ updateInfo: { version: "0.3.0" } });
    });
    fake.quitAndInstall.mockImplementation(() => {
      events.push("quitAndInstall");
    });

    let blocking = true;
    const beforeQuitAndInstall = vi.fn<() => Promise<void>>(async () => {
      await Promise.resolve();
      events.push("beforeQuitAndInstall");
    });
    const showDialog = vi
      .fn<(...args: unknown[]) => Promise<number>>()
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(0);

    const updater = createDesktopUpdater({
      isPackaged: true,
      platform: "darwin",
      isCodeSigned: true,
      env: { MALTOR_UPDATER_ENDPOINTS: "https://releases.maltorai.com" },
      hasBlockingWork: () => blocking,
      beforeQuitAndInstall,
      openExternal: createOpenExternalMock(),
      showDialog,
    });

    await updater.checkForUpdates();

    // Declining confirmation while blocking work is active aborts install.
    await expect(updater.requestInstallAndRestart()).resolves.toBeFalsy();
    expect(events).toStrictEqual([]);

    // Confirming calls beforeQuitAndInstall strictly BEFORE quitAndInstall.
    await expect(updater.requestInstallAndRestart()).resolves.toBeTruthy();
    expect(events).toStrictEqual(["beforeQuitAndInstall", "quitAndInstall"]);

    // When no blocking work is active, skips confirmation dialog.
    blocking = false;
    events.length = 0;
    await expect(updater.requestInstallAndRestart()).resolves.toBeTruthy();
  });

  it("fails closed into error state on invalid MALTOR_UPDATER_ENDPOINTS without making network requests", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const updater = createDesktopUpdater({
      isPackaged: true,
      platform: "darwin",
      isCodeSigned: false,
      env: { MALTOR_UPDATER_ENDPOINTS: "http://insecure.example.com" },
      hasBlockingWork: () => false,
      beforeQuitAndInstall: createNoopAsyncMock(),
      openExternal: createOpenExternalMock(),
      showDialog: createShowDialogMock(),
      fetchImpl,
    });

    const status = await updater.checkForUpdates();
    expect(status.state).toBe("error");
    expect(status.message).toMatch(/https/iu);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("awaits async downloadPromise before interactive install prompt and preserves downloaded state on subsequent interactive checks", async () => {
    const fake = mockState.updater;
    if (fake === null) {
      throw new Error("Expected fake updater");
    }

    const events: string[] = [];
    fake.checkForUpdates.mockImplementation(async () => {
      fake.emit("checking-for-update");
      fake.emit("update-available", { version: "0.4.0" });
      const downloadPromise = (async (): Promise<string[]> => {
        await delay(15);
        fake.emit("download-progress", { percent: 100 });
        fake.emit("update-downloaded", { version: "0.4.0" });
        return ["/tmp/Maltor-0.4.0.dmg"];
      })();
      return await Promise.resolve({
        updateInfo: { version: "0.4.0" },
        downloadPromise,
      });
    });
    fake.quitAndInstall.mockImplementation(() => {
      events.push("quitAndInstall");
    });

    const beforeQuitAndInstall = vi.fn<() => Promise<void>>(async () => {
      await Promise.resolve();
      events.push("beforeQuitAndInstall");
    });
    // First interactive check: user chooses "Later" (1).
    // Second interactive check (already downloaded): user chooses "Install and Restart" (0), then confirms blocking-work warning (0).
    const showDialog = vi
      .fn<(...args: unknown[]) => Promise<number>>()
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce(0);

    const updater = createDesktopUpdater({
      isPackaged: true,
      platform: "darwin",
      isCodeSigned: true,
      env: { MALTOR_UPDATER_ENDPOINTS: "https://releases.maltorai.com" },
      hasBlockingWork: () => true,
      beforeQuitAndInstall,
      openExternal: createOpenExternalMock(),
      showDialog,
    });

    const firstStatus = await updater.checkForUpdates({ interactive: true });
    expect({
      firstStatus,
      dialogCalls: showDialog.mock.calls.length,
      events: [...events],
    }).toStrictEqual({
      firstStatus: { state: "downloaded", version: "0.4.0" },
      dialogCalls: 1,
      events: [],
    });

    // Re-invoking interactive check when already downloaded must NOT wipe state or re-run autoUpdater.checkForUpdates().
    const secondStatus = await updater.checkForUpdates({ interactive: true });
    expect({
      secondStatus,
      checkCalls: fake.checkForUpdates.mock.calls.length,
      dialogCalls: showDialog.mock.calls.length,
      events,
    }).toStrictEqual({
      secondStatus: { state: "downloaded", version: "0.4.0" },
      checkCalls: 1,
      dialogCalls: 3,
      events: ["beforeQuitAndInstall", "quitAndInstall"],
    });
  });

  it("deduplicates concurrent checkForUpdates() and requestInstallAndRestart() calls without attaching duplicate listeners", async () => {
    const fake = mockState.updater;
    if (fake === null) {
      throw new Error("Expected fake updater");
    }

    const downloadGate = Promise.withResolvers<string[]>();
    fake.checkForUpdates.mockImplementation(async () => {
      fake.emit("checking-for-update");
      fake.emit("update-available", { version: "0.5.0" });
      return await Promise.resolve({
        updateInfo: { version: "0.5.0" },
        downloadPromise: downloadGate.promise,
      });
    });

    const dialogGate = Promise.withResolvers<number>();
    const showDialog = vi.fn<(...args: unknown[]) => Promise<number>>(
      async () => await dialogGate.promise
    );
    const beforeQuitAndInstall = createNoopAsyncMock();

    const updater = createDesktopUpdater({
      isPackaged: true,
      platform: "darwin",
      isCodeSigned: true,
      env: { MALTOR_UPDATER_ENDPOINTS: "https://releases.maltorai.com" },
      hasBlockingWork: () => true,
      beforeQuitAndInstall,
      openExternal: createOpenExternalMock(),
      showDialog,
    });

    const checkA = updater.checkForUpdates();
    const checkB = updater.checkForUpdates();
    await delay(10);
    fake.emit("update-downloaded", { version: "0.5.0" });
    downloadGate.resolve(["/tmp/Maltor-0.5.0.dmg"]);

    const [statusA, statusB] = await Promise.all([checkA, checkB]);
    expect({
      statusA,
      statusB,
      checkCalls: fake.checkForUpdates.mock.calls.length,
      listenerCount: fake.listenerCount("update-downloaded"),
    }).toStrictEqual({
      statusA: { state: "downloaded", version: "0.5.0" },
      statusB: { state: "downloaded", version: "0.5.0" },
      checkCalls: 1,
      listenerCount: 1,
    });

    const installA = updater.requestInstallAndRestart();
    const installB = updater.requestInstallAndRestart();
    await delay(10);
    dialogGate.resolve(0);
    const [resA, resB] = await Promise.all([installA, installB]);
    expect({
      resA,
      resB,
      dialogCalls: showDialog.mock.calls.length,
      beforeQuitCalls: beforeQuitAndInstall.mock.calls.length,
      quitAndInstallCalls: fake.quitAndInstall.mock.calls.length,
    }).toStrictEqual({
      resA: true,
      resB: true,
      dialogCalls: 1,
      beforeQuitCalls: 1,
      quitAndInstallCalls: 1,
    });
  });

  it("auto-probes macOS code signing once when isCodeSigned is omitted and degrades safely when unsigned", async () => {
    const probeCodeSigned = vi
      .fn<() => Promise<boolean>>()
      .mockResolvedValue(false);
    const fetchImpl = vi.fn<typeof fetch>(
      async () =>
        await Promise.resolve(
          new Response("version: 0.2.0\npath: Maltor-0.2.0-arm64.dmg\n", {
            status: 200,
          })
        )
    );
    const openExternal = createOpenExternalMock();
    const showDialog = createShowDialogMock().mockResolvedValue(1);

    const updater = createDesktopUpdater({
      isPackaged: true,
      platform: "darwin",
      env: { MALTOR_UPDATER_ENDPOINTS: "https://releases.maltorai.com" },
      probeCodeSigned,
      hasBlockingWork: () => false,
      beforeQuitAndInstall: createNoopAsyncMock(),
      openExternal,
      showDialog,
      fetchImpl,
    });

    const first = await updater.checkForUpdates();
    const second = await updater.checkForUpdates();
    expect({
      firstState: first.state,
      secondState: second.state,
      probeCalls: probeCodeSigned.mock.calls.length,
      autoUpdaterCalls: mockState.updater?.checkForUpdates.mock.calls.length,
    }).toStrictEqual({
      firstState: "unsupported-unsigned",
      secondState: "unsupported-unsigned",
      probeCalls: 1,
      autoUpdaterCalls: 0,
    });
  });

  it("rejects HTTPS-to-HTTP redirect downgrades and aborts oversized manifest streams incrementally", async () => {
    const fetchedUrls: string[] = [];
    const downgradeFetch = vi.fn<typeof fetch>(async (input, init) => {
      fetchedUrls.push(requestInputToUrl(input));
      expect(init?.redirect).toBe("manual");
      return await Promise.resolve(
        new Response(null, {
          status: 302,
          headers: { location: "http://evil.example.com/latest-mac.yml" },
        })
      );
    });

    const downgradeUpdater = createDesktopUpdater({
      isPackaged: true,
      platform: "darwin",
      isCodeSigned: false,
      env: { MALTOR_UPDATER_ENDPOINTS: "https://releases.maltorai.com" },
      hasBlockingWork: () => false,
      beforeQuitAndInstall: createNoopAsyncMock(),
      openExternal: createOpenExternalMock(),
      showDialog: createShowDialogMock(),
      fetchImpl: downgradeFetch,
    });

    const downgradeStatus = await downgradeUpdater.checkForUpdates();
    expect({
      state: downgradeStatus.state,
      isRedirectError: /https|redirect/iu.test(downgradeStatus.message ?? ""),
      fetchedUrls,
    }).toStrictEqual({
      state: "error",
      isRedirectError: true,
      fetchedUrls: ["https://releases.maltorai.com/latest-mac.yml"],
    });

    // Streaming oversized manifest must cancel the reader before pulling unbounded chunks.
    let pulledChunks = 0;
    let streamCancelled = false;
    const oversizedStream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulledChunks += 1;
        controller.enqueue(new Uint8Array(65_536));
        if (pulledChunks >= 20) {
          controller.close();
        }
      },
      cancel() {
        streamCancelled = true;
      },
    });
    const oversizedFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(oversizedStream, { status: 200 }));

    const oversizedUpdater = createDesktopUpdater({
      isPackaged: true,
      platform: "darwin",
      isCodeSigned: false,
      env: { MALTOR_UPDATER_ENDPOINTS: "https://releases.maltorai.com" },
      hasBlockingWork: () => false,
      beforeQuitAndInstall: createNoopAsyncMock(),
      openExternal: createOpenExternalMock(),
      showDialog: createShowDialogMock(),
      fetchImpl: oversizedFetch,
    });

    const oversizedStatus = await oversizedUpdater.checkForUpdates();
    expect({
      state: oversizedStatus.state,
      streamCancelled,
      pulledBounded: pulledChunks <= 6,
    }).toStrictEqual({
      state: "error",
      streamCancelled: true,
      pulledBounded: true,
    });
  });

  it.each([
    {
      label: "flat GitHub multi-arch on arm64",
      arch: "arm64",
      endpoint: "https://github.com/MaltorAI/Maltor/releases/latest/download",
      yaml: [
        "version: 0.2.0",
        "files:",
        "  - url: Maltor_0.2.0_x64.zip",
        "    sha512: x64sha",
        "  - url: Maltor_0.2.0_arm64.zip",
        "    sha512: arm64sha",
        "path: Maltor_0.2.0_x64.zip",
      ].join("\n"),
      expectedUrl:
        "https://github.com/MaltorAI/Maltor/releases/latest/download/Maltor_0.2.0_arm64.zip",
    },
    {
      label: "flat GitHub multi-arch on x64 ignores arm64 top-level path",
      arch: "x64",
      endpoint: "https://github.com/MaltorAI/Maltor/releases/latest/download",
      yaml: [
        "version: 0.2.0",
        "files:",
        "  - url: Maltor_0.2.0_arm64.zip",
        "    sha512: arm64sha",
        "  - url: Maltor_0.2.0_x64.zip",
        "    sha512: x64sha",
        "path: Maltor_0.2.0_arm64.zip",
      ].join("\n"),
      expectedUrl:
        "https://github.com/MaltorAI/Maltor/releases/latest/download/Maltor_0.2.0_x64.zip",
    },
    {
      label: "tag-prefixed R2 multi-arch on arm64",
      arch: "arm64",
      endpoint: "https://releases.maltorai.com",
      yaml: [
        "version: 0.2.0",
        "files:",
        "  - url: v0.2.0/Maltor_0.2.0_x64.zip",
        "  - url: v0.2.0/Maltor_0.2.0_arm64.zip",
        "path: v0.2.0/Maltor_0.2.0_arm64.zip",
      ].join("\n"),
      expectedUrl:
        "https://releases.maltorai.com/v0.2.0/Maltor_0.2.0_arm64.zip",
    },
    {
      label: "tag-prefixed R2 multi-arch on x64",
      arch: "x64",
      endpoint: "https://releases.maltorai.com",
      yaml: [
        "version: 0.2.0",
        "files:",
        "  - url: v0.2.0/Maltor_0.2.0_arm64.zip",
        "  - url: v0.2.0/Maltor_0.2.0_x64.zip",
        "path: v0.2.0/Maltor_0.2.0_arm64.zip",
      ].join("\n"),
      expectedUrl: "https://releases.maltorai.com/v0.2.0/Maltor_0.2.0_x64.zip",
    },
    {
      label: "arm64-only manifest on x64 never serves arm64 zip",
      arch: "x64",
      endpoint: "https://releases.maltorai.com",
      yaml: [
        "version: 0.2.0",
        "files:",
        "  - url: v0.2.0/Maltor_0.2.0_arm64.zip",
        "path: v0.2.0/Maltor_0.2.0_arm64.zip",
      ].join("\n"),
      expectedUrl: "https://releases.maltorai.com",
    },
    {
      label: "x64-only manifest on arm64 falls back to first entry",
      arch: "arm64",
      endpoint: "https://releases.maltorai.com",
      yaml: [
        "version: 0.2.0",
        "files:",
        "  - url: v0.2.0/Maltor_0.2.0_x64.zip",
        "path: v0.2.0/Maltor_0.2.0_x64.zip",
      ].join("\n"),
      expectedUrl: "https://releases.maltorai.com/v0.2.0/Maltor_0.2.0_x64.zip",
    },
    {
      label: "already percent-encoded path is not double-encoded",
      arch: "arm64",
      endpoint: "https://releases.maltorai.com",
      yaml: [
        "version: 0.2.0",
        "files:",
        "  - url: v0.2.0/Maltor%200.2.0%2B1_arm64.zip",
      ].join("\n"),
      expectedUrl:
        "https://releases.maltorai.com/v0.2.0/Maltor%200.2.0%2B1_arm64.zip",
    },
    {
      label: "raw spaces and special chars in path are encoded once",
      arch: "x64",
      endpoint: "https://releases.maltorai.com",
      yaml: [
        "version: 0.2.0",
        "files:",
        "  - url: v0.2.0/Maltor 0.2.0#1_x64.zip",
      ].join("\n"),
      expectedUrl:
        "https://releases.maltorai.com/v0.2.0/Maltor%200.2.0%231_x64.zip",
    },
  ])(
    "selects architecture-appropriate download URL without double-encoding ($label)",
    async ({ arch, endpoint, yaml, expectedUrl }) => {
      const openExternal = createOpenExternalMock();
      const showDialog = createShowDialogMock();
      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response(yaml, { status: 200 }));

      const updater = createDesktopUpdater({
        isPackaged: true,
        platform: "darwin",
        arch,
        isCodeSigned: false,
        env: { MALTOR_UPDATER_ENDPOINTS: endpoint },
        hasBlockingWork: () => false,
        beforeQuitAndInstall: createNoopAsyncMock(),
        openExternal,
        showDialog,
        fetchImpl,
      });

      const status = await updater.checkForUpdates();
      expect({
        state: status.state,
        downloadUrl: status.downloadUrl,
      }).toStrictEqual({
        state: "unsupported-unsigned",
        downloadUrl: expectedUrl,
      });
      expect(openExternal).toHaveBeenCalledWith(expectedUrl);
    }
  );
});

describe("codesign Developer ID classification", () => {
  it.each([
    {
      label: "ad-hoc signed arm64 app bundle",
      stderr: [
        "Executable=/Applications/Maltor.app/Contents/MacOS/Maltor",
        "CodeDirectory v=20400 size=420 flags=0x2(adhoc) hashes=7+2 location=embedded",
        "Signature=adhoc",
        "TeamIdentifier=not set",
      ].join("\n"),
      expected: false,
    },
    {
      label: "Signature=adhoc even with TeamIdentifier present",
      stderr: ["Signature=adhoc", "TeamIdentifier=ABCDE12345"].join("\n"),
      expected: false,
    },
    {
      label: "TeamIdentifier=not set without adhoc marker",
      stderr: [
        "Signature size=4442",
        "Info.plist entries=34",
        "TeamIdentifier=not set",
      ].join("\n"),
      expected: false,
    },
    {
      label: "empty or missing metadata",
      stderr: "",
      expected: false,
    },
    {
      label: "valid Developer ID codesign -dv output",
      stderr: [
        "Executable=/Applications/Maltor.app/Contents/MacOS/Maltor",
        "Identifier=com.maltorai.desktop",
        "CodeDirectory v=20500 size=512 flags=0x10000(runtime) hashes=10+2 location=embedded",
        "Signature size=8974",
        "Timestamp=Dec 28, 2025 at 7:29:44 PM",
        "Info.plist entries=32",
        "TeamIdentifier=Y28UF294S5",
      ].join("\n"),
      expected: true,
    },
  ])("classifies $label as expected=$expected", ({ stderr, expected }) => {
    expect(isDeveloperIdCodesignOutput(stderr)).toBe(expected);
  });
});
