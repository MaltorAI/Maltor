import { fontStore } from "@maltor/ui/fonts/store";
import { themeStore } from "@maltor/ui/theme";
import { cn } from "cn";
import { useEffect, useState } from "react";

import type { CatalogSlug } from "../catalog/registry";
import { findCatalogItemBySlug } from "../catalog/registry";
import { i18n, setDesignLanguage } from "../i18n";
import {
  ComposerSpecimen,
  isComposerScenarioState,
} from "../specimens/blocks/composer-specimen";
import { StatusesSpecimen } from "../specimens/foundations/statuses";
import { SurfacesSpecimen } from "../specimens/foundations/surfaces";
import { TypographySpecimen } from "../specimens/foundations/typography";
import { AppShellSpecimen } from "../specimens/layouts/app-shell-specimen";
import { BadgeSpecimen } from "../specimens/primitives/badge-specimen";
import { ButtonSpecimen } from "../specimens/primitives/button-specimen";
import { DialogSpecimen } from "../specimens/primitives/dialog-specimen";
import { InputSpecimen } from "../specimens/primitives/input-specimen";
import { ToastSpecimen } from "../specimens/primitives/toast-specimen";
import type { PreviewSyncPayload } from "./sync";
import { isPreviewSyncPayload, PREVIEW_READY_MESSAGE_TYPE } from "./sync";

const applySyncPayload = (payload: PreviewSyncPayload): void => {
  const themeSnapshot = themeStore.getSnapshot();
  for (const pack of payload.customPacks) {
    if (
      !themeSnapshot.customPacks.some((existing) => existing.id === pack.id)
    ) {
      themeStore.importCustomPack(JSON.stringify(pack));
    }
  }
  if (themeSnapshot.theme !== payload.theme) {
    themeStore.setTheme(payload.theme);
  }
  if (themeStore.getSnapshot().activePackId !== payload.activePackId) {
    themeStore.setActivePack(payload.activePackId);
  }

  // Apply parent postMessage font state transiently so a preview iframe never
  // writes back to localStorage and clobbers another tab's persisted preferences.
  fontStore.applyTransientPreferences({
    sansPresetId: payload.sansPresetId,
    monoPresetId: payload.monoPresetId,
    codeLigatures: payload.codeLigatures,
  });

  if (i18n.language !== payload.language) {
    void setDesignLanguage(payload.language);
  }
};

const renderSpecimen = (slug: CatalogSlug, scenarioState: string | null) => {
  switch (slug) {
    case "foundations/surfaces": {
      return <SurfacesSpecimen />;
    }
    case "foundations/statuses": {
      return <StatusesSpecimen />;
    }
    case "foundations/typography": {
      return <TypographySpecimen />;
    }
    case "primitives/button": {
      return <ButtonSpecimen />;
    }
    case "primitives/badge": {
      return <BadgeSpecimen />;
    }
    case "primitives/input": {
      return <InputSpecimen />;
    }
    case "primitives/dialog": {
      return <DialogSpecimen />;
    }
    case "primitives/toast": {
      return <ToastSpecimen />;
    }
    case "blocks/composer": {
      const resolvedState = isComposerScenarioState(scenarioState)
        ? scenarioState
        : "ready";
      return (
        <ComposerSpecimen initialState={resolvedState} key={resolvedState} />
      );
    }
    case "layouts/app-shell": {
      return <AppShellSpecimen />;
    }
    default: {
      return null;
    }
  }
};

interface PreviewFrameProps {
  slug: string;
  initialState: string | null;
}

/** Isolated `/preview/<slug>` document rendered inside the workbench iframe or standalone tab. */
export const PreviewFrame = ({ slug, initialState }: PreviewFrameProps) => {
  const item = findCatalogItemBySlug(slug);
  const [syncedScenarioState, setSyncedScenarioState] = useState<string | null>(
    null
  );
  const activeScenarioState = syncedScenarioState ?? initialState;

  useEffect(() => {
    const handleMessage = (event: MessageEvent): void => {
      if (event.origin !== globalThis.window.location.origin) {
        return;
      }
      if (!isPreviewSyncPayload(event.data)) {
        return;
      }
      applySyncPayload(event.data);
      if (event.data.scenarioState !== undefined) {
        setSyncedScenarioState(event.data.scenarioState);
      }
    };

    const handleStorage = (event: StorageEvent): void => {
      if (
        event.key === "maltor.web.theme" &&
        (event.newValue === "system" ||
          event.newValue === "light" ||
          event.newValue === "dark")
      ) {
        themeStore.setTheme(event.newValue);
      }
      if (event.key === "maltor.web.theme.pack" && event.newValue !== null) {
        themeStore.setActivePack(event.newValue);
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
    };
  }, []);

  if (item === null) {
    return (
      <div className="bg-background text-foreground flex min-h-dvh items-center justify-center p-6 text-sm">
        Unknown preview specimen: {slug}
      </div>
    );
  }

  return (
    <div
      className={cn(
        "bg-background text-foreground min-h-dvh",
        item.edgeToEdge === true
          ? "p-0"
          : "flex flex-col justify-center p-5 md:p-8"
      )}
    >
      {renderSpecimen(item.slug, activeScenarioState)}
    </div>
  );
};
