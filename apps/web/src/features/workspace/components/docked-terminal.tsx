import type { HostId, PtyOutputPayload } from "@maltor/contract";
import type { ResyncReason } from "@maltor/contract/hosts";
import { Button } from "@maltor/ui/components/ui/button";
import { Kbd } from "@maltor/ui/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@maltor/ui/components/ui/tooltip";
import { OFFICIAL_MONO_PRESETS } from "@maltor/ui/fonts/presets";
import { fontStore } from "@maltor/ui/fonts/store";
import type { OfficialMonoFontPresetId } from "@maltor/ui/fonts/types";
import {
  loadShikiTheme,
  resolveShikiThemeName,
  resolveTerminalTheme,
  themeStore,
} from "@maltor/ui/theme";
import { IconTerminal2, IconTrash, IconX } from "@tabler/icons-react";
import { FitAddon } from "@xterm/addon-fit";
import { Unicode11Addon } from "@xterm/addon-unicode11";

import "@xterm/xterm/css/xterm.css";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { Terminal } from "@xterm/xterm";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import { focusScopeManager } from "@/lib/focus-scope";
import { webLogger } from "@/lib/logger";
import { openExternalUrl } from "@/lib/platform";
import { formatAppShortcut } from "@/lib/shortcuts";

const SYSTEM_MONO_FALLBACK =
  'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Noto Sans Mono CJK SC", monospace';

const resolveMonoPresetStack = (presetId: OfficialMonoFontPresetId): string => {
  const preset = OFFICIAL_MONO_PRESETS.find((entry) => entry.id === presetId);
  if (preset === undefined || preset.id === "system") {
    return SYSTEM_MONO_FALLBACK;
  }
  return `"${preset.family}", "${preset.name}", ${SYSTEM_MONO_FALLBACK}`;
};

const readTerminalFontFamily = (): string => {
  if (globalThis.document !== undefined) {
    const computed = globalThis
      .getComputedStyle(globalThis.document.documentElement)
      .getPropertyValue("--app-font-mono")
      .trim();
    if (computed.length > 0 && !computed.includes("var(")) {
      return computed;
    }
  }
  return resolveMonoPresetStack(
    fontStore.getSnapshot().preferences.monoPresetId
  );
};

export interface DockedWorkspaceTerminalProps {
  readonly hostId: HostId;
  readonly ptyId?: string | null;
  readonly open?: boolean;
  readonly subscribePtyOutput: (
    listener: (payload: PtyOutputPayload) => void
  ) => () => void;
  readonly subscribeResync?: (
    listener: (reason: ResyncReason) => void
  ) => () => void;
  readonly onClose: () => void;
}

/**
 * Lazy-loaded docked bottom Terminal A inside the primary workspace column.
 * Pipes `pty.output` chunks directly via ref to `@xterm/xterm` with zero React state buffering,
 * isolating output per `ptyId` and resetting on daemon epoch/replay discontinuity.
 */
