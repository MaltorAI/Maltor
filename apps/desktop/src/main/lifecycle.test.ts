import type { DesktopBeforeQuitStatus } from "@maltor/contract/desktop-bridge";
import { describe, expect, it, vi } from "vitest";

import {
  createQuitCoordinator,
  handleMainWindowClose,
  shouldHideWindowOnClose,
} from "./lifecycle";

const noopCleanup = async (): Promise<void> => {
  await Promise.resolve();
};

describe("lifecycle", () => {
  it("hides main window to tray on close unless explicit quit is in progress", () => {
    const hide = vi.fn<() => void>();
    const preventDefault = vi.fn<() => void>();
    const coordinator = createQuitCoordinator({
      cleanup: noopCleanup,
      onExit: vi.fn<(code: number) => void>(),
    });

    handleMainWindowClose({ preventDefault }, { hide }, coordinator);

    expect({
      hideWhenIdle: shouldHideWindowOnClose(false),
      hideWhenQuitting: shouldHideWindowOnClose(true),
      hideWithoutTrayOrDock: shouldHideWindowOnClose(false, false),
      prevented: preventDefault.mock.calls.length,
      hidden: hide.mock.calls.length,
    }).toStrictEqual({
      hideWhenIdle: true,
      hideWhenQuitting: false,
      hideWithoutTrayOrDock: false,
      prevented: 1,
      hidden: 1,
    });
  });

  it("quits cleanly on window close when neither tray nor Dock is available", async () => {
    const cleanup = vi.fn<() => Promise<void>>(noopCleanup);
    const onExit = vi.fn<(code: number) => void>();
    const hide = vi.fn<() => void>();
    const preventDefault = vi.fn<() => void>();
    const coordinator = createQuitCoordinator({ cleanup, onExit });

    handleMainWindowClose({ preventDefault }, { hide }, coordinator, {
      canStayInBackground: false,
    });
    await coordinator.runCleanup();
    await Promise.resolve();

    expect({
      prevented: preventDefault.mock.calls.length,
      hidden: hide.mock.calls.length,
      cleanupCalls: cleanup.mock.calls.length,
      exitArgs: onExit.mock.calls,
    }).toStrictEqual({
      prevented: 1,
      hidden: 0,
      cleanupCalls: 1,
      exitArgs: [[0]],
    });
  });

  it("prompts confirmation when hasBlockingWork is true and aborts quit when cancelled", async () => {
    const cleanup = vi.fn<() => Promise<void>>(noopCleanup);
    const onExit = vi.fn<(code: number) => void>();
    const confirmQuit = vi.fn<
      (status: DesktopBeforeQuitStatus) => Promise<boolean>
    >(async () => {
      await Promise.resolve();
      return false;
    });
    const coordinator = createQuitCoordinator({
      cleanup,
      onExit,
      confirmQuit,
    });

    coordinator.setBeforeQuitStatus({
      hasBlockingWork: true,
      reason: "2 agents are running",
    });

    const approved = await coordinator.requestQuit();
    expect({
      approved,
      isQuitting: coordinator.isQuitting(),
      confirmCalls: confirmQuit.mock.calls,
      cleanupCalls: cleanup.mock.calls.length,
      exitCalls: onExit.mock.calls.length,
    }).toStrictEqual({
      approved: false,
      isQuitting: false,
      confirmCalls: [
        [{ hasBlockingWork: true, reason: "2 agents are running" }],
      ],
      cleanupCalls: 0,
      exitCalls: 0,
    });
  });

  it("deduplicates concurrent quit requests and allows window close after approval", async () => {
    const deferred = Promise.withResolvers<boolean>();
    const confirmQuit = vi.fn<
      (status: DesktopBeforeQuitStatus) => Promise<boolean>
    >(async () => await deferred.promise);
    const cleanup = vi.fn<() => Promise<void>>(noopCleanup);
    const onExit = vi.fn<(code: number) => void>();
    const coordinator = createQuitCoordinator({
      cleanup,
      onExit,
      confirmQuit,
    });
    coordinator.setBeforeQuitStatus({ hasBlockingWork: true });

    const first = coordinator.requestQuit();
    const second = coordinator.requestQuit();
    deferred.resolve(true);

    const results = await Promise.all([first, second]);
    await coordinator.runCleanup();

    const preventDefault = vi.fn<() => void>();
    const hide = vi.fn<() => void>();
    handleMainWindowClose({ preventDefault }, { hide }, coordinator);

    expect({
      results,
      confirmCalls: confirmQuit.mock.calls.length,
      cleanupCalls: cleanup.mock.calls.length,
      exitArgs: onExit.mock.calls,
      isQuitting: coordinator.isQuitting(),
      isCleanupCompleted: coordinator.isCleanupCompleted(),
      preventedAfterQuit: preventDefault.mock.calls.length,
      hiddenAfterQuit: hide.mock.calls.length,
    }).toStrictEqual({
      results: [true, true],
      confirmCalls: 1,
      cleanupCalls: 1,
      exitArgs: [[0]],
      isQuitting: true,
      isCleanupCompleted: true,
      preventedAfterQuit: 0,
      hiddenAfterQuit: 0,
    });
  });

  it("prevents default on before-quit until cleanup completes and handles POSIX signals immediately", async () => {
    const cleanup = vi.fn<() => Promise<void>>(noopCleanup);
    const onExit = vi.fn<(code: number) => void>();
    const onSignal = vi.fn<(reason: string) => void>();
    const coordinator = createQuitCoordinator({ cleanup, onExit, onSignal });

    const beforeQuitEvent = { preventDefault: vi.fn<() => void>() };
    coordinator.handleBeforeQuit(beforeQuitEvent);

    await coordinator.runCleanup();
    await Promise.resolve();
    const afterCleanupEvent = { preventDefault: vi.fn<() => void>() };
    coordinator.handleBeforeQuit(afterCleanupEvent);

    coordinator.handleSignal("SIGTERM");

    expect({
      beforePrevented: beforeQuitEvent.preventDefault.mock.calls.length,
      afterPrevented: afterCleanupEvent.preventDefault.mock.calls.length,
      signalCalls: onSignal.mock.calls,
      cleanupCalls: cleanup.mock.calls.length,
    }).toStrictEqual({
      beforePrevented: 1,
      afterPrevented: 0,
      signalCalls: [["SIGTERM"]],
      cleanupCalls: 1,
    });
  });

  it("fails closed (cancels quit) when confirmQuit rejects", async () => {
    const cleanup = vi.fn<() => Promise<void>>(noopCleanup);
    const onExit = vi.fn<(code: number) => void>();
    const coordinator = createQuitCoordinator({
      cleanup,
      onExit,
      confirmQuit: async () => {
        await Promise.resolve();
        throw new Error("dialog crashed");
      },
    });
    coordinator.setBeforeQuitStatus({ hasBlockingWork: true });

    const approved = await coordinator.requestQuit();
    expect({
      approved,
      isQuitting: coordinator.isQuitting(),
      cleanupCalls: cleanup.mock.calls.length,
    }).toStrictEqual({
      approved: false,
      isQuitting: false,
      cleanupCalls: 0,
    });
  });
});
