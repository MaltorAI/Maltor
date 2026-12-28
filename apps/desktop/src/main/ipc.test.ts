import { afterEach, describe, expect, it, vi } from "vitest";

const registeredHandlers = new Map<string, (...args: unknown[]) => unknown>();
const registeredListeners = new Map<string, (...args: unknown[]) => unknown>();

// Electron's runtime module cannot be imported in Node Vitest, and partial `app`/`ipcMain` fakes avoid 100+ unused App members.
// oxlint-disable-next-line vitest/prefer-import-in-mock
vi.mock("electron", () => ({
  app: {
    getLoginItemSettings: vi.fn<() => { openAtLogin: boolean }>(() => ({
      openAtLogin: false,
    })),
    setLoginItemSettings: vi.fn<(options: { openAtLogin: boolean }) => void>(),
  },
  ipcMain: {
    handle: vi.fn<
      (channel: string, handler: (...args: unknown[]) => unknown) => void
    >((channel, handler) => {
      registeredHandlers.set(channel, handler);
    }),
    removeHandler: vi.fn<(channel: string) => void>((channel) => {
      registeredHandlers.delete(channel);
    }),
    on: vi.fn<
      (channel: string, listener: (...args: unknown[]) => unknown) => void
    >((channel, listener) => {
      registeredListeners.set(channel, listener);
    }),
    removeListener: vi.fn<(channel: string) => void>((channel) => {
      registeredListeners.delete(channel);
    }),
  },
  nativeTheme: {
    shouldUseDarkColors: true,
  },
  shell: {
    openExternal: vi.fn<(url: string) => Promise<void>>(async () => {
      await Promise.resolve();
    }),
  },
}));

const { SHELL_IPC_CHANNELS } = await import("../shared/ipc-channels");
const {
  ALLOWED_SHELL_IPC_CHANNELS,
  buildConfirmDialogMessageBoxOptions,
  formatMacDocumentTitle,
  formatNonMacDocumentTitle,
  registerDesktopIpcHandlers,
} = await import("./ipc");

const FORBIDDEN_BUSINESS_VERB_PATTERN =
  /\b(?:thread|project|run|approval|agent|pty|git|sqlite|mcp)\b/iu;

const makeLogger = () => ({
  info: vi.fn<(message: string, meta?: Record<string, unknown>) => void>(),
  warn: vi.fn<(message: string, meta?: Record<string, unknown>) => void>(),
  error: vi.fn<(message: string, meta?: Record<string, unknown>) => void>(),
});

const stubGetCredentials = async () => {
  await Promise.resolve();
  return {
    baseUrl: "http://127.0.0.1:14310",
    token: "test-token",
  };
};

