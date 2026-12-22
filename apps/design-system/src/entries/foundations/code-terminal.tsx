import { CodeBlock } from "@maltor/ui/blocks/code/code-block";
import type { DiffStyleMode } from "@maltor/ui/blocks/code/diff-view";
import { DiffView } from "@maltor/ui/blocks/code/diff-view";
import { SegmentedControl } from "@maltor/ui/components/segmented-control";
import { Badge } from "@maltor/ui/components/ui/badge";
import {
  CODE_THEME_PAIRS,
  loadShikiTheme,
  resolveShikiThemeName,
  resolveTerminalTheme,
  subscribeShikiThemeCache,
  themeStore,
} from "@maltor/ui/theme";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas, SpecTable } from "../../doc/section";

const ANSI_SWATCHES = [
  { key: "black", shikiKey: "terminal.ansiBlack" },
  { key: "red", shikiKey: "terminal.ansiRed" },
  { key: "green", shikiKey: "terminal.ansiGreen" },
  { key: "yellow", shikiKey: "terminal.ansiYellow" },
  { key: "blue", shikiKey: "terminal.ansiBlue" },
  { key: "magenta", shikiKey: "terminal.ansiMagenta" },
  { key: "cyan", shikiKey: "terminal.ansiCyan" },
  { key: "white", shikiKey: "terminal.ansiWhite" },
  { key: "brightBlack", shikiKey: "terminal.ansiBrightBlack" },
  { key: "brightRed", shikiKey: "terminal.ansiBrightRed" },
  { key: "brightGreen", shikiKey: "terminal.ansiBrightGreen" },
  { key: "brightYellow", shikiKey: "terminal.ansiBrightYellow" },
  { key: "brightBlue", shikiKey: "terminal.ansiBrightBlue" },
  { key: "brightMagenta", shikiKey: "terminal.ansiBrightMagenta" },
  { key: "brightCyan", shikiKey: "terminal.ansiBrightCyan" },
  { key: "brightWhite", shikiKey: "terminal.ansiBrightWhite" },
] as const;

const SAMPLE_CODE_CONTENTS = `import { loadShikiTheme, resolveShikiThemeName, resolveTerminalTheme } from "@maltor/ui/theme";

export async function syncTerminalPalette(
  codeThemeId: "github" | "vitesse" | "catppuccin" | "rose-pine",
  appearance: "light" | "dark"
) {
  const themeName = resolveShikiThemeName(codeThemeId, appearance);
  const shikiTheme = await loadShikiTheme(themeName);
  return resolveTerminalTheme({ appearance, codeThemeId, shikiTheme });
}
`;

const SAMPLE_DIFF_OLD = {
  name: "apps/web/src/pages/diagnostics/terminal.tsx",
  contents: `const terminal = new Terminal({
  allowProposedApi: true,
  convertEol: true,
  cursorBlink: true,
  fontFamily: readTerminalFontFamily(),
  fontSize: fontStore.getSnapshot().preferences.codeFontSize,
  theme: resolveTerminalTheme(),
});
`,
} as const;

const SAMPLE_DIFF_NEW = {
  name: "apps/web/src/pages/diagnostics/terminal.tsx",
  contents: `const terminal = new Terminal({
  allowProposedApi: true,
  convertEol: true,
  cursorBlink: true,
  fontFamily: readTerminalFontFamily(),
  fontSize: fontStore.getSnapshot().preferences.codeFontSize,
  minimumContrastRatio: 4.5,
  theme: resolveTerminalTheme({
    appearance: snapshot.resolvedTheme,
    codeThemeId: snapshot.codeThemeId,
  }),
});
`,
} as const;

let shikiCacheVersion = 0;
const subscribeShikiVersion = (listener: () => void): (() => void) =>
  subscribeShikiThemeCache(() => {
    shikiCacheVersion += 1;
    listener();
  });
const getShikiCacheVersion = (): number => shikiCacheVersion;

interface CodeTerminalEntryProps {
  readonly entry: CatalogEntry;
}

