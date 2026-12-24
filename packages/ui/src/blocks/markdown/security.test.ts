// @vitest-environment happy-dom

import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import type { DiagramPlugin } from "streamdown";
import { defaultRehypePlugins } from "streamdown";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CODE_THEME_PAIRS } from "../../theme/code-themes";
import type { MarkdownFileLinkTarget } from "./file-link";
import {
  formatFileLinkLocation,
  formatFileLinkTitle,
  parseControlledFileLink,
} from "./file-link";
import {
  buildMarkdownAnimatedOption,
  buildMarkdownCaretOption,
  buildMarkdownCodeThemePair,
  buildMarkdownMermaidOptions,
  DEFAULT_MARKDOWN_CONTROLS,
  shouldParseIncompleteMarkdown,
} from "./options";
import type { MarkdownRenderMode } from "./security";
import {
  buildMarkdownHardenOptions,
  buildMarkdownRehypePlugins,
  DEFAULT_MARKDOWN_ORIGIN,
  MALTOR_FILE_LINK_ATTR,
  MALTOR_FILE_LINK_TAG,
} from "./security";
import type { StreamdownViewProps } from "./streamdown-view";
import { StreamdownView, useStreamdownViewConfig } from "./streamdown-view";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const stubMermaidFactory = vi.hoisted(() =>
  vi.fn<() => DiagramPlugin>(() => ({
    name: "mermaid",
    type: "diagram",
    language: "mermaid",
    getMermaid: () => ({
      initialize: () => {
        // No-op stub initializer.
      },
      render: async (_id: string, source: string) =>
        await Promise.resolve({
          svg: `<svg data-testid="stub-mermaid">${source}</svg>`,
        }),
    }),
  }))
);

vi.mock(import("@streamdown/mermaid"), () => ({
  createMermaidPlugin: stubMermaidFactory,
}));

interface TestHastNode {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: TestHastNode[];
  value?: string;
}

const SCRIPT_SCHEME = ["java", "script:"].join("");

type HardenTransformer = (
  tree: TestHastNode,
  file: { value: string }
) => unknown;

const isTestHastNode = (value: unknown): value is TestHastNode =>
  typeof value === "object" &&
  value !== null &&
  "type" in value &&
  typeof value.type === "string";

const isHardenTransformer = (value: unknown): value is HardenTransformer =>
  typeof value === "function";

const runStreamdownHarden = (
  children: TestHastNode[],
  securityOptions: Parameters<typeof buildMarkdownHardenOptions>[0]
): TestHastNode => {
  const plugins = buildMarkdownRehypePlugins(
    defaultRehypePlugins,
    securityOptions
  );
  const hardenEntry = plugins.find(
    (entry) =>
      Array.isArray(entry) &&
      typeof entry[1] === "object" &&
      entry[1] !== null &&
      "allowedImagePrefixes" in entry[1]
  );
  expect(Array.isArray(hardenEntry)).toBeTruthy();
  if (!Array.isArray(hardenEntry) || typeof hardenEntry[0] !== "function") {
    throw new TypeError(
      "Expected harden plugin tuple with transformer factory."
    );
  }
  const factory: (options: unknown) => unknown = hardenEntry[0];
  const transformer = factory(hardenEntry[1]);
  if (!isHardenTransformer(transformer)) {
    throw new TypeError(
      "Expected rehype-harden factory to return a transformer."
    );
  }
  const output = transformer({ type: "root", children }, { value: "" });
  if (!isTestHastNode(output)) {
    throw new TypeError("Expected hardened HAST root node.");
  }
  return output;
};

const findElementsByTag = (
  node: TestHastNode,
  tagName: string
): TestHastNode[] => {
  const found: TestHastNode[] = [];
  if (node.type === "element" && node.tagName === tagName) {
    found.push(node);
  }
  for (const child of node.children ?? []) {
    found.push(...findElementsByTag(child, tagName));
  }
  return found;
};

const activeRoots: { root: Root; container: HTMLDivElement }[] = [];

const mountElement = async (
  element: React.ReactElement
): Promise<HTMLDivElement> => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  activeRoots.push({ root, container });
  await act(async () => {
    root.render(element);
    await Promise.resolve();
  });
  return container;
};

const rerenderLastRoot = async (element: React.ReactElement): Promise<void> => {
  const current = activeRoots.at(-1);
  if (current === undefined) {
    throw new Error("No mounted root to re-render.");
  }
  await act(async () => {
    current.root.render(element);
    await Promise.resolve();
  });
};

const mountStreamingStaticPair = async (
  content: string
): Promise<{
  readonly streaming: HTMLDivElement;
  readonly staticEl: HTMLDivElement;
}> => {
  const streaming = await mountElement(
    createElement(StreamdownView, {
      appearance: "light",
      content,
      isAnimating: true,
      mode: "streaming",
    })
  );
  const staticEl = await mountElement(
    createElement(StreamdownView, {
      appearance: "light",
      content,
      isAnimating: false,
      mode: "static",
    })
  );
  return { streaming, staticEl };
};

const cleanupMountedRoots = (): void => {
  while (activeRoots.length > 0) {
    const entry = activeRoots.pop();
    if (entry !== undefined) {
      act(() => {
        entry.root.unmount();
      });
      entry.container.remove();
    }
  }
  vi.clearAllMocks();
};

const renderStreamdownMermaidGate = async (
  content: string,
  mode: MarkdownRenderMode = "streaming"
): Promise<{
  readonly mermaidBlocks: number;
  readonly codeBlocks: number;
  readonly codeText: string;
}> => {
  const container = await mountElement(
    createElement(StreamdownView, {
      appearance: "light",
      content,
      isAnimating: mode === "streaming",
      mode,
    })
  );

  const codeText = [...container.querySelectorAll("code")]
    .map((node) => node.textContent)
    .join("\n");

  return {
    mermaidBlocks: container.querySelectorAll(
      '[data-streamdown="mermaid-block"]'
    ).length,
    codeBlocks: container.querySelectorAll('[data-streamdown="code-block"]')
      .length,
    codeText,
  };
};

