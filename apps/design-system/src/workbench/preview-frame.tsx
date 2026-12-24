import { fontStore } from "@maltor/ui/fonts/store";
import { themeStore } from "@maltor/ui/theme";
import { cn } from "cn";
import { useEffect, useState } from "react";

import { findFixtureById, resolveFixtureCase } from "./fixtures";
import type { PreviewSyncPayload } from "./preview-sync";
import {
  isPreviewSyncPayload,
  PREVIEW_READY_MESSAGE_TYPE,
} from "./preview-sync";

const THEME_STORAGE_KEYS = new Set([
  "maltor.web.theme",
  "maltor.web.theme.pack",
  "maltor.web.theme.custom",
  "maltor.web.theme.accent",
  "maltor.web.theme.code",
]);

const applySyncPayloadTransiently = (payload: PreviewSyncPayload): void => {
  // Embedded preview iframes apply parent state transiently so they never mutate localStorage.
  themeStore.applyTransientThemeState({
    theme: payload.theme,
    activePackId: payload.activePackId,
    accentId: payload.accentId,
    codeThemeId: payload.codeThemeId,
  });

  fontStore.applyTransientPreferences({
    sansPresetId: payload.sansPresetId,
    monoPresetId: payload.monoPresetId,
    codeLigatures: payload.codeLigatures,
    proseFontSize: payload.proseFontSize,
    codeFontSize: payload.codeFontSize,
  });
};

interface PreviewFrameProps {
  readonly fixtureId: string;
  readonly caseName: string | null;
}

/**
 * Isolated `/preview/<group>/<name>?case=<name>` document.
 * - Embedded in Focus mode: parent `postMessage` syncs theme pack, Shiki theme, font preferences, and active case transiently.
 * - Opened standalone: reads persisted storage baseline and reacts to cross-tab `storage` updates.
 */
export const PreviewFrame = ({ fixtureId, caseName }: PreviewFrameProps) => {
  const fixture = findFixtureById(fixtureId);
  const [syncedCaseName, setSyncedCaseName] = useState<string | null>(null);

  useEffect(() => {
    const handleMessage = (event: MessageEvent): void => {
      if (event.origin !== globalThis.window.location.origin) {
        return;
      }
      if (!isPreviewSyncPayload(event.data)) {
        return;
      }
      applySyncPayloadTransiently(event.data);
      if (event.data.caseName !== null) {
        setSyncedCaseName(event.data.caseName);
      }
    };

    const handleStorage = (event: StorageEvent): void => {
      if (event.key !== null && THEME_STORAGE_KEYS.has(event.key)) {
        themeStore.reloadFromStorage();
      }
    };

    globalThis.window.addEventListener("message", handleMessage);
    globalThis.window.addEventListener("storage", handleStorage);

    if (globalThis.window.parent !== globalThis.window) {
      globalThis.window.parent.postMessage(
        { type: PREVIEW_READY_MESSAGE_TYPE },
        globalThis.window.location.origin
      );
    }

    return () => {
      globalThis.window.removeEventListener("message", handleMessage);
      globalThis.window.removeEventListener("storage", handleStorage);
      themeStore.clearTransientThemeState();
    };
  }, []);

  if (fixture === null) {
    return (
      <div className="bg-background text-foreground flex min-h-dvh items-center justify-center p-6 font-mono text-xs">
        Unknown fixture: {fixtureId}
      </div>
    );
  }

  const activeCase = resolveFixtureCase(fixture, syncedCaseName ?? caseName);
  if (activeCase === null) {
    return (
      <div className="bg-background text-foreground flex min-h-dvh items-center justify-center p-6 font-mono text-xs">
        No cases in {fixture.id}
      </div>
    );
  }

  const isFullscreen = fixture.layout === "fullscreen";

  return (
    <div
      className={cn(
        "bg-background text-foreground",
        isFullscreen ? "h-dvh w-full overflow-hidden" : "min-h-dvh p-5 md:p-8"
      )}
      data-preview-case={activeCase.name}
      data-preview-fixture={fixture.id}
    >
      <div
        className={cn(isFullscreen ? "size-full" : "min-w-0")}
        key={activeCase.name}
      >
        {activeCase.render({ isolated: true })}
      </div>
    </div>
  );
};
