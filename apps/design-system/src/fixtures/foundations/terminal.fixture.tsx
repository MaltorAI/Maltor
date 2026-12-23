import {
  loadShikiTheme,
  resolveShikiThemeName,
  resolveTerminalTheme,
  subscribeShikiThemeCache,
  themeStore,
} from "@maltor/ui/theme";
import { useEffect, useSyncExternalStore } from "react";

import { CodeTypographyToolbar } from "../shared/code-toolbar";

const ANSI_SWATCHES = [
  "black",
  "red",
  "green",
  "yellow",
  "blue",
  "magenta",
  "cyan",
  "white",
  "brightBlack",
  "brightRed",
  "brightGreen",
  "brightYellow",
  "brightBlue",
  "brightMagenta",
  "brightCyan",
  "brightWhite",
] as const;

let shikiCacheVersion = 0;
const subscribeShikiVersion = (listener: () => void): (() => void) =>
  subscribeShikiThemeCache(() => {
    shikiCacheVersion += 1;
    listener();
  });
const getShikiCacheVersion = (): number => shikiCacheVersion;

const useResolvedTerminalTheme = () => {
  const snapshot = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );
  const cacheVersion = useSyncExternalStore(
    subscribeShikiVersion,
    getShikiCacheVersion
  );

  const activeThemeName = resolveShikiThemeName(
    snapshot.codeThemeId,
    snapshot.resolvedTheme
  );

  useEffect(() => {
    const loadActive = async (): Promise<void> => {
      try {
        await loadShikiTheme(activeThemeName);
      } catch {
        // Fallback terminal palette remains active when lazy chunk load fails.
      }
    };
    void loadActive();
  }, [activeThemeName]);

  const resolvedTerminal =
    cacheVersion >= 0
      ? resolveTerminalTheme({
          appearance: snapshot.resolvedTheme,
          codeThemeId: snapshot.codeThemeId,
        })
      : resolveTerminalTheme();

  return { activeThemeName, resolvedTerminal };
};

const TerminalPreviewCase = () => {
  const { activeThemeName, resolvedTerminal } = useResolvedTerminalTheme();

  return (
    <div
      className="border-hairline flex flex-col gap-1.5 rounded-xl border p-4 font-mono [font-size:var(--app-code-size)] leading-relaxed"
      data-terminal-surface="true"
      style={{
        backgroundColor: resolvedTerminal.background,
        color: resolvedTerminal.foreground,
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          <span style={{ color: resolvedTerminal.green }}>maltor@local</span>:
          <span style={{ color: resolvedTerminal.blue }}>~/Maltor</span>$ pnpm
          --filter @maltor/ui test
        </span>
        <span
          className="rounded-xs px-1.5 py-0.5"
          style={{ backgroundColor: resolvedTerminal.selectionBackground }}
        >
          selection
        </span>
      </div>
      <p style={{ color: resolvedTerminal.cyan }}>
        RUN v5.1.2 /Maltor/packages/ui
      </p>
      <p>
        <span style={{ color: resolvedTerminal.green }}>✓</span>{" "}
        src/theme/terminal.test.ts{" "}
        <span style={{ color: resolvedTerminal.yellow }}>(3 tests)</span>
      </p>
      <p>
        <span style={{ color: resolvedTerminal.magenta }}>INFO</span> theme=
        {activeThemeName}
      </p>
      <p>
        <span style={{ color: resolvedTerminal.red }}>ERR!</span> simulated
        failure{" "}
        <span style={{ color: resolvedTerminal.brightBlack }}>
          (minimumContrastRatio: 4.5)
        </span>
      </p>
    </div>
  );
};

const AnsiPaletteCase = () => {
  const { resolvedTerminal } = useResolvedTerminalTheme();

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
      {ANSI_SWATCHES.map((key) => (
        <div
          className="border-hairline bg-card flex flex-col gap-1 rounded-lg border p-2"
          key={key}
        >
          <span
            aria-hidden="true"
            className="border-hairline h-5 w-full rounded-sm border"
            style={{ backgroundColor: resolvedTerminal[key] }}
          />
          <span className="text-foreground truncate font-mono text-xs">
            {key}
          </span>
          <span className="text-muted-foreground truncate font-mono text-xs">
            {resolvedTerminal[key]}
          </span>
        </div>
      ))}
    </div>
  );
};

export const toolbar = () => <CodeTypographyToolbar />;

export default {
  "Terminal Preview": () => <TerminalPreviewCase />,
  "ANSI 16 Palette": () => <AnsiPaletteCase />,
};
