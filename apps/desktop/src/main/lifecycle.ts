export interface BeforeQuitEventLike {
  preventDefault: () => void;
}

export interface QuitCoordinatorOptions {
  readonly cleanup: () => Promise<void>;
  readonly onExit: (code: number) => void;
  readonly onSignal?: (reason: string) => void;
}

export interface QuitCoordinator {
  readonly runCleanup: () => Promise<void>;
  readonly handleBeforeQuit: (event: BeforeQuitEventLike) => void;
  readonly handleSignal: (reason: string) => void;
  readonly isCleanupCompleted: () => boolean;
}

export const createQuitCoordinator = (
  options: QuitCoordinatorOptions
): QuitCoordinator => {
  let cleanupPromise: Promise<void> | null = null;
  let cleanupCompleted = false;
  let exitScheduled = false;

  const runCleanup = async (): Promise<void> => {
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
    if (exitScheduled) {
      return;
    }
    exitScheduled = true;
    void runCleanup()
      .catch(() => {
        // Cleanup errors should be logged inside cleanup(); always proceed to exit.
      })
      .finally(() => {
        options.onExit(code);
      });
  };

  const handleBeforeQuit = (event: BeforeQuitEventLike): void => {
    if (cleanupCompleted) {
      return;
    }
    event.preventDefault();
    triggerExitAfterCleanup(0);
  };

  const handleSignal = (reason: string): void => {
    options.onSignal?.(reason);
    triggerExitAfterCleanup(0);
  };

  return {
    runCleanup,
    handleBeforeQuit,
    handleSignal,
    isCleanupCompleted: () => cleanupCompleted,
  };
};