describe("ipc zero-business contract and thin shell helpers", () => {
  let dispose: (() => void) | null = null;

  afterEach(() => {
    dispose?.();
    dispose = null;
    registeredHandlers.clear();
    registeredListeners.clear();
  });

  it("registers only allowlisted shell:* IPC channels and contains zero business verbs", () => {
    const onWindowReady = vi.fn<() => void>();
    dispose = registerDesktopIpcHandlers({
      getCredentials: stubGetCredentials,
      getMainWindow: () => null,
      onSetThemeSource: vi.fn<() => void>(),
      onSyncZoomFactor: vi.fn<() => void>(),
      onWindowReady,
      logger: makeLogger(),
    });

    const allowlist = new Set<string>(ALLOWED_SHELL_IPC_CHANNELS);
    const allRegistered = [
      ...registeredHandlers.keys(),
      ...registeredListeners.keys(),
    ];

    const invalidRegistered = allRegistered.filter(
      (channel) =>
        !channel.startsWith("shell:") ||
        !allowlist.has(channel) ||
        FORBIDDEN_BUSINESS_VERB_PATTERN.test(channel)
    );
    const invalidAllowlisted = ALLOWED_SHELL_IPC_CHANNELS.filter(
      (channel) =>
        !channel.startsWith("shell:") ||
        FORBIDDEN_BUSINESS_VERB_PATTERN.test(channel)
    );

    const readyListener = registeredListeners.get(
      SHELL_IPC_CHANNELS.send.windowReady
    );
    readyListener?.({ senderFrame: { url: "app://maltor/" } });

    expect({
      hasRegistered: allRegistered.length > 0,
      invalidRegistered,
      invalidAllowlisted,
      windowReadyCalls: onWindowReady.mock.calls.length,
    }).toStrictEqual({
      hasRegistered: true,
      invalidRegistered: [],
      invalidAllowlisted: [],
      windowReadyCalls: 1,
    });
  });

  it("rejects unauthorized IPC sender origins fail-closed", async () => {
    const onWindowReady = vi.fn<() => void>();
    const onSyncZoomFactor = vi.fn<() => void>();
    const onReportBeforeQuitStatus = vi.fn<() => void>();
    dispose = registerDesktopIpcHandlers({
      getCredentials: stubGetCredentials,
      getMainWindow: () => null,
      onSetThemeSource: vi.fn<() => void>(),
      onSyncZoomFactor,
      onReportBeforeQuitStatus,
      onWindowReady,
      logger: makeLogger(),
    });

    const credsHandler = registeredHandlers.get(
      "shell:get-local-daemon-credentials"
    );
    await expect(
      credsHandler?.({ senderFrame: { url: "https://evil.example/" } })
    ).rejects.toThrow(/unauthorized/iu);
    await expect(
      credsHandler?.({ senderFrame: { url: "about:blank" } })
    ).rejects.toThrow(/unauthorized/iu);

    registeredListeners.get(SHELL_IPC_CHANNELS.send.windowReady)?.({
      senderFrame: { url: "https://evil.example/" },
    });
    registeredListeners.get(SHELL_IPC_CHANNELS.send.syncZoomFactor)?.(
      { senderFrame: { url: "https://evil.example/" } },
      1.2
    );
    registeredListeners.get(SHELL_IPC_CHANNELS.send.reportBeforeQuitStatus)?.(
      { senderFrame: { url: "https://evil.example/" } },
      { hasBlockingWork: true }
    );

    expect(onWindowReady).not.toHaveBeenCalled();
    expect(onSyncZoomFactor).not.toHaveBeenCalled();
    expect(onReportBeforeQuitStatus).not.toHaveBeenCalled();
  });

  it("formats macOS and non-macOS document titles with edited state cleanly", () => {
    expect({
      macEmpty: formatMacDocumentTitle({}),
      macEditedEmpty: formatMacDocumentTitle({ documentEdited: true }),
      macFile: formatMacDocumentTitle({
        representedFilename: "/tmp/notes/spec.md",
      }),
      macEditedFile: formatMacDocumentTitle({
        representedFilename: "/tmp/notes/spec.md",
        documentEdited: true,
      }),
      nonMacEmpty: formatNonMacDocumentTitle({}),
      nonMacEditedEmpty: formatNonMacDocumentTitle({ documentEdited: true }),
      nonMacEditedFile: formatNonMacDocumentTitle({
        representedFilename: "/tmp/notes/spec.md",
        documentEdited: true,
      }),
    }).toStrictEqual({
      macEmpty: "Maltor",
      macEditedEmpty: "Maltor — Edited",
      macFile: "spec.md",
      macEditedFile: "spec.md — Edited",
      nonMacEmpty: "Maltor",
      nonMacEditedEmpty: "*Maltor",
      nonMacEditedFile: "*spec.md - Maltor",
    });
  });

  it("orders confirm dialog buttons per OS and defaults to cancel for destructive actions", () => {
    const base = {
      title: "Quit Maltor?",
      message: "Active work is running.",
      confirmLabel: "Quit",
      cancelLabel: "Cancel",
      destructive: true,
    } as const;

    const darwin = buildConfirmDialogMessageBoxOptions(base, "darwin");
    const win32 = buildConfirmDialogMessageBoxOptions(base, "win32");
    const linux = buildConfirmDialogMessageBoxOptions(base, "linux");

    expect({
      darwin: {
        buttons: darwin.messageBoxOptions.buttons,
        confirmIndex: darwin.confirmResponseIndex,
        defaultId: darwin.messageBoxOptions.defaultId,
      },
      win32: {
        buttons: win32.messageBoxOptions.buttons,
        confirmIndex: win32.confirmResponseIndex,
        defaultId: win32.messageBoxOptions.defaultId,
      },
      linux: {
        buttons: linux.messageBoxOptions.buttons,
        confirmIndex: linux.confirmResponseIndex,
        defaultId: linux.messageBoxOptions.defaultId,
      },
    }).toStrictEqual({
      darwin: { buttons: ["Quit", "Cancel"], confirmIndex: 0, defaultId: 1 },
      win32: { buttons: ["Quit", "Cancel"], confirmIndex: 0, defaultId: 1 },
      linux: { buttons: ["Cancel", "Quit"], confirmIndex: 1, defaultId: 0 },
    });
  });
});
