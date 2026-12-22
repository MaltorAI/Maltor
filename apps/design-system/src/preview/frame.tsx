import { fontStore } from "@maltor/ui/fonts/store";
import { themeStore } from "@maltor/ui/theme";
import { cn } from "cn";
import { useEffect, useState } from "react";

import { findCatalogEntryBySlug } from "../catalog/registry";
import type { CatalogSlug } from "../catalog/schema";
import {
  ComposerPreview,
  isComposerScenarioState,
} from "../entries/blocks/composer";
import {
  isMarkdownRenderMode,
  MarkdownPreview,
} from "../entries/blocks/markdown";
import { AppShellPreview } from "../entries/layouts/app-shell";
import { SidebarRailPreview } from "../entries/layouts/sidebar-rail";
import { WorkspacePanesPreview } from "../entries/layouts/workspace-panes";
import { i18n, setDesignLanguage } from "../i18n";
import type { PreviewQueryState } from "../routing/query";
import type { PreviewSyncPayload } from "./sync";
import { isPreviewSyncPayload, PREVIEW_READY_MESSAGE_TYPE } from "./sync";

const THEME_STORAGE_KEYS = new Set([
  "maltor.web.theme",
  "maltor.web.theme.pack",
  "maltor.web.theme.custom",
  "maltor.web.theme.code",
]);

const applySyncPayloadTransiently = (payload: PreviewSyncPayload): void => {
  // Embedded preview iframes apply parent state transiently so they NEVER mutate localStorage.
  themeStore.applyTransientThemeState({
    theme: payload.theme,
    activePackId: payload.activePackId,
    customPacks: payload.customPacks,
    previewPack: payload.previewPack ?? null,
    codeThemeId: payload.codeThemeId,
  });

  fontStore.applyTransientPreferences({
    sansPresetId: payload.sansPresetId,
    monoPresetId: payload.monoPresetId,
    codeLigatures: payload.codeLigatures,
    proseFontSize: payload.proseFontSize,
    codeFontSize: payload.codeFontSize,
  });

  if (i18n.language !== payload.language) {
    void setDesignLanguage(payload.language);
  }
};

const renderIsolatedSpecimen = (
  slug: CatalogSlug,
  state: string | null,
  variant: string | null,
  breakMode: boolean
) => {
  if (slug === "blocks/composer") {
    const resolvedState = isComposerScenarioState(state) ? state : "ready";
    return (
      <ComposerPreview
        breakMode={breakMode}
        initialState={resolvedState}
        key={`${resolvedState}-${breakMode ? "break" : "std"}`}
      />
    );
  }
  if (slug === "blocks/markdown") {
    const resolvedMode = isMarkdownRenderMode(state) ? state : "streaming";
    return <MarkdownPreview initialMode={resolvedMode} key={resolvedMode} />;
  }
  if (slug === "layouts/app-shell") {
    return (
      <AppShellPreview
        breakMode={breakMode}
        initialState={state}
        key={`app-shell-${state ?? "default"}-${variant ?? "mac-desktop"}-${breakMode ? "break" : "std"}`}
        variant={variant}
      />
    );
  }
  if (slug === "layouts/workspace-panes") {
    return (
      <WorkspacePanesPreview
        breakMode={breakMode}
        initialState={state}
        key={`workspace-panes-${state ?? "split"}-${variant ?? "std"}-${breakMode ? "break" : "std"}`}
        variant={variant}
      />
    );
  }
  if (slug === "layouts/sidebar-rail") {
    return (
      <SidebarRailPreview
        breakMode={breakMode}
        initialState={state}
        key={`sidebar-rail-${state ?? "default"}-${variant ?? "desktop"}-${breakMode ? "break" : "std"}`}
        variant={variant}
      />
    );
  }
  return null;
};

interface PreviewFrameProps {
  readonly slug: string;
  readonly query: PreviewQueryState;
}

/**
 * Isolated `/preview/<slug>` document.
 * - Embedded inside `ViewportSandbox`: parent `postMessage` wins via transient stores (zero storage writes).
 * - Opened standalone: reads persisted storage baseline + reacts to `storage` via `reloadFromStorage()`,
 *   while URL `?__state`, `?__variant`, `?__break` drive scenario state.
 */
export const PreviewFrame = ({ slug, query }: PreviewFrameProps) => {
  const entry = findCatalogEntryBySlug(slug);
  const [syncedState, setSyncedState] = useState<string | null>(null);
  const [syncedVariant, setSyncedVariant] = useState<string | null>(null);
  const [syncedBreakMode, setSyncedBreakMode] = useState<boolean | null>(null);

  const activeState = syncedState ?? query.state;
  const activeVariant = syncedVariant ?? query.variant;
  const activeBreakMode = syncedBreakMode ?? query.breakMode;

  useEffect(() => {
    const handleMessage = (event: MessageEvent): void => {
      if (event.origin !== globalThis.window.location.origin) {
        return;
      }
      if (!isPreviewSyncPayload(event.data)) {
        return;
      }
      applySyncPayloadTransiently(event.data);
      if (event.data.state !== undefined) {
        setSyncedState(event.data.state);
      }
      if (event.data.variant !== undefined) {
        setSyncedVariant(event.data.variant);
      }
      if (event.data.breakMode !== undefined) {
        setSyncedBreakMode(event.data.breakMode);
      }
    };

    const handleStorage = (event: StorageEvent): void => {
      if (event.key !== null && THEME_STORAGE_KEYS.has(event.key)) {
        themeStore.reloadFromStorage();
      }
      if (
        event.key === "maltor.design-system.language" &&
        (event.newValue === "en" || event.newValue === "zh-CN")
      ) {
        void setDesignLanguage(event.newValue);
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

  if (entry === null) {
    return (
      <div className="bg-background text-foreground flex min-h-dvh items-center justify-center p-6 text-sm">
        Unknown preview entry: {slug}
      </div>
    );
  }

  return (
    <div
      className={cn(
        "bg-background text-foreground min-h-dvh",
        entry.edgeToEdge === true
          ? "p-0"
          : "flex flex-col justify-center p-5 md:p-8"
      )}
    >
      {renderIsolatedSpecimen(
        entry.slug,
        activeState,
        activeVariant,
        activeBreakMode
      )}
    </div>
  );
};
