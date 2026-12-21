import { Badge } from "@maltor/ui/components/ui/badge";
import {
  MALTOR_CODEMIRROR_SYNTAX_VARS,
  MALTOR_SHIKI_CSS_VARS,
  resolveTerminalTheme,
  themeStore,
} from "@maltor/ui/theme";
import { cn } from "cn";
import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas, SpecTable } from "../../doc/section";

const ANSI_SWATCHES = [
  {
    key: "black",
    cssVar: "--terminal-ansi-black",
    className: "bg-terminal-ansi-black",
  },
  {
    key: "red",
    cssVar: "--terminal-ansi-red",
    className: "bg-terminal-ansi-red",
  },
  {
    key: "green",
    cssVar: "--terminal-ansi-green",
    className: "bg-terminal-ansi-green",
  },
  {
    key: "yellow",
    cssVar: "--terminal-ansi-yellow",
    className: "bg-terminal-ansi-yellow",
  },
  {
    key: "blue",
    cssVar: "--terminal-ansi-blue",
    className: "bg-terminal-ansi-blue",
  },
  {
    key: "magenta",
    cssVar: "--terminal-ansi-magenta",
    className: "bg-terminal-ansi-magenta",
  },
  {
    key: "cyan",
    cssVar: "--terminal-ansi-cyan",
    className: "bg-terminal-ansi-cyan",
  },
  {
    key: "white",
    cssVar: "--terminal-ansi-white",
    className: "bg-terminal-ansi-white",
  },
  {
    key: "brightBlack",
    cssVar: "--terminal-ansi-bright-black",
    className: "bg-terminal-ansi-bright-black",
  },
  {
    key: "brightRed",
    cssVar: "--terminal-ansi-bright-red",
    className: "bg-terminal-ansi-bright-red",
  },
  {
    key: "brightGreen",
    cssVar: "--terminal-ansi-bright-green",
    className: "bg-terminal-ansi-bright-green",
  },
  {
    key: "brightYellow",
    cssVar: "--terminal-ansi-bright-yellow",
    className: "bg-terminal-ansi-bright-yellow",
  },
  {
    key: "brightBlue",
    cssVar: "--terminal-ansi-bright-blue",
    className: "bg-terminal-ansi-bright-blue",
  },
  {
    key: "brightMagenta",
    cssVar: "--terminal-ansi-bright-magenta",
    className: "bg-terminal-ansi-bright-magenta",
  },
  {
    key: "brightCyan",
    cssVar: "--terminal-ansi-bright-cyan",
    className: "bg-terminal-ansi-bright-cyan",
  },
  {
    key: "brightWhite",
    cssVar: "--terminal-ansi-bright-white",
    className: "bg-terminal-ansi-bright-white",
  },
] as const;

const SAMPLE_CODE_COMMENT =
  "// Surface backdrop inherits --card from the active UI ThemePack";

interface CodeTerminalEntryProps {
  readonly entry: CatalogEntry;
}

