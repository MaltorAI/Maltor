import type {
  MarkdownAnimationStyle,
  MarkdownCaretStyle,
  MarkdownFileLinkTarget,
  MarkdownLabels,
} from "@maltor/ui/blocks/markdown/markdown";
import { Markdown } from "@maltor/ui/blocks/markdown/markdown";
import { SegmentedControl } from "@maltor/ui/components/segmented-control";
import { Button } from "@maltor/ui/components/ui/button";
import { toast } from "@maltor/ui/components/ui/toast";
import { themeStore } from "@maltor/ui/theme";
import { useEffect, useState, useSyncExternalStore } from "react";

import { CodeTypographyToolbar } from "../shared/code-toolbar";

const MARKDOWN_LABELS: MarkdownLabels = {
  copyCode: "Copy code",
  copied: "Copied",
  loading: "Rendering…",
  mermaidAriaLabel: "Mermaid diagram",
  mermaidError: "Failed to render Mermaid diagram.",
  linkSafetyTitle: "Open external link?",
  linkSafetyDescription: "Verify this URL before opening it in a new tab.",
  linkSafetyCancel: "Cancel",
  linkSafetyConfirm: "Open link",
  copyLink: "Copy link",
  close: "Close",
};

const STREAMING_SAMPLE = `## Streamdown & CJK / Math / File Badges

支持中英文混排与 **CJK 标点（全角括号）加粗**、**“引号”边界强调** 以及行内公式 $E = mc^2$ 与复杂度 $\\mathcal{O}(n \\log n)$。

$$
\\int_0^{\\infty} e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}
$$

Inspect [markdown.tsx](file:///Users/dev/Maltor/packages/ui/src/blocks/markdown/markdown.tsx#L1-L45) and [options.ts:76](file:///Users/dev/Maltor/packages/ui/src/blocks/markdown/options.ts:76:7) via controlled \`file://\` badge buttons.

\`\`\`ts
import { resolveShikiThemePair } from "@maltor/ui/theme";

export function describeTheme(codeThemeId: "github" | "vitesse" | "catppuccin" | "rose-pine") {
  const pair = resolveShikiThemePair(codeThemeId);
  return \`\${pair.light} / \${pair.dark}\`;
}
\`\`\`

\`\`\`mermaid
flowchart LR
  A[Streamdown Chunk] --> B{Fence Closed?}
  B -- Yes --> C[Lazy Mermaid SVG]
  B -- No --> D[Keep Code Frame]
\`\`\`
`;

const STATIC_SECURITY_SAMPLE = `### Static Local Image & Security Matrix

Relative image (allowed in \`static\` mode with \`allowRelativeImages\`):

![Local static preview](/markdown-static-preview.svg)

- External image blocked: ![Blocked tracker](https://tracker.example/pixel.png)
- Inline \`data:\` image blocked: ![Blocked data](data:image/png;base64,iVBORw0KGgo=)
- Remote SMB \`file://\` blocked: [Blocked remote SMB](file://evil.example/share/secret.txt)
- Script protocol blocked: [Blocked script](javascript:alert(1))
`;

const LONG_URL_TABLE_SAMPLE = `### Long URL & Wide Table Overflow Guard

Click to trigger Base UI link-safety dialog: [https://api.maltor.example/v1/workspaces/ws_01J9XYZABCDEF1234567890/sessions/sess_unbroken_mobile_overflow_verification_token_2026](https://api.maltor.example/v1/workspaces/ws_01J9XYZABCDEF1234567890/sessions/sess_unbroken_mobile_overflow_verification_token_2026)

| Surface | Package | Theme Channel | Lazy Boundary | Security Policy | Verification |
| --- | --- | --- | --- | --- | --- |
| Markdown Block | \`@maltor/ui/blocks/markdown/markdown\` | Shiki 4 Pair | \`React.lazy\` + curated 28-lang Shiki | \`rehype-harden\` strict | Unit + Build |
| Code Block | \`@maltor/ui/components/ui/code-block\` | Shiki 4 Pair | Lazy \`shiki/core\` + plain fast path | Pure Props | Unit + Build |
| Diff View | \`@maltor/ui/blocks/code/diff-view\` | Shiki 4 Pair | \`React.lazy\` \`@pierre/diffs\` | Shadow DOM isolated | Unit + Build |
`;

