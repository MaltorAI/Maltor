import type {
  MarkdownAnimationStyle,
  MarkdownCaretStyle,
  MarkdownFileLinkTarget,
  MarkdownRenderMode,
} from "@maltor/ui/blocks/markdown/markdown";
import { Markdown } from "@maltor/ui/blocks/markdown/markdown";
import { SegmentedControl } from "@maltor/ui/components/segmented-control";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import { Label } from "@maltor/ui/components/ui/label";
import { Switch } from "@maltor/ui/components/ui/switch";
import { toast } from "@maltor/ui/components/ui/toast";
import { resolveShikiThemeName, themeStore } from "@maltor/ui/theme";
import { useEffect, useId, useState, useSyncExternalStore } from "react";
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

### 受控 \`file://\` 文件与行号徽章（点击触发回调）

检查核心实现 [markdown.tsx](file:///Users/dev/Maltor/packages/ui/src/blocks/markdown/markdown.tsx#L1-L45) 与策略构建器 [options.ts:76](file:///Users/dev/Maltor/packages/ui/src/blocks/markdown/options.ts:76:7)，DOM 中永不渲染原生 \`<a href="file://...">\`。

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
| Chat Primitives | \`@maltor/ui/components/ui/*\` | OKLCH Tokens | Zero Radix / Zero Lucide | \`@maltor-extension\` + Subset | Sync Gate |

### 静态本地图片放行与默认安全拦截对照

- 本地相对图片（仅 \`static\` + \`allowRelativeImages\` 放行，\`streaming\` 默认拦截）：

![Local static preview](/markdown-static-preview.svg)

- 外链图片拦截：![Blocked external tracker](https://tracker.example/pixel.png)
- 内联 data: 图片拦截：![Blocked data image](data:image/png;base64,iVBORw0KGgo=)
- 远程 SMB \`file://\` 拦截：[Blocked remote SMB file](file://evil.example/share/secret.txt)
- 危险协议拦截：[Blocked script link](javascript:alert(1))
`;

const INCOMPLETE_BOLD_SAMPLE = "当前流式输出停在 **尚未闭合的加粗强调文本";

const INCOMPLETE_LINK_SAMPLE =
  "正在流式输出参考链接 [Maltor Architecture](https://api.maltor.example/v1/workspaces/ws_01J9";

const INCOMPLETE_MATH_SAMPLE =
  "级数求和 $$\\sum_{i=1}^{n} \\frac{1}{i^2} = \\frac{\\pi^2}{6}";

const INCOMPLETE_MERMAID_SAMPLE = `\`\`\`mermaid
flowchart LR
  A[Streaming Chunk] --> B{Fence Still Open?`;

const STREAM_STEP_CHARS = 14;
const STREAM_INTERVAL_MS = 40;

const formatOpenedFileSummary = (target: MarkdownFileLinkTarget): string => {
  if (target.line === undefined) {
    return target.path;
  }
  if (target.endLine !== undefined && target.endLine > target.line) {
    return `${target.path} (L${target.line}–L${target.endLine})`;
  }
  if (target.column !== undefined) {
    return `${target.path} (L${target.line}:C${target.column})`;
  }
  return `${target.path} (L${target.line})`;
};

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
  const incompleteToggleId = useId();
  const snapshot = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getSnapshot
  );
  const [visibleLength, setVisibleLength] = useState(SAMPLE_MARKDOWN.length);
  const [isStreamingDemo, setIsStreamingDemo] = useState(false);
  const [animated, setAnimated] = useState<MarkdownAnimationStyle>("fade");
  const [caret, setCaret] = useState<MarkdownCaretStyle>("block");
  const [showIncompleteSyntax, setShowIncompleteSyntax] = useState(false);

  const activeShikiTheme = resolveShikiThemeName(
    snapshot.codeThemeId,
    snapshot.resolvedTheme
  );

  useEffect(() => {
    if (
      !isStreamingDemo ||
      showIncompleteSyntax ||
      initialMode !== "streaming"
    ) {
      return () => {
        // No active timer when paused, static, or inspecting incomplete syntax.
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
  }, [isStreamingDemo, showIncompleteSyntax, initialMode]);

  const isPausedMidStream =
    initialMode === "streaming" &&
    !showIncompleteSyntax &&
    !isStreamingDemo &&
    visibleLength > 0 &&
    visibleLength < SAMPLE_MARKDOWN.length;

  const isActivelyAnimating =
    initialMode === "streaming" && (isStreamingDemo || showIncompleteSyntax);

  const renderedContent =
    initialMode === "static"
      ? SAMPLE_MARKDOWN
      : SAMPLE_MARKDOWN.slice(0, visibleLength);

  const labels = {
    copyCode: t("markdownSpecimen.labels.copyCode"),
    copied: t("markdownSpecimen.labels.copied"),
    loading: t("markdownSpecimen.labels.loading"),
    mermaidAriaLabel: t("markdownSpecimen.labels.mermaidAriaLabel"),
    mermaidError: t("markdownSpecimen.labels.mermaidError"),
    linkSafetyTitle: t("markdownSpecimen.labels.linkSafetyTitle"),
    linkSafetyDescription: t("markdownSpecimen.labels.linkSafetyDescription"),
    linkSafetyCancel: t("markdownSpecimen.labels.linkSafetyCancel"),
    linkSafetyConfirm: t("markdownSpecimen.labels.linkSafetyConfirm"),
    copyLink: t("markdownSpecimen.labels.copyLink"),
    close: t("markdownSpecimen.labels.close"),
  };

  const handleLinkOpen = (url: string) => {
    toast.add({
      title: t("markdownSpecimen.linkConfirmedToast"),
      description: url,
      type: "info",
    });
  };

  const handleFileOpen = (target: MarkdownFileLinkTarget) => {
    toast.add({
      title: t("markdownSpecimen.fileOpenedToast"),
      description: formatOpenedFileSummary(target),
      type: "info",
    });
  };

  const incompleteSpecimens = [
    {
      id: "bold",
      title: t("markdownSpecimen.incompleteSpecimens.bold"),
      content: INCOMPLETE_BOLD_SAMPLE,
    },
    {
      id: "link",
      title: t("markdownSpecimen.incompleteSpecimens.link"),
      content: INCOMPLETE_LINK_SAMPLE,
    },
    {
      id: "math",
      title: t("markdownSpecimen.incompleteSpecimens.math"),
      content: INCOMPLETE_MATH_SAMPLE,
    },
    {
      id: "mermaid",
      title: t("markdownSpecimen.incompleteSpecimens.mermaid"),
      content: INCOMPLETE_MERMAID_SAMPLE,
    },
  ] as const;

  const origin =
    globalThis.location === undefined ? undefined : globalThis.location.origin;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <div className="border-hairline bg-muted/40 flex flex-col gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="outline">{initialMode}</Badge>
            <Badge variant="secondary">{activeShikiTheme}</Badge>
            <Badge variant="outline">{snapshot.resolvedTheme}</Badge>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="text-muted-foreground flex items-center gap-1.5">
              <Switch
                checked={showIncompleteSyntax}
                id={incompleteToggleId}
                onCheckedChange={(checked) => {
                  setShowIncompleteSyntax(checked);
                  if (checked) {
                    setIsStreamingDemo(false);
                  }
                }}
                size="sm"
              />
              <Label htmlFor={incompleteToggleId}>
                {t("markdownSpecimen.incompleteToggle")}
              </Label>
            </div>
            {initialMode === "streaming" && !showIncompleteSyntax ? (
              <div className="flex items-center gap-1.5">
                <Button
                  onClick={() => {
                    setVisibleLength(STREAM_STEP_CHARS);
                    setIsStreamingDemo(true);
                  }}
                  size="xs"
                  type="button"
                  variant="outline"
                >
                  {t("markdownSpecimen.replayStream")}
                </Button>
                {isStreamingDemo || isPausedMidStream ? (
                  <Button
                    onClick={() => {
                      setIsStreamingDemo((prev) => !prev);
                    }}
                    size="xs"
                    type="button"
                    variant="secondary"
                  >
                    {isStreamingDemo
                      ? t("markdownSpecimen.pauseStream")
                      : t("markdownSpecimen.resumeStream")}
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>

        <div className="border-hairline flex flex-wrap items-center gap-3 border-t pt-2">
          <div className="flex items-center gap-1.5">
            <span className="text-muted-foreground text-xs">
              {t("markdownSpecimen.animatedLabel")}
            </span>
            <SegmentedControl<MarkdownAnimationStyle>
              ariaLabel={t("markdownSpecimen.animatedLabel")}
              layoutId="markdown-animated-switch"
              onValueChange={setAnimated}
              options={[
                { value: "fade", label: t("markdownSpecimen.animated.fade") },
                { value: "blur", label: t("markdownSpecimen.animated.blur") },
                { value: "none", label: t("markdownSpecimen.animated.none") },
              ]}
              size="sm"
              value={animated}
            />
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-muted-foreground text-xs">
              {t("markdownSpecimen.caretLabel")}
            </span>
            <SegmentedControl<MarkdownCaretStyle>
              ariaLabel={t("markdownSpecimen.caretLabel")}
              layoutId="markdown-caret-switch"
              onValueChange={setCaret}
              options={[
                { value: "none", label: t("markdownSpecimen.caret.none") },
                { value: "circle", label: t("markdownSpecimen.caret.circle") },
                { value: "block", label: t("markdownSpecimen.caret.block") },
              ]}
              size="sm"
              value={caret}
            />
          </div>
        </div>
      </div>

      <div className="bg-card border-hairline min-w-0 rounded-xl border p-5">
        {showIncompleteSyntax ? (
          <div className="flex flex-col gap-4">
            <p className="text-muted-foreground text-xs">
              {t("markdownSpecimen.incompleteHint")}
            </p>
            <div className="flex flex-col gap-3">
              {incompleteSpecimens.map((specimen) => (
                <section
                  className="border-hairline bg-muted/20 min-w-0 rounded-lg border p-3.5"
                  key={specimen.id}
                >
                  <p className="text-muted-foreground mb-2 font-mono text-xs">
                    {specimen.title}
                  </p>
                  <Markdown
                    animated={animated}
                    appearance={snapshot.resolvedTheme}
                    caret={caret}
                    codeThemeId={snapshot.codeThemeId}
                    content={specimen.content}
                    isAnimating={isActivelyAnimating}
                    labels={labels}
                    mode={initialMode}
                    onFileOpen={handleFileOpen}
                    onLinkOpen={handleLinkOpen}
                  />
                </section>
              ))}
            </div>
          </div>
        ) : (
          <Markdown
            allowRelativeImages={initialMode === "static"}
            animated={animated}
            appearance={snapshot.resolvedTheme}
            caret={caret}
            codeThemeId={snapshot.codeThemeId}
            content={renderedContent}
            defaultOrigin={origin}
            isAnimating={isActivelyAnimating}
            labels={labels}
            mode={initialMode}
            onFileOpen={handleFileOpen}
            onLinkOpen={handleLinkOpen}
          />
        )}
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
              key: "fileLinks",
              cells: [
                t("markdownDoc.table.fileLinksPolicy"),
                t("markdownDoc.table.fileLinksBehavior"),
                t("markdownDoc.table.fileLinksBehavior"),
              ],
            },
            {
              key: "motion",
              cells: [
                t("markdownDoc.table.motionPolicy"),
                t("markdownDoc.table.motionStreaming"),
                t("markdownDoc.table.motionStatic"),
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