export const DockedWorkspaceTerminal = ({
  hostId,
  ptyId = null,
  open = true,
  subscribePtyOutput,
  subscribeResync,
  onClose,
}: DockedWorkspaceTerminalProps) => {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const scopeTokenRef = useRef<number | null>(null);
  const openRef = useRef(open);
  const boundPtyIdRef = useRef<string | null>(ptyId);
  const scheduleFitRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    boundPtyIdRef.current = ptyId;
  }, [ptyId]);

  useEffect(() => {
    const wasOpen = openRef.current;
    openRef.current = open;
    if (open && !wasOpen) {
      scheduleFitRef.current?.();
    }
  }, [open]);

  useEffect(() => {
    const container = containerRef.current;
    if (container === null) {
      return () => {
        // Container not yet mounted.
      };
    }

    let disposed = false;

    const initialFontSnapshot = fontStore.getSnapshot();
    let lastFontFamily = readTerminalFontFamily();
    let lastFontSize = initialFontSnapshot.preferences.codeFontSize;
    let lastMonoStatus = initialFontSnapshot.monoStatus;

    const terminal = new Terminal({
      allowProposedApi: true,
      convertEol: true,
      cursorBlink: true,
      fontFamily: lastFontFamily,
      fontSize: lastFontSize,
      fontWeight: "400",
      fontWeightBold: "600",
      minimumContrastRatio: 4.5,
      theme: resolveTerminalTheme(),
    });

    const fitAddon = new FitAddon();
    const unicodeAddon = new Unicode11Addon();
    const webLinksAddon = new WebLinksAddon((event, uri) => {
      event.preventDefault();
      void openExternalUrl(uri);
    });

    const fitSafely = () => {
      if (
        disposed ||
        !openRef.current ||
        container.clientWidth <= 0 ||
        container.clientHeight <= 0
      ) {
        return;
      }
      try {
        fitAddon.fit();
      } catch {
        // Ignore transient resize errors while hidden.
      }
    };

    const syncTerminalFont = () => {
      if (disposed) {
        return;
      }
      const snapshot = fontStore.getSnapshot();
      const nextFontFamily = readTerminalFontFamily();
      const nextFontSize = snapshot.preferences.codeFontSize;
      const nextMonoStatus = snapshot.monoStatus;
      // Track `monoStatus` so lazy Fontsource mono chunks clear xterm's cached fallback glyphs once ready.
      if (
        nextFontFamily === lastFontFamily &&
        nextFontSize === lastFontSize &&
        nextMonoStatus === lastMonoStatus
      ) {
        return;
      }
      lastFontFamily = nextFontFamily;
      lastFontSize = nextFontSize;
      lastMonoStatus = nextMonoStatus;
      terminal.options.fontFamily = nextFontFamily;
      terminal.options.fontSize = nextFontSize;
      terminal.clearTextureAtlas();
      fitSafely();
    };

    terminal.loadAddon(fitAddon);
    terminal.loadAddon(unicodeAddon);
    terminal.loadAddon(webLinksAddon);
    terminal.unicode.activeVersion = "11";
    terminal.open(container);
    fitSafely();

    terminal.writeln(`maltor: docked terminal attached to host [${hostId}]`);
    terminalRef.current = terminal;

    let themeSyncVersion = 0;
    const syncTerminalTheme = () => {
      if (disposed) {
        return;
      }
      const snapshot = themeStore.getSnapshot();
      const requestVersion = themeSyncVersion + 1;
      themeSyncVersion = requestVersion;

      terminal.options.theme = resolveTerminalTheme({
        appearance: snapshot.resolvedTheme,
        codeThemeId: snapshot.codeThemeId,
      });

      const shikiThemeName = resolveShikiThemeName(
        snapshot.codeThemeId,
        snapshot.resolvedTheme
      );
      const applyShikiTheme = async (): Promise<void> => {
        try {
          const loaded = await loadShikiTheme(shikiThemeName);
          if (disposed || themeSyncVersion !== requestVersion) {
            return;
          }
          terminal.options.theme = resolveTerminalTheme({
            appearance: snapshot.resolvedTheme,
            codeThemeId: snapshot.codeThemeId,
            shikiTheme: loaded,
          });
        } catch (error: unknown) {
          webLogger.warn("Failed to apply Shiki terminal theme", { error });
        }
      };
      void applyShikiTheme();
    };

    const unsubscribePty = subscribePtyOutput(
      ({ ptyId: chunkPtyId, chunk }) => {
        // Isolate this pane to a single PTY session so concurrent daemon PTYs never interleave.
        if (boundPtyIdRef.current === null) {
          boundPtyIdRef.current = chunkPtyId;
        } else if (boundPtyIdRef.current !== chunkPtyId) {
          return;
        }
        terminal.write(chunk);
      }
    );
    const unsubscribeResync =
      subscribeResync?.(() => {
        boundPtyIdRef.current = ptyId;
        terminal.reset();
      }) ??
      (() => {
        // No resync subscription attached.
      });
    syncTerminalTheme();
    const unsubscribeTheme = themeStore.subscribe(syncTerminalTheme);
    const unsubscribeFont = fontStore.subscribe(syncTerminalFont);

    let fitRafId: number | null = null;
    const scheduleFit = () => {
      if (disposed || fitRafId !== null) {
        return;
      }
      if (typeof globalThis.requestAnimationFrame !== "function") {
        fitSafely();
        return;
      }
      fitRafId = globalThis.requestAnimationFrame(() => {
        fitRafId = null;
        fitSafely();
      });
    };
    scheduleFitRef.current = scheduleFit;

    const resizeObserver =
      globalThis.ResizeObserver === undefined
        ? null
        : new globalThis.ResizeObserver(() => {
            scheduleFit();
          });
    resizeObserver?.observe(container);

    const handleFocusIn = () => {
      scopeTokenRef.current ??= focusScopeManager.pushScope("terminal");
    };
    const handleFocusOut = (event: FocusEvent) => {
      const nextTarget = event.relatedTarget;
      if (nextTarget instanceof Node && container.contains(nextTarget)) {
        return;
      }
      if (scopeTokenRef.current !== null) {
        focusScopeManager.popScope(scopeTokenRef.current);
        scopeTokenRef.current = null;
      }
    };

    container.addEventListener("focusin", handleFocusIn);
    container.addEventListener("focusout", handleFocusOut);

    return () => {
      disposed = true;
      scheduleFitRef.current = null;
      if (
        fitRafId !== null &&
        typeof globalThis.cancelAnimationFrame === "function"
      ) {
        globalThis.cancelAnimationFrame(fitRafId);
        fitRafId = null;
      }
      container.removeEventListener("focusin", handleFocusIn);
      container.removeEventListener("focusout", handleFocusOut);
      if (scopeTokenRef.current !== null) {
        focusScopeManager.popScope(scopeTokenRef.current);
        scopeTokenRef.current = null;
      }
      resizeObserver?.disconnect();
      unsubscribeFont();
      unsubscribeTheme();
      unsubscribeResync();
      unsubscribePty();
      terminal.dispose();
      terminalRef.current = null;
    };
  }, [hostId, ptyId, subscribePtyOutput, subscribeResync]);

  return (
    <div
      className="bg-background flex h-full min-h-0 flex-col overflow-hidden"
      data-testid="workspace-docked-terminal"
    >
      <div className="bg-muted/40 flex h-7 shrink-0 items-center justify-between gap-2 px-3">
        <div className="flex min-w-0 items-center gap-1.5 text-xs font-medium">
          <IconTerminal2
            aria-hidden="true"
            className="text-muted-foreground size-3.5 shrink-0"
            stroke={1.75}
          />
          <span className="truncate">{t("workspace.terminalTitle")}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  aria-label={t("terminal.clearTerminal")}
                  onClick={() => {
                    terminalRef.current?.clear();
                  }}
                  size="icon-xs"
                  type="button"
                  variant="ghost"
                >
                  <IconTrash aria-hidden="true" stroke={1.75} />
                </Button>
              }
            />
            <TooltipContent>{t("terminal.clearTerminal")}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  aria-label={t("workspace.closeTerminal")}
                  onClick={onClose}
                  size="icon-xs"
                  type="button"
                  variant="ghost"
                >
                  <IconX aria-hidden="true" stroke={1.75} />
                </Button>
              }
            />
            <TooltipContent>
              <span>{t("workspace.closeTerminal")}</span>
              <Kbd>{formatAppShortcut("toggleTerminal")}</Kbd>
            </TooltipContent>
          </Tooltip>
        </div>
      </div>
      <div
        className="bg-background min-h-0 flex-1 overflow-hidden p-2"
        data-focus-tier="ambient"
        data-terminal-surface="true"
        ref={containerRef}
      />
    </div>
  );
};
