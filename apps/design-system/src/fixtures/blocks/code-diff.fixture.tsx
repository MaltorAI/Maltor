import {
  CodeIcon,
  ComputerTerminal01Icon,
  TextWrapIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { CodeBlock } from "@maltor/ui/blocks/code/code-block";
import { DiffView } from "@maltor/ui/blocks/code/diff-view";
import { Button } from "@maltor/ui/components/ui/button";
import {
  CodeBlock as CodeBlockPrimitive,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "@maltor/ui/components/ui/code-block";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@maltor/ui/components/ui/trace";
import { useHighlightedCode } from "@maltor/ui/hooks/use-highlighted-code";
import { themeStore } from "@maltor/ui/theme";
import { useState, useSyncExternalStore } from "react";

import { CodeTypographyToolbar } from "../shared/code-toolbar";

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

const SAMPLE_SLICE_CONTENTS = `export const useSessionStream = (sessionId: string, endpointUrl: string) => {
  const controller = new AbortController();
  const headers = { accept: "text/event-stream", "x-maltor-session": sessionId };
  return fetch(\`\${endpointUrl}/v1/sessions/\${sessionId}/events?replay=cursor\`, { headers, signal: controller.signal });
};`;

const SAMPLE_LOG_LINES = Array.from(
  { length: 28 },
  (_, index) =>
    `[18:42:${String(index).padStart(2, "0")}.104] maltord INFO  session=ses_01J9 worker=acp-v1 event=tool_call_completed duration=${14 + ((index * 11) % 75)}ms`
).join("\n");

const SAMPLE_TOOL_COMMAND_OUTPUT = `$ pnpm --filter @maltor/ui test
 ✓ src/blocks/code/shiki-highlighter.test.ts (14 tests) 38ms
 ✓ src/blocks/markdown/security.test.ts (125 tests) 241ms
 Test Files  2 passed (2)
      Tests  139 passed (139)`;

const SAMPLE_ERROR_STACK = `Error: EACCES: permission denied, open '/etc/maltor/daemon.sock'
    at Object.openSync (node:fs:562:18)
    at createUnixListener (apps/daemon/src/transport/http.ts:84:14)
    at startDaemonServer (apps/daemon/src/index.ts:42:9)`;

const SAMPLE_DIFF_OLD = {
  name: "apps/daemon/src/transport/http.ts",
  contents: `const body = fs.readFileSync(realFilePath);
return new Response(body, {
  status: 200,
  headers: { "content-type": mimeType },
});
`,
} as const;

const SAMPLE_DIFF_NEW = {
  name: "apps/daemon/src/transport/http.ts",
  contents: `const stream = fs.createReadStream(realFilePath);
return new Response(Readable.toWeb(stream), {
  status: 200,
  headers: {
    "content-type": mimeType,
    "cache-control": "public, max-age=31536000, immutable",
  },
});
`,
} as const;

const CodeBlockCase = () => {
  const snapshot = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );
  const [wrap, setWrap] = useState(false);

  return (
    <CodeBlock
      actions={
        <Button
          aria-label="Toggle line wrap"
          aria-pressed={wrap}
          onClick={() => {
            setWrap((prev) => !prev);
          }}
          size="icon-xs"
          type="button"
          variant={wrap ? "secondary" : "ghost"}
        >
          <HugeiconsIcon
            aria-hidden="true"
            icon={TextWrapIcon}
            strokeWidth={1.75}
          />
        </Button>
      }
      appearance={snapshot.resolvedTheme}
      codeThemeId={snapshot.codeThemeId}
      contents={SAMPLE_CODE_CONTENTS}
      name="packages/ui/src/theme/terminal.ts"
      overflow={wrap ? "wrap" : "scroll"}
      titleIcon={
        <HugeiconsIcon aria-hidden="true" icon={CodeIcon} strokeWidth={1.75} />
      }
    />
  );
};

const StartLineAndWrapCase = () => {
  const snapshot = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );
  const [wrap, setWrap] = useState(true);
  const highlightedLines = useHighlightedCode(
    SAMPLE_SLICE_CONTENTS,
    "tsx",
    snapshot.codeThemeId
  );
  const indexedLines = highlightedLines.map((line, offset) => ({
    line,
    lineNumber: 42 + offset,
  }));

  return (
    <div className="flex flex-col gap-3">
      <CodeBlockPrimitive data-appearance={snapshot.resolvedTheme}>
        <CodeBlockHeader>
          <CodeBlockTitle>
            <HugeiconsIcon
              aria-hidden="true"
              icon={CodeIcon}
              strokeWidth={1.75}
            />
            apps/web/src/features/sessions/stream.tsx (L42)
          </CodeBlockTitle>
          <CodeBlockActions>
            <Button
              aria-label="Toggle line wrap"
              aria-pressed={wrap}
              onClick={() => {
                setWrap((prev) => !prev);
              }}
              size="icon-xs"
              type="button"
              variant={wrap ? "secondary" : "ghost"}
            >
              <HugeiconsIcon
                aria-hidden="true"
                icon={TextWrapIcon}
                strokeWidth={1.75}
              />
            </Button>
            <CodeBlockCopyButton value={SAMPLE_SLICE_CONTENTS} />
          </CodeBlockActions>
        </CodeBlockHeader>
        <CodeBlockContent
          className="[font-size:var(--app-code-size)]"
          lineNumbers
          startLine={42}
          wrap={wrap}
        >
          {indexedLines.map((entry) => (
            <CodeBlockLine
              key={entry.lineNumber}
              variant={entry.lineNumber === 44 ? "highlighted" : "default"}
            >
              {entry.line}
            </CodeBlockLine>
          ))}
        </CodeBlockContent>
      </CodeBlockPrimitive>

      <CodeBlock
        appearance={snapshot.resolvedTheme}
        codeThemeId={snapshot.codeThemeId}
        contents="(* Exotic language falls back cleanly to plain text without loading extra grammars. *)\nPlot[Sin[x], {x, 0, 2 Pi}]"
        disableLineNumbers
        lang="wolfram"
        name="fallback-sample.wl (plain-text fallback)"
      />
    </div>
  );
};

