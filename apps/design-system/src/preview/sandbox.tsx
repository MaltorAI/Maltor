import {
  ArrowUpRight01Icon,
  ComputerIcon,
  Layout01Icon,
  RefreshIcon,
  SmartPhone01Icon,
  Tablet01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { SegmentedControl } from "@maltor/ui/components/segmented-control";
import { Button } from "@maltor/ui/components/ui/button";
import { Separator } from "@maltor/ui/components/ui/separator";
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

const VIEWPORT_META: Record<
  PreviewViewportMode,
  {
    readonly icon: typeof ComputerIcon;
    readonly labelKey:
      | "preview.viewports.desktop"
      | "preview.viewports.tablet"
      | "preview.viewports.medium"
      | "preview.viewports.mobile";
    readonly widthHint: string;
  }
> = {
  desktop: {
    icon: ComputerIcon,
    labelKey: "preview.viewports.desktop",
    widthHint: "100%",
  },
  tablet: {
    icon: Tablet01Icon,
    labelKey: "preview.viewports.tablet",
    widthHint: "768px",
  },
  medium: {
    icon: Layout01Icon,
    labelKey: "preview.viewports.medium",
    widthHint: "680px",
  },
  mobile: {
    icon: SmartPhone01Icon,
    labelKey: "preview.viewports.mobile",
    widthHint: "390×844",
  },
};

const VIEWPORT_ORDER: readonly PreviewViewportMode[] = [
  "desktop",
  "tablet",
  "medium",
  "mobile",
];

/**
 * Unified single-frame multi-surface real `iframe` playground (`Desktop | Tablet 768px | Medium 680px | Mobile 390×844`)
 * synchronized orthogonally with `?__state`, `?__variant`, `?__break`, font sizes, and live transient themes.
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
      proseFontSize: fontSnapshot.preferences.proseFontSize,
      codeFontSize: fontSnapshot.preferences.codeFontSize,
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
    fontSnapshot.preferences.proseFontSize,
    fontSnapshot.preferences.codeFontSize,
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
  const activeMeta = VIEWPORT_META[viewport];

  return (
    <div className="border-hairline bg-background overflow-hidden rounded-2xl border">
      <div className="border-hairline bg-muted/40 flex flex-wrap items-center justify-between gap-2.5 border-b px-3 py-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <SegmentedControl<PreviewViewportMode>
            ariaLabel={t("preview.viewportGroupLabel")}
            layoutId={`viewport-${entry.slug}`}
            onValueChange={setViewport}
            options={VIEWPORT_ORDER.map((id) => {
              const meta = VIEWPORT_META[id];
              return {
                value: id,
                label: t(meta.labelKey),
                testId: `viewport-${id}`,
                icon: (
                  <HugeiconsIcon
                    aria-hidden="true"
                    className="size-3.5"
                    icon={meta.icon}
                    strokeWidth={1.75}
                  />
                ),
              };
            })}
            size="sm"
            value={viewport}
          />
          <span className="text-muted-foreground font-mono text-xs tabular-nums">
            {activeMeta.widthHint}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {controls === undefined ? null : (
            <>
              {controls}
              <div className="hidden h-4 sm:block">
                <Separator orientation="vertical" />
              </div>
            </>
          )}

          <div className="flex items-center gap-0.5">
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
      </div>

      <div
        className={cn(
          "transition-colors",
          isFramedDevice
            ? "bg-muted/25 flex overflow-x-auto p-4 md:p-6"
            : "bg-background overflow-hidden"
        )}
      >
        <div
          className={cn(
            isFramedDevice
              ? "border-hairline bg-background mx-auto shrink-0 overflow-hidden rounded-xl border shadow-xs"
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
              viewport === "medium" && "w-170 shrink-0",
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