describe("markdown security policy and rehype-harden integration", () => {
  it.each([
    ["streaming default", { mode: "streaming" as const }],
    [
      "static without relative-image opt-in",
      { mode: "static" as const, allowRelativeImages: false },
    ],
    [
      "streaming ignores allowRelativeImages",
      { mode: "streaming" as const, allowRelativeImages: true },
    ],
    [
      "invalid defaultOrigin falls back without throwing",
      { mode: "streaming" as const, defaultOrigin: "not-a-valid-origin" },
    ],
  ])(
    "blocks external, data:, blob:, and relative images plus dangerous links in %s without throwing",
    (_label, options) => {
      const hardenOptions = buildMarkdownHardenOptions(options);
      expect(hardenOptions.defaultOrigin).toBe(DEFAULT_MARKDOWN_ORIGIN);
      expect(hardenOptions.allowDataImages).toBeFalsy();
      expect(hardenOptions.allowedImagePrefixes).toStrictEqual([]);

      const result = runStreamdownHarden(
        [
          {
            type: "element",
            tagName: "img",
            properties: {
              src: "https://tracker.example/pixel.png",
              alt: "tracker",
            },
            children: [],
          },
          {
            type: "element",
            tagName: "img",
            properties: {
              src: "data:image/png;base64,iVBORw0KGgo=",
              alt: "inline-data",
            },
            children: [],
          },
          {
            type: "element",
            tagName: "img",
            properties: { src: "./local-diagram.png", alt: "relative" },
            children: [],
          },
          {
            type: "element",
            tagName: "a",
            properties: { href: `${SCRIPT_SCHEME}alert(1)` },
            children: [{ type: "text", value: "xss" }],
          },
          {
            type: "element",
            tagName: "a",
            properties: { href: "data:text/html,<script>alert(1)</script>" },
            children: [{ type: "text", value: "data-link" }],
          },
          {
            type: "element",
            tagName: "a",
            properties: { href: "https://example.com/docs" },
            children: [{ type: "text", value: "safe-https" }],
          },
          {
            type: "element",
            tagName: "a",
            properties: { href: "mailto:ops@example.com" },
            children: [{ type: "text", value: "safe-mailto" }],
          },
        ],
        options
      );

      expect(findElementsByTag(result, "img")).toStrictEqual([]);
      const links = findElementsByTag(result, "a").map(
        (node) => node.properties?.href
      );
      expect(links).toStrictEqual([
        "https://example.com/docs",
        "mailto:ops@example.com",
      ]);
    }
  );

  it("allows relative local images in static mode when opted in while still blocking external and data images", () => {
    const result = runStreamdownHarden(
      [
        {
          type: "element",
          tagName: "img",
          properties: { src: "./assets/architecture.png", alt: "local" },
          children: [],
        },
        {
          type: "element",
          tagName: "img",
          properties: { src: "/docs/diagram.svg", alt: "root-relative" },
          children: [],
        },
        {
          type: "element",
          tagName: "img",
          properties: {
            src: "https://evil.example/tracker.gif",
            alt: "external",
          },
          children: [],
        },
        {
          type: "element",
          tagName: "img",
          properties: {
            src: "data:image/png;base64,iVBORw0KGgo=",
            alt: "data-img",
          },
          children: [],
        },
        {
          type: "element",
          tagName: "a",
          properties: { href: `${SCRIPT_SCHEME}void(0)` },
          children: [{ type: "text", value: "bad" }],
        },
      ],
      {
        mode: "static",
        allowRelativeImages: true,
        defaultOrigin: "https://workspace.local/docs/",
      }
    );

    const imgSrcs = findElementsByTag(result, "img").map(
      (node) => node.properties?.src
    );
    expect(imgSrcs).toStrictEqual([
      "/docs/assets/architecture.png",
      "/docs/diagram.svg",
    ]);
    expect(findElementsByTag(result, "a")).toStrictEqual([]);
  });
});

describe("markdown code theme, mermaid, and controls option builders", () => {
  it("maps every curated Shiki code theme pair and appearance deterministically", () => {
    for (const pair of CODE_THEME_PAIRS) {
      expect(buildMarkdownCodeThemePair(pair.id)).toStrictEqual([
        pair.light,
        pair.dark,
      ]);
    }

    expect({
      lightMermaid: buildMarkdownMermaidOptions("light"),
      darkMermaid: buildMarkdownMermaidOptions("dark"),
      controls: DEFAULT_MARKDOWN_CONTROLS,
    }).toStrictEqual({
      lightMermaid: { config: { theme: "default", securityLevel: "strict" } },
      darkMermaid: { config: { theme: "dark", securityLevel: "strict" } },
      controls: {
        code: { copy: true, download: false },
        table: false,
        mermaid: false,
        image: false,
      },
    });
  });
});

const CLOSED_TOP_MERMAID = [
  "```mermaid",
  "flowchart LR",
  "  A --> B",
  "```",
].join("\n");

interface MermaidGateCase {
  readonly label: string;
  readonly content: string;
  readonly mode?: MarkdownRenderMode;
  readonly expectedMermaidBlocks: number;
  readonly expectedCodeBlocks: number;
}