const INCOMPLETE_SAMPLES = [
  {
    id: "bold",
    title: "Unclosed Bold",
    content: "当前流式输出停在 **尚未闭合的加粗强调文本",
  },
  {
    id: "link",
    title: "Unclosed Link",
    content:
      "正在流式输出参考链接 [Maltor Architecture](https://api.maltor.example/v1/workspaces/ws_01J9",
  },
  {
    id: "math",
    title: "Unclosed Math",
    content: "级数求和 $$\\sum_{i=1}^{n} \\frac{1}{i^2} = \\frac{\\pi^2}{6}",
  },
  {
    id: "mermaid",
    title: "Unclosed Mermaid Fence",
    content:
      "```mermaid\nflowchart LR\n  A[Streaming Chunk] --> B{Fence Still Open?",
  },
] as const;

// Realistic token cadence (~240 chars/s, batched at ~28ms rAF intervals) matching SSE LLM streams.
const STREAM_CHARS_PER_SECOND = 240;
const STREAM_BATCH_MIN_MS = 28;
const INITIAL_REPLAY_CHARS = 8;

const formatFileTarget = (target: MarkdownFileLinkTarget): string => {
  if (target.line === undefined) {
    return target.path;
  }
  if (target.endLine !== undefined && target.endLine > target.line) {
    return `${target.path} (L${target.line}-L${target.endLine})`;
  }
  if (target.column !== undefined) {
    return `${target.path} (L${target.line}:C${target.column})`;
  }
  return `${target.path} (L${target.line})`;
};

const handleLinkOpen = (url: string) => {
  toast.add({ title: "Link confirmed", description: url, type: "info" });
};

const handleFileOpen = (target: MarkdownFileLinkTarget) => {
  toast.add({
    title: "File badge clicked",
    description: formatFileTarget(target),
    type: "info",
  });
};

const StreamingCase = () => {
  const snapshot = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );
  const [visibleLength, setVisibleLength] = useState(STREAMING_SAMPLE.length);
  const [streaming, setStreaming] = useState(false);
  const [animated, setAnimated] = useState<MarkdownAnimationStyle>("fade");
  const [caret, setCaret] = useState<MarkdownCaretStyle>("none");

  useEffect(() => {
    if (!streaming) {
      return () => {
        // No active animation frame when paused or finished.
      };
    }

    let rafId = 0;
    let lastBatchTime = performance.now();
    let carryChars = 0;
    let finished = false;

    const tick = (now: number) => {
      const elapsedMs = now - lastBatchTime;
      if (elapsedMs >= STREAM_BATCH_MIN_MS) {
        lastBatchTime = now;
        const delta = (elapsedMs / 1000) * STREAM_CHARS_PER_SECOND + carryChars;
        const wholeChars = Math.floor(delta);
        carryChars = delta - wholeChars;

        if (wholeChars > 0) {
          setVisibleLength((prev) => {
            const next = Math.min(STREAMING_SAMPLE.length, prev + wholeChars);
            if (next >= STREAMING_SAMPLE.length) {
              finished = true;
              setStreaming(false);
            }
            return next;
          });
        }
      }
      if (!finished) {
        rafId = globalThis.requestAnimationFrame(tick);
      }
    };

    rafId = globalThis.requestAnimationFrame(tick);

    return () => {
      globalThis.cancelAnimationFrame(rafId);
    };
  }, [streaming]);

  const isPaused =
    !streaming && visibleLength > 0 && visibleLength < STREAMING_SAMPLE.length;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            onClick={() => {
              setVisibleLength(INITIAL_REPLAY_CHARS);
              setStreaming(true);
            }}
            size="xs"
            type="button"
            variant="outline"
          >
            Replay Stream
          </Button>
          {streaming || isPaused ? (
            <Button
              onClick={() => {
                setStreaming((prev) => !prev);
              }}
              size="xs"
              type="button"
              variant="secondary"
            >
              {streaming ? "Pause" : "Resume"}
            </Button>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl<MarkdownAnimationStyle>
            ariaLabel="Reveal animation"
            layoutId="fixture-markdown-animated"
            onValueChange={setAnimated}
            options={[
              { value: "fade", label: "Fade" },
              { value: "blur", label: "Blur" },
              { value: "none", label: "None" },
            ]}
            size="sm"
            value={animated}
          />
          <SegmentedControl<MarkdownCaretStyle>
            ariaLabel="Stream caret"
            layoutId="fixture-markdown-caret"
            onValueChange={setCaret}
            options={[
              { value: "none", label: "No Caret" },
              { value: "circle", label: "Circle" },
              { value: "block", label: "Block" },
            ]}
            size="sm"
            value={caret}
          />
        </div>
      </div>

      <Markdown
        animated={animated}
        appearance={snapshot.resolvedTheme}
        caret={caret}
        codeThemeId={snapshot.codeThemeId}
        content={STREAMING_SAMPLE.slice(0, visibleLength)}
        isAnimating={streaming}
        labels={MARKDOWN_LABELS}
        mode="streaming"
        onFileOpen={handleFileOpen}
        onLinkOpen={handleLinkOpen}
      />
    </div>
  );
};

