import type { HostId } from "@maltor/contract";
import { FitAddon } from "@xterm/addon-fit";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { Terminal } from "@xterm/xterm";

import "@xterm/xterm/css/xterm.css";
import { Terminal as TerminalIcon, Trash2 } from "lucide-react";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useHostPool } from "@/connection/host-pool-context";
import { appearanceStore } from "@/host/appearance";
import { focusScopeManager } from "@/host/focus-scope";

const readTerminalTheme = (resolvedTheme: "light" | "dark") => {
  if (globalThis.document === undefined) {
    return {};
  }
  const styles = globalThis.getComputedStyle(
    globalThis.document.documentElement
  );
  const background = styles.getPropertyValue("--terminal-background").trim();
  const foreground = styles.getPropertyValue("--terminal-foreground").trim();
  const cursor = styles.getPropertyValue("--terminal-cursor").trim();
  const fallbackBackground =
    resolvedTheme === "dark" ? "rgb(10 13 17)" : "rgb(15 19 24)";
  return {
    background: background.length > 0 ? background : fallbackBackground,
    ...(foreground.length > 0 ? { foreground } : {}),
    ...(cursor.length > 0 ? { cursor } : {}),
  };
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
  const appearance = useSyncExternalStore(
    appearanceStore.subscribe,
    appearanceStore.getSnapshot
  );

  useEffect(() => {
    const container = containerRef.current;
    if (container === null) {
      return () => {
        // Container not yet mounted.
      };
    }

    const terminal = new Terminal({
      allowProposedApi: true,
      convertEol: true,
      cursorBlink: true,
      fontFamily:
        "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
      fontSize: 13,
      theme: readTerminalTheme(appearanceStore.getSnapshot().resolvedTheme),
    });

    const fitAddon = new FitAddon();
    const unicodeAddon = new Unicode11Addon();
    const webLinksAddon = new WebLinksAddon();

    terminal.loadAddon(fitAddon);
    terminal.loadAddon(unicodeAddon);
    terminal.loadAddon(webLinksAddon);
    terminal.unicode.activeVersion = "11";
    terminal.open(container);
    fitAddon.fit();

    terminal.writeln(
      `maltor: attached ref-piped PTY stream for host [${hostId}]`
    );
    terminalRef.current = terminal;

    const unsubscribePty = pool.onPtyOutput(hostId, ({ chunk }) => {
      terminal.write(chunk);
    });

    const resizeObserver =
      globalThis.ResizeObserver === undefined
        ? null
        : new globalThis.ResizeObserver(() => {
            try {
              fitAddon.fit();
            } catch {
              // Ignore transient resize errors while hidden.
            }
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
      container.removeEventListener("focusin", handleFocusIn);
      container.removeEventListener("focusout", handleFocusOut);
      if (scopeTokenRef.current !== null) {
        focusScopeManager.popScope(scopeTokenRef.current);
        scopeTokenRef.current = null;
      }
      resizeObserver?.disconnect();
      unsubscribePty();
      terminal.dispose();
      terminalRef.current = null;
    };
  }, [hostId, pool]);

  useEffect(() => {
    const terminal = terminalRef.current;
    if (terminal !== null) {
      terminal.options.theme = readTerminalTheme(appearance.resolvedTheme);
    }
  }, [appearance.resolvedTheme]);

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
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex items-center gap-2">
              <TerminalIcon className="text-muted-foreground size-4 shrink-0" />
              <CardTitle>{t("terminal.cardTitle")}</CardTitle>
              {activeScope === "terminal" ? (
                <Badge variant="connected">{t("terminal.focusedBadge")}</Badge>
              ) : null}
            </div>
            <CardDescription>{t("terminal.cardDescription")}</CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button
              onClick={handleWriteTestLine}
              size="sm"
              type="button"
              variant="outline"
            >
              {t("terminal.writeTestLine")}
            </Button>
            <Button
              aria-label={t("terminal.clearTerminal")}
              onClick={handleClear}
              size="sm"
              type="button"
              variant="ghost"
            >
              <Trash2 className="size-3.5" />
              <span>{t("terminal.clearTerminal")}</span>
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-2">
          <div
            className="border-border bg-terminal-background h-64 w-full overflow-hidden rounded-md border p-2"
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
