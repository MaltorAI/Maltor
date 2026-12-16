import { powerSaveBlocker } from "electron";

export interface PowerSaveBlockerAdapter {
  start: (type: "prevent-app-suspension" | "prevent-display-sleep") => number;
  stop: (id: number) => void;
  isStarted: (id: number) => boolean;
}

export interface PowerBlockerController {
  acquire: () => void;
  release: () => void;
  releaseAll: () => void;
  isActive: () => boolean;
}

const defaultAdapter: PowerSaveBlockerAdapter = {
  start: (type) => powerSaveBlocker.start(type),
  stop: (id) => {
    powerSaveBlocker.stop(id);
  },
  isStarted: (id) => powerSaveBlocker.isStarted(id),
};

export const createPowerBlocker = (
  adapter: PowerSaveBlockerAdapter = defaultAdapter
): PowerBlockerController => {
  let refCount = 0;
  let blockerId: number | null = null;

  const stopIfStarted = (): void => {
    if (blockerId !== null && adapter.isStarted(blockerId)) {
      adapter.stop(blockerId);
    }
    blockerId = null;
  };

  return {
    acquire: () => {
      refCount += 1;
      blockerId ??= adapter.start("prevent-app-suspension");
    },
    release: () => {
      if (refCount === 0) {
        return;
      }
      refCount -= 1;
      if (refCount === 0) {
        stopIfStarted();
      }
    },
    releaseAll: () => {
      refCount = 0;
      stopIfStarted();
    },
    isActive: () => blockerId !== null && adapter.isStarted(blockerId),
  };
};
