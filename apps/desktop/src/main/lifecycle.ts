import type { DesktopBeforeQuitStatus } from "@maltor/contract/desktop-bridge";

export interface BeforeQuitEventLike {
  preventDefault: () => void;
}

export interface HideableWindowLike {
  hide: () => void;
}

export interface QuitCoordinatorOptions {
  readonly cleanup: () => Promise<void>;
  readonly onExit: (code: number) => void;
  readonly onSignal?: (reason: string) => void;
  /** Prompted when `beforeQuitStatus.hasBlockingWork === true`. Returning `true` approves quit. */
  readonly confirmQuit?: (status: DesktopBeforeQuitStatus) => Promise<boolean>;
}

export interface QuitCoordinator {
  readonly runCleanup: () => Promise<void>;
  readonly handleBeforeQuit: (event: BeforeQuitEventLike) => void;
  readonly handleSignal: (reason: string) => void;
  readonly requestQuit: () => Promise<boolean>;
  readonly setBeforeQuitStatus: (status: DesktopBeforeQuitStatus) => void;
  readonly getBeforeQuitStatus: () => DesktopBeforeQuitStatus;
  readonly isQuitting: () => boolean;
  readonly isCleanupCompleted: () => boolean;
}

const DEFAULT_BEFORE_QUIT_STATUS: DesktopBeforeQuitStatus = {
  hasBlockingWork: false,
};

/**
 * Unified close-to-tray policy when a tray or macOS Dock is available;
 * when neither exists, closing the main window quits cleanly instead of hiding into limbo.
 */
export const shouldHideWindowOnClose = (
  isQuitting: boolean,
  canStayInBackground = true
): boolean => !isQuitting && canStayInBackground;

/** Applies unified close-to-tray handling (or graceful quit when no tray/Dock exists). */
export const handleMainWindowClose = (
  event: BeforeQuitEventLike,
  window: HideableWindowLike,
  coordinator: Pick<QuitCoordinator, "isQuitting" | "requestQuit">,
  options?: { readonly canStayInBackground?: boolean }
): void => {
  if (coordinator.isQuitting()) {
    return;
  }
  event.preventDefault();
  if (shouldHideWindowOnClose(false, options?.canStayInBackground ?? true)) {
    window.hide();
    return;
  }
  void coordinator.requestQuit();
};

/**
 * Re-entrancy-safe single quit coordinator for `before-quit`, Cmd/Ctrl+Q, Tray Quit,
 * Menu Quit, and POSIX signals (DI-03).
 */
export const createQuitCoordinator = (
  options: QuitCoordinatorOptions
): QuitCoordinator => {
  let cleanupPromise: Promise<void> | null = null;
  let cleanupCompleted = false;
  let exitScheduled = false;
  let quitting = false;
  let confirmInFlight: Promise<boolean> | null = null;
  let beforeQuitStatus: DesktopBeforeQuitStatus = DEFAULT_BEFORE_QUIT_STATUS;

  const runCleanup = async (): Promise<void> => {
    quitting = true;
    cleanupPromise ??= (async () => {
      try {
        await options.cleanup();
      } finally {
        cleanupCompleted = true;
      }
    })();
    await cleanupPromise;
  };

  const triggerExitAfterCleanup = (code: number): void => {
    quitting = true;
    if (exitScheduled) {
      return;
    }
    exitScheduled = true;
    void runCleanup()
      .catch(() => {
        // Cleanup errors are logged inside cleanup(); always proceed to exit.
      })
      .finally(() => {
        options.onExit(code);
      });
  };

  const requestQuit = async (): Promise<boolean> => {
    if (quitting || exitScheduled) {
      return true;
    }
    if (confirmInFlight !== null) {
      return await confirmInFlight;
    }

    if (beforeQuitStatus.hasBlockingWork && options.confirmQuit !== undefined) {
      const statusSnapshot = beforeQuitStatus;
      const pendingConfirmation = (async (): Promise<boolean> => {
        try {
          const confirmed = await options.confirmQuit?.(statusSnapshot);
          if (confirmed === true) {
            triggerExitAfterCleanup(0);
            return true;
          }
          return false;
        } catch {
          return false;
        } finally {
          confirmInFlight = null;
        }
      })();
      confirmInFlight = pendingConfirmation;
      return await pendingConfirmation;
    }

    triggerExitAfterCleanup(0);
    return true;
  };

  const handleBeforeQuit = (event: BeforeQuitEventLike): void => {
    if (cleanupCompleted) {
      return;
    }
    event.preventDefault();
    void requestQuit();
  };

  const handleSignal = (reason: string): void => {
    options.onSignal?.(reason);
    triggerExitAfterCleanup(0);
  };

  const setBeforeQuitStatus = (status: DesktopBeforeQuitStatus): void => {
    beforeQuitStatus = status.hasBlockingWork
      ? {
          hasBlockingWork: true,
          ...(status.reason === undefined ? {} : { reason: status.reason }),
        }
      : DEFAULT_BEFORE_QUIT_STATUS;
  };

  return {
    runCleanup,
    handleBeforeQuit,
    handleSignal,
    requestQuit,
    setBeforeQuitStatus,
    getBeforeQuitStatus: () => beforeQuitStatus,
    isQuitting: () => quitting,
    isCleanupCompleted: () => cleanupCompleted,
  };
};