export const CodeTerminalEntry = ({ entry }: CodeTerminalEntryProps) => {
  const { t } = useTranslation();
  const [diffStyle, setDiffStyle] = useState<DiffStyleMode>("unified");
  const snapshot = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );
  // Subscribe to lazy Shiki theme cache loads so terminal colors refresh immediately once loaded.
  const cacheVersion = useSyncExternalStore(
    subscribeShikiVersion,
    getShikiCacheVersion
  );

  const activeShikiThemeName = resolveShikiThemeName(
    snapshot.codeThemeId,
    snapshot.resolvedTheme
  );

  useEffect(() => {
    const loadActiveTheme = async (): Promise<void> => {
      try {
        await loadShikiTheme(activeShikiThemeName);
      } catch {
        // Fallback terminal theme remains active when lazy chunk loading fails.
      }
    };
    void loadActiveTheme();
  }, [activeShikiThemeName]);

  // `cacheVersion` triggers re-resolution once the lazy Shiki theme JSON lands in memory.
  const resolvedTerminal =
    cacheVersion >= 0
      ? resolveTerminalTheme({
          appearance: snapshot.resolvedTheme,
          codeThemeId: snapshot.codeThemeId,
        })
      : resolveTerminalTheme();

  const pairRows = CODE_THEME_PAIRS.map((pair) => ({
    key: pair.id,
    cells: [
      <div className="flex items-center gap-2" key="name">
        <span className="text-foreground font-medium">{pair.name}</span>
        {pair.id === snapshot.codeThemeId ? (
          <Badge variant="secondary">{t("packs.active")}</Badge>
        ) : null}
      </div>,
      <code className="font-mono" key="light">
        {pair.light}
      </code>,
      <code className="font-mono" key="dark">
        {pair.dark}
      </code>,
    ],
  }));

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("codeTerminalDoc.syntaxDesc")}
        title={t("codeTerminalDoc.syntaxTitle")}
      >
        <LiveCanvas flush>
          <div className="border-hairline bg-muted/50 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-xs">
            <span className="text-muted-foreground min-w-0 truncate font-mono">
              packages/ui/src/theme/terminal.ts
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              <Badge variant="outline">{activeShikiThemeName}</Badge>
              <Badge variant="secondary">{snapshot.resolvedTheme}</Badge>
            </div>
          </div>
          <CodeBlock
            appearance={snapshot.resolvedTheme}
            codeThemeId={snapshot.codeThemeId}
            contents={SAMPLE_CODE_CONTENTS}
            disableFileHeader
            name="packages/ui/src/theme/terminal.ts"
          />
        </LiveCanvas>
      </DocSection>

      <DocSection
        description={t("codeTerminalDoc.diffDesc")}
        title={t("codeTerminalDoc.diffTitle")}
      >
        <LiveCanvas flush>
          <div className="border-hairline bg-muted/50 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-xs">
            <span className="text-muted-foreground min-w-0 truncate font-mono">
              {SAMPLE_DIFF_NEW.name}
            </span>
            <SegmentedControl<DiffStyleMode>
              ariaLabel={t("codeTerminalDoc.diffStyleLabel")}
              layoutId="code-terminal-diff-style"
              onValueChange={setDiffStyle}
              options={[
                { value: "unified", label: t("codeTerminalDoc.diffUnified") },
                { value: "split", label: t("codeTerminalDoc.diffSplit") },
              ]}
              size="sm"
              value={diffStyle}
            />
          </div>
          <DiffView
            appearance={snapshot.resolvedTheme}
            codeThemeId={snapshot.codeThemeId}
            diffStyle={diffStyle}
            disableFileHeader
            newFile={SAMPLE_DIFF_NEW}
            oldFile={SAMPLE_DIFF_OLD}
          />
        </LiveCanvas>
      </DocSection>

      <DocSection
        description={t("codeTerminalDoc.terminalDesc")}
        title={t("codeTerminalDoc.terminalTitle")}
      >
        <div className="flex flex-col gap-5">
          <LiveCanvas flush>
            <div
              className="flex flex-col gap-2 p-5 font-mono [font-size:var(--app-code-size)] leading-relaxed"
              data-terminal-surface="true"
              style={{
                backgroundColor: resolvedTerminal.background,
                color: resolvedTerminal.foreground,
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <span style={{ color: resolvedTerminal.green }}>
                    maltor@local
                  </span>
                  <span>:</span>
                  <span style={{ color: resolvedTerminal.blue }}>~/Maltor</span>
                  <span>$ pnpm --filter @maltor/ui test</span>
                </span>
                <span
                  className="rounded-xs px-1.5 py-0.5"
                  style={{
                    backgroundColor: resolvedTerminal.selectionBackground,
                  }}
                >
                  selection ({resolvedTerminal.selectionBackground})
                </span>
              </div>
              <p style={{ color: resolvedTerminal.cyan }}>
                RUN v5.1.2 /Maltor/packages/ui
              </p>
              <p>
                <span style={{ color: resolvedTerminal.green }}>✓</span>{" "}
                src/theme/terminal.test.ts{" "}
                <span style={{ color: resolvedTerminal.yellow }}>
                  (3 tests)
                </span>
              </p>
              <p>
                <span style={{ color: resolvedTerminal.magenta }}>INFO</span>{" "}
                theme={activeShikiThemeName} bg={resolvedTerminal.background}{" "}
                fg={resolvedTerminal.foreground} cursor=
                {resolvedTerminal.cursor}
              </p>
              <p>
                <span style={{ color: resolvedTerminal.red }}>ERR!</span>{" "}
                simulated failure sample{" "}
                <span style={{ color: resolvedTerminal.brightBlack }}>
                  (minimumContrastRatio: 4.5 in apps/web xterm)
                </span>
              </p>
            </div>
          </LiveCanvas>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
            {ANSI_SWATCHES.map((swatch) => (
              <div
                className="border-hairline bg-card flex flex-col gap-1.5 rounded-lg border p-2"
                key={swatch.key}
              >
                <span
                  aria-hidden="true"
                  className="border-hairline h-6 w-full rounded-sm border"
                  style={{ backgroundColor: resolvedTerminal[swatch.key] }}
                />
                <span className="text-foreground truncate font-mono text-xs font-medium">
                  {swatch.key}
                </span>
                <span className="text-muted-foreground truncate font-mono text-xs tabular-nums">
                  {resolvedTerminal[swatch.key]}
                </span>
              </div>
            ))}
          </div>
        </div>
      </DocSection>

      <DocSection
        description={t("codeTerminalDoc.pairsDesc")}
        title={t("codeTerminalDoc.pairsTitle")}
      >
        <SpecTable
          headers={[
            t("codeTerminalDoc.pairTable.theme"),
            t("codeTerminalDoc.pairTable.light"),
            t("codeTerminalDoc.pairTable.dark"),
          ]}
          rows={pairRows}
        />
      </DocSection>
    </DocPage>
  );
};
