import type { MarkdownRenderMode } from "@maltor/ui/blocks/markdown/markdown";
import { Markdown } from "@maltor/ui/blocks/markdown/markdown";
import { SegmentedControl } from "@maltor/ui/components/segmented-control";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import { toast } from "@maltor/ui/components/ui/toast";
import { resolveShikiThemeName, themeStore } from "@maltor/ui/theme";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, SpecTable } from "../../doc/section";
import { ViewportSandbox } from "../../preview/sandbox";
import { navigateTo } from "../../routing/navigation";
import type { PreviewQueryState } from "../../routing/query";
import { serializePreviewQuery } from "../../routing/query";

const SAMPLE_MARKDOWN = `## Maltor Streamdown & 全插件验证

支持中英文混排与 **CJK 标点（全角括号）加粗**、**“引号”边界强调** 以及行内公式 $E = mc^2$ 与复杂度 $\\mathcal{O}(n \\log n)$。

$$
\\int_0^{\\infty} e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}
$$

### Shiki 4 代码高亮与复制控件

\`\`\`ts
import { resolveShikiThemePair } from "@maltor/ui/theme";

export function describeTheme(codeThemeId: "github" | "vitesse" | "catppuccin" | "rose-pine") {
  const pair = resolveShikiThemePair(codeThemeId);
  return \`\${pair.light} / \${pair.dark}\`;
}
\`\`\`

### Mermaid 流程图（围栏闭合后懒渲染）

\`\`\`mermaid
flowchart LR
  A[Streamdown Chunk] --> B{Fence Closed?}
  B -- Yes --> C[Lazy Mermaid SVG]
  B -- No --> D[Keep Code Frame]
\`\`\`

### 长 URL 与窄屏宽表格溢出防护

超长不可断行链接（点击触发 Base UI Link Safety 确认弹窗）：[https://api.maltor.example/v1/workspaces/ws_01J9XYZABCDEF1234567890/sessions/sess_unbroken_mobile_overflow_verification_token_2026](https://api.maltor.example/v1/workspaces/ws_01J9XYZABCDEF1234567890/sessions/sess_unbroken_mobile_overflow_verification_token_2026)

| Surface | Package | Theme Channel | Lazy Boundary | Security Policy | Verification |
| --- | --- | --- | --- | --- | --- |
| Markdown Block | \`@maltor/ui/blocks/markdown/markdown\` | Shiki 4 Pair | \`React.lazy\` + dynamic Mermaid/KaTeX | \`rehype-harden\` strict | Unit + Build |
| Code & Diff | \`@maltor/ui/blocks/code/code-block\` | Shiki 4 Pair | \`React.lazy\` \`@pierre/diffs\` | Shadow DOM isolated | Unit + Build |
| Chat Primitives | \`@maltor/ui/components/ui/*\` | OKLCH Tokens | Zero Radix / Zero Lucide | \`@maltor-extension\` 1:1 | Sync Gate |

### 默认安全拦截（外链图片、data: 图片与危险链接）

- 外链图片拦截：![Blocked external tracker](https://tracker.example/pixel.png)
- 内联 data: 图片拦截：![Blocked data image](data:image/png;base64,iVBORw0KGgo=)
- 危险协议拦截：[Blocked script link](javascript:alert(1))
`;

const STREAM_STEP_CHARS = 48;
const STREAM_INTERVAL_MS = 35;

/** Validates an untrusted query string into a supported `MarkdownRenderMode`. */
export const isMarkdownRenderMode = (
  value: string | null | undefined
): value is MarkdownRenderMode => value === "streaming" || value === "static";

interface MarkdownPreviewProps {
  readonly initialMode?: MarkdownRenderMode;
}

