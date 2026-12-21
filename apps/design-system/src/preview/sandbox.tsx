import {
  ArrowUpRight01Icon,
  ComputerIcon,
  RefreshIcon,
  SmartPhone01Icon,
  Tablet01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@maltor/ui/components/ui/button";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@maltor/ui/components/ui/toggle-group";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@maltor/ui/components/ui/tooltip";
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

import type { CatalogEntry } from "../catalog/schema";
import type { SupportedLanguage } from "../i18n";
import type { PreviewViewportMode } from "../routing/query";
import { serializePreviewQuery } from "../routing/query";
import type { PreviewSyncPayload } from "./sync";
import { isPreviewReadyMessage, PREVIEW_SYNC_MESSAGE_TYPE } from "./sync";

interface ViewportSandboxProps {
  readonly entry: CatalogEntry;
  readonly initialViewport?: PreviewViewportMode | null;
  readonly state?: string | null;
  readonly variant?: string | null;
  readonly breakMode?: boolean;
  readonly controls?: ReactNode;
}

const VIEWPORT_OPTIONS: readonly {
  readonly id: PreviewViewportMode;
  readonly icon: typeof ComputerIcon;
  readonly labelKey:
    | "preview.viewports.desktop"
    | "preview.viewports.tablet"
    | "preview.viewports.mobile";
  readonly widthHint: string;
}[] = [
  {
    id: "desktop",
    icon: ComputerIcon,
    labelKey: "preview.viewports.desktop",
    widthHint: "100%",
  },
  {
    id: "tablet",
    icon: Tablet01Icon,
    labelKey: "preview.viewports.tablet",
    widthHint: "768px",
  },
  {
    id: "mobile",
    icon: SmartPhone01Icon,
    labelKey: "preview.viewports.mobile",
    widthHint: "390×844",
  },
];

const isViewportMode = (value: string): value is PreviewViewportMode =>
  value === "desktop" || value === "tablet" || value === "mobile";

/**
 * First-class multi-surface real `iframe` sandbox (`Desktop | Tablet 768px | Mobile 390×844`)
 * synchronized orthogonally with `?__state`, `?__variant`, `?__break`, and live transient themes.
 */
export const ViewportSandbox = ({
  entry,
  initialViewport,
  state = null,
  variant = null,
  breakMode = false,
  controls,
}: ViewportSandboxProps) => {
  const { t, i18n: activeI18n } = useTranslation();
  const [viewport, setViewport] = useState<PreviewViewportMode>(
    initialViewport ?? "desktop"
  );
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
      previewPack: themeSnapshot.hasTransientOverride
        ? themeSnapshot.activePack
        : null,
      codeThemeId: themeSnapshot.codeThemeId,
      sansPresetId: fontSnapshot.preferences.sansPresetId,
      monoPresetId: fontSnapshot.preferences.monoPresetId,
      codeLigatures: fontSnapshot.preferences.codeLigatures,
      language: activeLanguage,
      state,
      variant,
      breakMode,
    };
    targetWindow.postMessage(payload, globalThis.window.location.origin);
  }, [
    themeSnapshot.theme,
    themeSnapshot.activePackId,
    themeSnapshot.customPacks,
    themeSnapshot.hasTransientOverride,
    themeSnapshot.activePack,
    themeSnapshot.codeThemeId,
    fontSnapshot.preferences.sansPresetId,
    fontSnapshot.preferences.monoPresetId,
    fontSnapshot.preferences.codeLigatures,
    activeLanguage,
    state,
    variant,
    breakMode,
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

  const previewBase = entry.previewPath ?? `/preview/${entry.slug}`;
  const standaloneHref = `${previewBase}${serializePreviewQuery({
    state,
    variant,
    breakMode,
    viewport,
  })}`;
  const isFramedDevice = viewport !== "desktop";
  const activeOption =
    VIEWPORT_OPTIONS.find((item) => item.id === viewport) ??
    VIEWPORT_OPTIONS[0];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <ToggleGroup
            aria-label={t("preview.viewportGroupLabel")}
            onValueChange={(values) => {
              const [picked] = values;
              if (picked !== undefined && isViewportMode(picked)) {
                setViewport(picked);
              }
            }}
            size="sm"
            spacing={0}
            value={[viewport]}
            variant="outline"
          >
            {VIEWPORT_OPTIONS.map((option) => (
              <ToggleGroupItem
                aria-label={t(option.labelKey)}
                data-testid={`viewport-${option.id}`}
                key={option.id}
                value={option.id}
              >
                <HugeiconsIcon
                  aria-hidden="true"
                  className="size-3.5"
                  icon={option.icon}
                  strokeWidth={1.75}
                />
                <span className="hidden sm:inline">{t(option.labelKey)}</span>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <span className="text-muted-foreground font-mono text-xs tabular-nums">
            {activeOption?.widthHint}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  aria-label={t("preview.reset")}
                  onClick={() => {
                    setResetCounter((count) => count + 1);
                  }}
                  size="icon-sm"
                  type="button"
                  variant="ghost"
                />
              }
            >
              <HugeiconsIcon
                aria-hidden="true"
                className="size-4"
                icon={RefreshIcon}
                strokeWidth={1.75}
              />
            </TooltipTrigger>
            <TooltipContent>{t("preview.reset")}</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  aria-label={t("preview.openStandalone")}
                  nativeButton={false}
                  render={
                    <a
                      aria-label={t("preview.openStandalone")}
                      href={standaloneHref}
                      rel="noreferrer"
                      target="_blank"
                    />
                  }
                  size="icon-sm"
                  variant="ghost"
                />
              }
            >
              <HugeiconsIcon
                aria-hidden="true"
                className="size-4"
                icon={ArrowUpRight01Icon}
                strokeWidth={1.75}
              />
            </TooltipTrigger>
            <TooltipContent>{t("preview.openStandalone")}</TooltipContent>
          </Tooltip>
        </div>
      </div>

      {controls === undefined ? null : (
        <div className="border-hairline bg-muted/40 flex flex-col gap-2.5 rounded-xl border p-3">
          {controls}
        </div>
      )}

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
          {/* oxlint-disable-next-line react/iframe-missing-sandbox -- Same-origin first-party /preview/* route requires scripts and postMessage sync. */}
          <iframe
            className={cn(
              "bg-background block border-0",
              entry.stageHeightClass ?? "h-105",
              viewport === "desktop" && "w-full",
              viewport === "tablet" && "w-192 shrink-0",
              viewport === "mobile" && "w-97.5 shrink-0"
            )}
            data-testid="preview-iframe"
            data-viewport={viewport}
            key={`${entry.slug}-${resetCounter}`}
            onLoad={postSyncToIframe}
            ref={iframeRef}
            src={previewBase}
            title={t(`catalog.items.${entry.i18nKey}.title`)}
          />
        </div>
      </div>
    </div>
  );
};
