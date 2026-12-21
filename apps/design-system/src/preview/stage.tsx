import {
  ArrowUpRight01Icon,
  ComputerIcon,
  RefreshIcon,
  SmartPhone01Icon,
  Tablet01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@maltor/ui/components/ui/button";
import { fontStore } from "@maltor/ui/fonts/store";
import { themeStore } from "@maltor/ui/theme";
import { cn } from "cn";
import type { ReactNode } from "react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useTranslation } from "react-i18next";

import type { CatalogItem } from "../catalog/registry";
import type { SupportedLanguage } from "../i18n";
import type { PreviewSyncPayload } from "./sync";
import { isPreviewReadyMessage, PREVIEW_SYNC_MESSAGE_TYPE } from "./sync";

export type PreviewViewportMode = "desktop" | "tablet" | "mobile";

interface PreviewStageProps {
  item: CatalogItem;
  scenarioState?: string | undefined;
  controls?: ReactNode;
}

const VIEWPORT_OPTIONS = [
  {
    id: "desktop",
    icon: ComputerIcon,
    labelKey: "preview.viewports.desktop",
  },
  {
    id: "tablet",
    icon: Tablet01Icon,
    labelKey: "preview.viewports.tablet",
  },
  {
    id: "mobile",
    icon: SmartPhone01Icon,
    labelKey: "preview.viewports.mobile",
  },
] as const;

/** Isolated `iframe` stage with a 3-viewport pill (`Desktop | Tablet | Mobile`) and live state sync. */
export const PreviewStage = ({
  item,
  scenarioState,
  controls,
}: PreviewStageProps) => {
  const { t, i18n: activeI18n } = useTranslation();
  const [viewport, setViewport] = useState<PreviewViewportMode>("desktop");
  const [resetCounter, setResetCounter] = useState(0);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const themeSnapshot = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );
  const fontSnapshot = useSyncExternalStore(
    fontStore.subscribe,
    fontStore.getSnapshot
  );

  const activeLanguage: SupportedLanguage =
    activeI18n.language === "zh-CN" ? "zh-CN" : "en";

  const postSyncToIframe = useCallback((): void => {
    const targetWindow = iframeRef.current?.contentWindow;
    if (targetWindow === null || targetWindow === undefined) {
      return;
    }
    const payload: PreviewSyncPayload = {
      type: PREVIEW_SYNC_MESSAGE_TYPE,
      theme: themeSnapshot.theme,
      activePackId: themeSnapshot.activePackId,
      customPacks: themeSnapshot.customPacks,
      sansPresetId: fontSnapshot.preferences.sansPresetId,
      monoPresetId: fontSnapshot.preferences.monoPresetId,
      codeLigatures: fontSnapshot.preferences.codeLigatures,
      language: activeLanguage,
      scenarioState,
    };
    targetWindow.postMessage(payload, globalThis.window.location.origin);
  }, [
    themeSnapshot.theme,
    themeSnapshot.activePackId,
    themeSnapshot.customPacks,
    fontSnapshot.preferences.sansPresetId,
    fontSnapshot.preferences.monoPresetId,
    fontSnapshot.preferences.codeLigatures,
    activeLanguage,
    scenarioState,
  ]);

  useEffect(() => {
    postSyncToIframe();
  }, [postSyncToIframe]);

  useEffect(() => {
    const handleReady = (event: MessageEvent): void => {
      if (event.origin !== globalThis.window.location.origin) {
        return;
      }
      if (
        event.source === iframeRef.current?.contentWindow &&
        isPreviewReadyMessage(event.data)
      ) {
        postSyncToIframe();
      }
    };
    globalThis.window.addEventListener("message", handleReady);
    return () => {
      globalThis.window.removeEventListener("message", handleReady);
    };
  }, [postSyncToIframe]);

  const iframeSrc = item.previewPath;
  const standaloneHref =
    scenarioState === undefined
      ? item.previewPath
      : `${item.previewPath}?state=${encodeURIComponent(scenarioState)}`;
  const isFramedDevice = viewport !== "desktop";

  return (
    <section aria-label={t("preview.label")} className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <span className="text-muted-foreground text-xs font-medium">
          {t("preview.label")}
        </span>

        <div className="flex items-center gap-1.5">
          <fieldset
            aria-label={t("preview.viewportGroupLabel")}
            className="bg-muted hidden items-center gap-0.5 rounded-lg p-0.5 md:inline-flex"
          >
            {VIEWPORT_OPTIONS.map((option) => {
              const isSelected = viewport === option.id;
              return (
                <button
                  aria-label={t(option.labelKey)}
                  aria-pressed={isSelected}
                  className={cn(
                    "focus-visible:ring-ring inline-flex h-7 w-8 items-center justify-center rounded-md transition-colors outline-none focus-visible:ring-2",
                    isSelected
                      ? "bg-background text-foreground shadow-2xs"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                  data-testid={`viewport-${option.id}`}
                  key={option.id}
                  onClick={() => {
                    setViewport(option.id);
                  }}
                  title={t(option.labelKey)}
                  type="button"
                >
                  <HugeiconsIcon
                    aria-hidden="true"
                    className="size-4"
                    icon={option.icon}
                    strokeWidth={1.75}
                  />
                </button>
              );
            })}
          </fieldset>

          <Button
            aria-label={t("preview.reset")}
            onClick={() => {
              setResetCounter((count) => count + 1);
            }}
            size="icon-sm"
            title={t("preview.reset")}
            type="button"
            variant="ghost"
          >
            <HugeiconsIcon
              aria-hidden="true"
              className="size-4"
              icon={RefreshIcon}
              strokeWidth={1.75}
            />
          </Button>

          <a
            aria-label={t("preview.openStandalone")}
            className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:border-ring focus-visible:ring-ring/50 inline-flex size-7 items-center justify-center rounded-lg border border-transparent transition-colors outline-none focus-visible:ring-3"
            href={standaloneHref}
            rel="noreferrer"
            target="_blank"
            title={t("preview.openStandalone")}
          >
            <HugeiconsIcon
              aria-hidden="true"
              className="size-4"
              icon={ArrowUpRight01Icon}
              strokeWidth={1.75}
            />
          </a>
        </div>
      </div>

      <div
        className={cn(
          "border-hairline rounded-xl border transition-colors",
          isFramedDevice
            ? "bg-muted/35 flex overflow-x-auto p-4 md:p-6"
            : "bg-background overflow-hidden"
        )}
      >
        <div
          className={cn(
            isFramedDevice
              ? "border-hairline bg-background mx-auto shrink-0 overflow-hidden rounded-lg border shadow-2xs"
              : "w-full"
          )}
        >
          {/* oxlint-disable-next-line react/iframe-missing-sandbox -- Same-origin first-party /preview/* route requires scripts and localStorage. */}
          <iframe
            className={cn(
              "bg-background block border-0",
              item.stageHeightClass,
              viewport === "desktop" && "w-full",
              viewport === "tablet" && "w-192 shrink-0",
              viewport === "mobile" && "w-97.5 shrink-0"
            )}
            data-testid="preview-iframe"
            data-viewport={viewport}
            key={`${item.slug}-${resetCounter}`}
            onLoad={postSyncToIframe}
            ref={iframeRef}
            src={iframeSrc}
            title={t(item.titleKey)}
          />
        </div>
      </div>

      {controls === undefined ? null : (
        <div className="flex flex-col gap-2 pt-1">{controls}</div>
      )}
    </section>
  );
};