/** Pure isolated Markdown preview rendered inside `/preview/blocks/markdown`. */
export const MarkdownPreview = ({
  initialMode = "streaming",
}: MarkdownPreviewProps) => {
  const { t } = useTranslation();
  const snapshot = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );
  const [visibleLength, setVisibleLength] = useState(SAMPLE_MARKDOWN.length);
  const [isStreamingDemo, setIsStreamingDemo] = useState(false);

  const activeShikiTheme = resolveShikiThemeName(
    snapshot.codeThemeId,
    snapshot.resolvedTheme
  );

  useEffect(() => {
    if (!isStreamingDemo) {
      return () => {
        // No active timer when not replaying stream.
      };
    }
    const timer = globalThis.setInterval(() => {
      setVisibleLength((prev) => {
        const next = prev + STREAM_STEP_CHARS;
        if (next >= SAMPLE_MARKDOWN.length) {
          setIsStreamingDemo(false);
          return SAMPLE_MARKDOWN.length;
        }
        return next;
      });
    }, STREAM_INTERVAL_MS);

    return () => {
      globalThis.clearInterval(timer);
    };
  }, [isStreamingDemo]);

  const renderedContent =
    initialMode === "static"
      ? SAMPLE_MARKDOWN
      : SAMPLE_MARKDOWN.slice(0, visibleLength);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <div className="border-hairline bg-muted/40 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="outline">{initialMode}</Badge>
          <Badge variant="secondary">{activeShikiTheme}</Badge>
          <Badge variant="outline">{snapshot.resolvedTheme}</Badge>
        </div>
        {initialMode === "streaming" ? (
          <Button
            onClick={() => {
              setVisibleLength(40);
              setIsStreamingDemo(true);
            }}
            size="xs"
            type="button"
            variant="outline"
          >
            {isStreamingDemo
              ? t("markdownSpecimen.streamingActive")
              : t("markdownSpecimen.replayStream")}
          </Button>
        ) : null}
      </div>

      <div className="bg-card border-hairline min-w-0 rounded-xl border p-5">
        <Markdown
          appearance={snapshot.resolvedTheme}
          codeThemeId={snapshot.codeThemeId}
          content={renderedContent}
          isAnimating={initialMode === "streaming" && isStreamingDemo}
          labels={{
            copyCode: t("markdownSpecimen.labels.copyCode"),
            copied: t("markdownSpecimen.labels.copied"),
            loading: t("markdownSpecimen.labels.loading"),
            mermaidAriaLabel: t("markdownSpecimen.labels.mermaidAriaLabel"),
            mermaidError: t("markdownSpecimen.labels.mermaidError"),
            linkSafetyTitle: t("markdownSpecimen.labels.linkSafetyTitle"),
            linkSafetyDescription: t(
              "markdownSpecimen.labels.linkSafetyDescription"
            ),
            linkSafetyCancel: t("markdownSpecimen.labels.linkSafetyCancel"),
            linkSafetyConfirm: t("markdownSpecimen.labels.linkSafetyConfirm"),
            copyLink: t("markdownSpecimen.labels.copyLink"),
            close: t("markdownSpecimen.labels.close"),
          }}
          mode={initialMode}
          onLinkOpen={(url) => {
            toast.add({
              title: t("markdownSpecimen.linkConfirmedToast"),
              description: url,
              type: "info",
            });
          }}
        />
      </div>
    </div>
  );
};

interface MarkdownEntryProps {
  readonly entry: CatalogEntry;
  readonly query: PreviewQueryState;
}

export const MarkdownEntry = ({ entry, query }: MarkdownEntryProps) => {
  const { t } = useTranslation();
  const initialMode: MarkdownRenderMode = isMarkdownRenderMode(query.state)
    ? query.state
    : "streaming";
  const [mode, setMode] = useState<MarkdownRenderMode>(initialMode);

  const handleModeChange = (nextMode: MarkdownRenderMode) => {
    setMode(nextMode);
    const search = serializePreviewQuery({
      state: nextMode === "streaming" ? null : nextMode,
      variant: query.variant,
      breakMode: query.breakMode,
      viewport: query.viewport,
    });
    navigateTo(`${entry.path}${search}`, { replace: true });
  };

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("markdownDoc.sandboxDesc")}
        title={t("markdownDoc.sandboxTitle")}
      >
        <ViewportSandbox
          breakMode={query.breakMode}
          controls={
            <SegmentedControl<MarkdownRenderMode>
              ariaLabel={t("markdownDoc.modeLabel")}
              layoutId="markdown-mode-switch"
              onValueChange={handleModeChange}
              options={[
                { value: "streaming", label: t("markdownDoc.modes.streaming") },
                { value: "static", label: t("markdownDoc.modes.static") },
              ]}
              size="sm"
              value={mode}
            />
          }
          entry={entry}
          initialViewport={query.viewport}
          state={mode}
          variant={query.variant}
        />
      </DocSection>

      <DocSection
        description={t("markdownDoc.securityDesc")}
        title={t("markdownDoc.securityTitle")}
      >
        <SpecTable
          headers={[
            t("markdownDoc.table.policy"),
            t("markdownDoc.table.streaming"),
            t("markdownDoc.table.static"),
          ]}
          rows={[
            {
              key: "images",
              cells: [
                t("markdownDoc.table.imagesPolicy"),
                t("markdownDoc.table.imagesStreaming"),
                t("markdownDoc.table.imagesStatic"),
              ],
            },
            {
              key: "links",
              cells: [
                t("markdownDoc.table.linksPolicy"),
                t("markdownDoc.table.linksBehavior"),
                t("markdownDoc.table.linksBehavior"),
              ],
            },
            {
              key: "chunks",
              cells: [
                t("markdownDoc.table.chunksPolicy"),
                t("markdownDoc.table.chunksValue"),
                t("markdownDoc.table.chunksValue"),
              ],
            },
          ]}
        />
      </DocSection>
    </DocPage>
  );
};