const StaticAndLocalImageCase = () => {
  const snapshot = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );
  const origin =
    globalThis.location === undefined ? undefined : globalThis.location.origin;

  return (
    <div className="mx-auto w-full max-w-3xl">
      <Markdown
        allowRelativeImages
        appearance={snapshot.resolvedTheme}
        codeThemeId={snapshot.codeThemeId}
        content={STATIC_SECURITY_SAMPLE}
        defaultOrigin={origin}
        labels={MARKDOWN_LABELS}
        mode="static"
        onFileOpen={handleFileOpen}
        onLinkOpen={handleLinkOpen}
      />
    </div>
  );
};

const IncompleteSyntaxCase = () => {
  const snapshot = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );

  return (
    <div className="mx-auto grid w-full max-w-3xl grid-cols-1 gap-3 md:grid-cols-2">
      {INCOMPLETE_SAMPLES.map((sample) => (
        <section
          className="border-border bg-muted/20 min-w-0 rounded-lg border p-3.5"
          key={sample.id}
        >
          <p className="text-muted-foreground mb-2 font-mono text-xs">
            {sample.title}
          </p>
          <Markdown
            animated="fade"
            appearance={snapshot.resolvedTheme}
            caret="none"
            codeThemeId={snapshot.codeThemeId}
            content={sample.content}
            isAnimating
            labels={MARKDOWN_LABELS}
            mode="streaming"
            onFileOpen={handleFileOpen}
            onLinkOpen={handleLinkOpen}
          />
        </section>
      ))}
    </div>
  );
};

const LongUrlAndWideTableCase = () => {
  const snapshot = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );

  return (
    <div className="mx-auto w-full max-w-3xl">
      <Markdown
        appearance={snapshot.resolvedTheme}
        codeThemeId={snapshot.codeThemeId}
        content={LONG_URL_TABLE_SAMPLE}
        labels={MARKDOWN_LABELS}
        mode="static"
        onFileOpen={handleFileOpen}
        onLinkOpen={handleLinkOpen}
      />
    </div>
  );
};

export const toolbar = () => <CodeTypographyToolbar showProseSize />;

export default {
  Streaming: () => <StreamingCase />,
  "Static & Local Image": () => <StaticAndLocalImageCase />,
  "Incomplete Syntax": () => <IncompleteSyntaxCase />,
  "Long URL & Wide Table": () => <LongUrlAndWideTableCase />,
};