const PlainLogScrollCase = () => (
  <CodeBlock
    contents={SAMPLE_LOG_LINES}
    disableLineNumbers
    maxHeight={192}
    name="maltord runtime log (plain-text fast path)"
    plainText
    titleIcon={
      <HugeiconsIcon
        aria-hidden="true"
        icon={ComputerTerminal01Icon}
        strokeWidth={1.75}
      />
    }
  />
);

const TraceAndDestructiveCase = () => (
  <div className="flex flex-col gap-4">
    <Trace>
      <TraceCollapsible defaultOpen>
        <TraceCollapsibleTrigger>
          <TraceLine>
            <TraceIcon>
              <HugeiconsIcon
                aria-hidden="true"
                icon={ComputerTerminal01Icon}
                strokeWidth={1.75}
              />
            </TraceIcon>
            <TraceTitle>Ran pnpm --filter @maltor/ui test</TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <CodeBlockPrimitive size="sm">
            <CodeBlockActions>
              <CodeBlockCopyButton value={SAMPLE_TOOL_COMMAND_OUTPUT} />
            </CodeBlockActions>
            <CodeBlockContent className="max-h-48" wrap>
              {SAMPLE_TOOL_COMMAND_OUTPUT}
            </CodeBlockContent>
          </CodeBlockPrimitive>
        </TraceCollapsibleContent>
      </TraceCollapsible>

      <TraceCollapsible defaultOpen>
        <TraceCollapsibleTrigger>
          <TraceLine status="error">
            <TraceIcon>
              <HugeiconsIcon
                aria-hidden="true"
                icon={ComputerTerminal01Icon}
                strokeWidth={1.75}
              />
            </TraceIcon>
            <TraceTitle>Failed to bind daemon socket</TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <CodeBlock
            contents={SAMPLE_ERROR_STACK}
            disableLineNumbers
            name="stderr (exit 1)"
            overflow="wrap"
            size="sm"
            variant="destructive"
          />
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  </div>
);

const UnifiedDiffCase = () => {
  const snapshot = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );

  return (
    <div className="border-border overflow-hidden rounded-xl border">
      <DiffView
        appearance={snapshot.resolvedTheme}
        codeThemeId={snapshot.codeThemeId}
        diffStyle="unified"
        newFile={SAMPLE_DIFF_NEW}
        oldFile={SAMPLE_DIFF_OLD}
      />
    </div>
  );
};

const SplitDiffCase = () => {
  const snapshot = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );

  return (
    <div className="border-border overflow-hidden rounded-xl border">
      <DiffView
        appearance={snapshot.resolvedTheme}
        codeThemeId={snapshot.codeThemeId}
        diffStyle="split"
        newFile={SAMPLE_DIFF_NEW}
        oldFile={SAMPLE_DIFF_OLD}
      />
    </div>
  );
};

export const toolbar = () => <CodeTypographyToolbar />;

export default {
  "Code Block": () => <CodeBlockCase />,
  "Start Line & Wrap": () => <StartLineAndWrapCase />,
  "Plain Log & Scroll": () => <PlainLogScrollCase />,
  "Trace & Destructive": () => <TraceAndDestructiveCase />,
  "Unified Diff": () => <UnifiedDiffCase />,
  "Split Diff": () => <SplitDiffCase />,
};