export const CodeTerminalEntry = ({ entry }: CodeTerminalEntryProps) => {
  const { t } = useTranslation();
  const snapshot = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );

  // Re-resolve terminal bridge whenever UI ThemePack, appearance, or CodeTheme changes.
  const resolvedTerminal = resolveTerminalTheme({
    appearance: snapshot.resolvedTheme,
    codeThemeId: snapshot.codeThemeId,
  });

  const shikiRows = Object.entries(MALTOR_SHIKI_CSS_VARS).map(
    ([shikiVar, target]) => ({
      key: shikiVar,
      cells: [
        <code className="font-mono" key="var">
          {shikiVar}
        </code>,
        <code className="font-mono" key="target">
          {target}
        </code>,
      ],
    })
  );

  const cmRows = Object.entries(MALTOR_CODEMIRROR_SYNTAX_VARS).map(
    ([role, cssVar]) => ({
      key: role,
      cells: [
        <code className="font-mono" key="role">{`tags.${role}`}</code>,
        <code className="font-mono" key="var">
          {cssVar}
        </code>,
      ],
    })
  );

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("codeTerminalDoc.syntaxDesc")}
        title={t("codeTerminalDoc.syntaxTitle")}
      >
        <LiveCanvas flush>
          <div className="border-hairline bg-muted/50 flex items-center justify-between gap-2 border-b px-4 py-2 text-xs">
            <span className="text-muted-foreground min-w-0 truncate font-mono">
              packages/ui/src/theme/terminal.ts
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              <Badge variant="outline">{snapshot.codeThemeId}</Badge>
              <Badge variant="secondary">{snapshot.resolvedTheme}</Badge>
            </div>
          </div>
          <pre className="bg-card overflow-x-auto p-5 font-mono text-xs leading-relaxed">
            <code>
              <span className="text-code-comment">{SAMPLE_CODE_COMMENT}</span>
              {"\n"}
              <span className="text-code-keyword">export const</span>{" "}
              <span className="text-code-function">resolveTerminalTheme</span>
              <span className="text-code-punctuation">(</span>
              <span className="text-code-variable">options</span>
              <span className="text-code-punctuation">:</span>{" "}
              <span className="text-code-type">ResolveOptions</span>{" "}
              <span className="text-code-operator">=</span>{" "}
              <span className="text-code-punctuation">{"{}"}</span>
              <span className="text-code-punctuation">)</span>
              <span className="text-code-punctuation">:</span>{" "}
              <span className="text-code-type">TerminalThemeColors</span>{" "}
              <span className="text-code-operator">=&gt;</span>{" "}
              <span className="text-code-punctuation">{"{"}</span>
              {"\n  "}
              <span className="text-code-keyword">const</span>{" "}
              <span className="text-code-variable">opacityScale</span>{" "}
              <span className="text-code-operator">=</span>{" "}
              <span className="text-code-number">0.6</span>
              <span className="text-code-punctuation">;</span>
              {"\n  "}
              <span className="text-code-keyword">const</span>{" "}
              <span className="text-code-constant">DEFAULT_TAG</span>{" "}
              <span className="text-code-operator">=</span>{" "}
              <span className="text-code-string">
                &quot;oklch-unified&quot;
              </span>
              <span className="text-code-punctuation">;</span>
              {"\n  "}
              <span className="text-code-keyword">return</span>{" "}
              <span className="text-code-punctuation">{"{"}</span>{" "}
              <span className="text-code-property">selectionBackground</span>
              <span className="text-code-punctuation">:</span>{" "}
              <span className="text-code-tag">DEFAULT_TAG</span>{" "}
              <span className="text-code-punctuation">{"}"}</span>
              <span className="text-code-punctuation">;</span>
              {"\n"}
              <span className="text-code-punctuation">{"};"}</span>
            </code>
          </pre>
        </LiveCanvas>
      </DocSection>

      <DocSection
        description={t("codeTerminalDoc.diffDesc")}
        title={t("codeTerminalDoc.diffTitle")}
      >
        <LiveCanvas flush>
          <div className="bg-card flex flex-col font-mono text-xs leading-relaxed">
            <div className="text-muted-foreground border-hairline bg-muted/40 border-b px-4 py-1.5">
              @@ -53,6 +53,4 @@ apps/web/src/pages/diagnostics/terminal.tsx
            </div>
            <div className="px-4 py-1">
              <span className="text-muted-foreground mr-4 inline-block w-6 tabular-nums select-none">
                52
              </span>
              <span className="text-foreground">
                const terminal = new Terminal({"{"}
              </span>
            </div>
            <div className="bg-diff-del-bg text-diff-del-fg px-4 py-1">
              <span className="mr-4 inline-block w-6 tabular-nums select-none">
                -53
              </span>
              <span>
                {"  "}theme:{" "}
                <span className="bg-diff-del-word-bg rounded-xs px-1">
                  readTerminalTheme()
                </span>
                ,
              </span>
            </div>
            <div className="bg-diff-add-bg text-diff-add-fg px-4 py-1">
              <span className="mr-4 inline-block w-6 tabular-nums select-none">
                +53
              </span>
              <span>
                {"  "}theme:{" "}
                <span className="bg-diff-add-word-bg rounded-xs px-1">
                  resolveTerminalTheme()
                </span>
                ,
              </span>
            </div>
            <div className="px-4 py-1">
              <span className="text-muted-foreground mr-4 inline-block w-6 tabular-nums select-none">
                54
              </span>
              <span className="text-foreground">{"});"}</span>
            </div>
          </div>
        </LiveCanvas>
      </DocSection>

      <DocSection
        description={t("codeTerminalDoc.terminalDesc")}
        title={t("codeTerminalDoc.terminalTitle")}
      >
        <div className="flex flex-col gap-5">
          <LiveCanvas flush>
            <div
              className="bg-card text-card-foreground flex flex-col gap-2 p-5 font-mono text-xs leading-relaxed"
              data-terminal-surface="true"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <span className="text-terminal-ansi-green">maltor@local</span>
                  <span className="text-muted-foreground">:</span>
                  <span className="text-terminal-ansi-blue">~/Maltor</span>
                  <span className="text-muted-foreground">$ </span>
                  <span>pnpm --filter @maltor/ui test</span>
                </span>
                <span className="bg-terminal-selection-bg rounded-xs px-1.5 py-0.5">
                  selected range ({resolvedTerminal.selectionBackground})
                </span>
              </div>
              <p className="text-terminal-ansi-cyan">
                RUN v5.1.2 /Maltor/packages/ui
              </p>
              <p>
                <span className="text-terminal-ansi-green">✓</span>{" "}
                src/theme/code-themes.test.ts{" "}
                <span className="text-terminal-ansi-yellow">(4 tests)</span>{" "}
                <span className="text-muted-foreground">5ms</span>
              </p>
              <p>
                <span className="text-terminal-ansi-magenta">INFO</span> bg=
                {resolvedTerminal.background} fg=
                {resolvedTerminal.foreground} cursor={resolvedTerminal.cursor}
              </p>
              <p>
                <span className="text-terminal-ansi-red">ERR!</span> simulated
                failure sample{" "}
                <span className="text-terminal-ansi-bright-black">
                  (ligatures forced off via data-terminal-surface)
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
                  className={cn(
                    swatch.className,
                    "border-hairline h-6 w-full rounded-sm border"
                  )}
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
        description={t("codeTerminalDoc.bridgesDesc")}
        title={t("codeTerminalDoc.bridgesTitle")}
      >
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
          <div className="flex flex-col gap-2">
            <h3 className="text-foreground text-sm font-medium">
              Shiki v4 (`createCssVariablesTheme`)
            </h3>
            <SpecTable
              headers={["Shiki CSS Variable", "Maltor Target"]}
              rows={shikiRows}
            />
          </div>
          <div className="flex flex-col gap-2">
            <h3 className="text-foreground text-sm font-medium">
              CodeMirror 6 (`@lezer/highlight`)
            </h3>
            <SpecTable headers={["Lezer Tag", "Maltor Token"]} rows={cmRows} />
          </div>
        </div>
      </DocSection>
    </DocPage>
  );
};
