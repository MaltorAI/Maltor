import { Delete02Icon, TerminalIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { HostId } from "@maltor/contract";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@maltor/ui/components/ui/card";
import { OFFICIAL_MONO_PRESETS } from "@maltor/ui/fonts/presets";
import { fontStore } from "@maltor/ui/fonts/store";
import type { OfficialMonoFontPresetId } from "@maltor/ui/fonts/types";
import { themeStore } from "@maltor/ui/theme";
import { FitAddon } from "@xterm/addon-fit";
import { Unicode11Addon } from "@xterm/addon-unicode11";

import "@xterm/xterm/css/xterm.css";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { Terminal } from "@xterm/xterm";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import { useHostPool } from "@/features/hosts";
import { focusScopeManager } from "@/lib/focus-scope";

const resolveCssColorToHex = (cssColor: string): string | undefined => {
  if (cssColor.length === 0 || globalThis.document === undefined) {
    return undefined;
  }
  const canvas = globalThis.document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d");
  if (context === null) {
    return undefined;
  }
  context.fillStyle = cssColor;
  context.fillRect(0, 0, 1, 1);
  const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
  if (red === undefined || green === undefined || blue === undefined) {
    return undefined;
  }
  const hex = [red, green, blue]
    .map((channel) => channel.toString(16).padStart(2, "0"))
    .join("");
  return `#${hex}`;
};

const readTerminalTheme = () => {
  if (globalThis.document === undefined) {
    return {};
  }
  const styles = globalThis.getComputedStyle(
    globalThis.document.documentElement
  );
  const background = resolveCssColorToHex(
    styles.getPropertyValue("--card").trim()
  );
  const foreground = resolveCssColorToHex(
    styles.getPropertyValue("--card-foreground").trim()
  );
  const cursor = resolveCssColorToHex(
    styles.getPropertyValue("--primary").trim()
  );
  return {
    ...(background === undefined ? {} : { background }),
    ...(foreground === undefined ? {} : { foreground }),
    ...(cursor === undefined ? {} : { cursor }),
  };
};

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

export interface DiagnosticTerminalProps {
  hostId: HostId;
}

export const DiagnosticTerminal = ({ hostId }: DiagnosticTerminalProps) => {
  const { t } = useTranslation();
  const pool = useHostPool();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const scopeTokenRef = useRef<number | null>(null);
  const activeScope = useSyncExternalStore(
    focusScopeManager.subscribe,
    focusScopeManager.getActiveScope
  );

  useEffect(() => {
    const container = containerRef.current;
    if (container === null) {
      return () => {
        // Container not yet mounted.
      };
    }

    let disposed = false;

    const terminal = new Terminal({
      allowProposedApi: true,
      convertEol: true,
      cursorBlink: true,
      fontFamily: readTerminalFontFamily(),
      fontSize: 13,
      fontWeight: "400",
      fontWeightBold: "600",
      theme: readTerminalTheme(),
    });

    const fitAddon = new FitAddon();
    const unicodeAddon = new Unicode11Addon();
    const webLinksAddon = new WebLinksAddon();

    const fitSafely = () => {
      if (disposed) {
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
      const nextFontFamily = readTerminalFontFamily();
      if (terminal.options.fontFamily !== nextFontFamily) {
        terminal.options.fontFamily = nextFontFamily;
      }
      terminal.clearTextureAtlas();
      fitSafely();
    };

    const syncAfterDocumentFontsReady = async (): Promise<void> => {
      const fontSet = globalThis.document?.fonts;
      if (fontSet === undefined) {
        return;
      }
      await fontSet.ready;
      if (!disposed) {
        syncTerminalFont();
      }
    };

    const syncTerminalFontWhenReady = () => {
      syncTerminalFont();
      void syncAfterDocumentFontsReady();
    };

    terminal.loadAddon(fitAddon);
    terminal.loadAddon(unicodeAddon);
    terminal.loadAddon(webLinksAddon);
    terminal.unicode.activeVersion = "11";
    terminal.open(container);
    fitSafely();
    void syncAfterDocumentFontsReady();

    terminal.writeln(
      `maltor: attached ref-piped PTY stream for host [${hostId}]`
    );
    terminalRef.current = terminal;

    const unsubscribePty = pool.onPtyOutput(hostId, ({ chunk }) => {
      terminal.write(chunk);
    });
    const unsubscribeTheme = themeStore.subscribe(() => {
      terminal.options.theme = readTerminalTheme();
    });

    const initialFontSnapshot = fontStore.getSnapshot();
    let lastMonoPresetId = initialFontSnapshot.preferences.monoPresetId;
    let lastMonoStatus = initialFontSnapshot.monoStatus;
    const unsubscribeFont = fontStore.subscribe(() => {
      const nextSnapshot = fontStore.getSnapshot();
      const presetChanged =
        nextSnapshot.preferences.monoPresetId !== lastMonoPresetId;
      const monoBecameReady =
        nextSnapshot.monoStatus === "ready" && lastMonoStatus !== "ready";
      lastMonoPresetId = nextSnapshot.preferences.monoPresetId;
      lastMonoStatus = nextSnapshot.monoStatus;
      if (presetChanged || monoBecameReady) {
        syncTerminalFontWhenReady();
      }
    });

    const resizeObserver =
      globalThis.ResizeObserver === undefined
        ? null
        : new globalThis.ResizeObserver(() => {
            fitSafely();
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
      container.removeEventListener("focusin", handleFocusIn);
      container.removeEventListener("focusout", handleFocusOut);
      if (scopeTokenRef.current !== null) {
        focusScopeManager.popScope(scopeTokenRef.current);
        scopeTokenRef.current = null;
      }
      resizeObserver?.disconnect();
      unsubscribeFont();
      unsubscribeTheme();
      unsubscribePty();
      terminal.dispose();
      terminalRef.current = null;
    };
  }, [hostId, pool]);

  const handleWriteTestLine = () => {
    terminalRef.current?.writeln(
      `[local-test] host=${hostId} at ${new Date().toISOString()}`
    );
  };

  const handleClear = () => {
    terminalRef.current?.clear();
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex min-w-0 items-center gap-2">
          <HugeiconsIcon
            aria-hidden="true"
            className="text-muted-foreground size-4 shrink-0"
            icon={TerminalIcon}
            strokeWidth={2}
          />
          <CardTitle>{t("terminal.cardTitle")}</CardTitle>
          {activeScope === "terminal" ? (
            <Badge variant="default">{t("terminal.focusedBadge")}</Badge>
          ) : null}
        </div>
        <CardDescription>{t("terminal.cardDescription")}</CardDescription>
        <CardAction>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={handleWriteTestLine}
              size="sm"
              type="button"
              variant="outline"
            >
              {t("terminal.writeTestLine")}
            </Button>
            <Button
              onClick={handleClear}
              size="sm"
              type="button"
              variant="ghost"
            >
              <HugeiconsIcon
                aria-hidden="true"
                data-icon="inline-start"
                icon={Delete02Icon}
                strokeWidth={2}
              />
              {t("terminal.clearTerminal")}
            </Button>
          </div>
        </CardAction>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-2">
          <div
            className="border-border bg-card h-64 w-full overflow-hidden rounded-lg border p-2"
            data-terminal-surface="true"
            ref={containerRef}
          />
          <p className="text-muted-foreground text-xs">
            {t("terminal.focusHint")}
          </p>
        </div>
      </CardContent>
    </Card>
  );
};