const MERMAID_GATE_CASES: readonly MermaidGateCase[] = [
  // Top-level fences
  {
    label: "top-level open fence",
    content: ["```mermaid", "flowchart LR", "  A --> B"].join("\n"),
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "top-level partial closing fence",
    content: ["```mermaid", "flowchart LR", "  A --> B", "``"].join("\n"),
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "top-level closed backtick fence",
    content: CLOSED_TOP_MERMAID,
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label: "top-level closed tilde fence",
    content: ["~~~mermaid", "flowchart LR", "  A --> B", "~~~"].join("\n"),
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label: "nested 4-backtick markdown containing mermaid example",
    content: [
      "````markdown",
      "```mermaid",
      "graph TD",
      "  A --> B",
      "```",
      "````",
    ].join("\n"),
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "4-space indented code block looking like mermaid fence",
    content: ["    ```mermaid", "    graph TD"].join("\n"),
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "closed top-level fence followed by trailing open tilde fence",
    content: [CLOSED_TOP_MERMAID, "", "~~~mermaid", "graph TD", "  C -->"].join(
      "\n"
    ),
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 1,
  },

  // Blockquote spaces and tabs
  {
    label: "blockquote space-indented open fence",
    content: ["> ```mermaid", "> graph TD", "> C -->"].join("\n"),
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "blockquote space-indented closed fence",
    content: ["> ```mermaid", "> graph TD", "> A --> B", "> ```"].join("\n"),
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label: "blockquote tab-indented open fence",
    content: [">\t```mermaid", ">\tgraph TD", ">\tC -->"].join("\n"),
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "blockquote tab-indented closed fence",
    content: [">\t```mermaid", ">\tgraph TD", ">\tC --> D", ">\t```"].join(
      "\n"
    ),
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label: "closed top-level fence plus trailing open blockquote tab fence",
    content: [
      CLOSED_TOP_MERMAID,
      "",
      ">\t```mermaid",
      ">\tgraph TD",
      ">\tC -->",
    ].join("\n"),
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 1,
  },
  {
    label: "remend quote-tab trap: trailing >\\t",
    content: ">\t```mermaid\n>\tgraph TD\n>\t",
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "remend quote-tab trap: trailing > space",
    content: ">\t```mermaid\n>\tgraph TD\n> ",
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "remend quote-tab trap: trailing >",
    content: ">\t```mermaid\n>\tgraph TD\n>",
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "remend quote-tab trap: trailing >\\n",
    content: ">\t```mermaid\n>\tgraph TD\n>\n",
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "blockquote open fence with single trailing newline",
    content: "> ```mermaid\n> graph TD\n",
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "blockquote open fence with trailing empty quote continuation",
    content: "> ```mermaid\n> graph TD\n> ",
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label:
      "nested blockquote open fence with partial outer quote continuation prefix",
    content: "> > ```mermaid\n> > graph TD\n> ",
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label:
      "duplicate closed quote-tab block plus trailing open quote-tab block",
    content: [
      ">\t```mermaid",
      ">\tgraph TD",
      ">```",
      "",
      ">\t```mermaid",
      ">\tgraph TD",
      ">",
    ].join("\n"),
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 1,
  },
  {
    label: "fake 4-space indented closing fence inside blockquote stays open",
    content: ["> ```mermaid", "> A", ">     ```"].join("\n"),
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label:
      "fake 4-space closing fence inside blockquote followed by real closer",
    content: ["> ```mermaid", "> A", ">     ```", "> ```"].join("\n"),
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label: "blockquote exit followed by outside paragraph closes fence",
    content: [
      "> ```mermaid",
      "> graph TD",
      "> A --> B",
      "",
      "Outside blockquote",
    ].join("\n"),
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label: "blockquote exit via trailing blank line closes fence",
    content: "> ```mermaid\n> A-->B\n\n",
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },

  // Lists and empty list markers
  {
    label: "bullet list open fence",
    content: ["- ```mermaid", "  graph TD", "  C -->"].join("\n"),
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "bullet list closed fence",
    content: ["- ```mermaid", "  graph TD", "  A --> B", "  ```"].join("\n"),
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label: "closed top-level fence plus trailing open bullet list fence",
    content: [
      CLOSED_TOP_MERMAID,
      "",
      "- ```mermaid",
      "  graph TD",
      "  C -->",
    ].join("\n"),
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 1,
  },
  {
    label: "empty dash list marker followed by open fence stays open",
    content: ["-", " ```mermaid", " graph TD", "A --> B"].join("\n"),
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "empty ordered list marker followed by open fence stays open",
    content: ["1.", "  ```mermaid", "  graph TD", "A --> B"].join("\n"),
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "empty dash list marker with properly indented closed fence",
    content: ["-", "  ```mermaid", "  graph TD", "  A --> B", "  ```"].join(
      "\n"
    ),
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label: "indented code inside list item is not a mermaid fence",
    content: ["-     ```mermaid", "      graph TD"].join("\n"),
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "fake 4-space closing fence inside list stays open",
    content: ["- ```mermaid", "  A", "      ```"].join("\n"),
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "nested quote-list open fence",
    content: ["> - ```mermaid", ">   graph TD", ">   A -->"].join("\n"),
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "nested quote-list closed fence",
    content: ["> - ```mermaid", ">   graph TD", ">   A --> B", ">   ```"].join(
      "\n"
    ),
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label: "list exit closes fence in streaming mode",
    content: ["- ```mermaid", "  graph TD", "  A --> B", "", "Outside"].join(
      "\n"
    ),
    mode: "streaming",
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label: "list exit closes fence in static mode",
    content: ["- ```mermaid", "  graph TD", "  A --> B", "", "Outside"].join(
      "\n"
    ),
    mode: "static",
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label: "next list item implicitly closes previous list mermaid fence",
    content: ["- ```mermaid", "  graph TD", "  A --> B", "- Next item"].join(
      "\n"
    ),
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label: "remend escaping earlier tilde in blockquote preserves closed fence",
    content: ["> 20~25", "> ```mermaid", "> A-->B", "> ```"].join("\n"),
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label:
      "remend escaping earlier angle bracket in list preserves closed fence",
    content: ["- > 25", "  ```mermaid", "  A-->B", "  ```"].join("\n"),
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },

  // Nested quote/list tab fences must not be corrupted by remend
  {
    label: "nested quote-list tab open fence with trailing > (streaming)",
    content: "> -\t```mermaid\n>",
    mode: "streaming",
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label:
      "CRLF open quote-tab fence with single trailing CRLF stays open (static)",
    content: ">\t```mermaid\r\n>\tgraph TD\r\n",
    mode: "static",
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label:
      "CRLF open quote-tab fence with single trailing CRLF stays open (streaming)",
    content: ">\t```mermaid\r\n>\tgraph TD\r\n",
    mode: "streaming",
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label:
      "CRLF blockquote fence with trailing blank CRLF line closes (static)",
    content: ">\t```mermaid\r\n>\tgraph TD\r\n\r\n",
    mode: "static",
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label:
      "CRLF blockquote fence with trailing blank CRLF line closes (streaming)",
    content: ">\t```mermaid\r\n>\tgraph TD\r\n\r\n",
    mode: "streaming",
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label: "nested quote-list tab open fence with trailing > (static)",
    content: "> -\t```mermaid\n>",
    mode: "static",
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "empty quote-list item followed by tab open fence (streaming)",
    content: "> -\n>\t```mermaid\n>\tA\n>",
    mode: "streaming",
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "empty quote-list item followed by tab open fence (static)",
    content: "> -\n>\t```mermaid\n>\tA\n>",
    mode: "static",
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label:
      "empty quote-list item tab open fence with blank quote line and continuation (streaming)",
    content: "> -\n>\t```mermaid\n>\tA\n>\n>   B\n",
    mode: "streaming",
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label:
      "empty quote-list item tab open fence with blank quote line and continuation (static)",
    content: "> -\n>\t```mermaid\n>\tA\n>\n>   B\n",
    mode: "static",
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },

  // Structural MDAST isRightmost closure behavior across streaming and static
  {
    label: "nested quote-list exited by nested blockquote (streaming)",
    content: "> - ```mermaid\n>   A\n> >",
    mode: "streaming",
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label: "nested quote-list exited by nested blockquote (static)",
    content: "> - ```mermaid\n>   A\n> >",
    mode: "static",
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    // In streaming mode, Streamdown splits `- ```mermaid\n  A\n` and `> >` into separate blocks.
    // Without swapping `remarkPlugins` on settled blocks, the unclosed block stays memoized as a code frame.
    label:
      "list exited by following blockquote keeps unclosed block memoized (streaming)",
    content: "- ```mermaid\n  A\n> >",
    mode: "streaming",
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "list exited by following blockquote (static)",
    content: "- ```mermaid\n  A\n> >",
    mode: "static",
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label: "nested blockquote open fence with trailing > space (static)",
    content: "> > ```mermaid\n> > A\n> ",
    mode: "static",
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "blockquote open fence with trailing > space (static)",
    content: "> ```mermaid\n> A\n> ",
    mode: "static",
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "blockquote open fence keeps inner > line as code body (streaming)",
    content: "> ```mermaid\n> A\n> >",
    mode: "streaming",
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "blockquote open fence keeps inner > line as code body (static)",
    content: "> ```mermaid\n> A\n> >",
    mode: "static",
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "nested quote-list exited by next empty list item (streaming)",
    content: "> - ```mermaid\n>   A\n> -",
    mode: "streaming",
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label: "nested quote-list exited by next empty list item (static)",
    content: "> - ```mermaid\n>   A\n> -",
    mode: "static",
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    // With remend stably enabled during streaming, a bare trailing `-` (even with a single
    // trailing space stripped by remend) is protected as a potential setext heading until
    // text arrives (`- Next` exits the list fence cleanly).
    label: "list exited by next list item (streaming)",
    content: "- ```mermaid\n  A\n- Next",
    mode: "streaming",
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label: "list exited by next empty list item (static)",
    content: "- ```mermaid\n  A\n-",
    mode: "static",
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
];

describe("Streamdown remark MDAST Mermaid fence gate", () => {
  afterEach(cleanupMountedRoots);

  it("defers @streamdown/mermaid import until closure and transitions quote-tab fences cleanly across open, closed, and Replay", async () => {
    const openStream = ">\t```mermaid\n>\tgraph TD\n>";
    const closedStream = ">\t```mermaid\n>\tgraph TD\n>```";

    const container = await mountElement(
      createElement(StreamdownView, {
        appearance: "light",
        content: openStream,
        isAnimating: true,
        mode: "streaming",
      })
    );

    expect({
      mermaidImportsWhileOpen: stubMermaidFactory.mock.calls.length,
      mermaidBlocksWhileOpen: container.querySelectorAll(
        '[data-streamdown="mermaid-block"]'
      ).length,
      codeBlocksWhileOpen: container.querySelectorAll(
        '[data-streamdown="code-block"]'
      ).length,
    }).toStrictEqual({
      mermaidImportsWhileOpen: 0,
      mermaidBlocksWhileOpen: 0,
      codeBlocksWhileOpen: 1,
    });

    await rerenderLastRoot(
      createElement(StreamdownView, {
        appearance: "light",
        content: closedStream,
        isAnimating: true,
        mode: "streaming",
      })
    );

    expect({
      mermaidImportsAfterClose: stubMermaidFactory.mock.calls.length,
      mermaidBlocksAfterClose: container.querySelectorAll(
        '[data-streamdown="mermaid-block"]'
      ).length,
      codeBlocksAfterClose: container.querySelectorAll(
        '[data-streamdown="code-block"]'
      ).length,
    }).toStrictEqual({
      mermaidImportsAfterClose: 1,
      mermaidBlocksAfterClose: 1,
      codeBlocksAfterClose: 0,
    });

    // Simulate Replay resetting back to an unclosed quote-tab fence while Mermaid plugin cache is warm.
    await rerenderLastRoot(
      createElement(StreamdownView, {
        appearance: "light",
        content: openStream,
        isAnimating: true,
        mode: "streaming",
      })
    );

    expect({
      mermaidBlocksOnReplayOpen: container.querySelectorAll(
        '[data-streamdown="mermaid-block"]'
      ).length,
      codeBlocksOnReplayOpen: container.querySelectorAll(
        '[data-streamdown="code-block"]'
      ).length,
    }).toStrictEqual({
      mermaidBlocksOnReplayOpen: 0,
      codeBlocksOnReplayOpen: 1,
    });

    // Re-closing mounts the Mermaid block immediately from warm cache without re-importing.
    await rerenderLastRoot(
      createElement(StreamdownView, {
        appearance: "light",
        content: closedStream,
        isAnimating: false,
        mode: "streaming",
      })
    );

    expect({
      mermaidImportsTotal: stubMermaidFactory.mock.calls.length,
      mermaidBlocksOnReplayClose: container.querySelectorAll(
        '[data-streamdown="mermaid-block"]'
      ).length,
      codeBlocksOnReplayClose: container.querySelectorAll(
        '[data-streamdown="code-block"]'
      ).length,
    }).toStrictEqual({
      mermaidImportsTotal: 1,
      mermaidBlocksOnReplayClose: 1,
      codeBlocksOnReplayClose: 0,
    });
  });

  it("keeps remend stably enabled across normal streaming code fences and only guards tab-indented container fences or static mode", () => {
    expect({
      streamingPlainProse: shouldParseIncompleteMarkdown(
        "Streaming **bold",
        "streaming"
      ),
      streamingNormalCodeFence: shouldParseIncompleteMarkdown(
        "```ts\nconst x = 1;",
        "streaming"
      ),
      streamingSpaceBlockquoteFence: shouldParseIncompleteMarkdown(
        "> ```mermaid\n> graph TD",
        "streaming"
      ),
      streamingIncompleteFileLinkAfterFence: shouldParseIncompleteMarkdown(
        "```ts\nconst x = 1;\n```\n\nInspect [markdown.tsx](file:///Users/dev/Maltor/markdown.tsx#L1",
        "streaming"
      ),
      streamingTabContainerFenceTrap: shouldParseIncompleteMarkdown(
        ">\t```mermaid\n>\tgraph TD\n>",
        "streaming"
      ),
      staticPlainProse: shouldParseIncompleteMarkdown(
        "Static **bold",
        "static"
      ),
    }).toStrictEqual({
      streamingPlainProse: true,
      streamingNormalCodeFence: true,
      streamingSpaceBlockquoteFence: true,
      streamingIncompleteFileLinkAfterFence: true,
      streamingTabContainerFenceTrap: false,
      staticPlainProse: false,
    });
  });

  it.each(MERMAID_GATE_CASES)(
    "$label",
    async ({
      content,
      mode = "streaming",
      expectedMermaidBlocks,
      expectedCodeBlocks,
    }) => {
      const result = await renderStreamdownMermaidGate(content, mode);

      expect({
        mermaidBlocks: result.mermaidBlocks,
        codeBlocks: result.codeBlocks,
      }).toStrictEqual({
        mermaidBlocks: expectedMermaidBlocks,
        codeBlocks: expectedCodeBlocks,
      });
    }
  );

  it("prevents remend from injecting incomplete-link or synthetic closing fence tokens into open tab fences", async () => {
    const tildeResult = await renderStreamdownMermaidGate(
      ">\t~~~mermaid\n>\tA[**bold",
      "streaming"
    );
    expect({
      mermaidBlocks: tildeResult.mermaidBlocks,
      codeBlocks: tildeResult.codeBlocks,
      hasInjectedIncompleteLink: tildeResult.codeText.includes(
        "streamdown:incomplete-link"
      ),
    }).toStrictEqual({
      mermaidBlocks: 0,
      codeBlocks: 1,
      hasInjectedIncompleteLink: false,
    });

    const listTabResult = await renderStreamdownMermaidGate(
      "-\t```mermaid\n\tA -->",
      "streaming"
    );
    expect({
      mermaidBlocks: listTabResult.mermaidBlocks,
      codeBlocks: listTabResult.codeBlocks,
      hasSyntheticFenceCloser: listTabResult.codeText.includes("```"),
    }).toStrictEqual({
      mermaidBlocks: 0,
      codeBlocks: 1,
      hasSyntheticFenceCloser: false,
    });
  });
});

describe("markdown streaming animation, caret, and referential stability", () => {
  afterEach(cleanupMountedRoots);

  it.each([
    [
      "streaming active fade + block",
      "fade" as const,
      "block" as const,
      "streaming" as const,
      true,
      { animation: "fadeIn", duration: 150, sep: "word" },
      "block",
    ],
    [
      "streaming active blur + circle",
      "blur" as const,
      "circle" as const,
      "streaming" as const,
      true,
      { animation: "blurIn", duration: 180, sep: "word" },
      "circle",
    ],
    [
      "streaming active none + none",
      "none" as const,
      "none" as const,
      "streaming" as const,
      true,
      false,
      undefined,
    ],
    [
      "streaming idle preserves animated option for native drain while hiding caret",
      "fade" as const,
      "block" as const,
      "streaming" as const,
      false,
      { animation: "fadeIn", duration: 150, sep: "word" },
      undefined,
    ],
    [
      "static mode disables animation and caret even when isAnimating=true",
      "blur" as const,
      "circle" as const,
      "static" as const,
      true,
      false,
      undefined,
    ],
  ])(
    "resolves animated and caret options for %s",
    (
      _label,
      animated,
      caret,
      mode,
      isAnimating,
      expectedAnimated,
      expectedCaret
    ) => {
      expect({
        animated: buildMarkdownAnimatedOption(animated, mode),
        caret: buildMarkdownCaretOption(caret, mode, isAnimating),
      }).toStrictEqual({
        animated: expectedAnimated,
        caret: expectedCaret,
      });
    }
  );

  it("keeps animated option referentially stable across isAnimating true -> false and strips active spans when idle/static", async () => {
    const activeOption = buildMarkdownAnimatedOption("fade", "streaming");
    const drainedOption = buildMarkdownAnimatedOption("fade", "streaming");
    expect(activeOption).toBe(drainedOption);

    const container = await mountElement(
      createElement(StreamdownView, {
        animated: "fade",
        appearance: "light",
        caret: "block",
        content: "Streaming response",
        isAnimating: true,
        mode: "streaming",
      })
    );

    const getCaretVar = (): string => {
      const root = container.firstElementChild;
      return root instanceof HTMLElement
        ? root.style.getPropertyValue("--streamdown-caret")
        : "";
    };

    expect({
      activeStreamingCaret: getCaretVar().length > 0,
      activeStreamingAnimatedNodes:
        container.querySelectorAll("[data-sd-animate]").length > 0,
    }).toStrictEqual({
      activeStreamingCaret: true,
      activeStreamingAnimatedNodes: true,
    });

    await rerenderLastRoot(
      createElement(StreamdownView, {
        animated: "blur",
        appearance: "light",
        caret: "circle",
        content: "Streaming response finished",
        isAnimating: false,
        mode: "streaming",
      })
    );

    expect({
      idleStreamingCaret: getCaretVar(),
      idleStreamingAnimatedNodes:
        container.querySelectorAll("[data-sd-animate]").length,
    }).toStrictEqual({
      idleStreamingCaret: "",
      idleStreamingAnimatedNodes: 0,
    });

    await rerenderLastRoot(
      createElement(StreamdownView, {
        animated: "fade",
        appearance: "light",
        caret: "block",
        content: "Static document preview",
        isAnimating: true,
        mode: "static",
      })
    );

    expect({
      staticModeCaret: getCaretVar(),
      staticModeAnimatedNodes:
        container.querySelectorAll("[data-sd-animate]").length,
    }).toStrictEqual({
      staticModeCaret: "",
      staticModeAnimatedNodes: 0,
    });
  });

  it("keeps plugins, remarkPlugins, rehypePlugins, animated, and parseIncompleteMarkdown referentially stable with zero parseMarkdownIntoBlocksFn or BlockComponent override across an entire stream", async () => {
    type CapturedConfig = ReturnType<
      typeof useStreamdownViewConfig
    >["streamdownProps"];
    const captured: CapturedConfig[] = [];

    const ConfigProbe = (props: Omit<StreamdownViewProps, "className">) => {
      const { streamdownProps } = useStreamdownViewConfig(props);
      captured.push(streamdownProps);
      return null;
    };

    const onFileOpen = vi.fn<(target: MarkdownFileLinkTarget) => void>();
    const onLinkOpen = vi.fn<(url: string) => void>();

    const streamStages: readonly {
      readonly content: string;
      readonly isAnimating: boolean;
    }[] = [
      { content: "Hello **world", isAnimating: true },
      { content: "Hello **world** with $E = mc^2$", isAnimating: true },
      {
        content:
          "Hello **world** with $E = mc^2$\n\nInspect [markdown.tsx](file:///Users/dev/Maltor/markdown.tsx#L1",
        isAnimating: true,
      },
      {
        content:
          "Hello **world** with $E = mc^2$\n\nInspect [markdown.tsx](file:///Users/dev/Maltor/markdown.tsx#L1-L10)\n\n```ts\nconst x = 1;",
        isAnimating: true,
      },
      {
        content:
          "Hello **world** with $E = mc^2$\n\nInspect [markdown.tsx](file:///Users/dev/Maltor/markdown.tsx#L1-L10)\n\n```ts\nconst x = 1;\n```\n\n```mermaid\nflowchart LR\n  A --> B",
        isAnimating: true,
      },
      {
        content:
          "Hello **world** with $E = mc^2$\n\nInspect [markdown.tsx](file:///Users/dev/Maltor/markdown.tsx#L1-L10)\n\n```ts\nconst x = 1;\n```\n\n```mermaid\nflowchart LR\n  A --> B\n```",
        isAnimating: true,
      },
      {
        content:
          "Hello **world** with $E = mc^2$\n\nInspect [markdown.tsx](file:///Users/dev/Maltor/markdown.tsx#L1-L10)\n\n```ts\nconst x = 1;\n```\n\n```mermaid\nflowchart LR\n  A --> B\n```",
        isAnimating: false,
      },
    ];

    const [firstStage, ...remainingStages] = streamStages;
    if (firstStage === undefined) {
      throw new Error("Expected at least one streaming stage.");
    }

    await mountElement(
      createElement(ConfigProbe, {
        animated: "fade",
        appearance: "light",
        codeThemeId: "github",
        content: firstStage.content,
        isAnimating: firstStage.isAnimating,
        mode: "streaming",
        onFileOpen,
        onLinkOpen,
      })
    );

    const rerenderStages = async (
      stages: readonly (typeof streamStages)[number][]
    ): Promise<void> => {
      const [current, ...rest] = stages;
      if (current === undefined) {
        return;
      }
      await rerenderLastRoot(
        createElement(ConfigProbe, {
          animated: "fade",
          appearance: "light",
          codeThemeId: "github",
          content: current.content,
          isAnimating: current.isAnimating,
          mode: "streaming",
          onFileOpen,
          onLinkOpen,
        })
      );
      await rerenderStages(rest);
    };

    await rerenderStages(remainingStages);

    const [baseline] = captured;
    expect(baseline).toBeDefined();
    if (baseline === undefined) {
      throw new Error("Expected initial Streamdown config snapshot.");
    }

    const stabilitySummary = captured.map((entry) => ({
      samePlugins: Object.is(entry.plugins, baseline.plugins),
      sameRemarkPlugins: Object.is(entry.remarkPlugins, baseline.remarkPlugins),
      sameRehypePlugins: Object.is(entry.rehypePlugins, baseline.rehypePlugins),
      sameAnimated: Object.is(entry.animated, baseline.animated),
      parseIncompleteMarkdown: entry.parseIncompleteMarkdown,
      hasCustomBlockSplitFn: entry.parseMarkdownIntoBlocksFn !== undefined,
      hasCustomBlockComponent: entry.BlockComponent !== undefined,
      defaultCaretHidden: entry.caret === undefined,
    }));

    expect(stabilitySummary).toStrictEqual(
      streamStages.map(() => ({
        samePlugins: true,
        sameRemarkPlugins: true,
        sameRehypePlugins: true,
        sameAnimated: true,
        parseIncompleteMarkdown: true,
        hasCustomBlockSplitFn: false,
        hasCustomBlockComponent: false,
        defaultCaretHidden: true,
      }))
    );
  });

  it("handles incomplete local file:// links without dumping raw URLs while streaming", async () => {
    const onFileOpen = vi.fn<(target: MarkdownFileLinkTarget) => void>();
    const container = await mountElement(
      createElement(StreamdownView, {
        appearance: "light",
        content:
          "Inspect [markdown.tsx](file:///Users/dev/Maltor/packages/ui/src/blocks/markdown/markdown.tsx#L1",
        isAnimating: true,
        mode: "streaming",
        onFileOpen,
      })
    );

    expect({
      containsLabel: container.textContent.includes("markdown.tsx"),
      containsRawFileUrlTail: container.textContent.includes(
        "file:///Users/dev/Maltor"
      ),
    }).toStrictEqual({
      containsLabel: true,
      containsRawFileUrlTail: false,
    });
  });
});

const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const getSanitizeSchema = (
  plugins: ReturnType<typeof buildMarkdownRehypePlugins>
): Record<string, unknown> | undefined => {
  for (const item of plugins) {
    if (Array.isArray(item)) {
      const candidate: unknown = item[1];
      if (isPlainRecord(candidate) && "tagNames" in candidate) {
        return candidate;
      }
    }
  }
  return undefined;
};

describe("controlled file:// link parser and badge security boundary", () => {
  afterEach(cleanupMountedRoots);

  it.each([
    [
      "POSIX absolute path with hash line range (#L12-L34)",
      "file:///Users/dev/Maltor/packages/ui/src/blocks/markdown/markdown.tsx#L12-L34",
      {
        path: "/Users/dev/Maltor/packages/ui/src/blocks/markdown/markdown.tsx",
        line: 12,
        endLine: 34,
        rawHref:
          "file:///Users/dev/Maltor/packages/ui/src/blocks/markdown/markdown.tsx#L12-L34",
      },
      ":12–34",
    ],
    [
      "localhost file URL with shorthand hash range (#L12-34)",
      "file://localhost/Users/dev/Maltor/src/index.ts#L12-34",
      {
        path: "/Users/dev/Maltor/src/index.ts",
        line: 12,
        endLine: 34,
        rawHref: "file://localhost/Users/dev/Maltor/src/index.ts#L12-34",
      },
      ":12–34",
    ],
    [
      "hash line and column (#L12C5)",
      "file:///Users/dev/Maltor/src/index.ts#L12C5",
      {
        path: "/Users/dev/Maltor/src/index.ts",
        line: 12,
        column: 5,
        rawHref: "file:///Users/dev/Maltor/src/index.ts#L12C5",
      },
      ":12:5",
    ],
    [
      "single hash line (#L9)",
      "file:///Users/dev/Maltor/src/index.ts#L9",
      {
        path: "/Users/dev/Maltor/src/index.ts",
        line: 9,
        rawHref: "file:///Users/dev/Maltor/src/index.ts#L9",
      },
      ":9",
    ],
    [
      "trailing :line:column suffix",
      "file:///Users/dev/Maltor/packages/ui/src/blocks/markdown/options.ts:76:7",
      {
        path: "/Users/dev/Maltor/packages/ui/src/blocks/markdown/options.ts",
        line: 76,
        column: 7,
        rawHref:
          "file:///Users/dev/Maltor/packages/ui/src/blocks/markdown/options.ts:76:7",
      },
      ":76:7",
    ],
    [
      "Windows drive normalization with percent-encoded spaces",
      "file:///C:/Users/dev/My%20Repo/src/app.ts:42",
      {
        path: "C:/Users/dev/My Repo/src/app.ts",
        line: 42,
        rawHref: "file:///C:/Users/dev/My%20Repo/src/app.ts:42",
      },
      ":42",
    ],
    [
      "UTF-8 percent-encoded path without line suffix",
      "file:///Users/dev/%E6%96%87%E6%A1%A3/notes.md",
      {
        path: "/Users/dev/文档/notes.md",
        rawHref: "file:///Users/dev/%E6%96%87%E6%A1%A3/notes.md",
      },
      "",
    ],
  ])(
    "parses valid local file link: %s",
    (_label, href, expectedTarget, expectedLocation) => {
      const parsed = parseControlledFileLink(href);
      expect({
        parsed,
        formatted:
          parsed === null
            ? null
            : {
                location: formatFileLinkLocation(parsed),
                title: formatFileLinkTitle(parsed),
              },
      }).toStrictEqual({
        parsed: expectedTarget,
        formatted: {
          location: expectedLocation,
          title: `${expectedTarget.path}${expectedLocation}`,
        },
      });
    }
  );

  it.each([
    ["remote SMB/network host", "file://evil.example/share/secret.txt"],
    ["credentials in file URL", "file://user:pass@localhost/tmp/a.ts"],
    ["port in file URL", "file://localhost:8080/tmp/a.ts"],
    ["non-hierarchical relative file: URI", "file:local"],
    ["single-slash non-hierarchical file:/ URI", "file:/tmp/a.ts"],
    ["UNC pathname smuggling (4 slashes)", "file:////server/share/a.ts"],
    ["slash-only 4-slash root", "file:////"],
    ["percent-encoded UNC leading slash", "file:///%2Fserver/share/a.ts"],
    ["backslash UNC smuggling", "file:///%5C%5Cserver%5Cshare%5Ca.ts"],
    ["backslash path smuggling", "file:///tmp/a%5Cb.ts"],
    ["empty string", ""],
    ["root-only slash", "file:///"],
    ["bare Windows drive root", "file:///C:/"],
    ["bare Windows drive without trailing slash", "file:///C:"],
    ["query string on file URL", "file:///tmp/a.ts?foo=bar"],
    ["invalid percent encoding", "file:///tmp/%ZZbad.ts"],
    ["percent-encoded null byte", "file:///tmp/a%00b.ts"],
    ["percent-encoded CR control char", "file:///tmp/a%0db.ts"],
    ["raw newline control char", "file:///tmp/a\nb.ts"],
    ["non-line hash fragment", "file:///tmp/a.ts#section"],
    ["malformed #Lfoo hash", "file:///tmp/a.ts#Lfoo"],
    ["inverted hash line range", "file:///tmp/a.ts#L34-L12"],
    ["zero line in hash", "file:///tmp/a.ts#L0"],
    ["zero end line in hash", "file:///tmp/a.ts#L12-L0"],
    ["zero trailing line suffix", "file:///tmp/a.ts:0"],
    ["zero trailing column suffix", "file:///tmp/a.ts:12:0"],
    ["overflow trailing line suffix", "file:///tmp/a.ts:999999999999999999999"],
    ["bare drive root with trailing line suffix", "file:///C:/:12"],
    ["https protocol", "https://example.com/file.ts"],
    ["javascript protocol", `${SCRIPT_SCHEME}alert(1)`],
    ["data protocol", "data:text/plain,hello"],
  ])("rejects invalid or unsafe file link: %s", (_label, href) => {
    expect(parseControlledFileLink(href)).toBeNull();
  });

  it("keeps rehype-sanitize untouched when allowFileLinks is disabled and allows only the inert file link attribute when enabled", () => {
    const defaultPlugins = buildMarkdownRehypePlugins(defaultRehypePlugins, {
      mode: "streaming",
    });
    const enabledPlugins = buildMarkdownRehypePlugins(defaultRehypePlugins, {
      mode: "streaming",
      allowFileLinks: true,
    });

    const disabledSchema = getSanitizeSchema(defaultPlugins);
    const enabledSchema = getSanitizeSchema(enabledPlugins);
    const disabledTags = Array.isArray(disabledSchema?.tagNames)
      ? disabledSchema.tagNames
      : [];
    const enabledTags = Array.isArray(enabledSchema?.tagNames)
      ? enabledSchema.tagNames
      : [];
    const enabledAttrs = isPlainRecord(enabledSchema?.attributes)
      ? enabledSchema.attributes
      : {};

    expect({
      disabledHasTag: disabledTags.includes(MALTOR_FILE_LINK_TAG),
      enabledHasTag: enabledTags.includes(MALTOR_FILE_LINK_TAG),
      enabledTagAttrs: enabledAttrs[MALTOR_FILE_LINK_TAG],
      hardenProtocols: buildMarkdownHardenOptions({
        mode: "streaming",
        allowFileLinks: true,
      }).allowedProtocols,
    }).toStrictEqual({
      disabledHasTag: false,
      enabledHasTag: true,
      enabledTagAttrs: [MALTOR_FILE_LINK_ATTR],
      hardenProtocols: ["https:", "http:", "mailto:"],
    });
  });

  it("blocks file:// links by default when onFileOpen is not provided", async () => {
    const container = await mountElement(
      createElement(StreamdownView, {
        appearance: "light",
        content:
          "Inspect [markdown.tsx](file:///Users/dev/Maltor/packages/ui/src/blocks/markdown/markdown.tsx#L1-L45).",
        mode: "streaming",
      })
    );

    expect({
      fileButtons: container.querySelectorAll(
        'button[data-slot="markdown-file-link"]'
      ).length,
      nativeFileAnchors: container.querySelectorAll('a[href^="file:"]').length,
      anyAnchors: container.querySelectorAll("a").length,
    }).toStrictEqual({
      fileButtons: 0,
      nativeFileAnchors: 0,
      anyAnchors: 0,
    });
  });

  it.each(["streaming", "static"] as const)(
    "renders controlled file:// badges in %s mode while neutralizing remote, raw-HTML, forged-tag, and script attacks",
    async (mode) => {
      const onFileOpen = vi.fn<(target: MarkdownFileLinkTarget) => void>();
      const markdown = [
        "Open [markdown.tsx](file:///Users/dev/Maltor/packages/ui/src/blocks/markdown/markdown.tsx#L1-L45)",
        "and [options.ts:76](file:///Users/dev/Maltor/packages/ui/src/blocks/markdown/options.ts:76:7).",
        "",
        "- Remote blocked: [remote-smb](file://evil.example/share/secret.txt)",
        "- Null blocked: [null-byte](file:///tmp/a%00b.ts)",
        `- Script blocked: [xss](${SCRIPT_SCHEME}alert(1))`,
        '- Raw HTML blocked: <a href="file:///etc/passwd">raw-html-file</a>',
        `- Forged JS tag: <maltor-file-link data-file-href="${SCRIPT_SCHEME}alert(1)">forged-js</maltor-file-link>`,
        '- Forged remote tag: <maltor-file-link data-file-href="file://evil.example/share/x">forged-remote</maltor-file-link>',
        "- Forged empty tag: <maltor-file-link>forged-empty</maltor-file-link>",
        "- Safe HTTPS: [docs](https://example.com/docs)",
        "- Safe mailto: [mail](mailto:ops@example.com)",
      ].join("\n");

      const container = await mountElement(
        createElement(StreamdownView, {
          appearance: "light",
          content: markdown,
          mode,
          onFileOpen,
        })
      );

      const fileButtons = [
        ...container.querySelectorAll<HTMLButtonElement>(
          'button[data-slot="markdown-file-link"]'
        ),
      ];

      expect({
        fileButtonCount: fileButtons.length,
        nativeFileAnchors:
          container.querySelectorAll('a[href^="file:"]').length,
        firstButtonType: fileButtons[0]?.type,
        firstButtonHasFocusRing:
          fileButtons[0]?.className.includes("focus-ring"),
        firstButtonTitle: fileButtons[0]?.title,
        firstButtonText: fileButtons[0]?.textContent,
        secondButtonTitle: fileButtons[1]?.title,
        secondButtonText: fileButtons[1]?.textContent,
        forgedTextPresent: container.textContent.includes("forged-js"),
      }).toStrictEqual({
        fileButtonCount: 2,
        nativeFileAnchors: 0,
        firstButtonType: "button",
        firstButtonHasFocusRing: true,
        firstButtonTitle:
          "/Users/dev/Maltor/packages/ui/src/blocks/markdown/markdown.tsx:1–45",
        firstButtonText: "markdown.tsx:1–45",
        secondButtonTitle:
          "/Users/dev/Maltor/packages/ui/src/blocks/markdown/options.ts:76:7",
        secondButtonText: "options.ts:76",
        forgedTextPresent: true,
      });

      await act(async () => {
        fileButtons[0]?.click();
        fileButtons[1]?.click();
        await Promise.resolve();
      });

      expect(onFileOpen.mock.calls).toStrictEqual([
        [
          {
            path: "/Users/dev/Maltor/packages/ui/src/blocks/markdown/markdown.tsx",
            line: 1,
            endLine: 45,
            rawHref:
              "file:///Users/dev/Maltor/packages/ui/src/blocks/markdown/markdown.tsx#L1-L45",
          },
        ],
        [
          {
            path: "/Users/dev/Maltor/packages/ui/src/blocks/markdown/options.ts",
            line: 76,
            column: 7,
            rawHref:
              "file:///Users/dev/Maltor/packages/ui/src/blocks/markdown/options.ts:76:7",
          },
        ],
      ]);

      // Safe http(s)/mailto links remain handled by Streamdown Link Safety rather than onFileOpen.
      const linkButtons = [
        ...container.querySelectorAll<HTMLButtonElement>(
          '[data-streamdown="link"]'
        ),
      ];
      expect(linkButtons.length).toBeGreaterThanOrEqual(2);
    }
  );

  it("flattens raw HTML block children inside maltor-file-link so button never contains nested div elements", async () => {
    const onFileOpen = vi.fn<(target: MarkdownFileLinkTarget) => void>();
    const markdown = [
      '<div><maltor-file-link data-file-href="file:///tmp/x.ts#L4"><div>block</div></maltor-file-link></div>',
      "",
      "Inline code label: [`markdown.tsx`](file:///tmp/markdown.tsx#L2).",
    ].join("\n");

    const container = await mountElement(
      createElement(StreamdownView, {
        appearance: "light",
        content: markdown,
        mode: "streaming",
        onFileOpen,
      })
    );

    const buttons = [
      ...container.querySelectorAll<HTMLButtonElement>(
        'button[data-slot="markdown-file-link"]'
      ),
    ];

    expect({
      buttonCount: buttons.length,
      nestedDivCount: buttons.reduce(
        (count, button) => count + button.querySelectorAll("div").length,
        0
      ),
      firstButtonText: buttons[0]?.textContent,
      secondButtonText: buttons[1]?.textContent,
    }).toStrictEqual({
      buttonCount: 2,
      nestedDivCount: 0,
      firstButtonText: "block:4",
      secondButtonText: "markdown.tsx:2",
    });
  });

  it("produces real streaming vs static contrast across unclosed bold, link, math, and mermaid specimens", async () => {
    const boldSample = "当前流式输出停在 **尚未闭合的加粗强调文本";
    const linkSample =
      "正在流式输出参考链接 [Maltor Architecture](https://api.maltor.example/v1/workspaces/ws_01J9";
    const mathSample =
      "级数求和 $$\\sum_{i=1}^{n} \\frac{1}{i^2} = \\frac{\\pi^2}{6}";
    const mermaidSample =
      "```mermaid\nflowchart LR\n  A[Streaming Chunk] --> B{Fence Still Open?";

    const bold = await mountStreamingStaticPair(boldSample);
    const link = await mountStreamingStaticPair(linkSample);
    const math = await mountStreamingStaticPair(mathSample);
    const mermaid = await mountStreamingStaticPair(mermaidSample);

    expect({
      boldStreamingStrong: bold.streaming.querySelectorAll(
        '[data-streamdown="strong"]'
      ).length,
      boldStreamingHasRawStars: bold.streaming.textContent.includes("**"),
      boldStaticStrong: bold.staticEl.querySelectorAll(
        '[data-streamdown="strong"]'
      ).length,
      boldStaticHasRawStars: bold.staticEl.textContent.includes("**"),
      linkStreamingHasRawTail:
        link.streaming.textContent.includes("](https://"),
      linkStreamingHasLabel: link.streaming.textContent.includes(
        "Maltor Architecture"
      ),
      linkStaticHasRawTail: link.staticEl.textContent.includes("](https://"),
      mathStreamingKatex: math.streaming.querySelectorAll(".katex").length,
      mathStreamingErrors:
        math.streaming.querySelectorAll(".katex-error").length,
      mathStaticKatex: math.staticEl.querySelectorAll(".katex").length,
      mathStaticHasRawDelimiters: math.staticEl.textContent.includes("$$"),
      mermaidStreamingDiagrams: mermaid.streaming.querySelectorAll(
        '[data-streamdown="mermaid-block"]'
      ).length,
      mermaidStreamingCodeBlocks: mermaid.streaming.querySelectorAll(
        '[data-streamdown="code-block"]'
      ).length,
      mermaidStaticDiagrams: mermaid.staticEl.querySelectorAll(
        '[data-streamdown="mermaid-block"]'
      ).length,
      mermaidStaticCodeBlocks: mermaid.staticEl.querySelectorAll(
        '[data-streamdown="code-block"]'
      ).length,
    }).toStrictEqual({
      boldStreamingStrong: 1,
      boldStreamingHasRawStars: false,
      boldStaticStrong: 0,
      boldStaticHasRawStars: true,
      linkStreamingHasRawTail: false,
      linkStreamingHasLabel: true,
      linkStaticHasRawTail: true,
      mathStreamingKatex: 1,
      mathStreamingErrors: 0,
      mathStaticKatex: 0,
      mathStaticHasRawDelimiters: true,
      mermaidStreamingDiagrams: 0,
      mermaidStreamingCodeBlocks: 1,
      mermaidStaticDiagrams: 0,
      mermaidStaticCodeBlocks: 1,
    });
  });
});
