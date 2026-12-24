import { ArrowUpRight01Icon, RefreshIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@maltor/ui/components/ui/button";
import { ScrollArea, ScrollBar } from "@maltor/ui/components/ui/scroll-area";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@maltor/ui/components/ui/tooltip";
import { fontStore } from "@maltor/ui/fonts/store";
import { themeStore } from "@maltor/ui/theme";
import { cn } from "cn";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import type { DiscoveredFixture, FixtureCase } from "./fixtures";
import type { PreviewSyncPayload } from "./preview-sync";
import {
  isPreviewReadyMessage,
  PREVIEW_SYNC_MESSAGE_TYPE,
} from "./preview-sync";
import type { WorkbenchViewport } from "./routing";
import { buildPreviewHref } from "./routing";

interface FocusStageProps {
  readonly fixture: DiscoveredFixture;
  readonly activeCase: FixtureCase;
  readonly viewport: WorkbenchViewport;
  readonly onSelectCase: (caseName: string) => void;
}

/**
 * Focus-mode stage: renders the Named Case pill strip (Focus-only) above a real isolated
 * `/preview/<group>/<name>` iframe synchronized transiently via same-origin `postMessage`.
 */
export const FocusStage = ({
  fixture,
  activeCase,
  viewport,
  onSelectCase,
}: FocusStageProps) => {
  const [resetCounter, setResetCounter] = useState(0);
  const [iframeSrc, setIframeSrc] = useState(() =>
    buildPreviewHref(fixture.id, activeCase.name)
  );
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const themeSnapshot = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );
  const fontSnapshot = useSyncExternalStore(
    fontStore.subscribe,
    fontStore.getSnapshot
  );

  const postSyncToIframe = useCallback((): void => {
    const targetWindow = iframeRef.current?.contentWindow;
    if (targetWindow === null || targetWindow === undefined) {
      return;
    }
    const payload: PreviewSyncPayload = {
      type: PREVIEW_SYNC_MESSAGE_TYPE,
      theme: themeSnapshot.theme,
      activePackId: themeSnapshot.activePack.id,
      accentId: themeSnapshot.accentId,
      codeThemeId: themeSnapshot.codeThemeId,
      sansPresetId: fontSnapshot.preferences.sansPresetId,
      monoPresetId: fontSnapshot.preferences.monoPresetId,
      codeLigatures: fontSnapshot.preferences.codeLigatures,
      proseFontSize: fontSnapshot.preferences.proseFontSize,
      codeFontSize: fontSnapshot.preferences.codeFontSize,
      caseName: activeCase.name,
    };
    targetWindow.postMessage(payload, globalThis.window.location.origin);
  }, [
    themeSnapshot.theme,
    themeSnapshot.activePack.id,
    themeSnapshot.accentId,
    themeSnapshot.codeThemeId,
    fontSnapshot.preferences.sansPresetId,
    fontSnapshot.preferences.monoPresetId,
    fontSnapshot.preferences.codeLigatures,
    fontSnapshot.preferences.proseFontSize,
    fontSnapshot.preferences.codeFontSize,
    activeCase.name,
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

  const standaloneHref = buildPreviewHref(fixture.id, activeCase.name);
  const isFramed = viewport !== "desktop";

  const iframeFrame = (
    <div
      className={cn(
        "bg-background overflow-hidden",
        viewport === "desktop" && "size-full",
        viewport === "tablet" &&
          "border-border mx-auto h-full min-h-140 w-192 shrink-0 rounded-xl border shadow-xs",
        viewport === "mobile" &&
          "border-border mx-auto h-211 w-97.5 shrink-0 rounded-2xl border shadow-xs"
      )}
    >
      {/* oxlint-disable-next-line react/iframe-missing-sandbox -- Same-origin first-party /preview/* route requires scripts and postMessage sync. */}
      <iframe
        className="bg-background block size-full border-0"
        data-testid="preview-iframe"
        data-viewport={viewport}
        key={`${fixture.id}-${resetCounter}`}
        onLoad={postSyncToIframe}
        ref={iframeRef}
        src={iframeSrc}
        title={`${fixture.id} — ${activeCase.name}`}
      />
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div
        className="border-border bg-sidebar/40 flex shrink-0 items-center justify-between gap-2 border-b px-3 py-1.5"
        data-testid="focus-case-bar"
      >
        <nav
          aria-label="Fixture cases"
          className="flex min-w-0 flex-1 flex-wrap items-center gap-1"
        >
          {fixture.cases.map((item) => {
            const isActive = item.name === activeCase.name;
            return (
              <Button
                aria-pressed={isActive}
                key={item.name}
                onClick={() => {
                  onSelectCase(item.name);
                }}
                size="xs"
                type="button"
                variant={isActive ? "secondary" : "ghost"}
              >
                {item.name}
              </Button>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-0.5">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  aria-label="Reset preview"
                  onClick={() => {
                    setIframeSrc(buildPreviewHref(fixture.id, activeCase.name));
                    setResetCounter((count) => count + 1);
                  }}
                  size="icon-xs"
                  type="button"
                  variant="ghost"
                />
              }
            >
              <HugeiconsIcon
                aria-hidden="true"
                className="size-3.5"
                icon={RefreshIcon}
                strokeWidth={1.75}
              />
            </TooltipTrigger>
            <TooltipContent>Reset preview</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  aria-label="Open standalone"
                  nativeButton={false}
                  render={
                    <a
                      aria-label="Open standalone"
                      href={standaloneHref}
                      rel="noreferrer"
                      target="_blank"
                    />
                  }
                  size="icon-xs"
                  variant="ghost"
                />
              }
            >
              <HugeiconsIcon
                aria-hidden="true"
                className="size-3.5"
                icon={ArrowUpRight01Icon}
                strokeWidth={1.75}
              />
            </TooltipTrigger>
            <TooltipContent>Open standalone</TooltipContent>
          </Tooltip>
        </div>
      </div>

      {isFramed ? (
        <div className="bg-muted/25 flex min-h-0 flex-1 overflow-hidden">
          <ScrollArea className="min-h-0 flex-1" viewportClassName="p-4 md:p-6">
            <div className="flex min-h-full items-start justify-center">
              {iframeFrame}
            </div>
            <ScrollBar orientation="horizontal" />
          </ScrollArea>
        </div>
      ) : (
        <div className="bg-background flex min-h-0 flex-1 overflow-hidden">
          {iframeFrame}
        </div>
      )}
    </div>
  );
};
