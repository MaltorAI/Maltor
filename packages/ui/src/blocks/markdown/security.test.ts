// @vitest-environment happy-dom

import { cjk } from "@streamdown/cjk";
import { act, createElement, useMemo } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import type { BlockProps, DiagramPlugin } from "streamdown";
import {
  Block,
  defaultRehypePlugins,
  defaultRemarkPlugins,
  parseMarkdownIntoBlocks,
  Streamdown,
} from "streamdown";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CODE_THEME_PAIRS } from "../../theme/code-themes";
import type { MermaidGateController } from "./options";
import {
  buildMarkdownCodeThemePair,
  buildMarkdownMermaidOptions,
  buildMarkdownRemarkPlugins,
  createMermaidGateController,
  DEFAULT_MARKDOWN_CONTROLS,
  shouldParseIncompleteMarkdown,
} from "./options";
import type { MarkdownRenderMode } from "./security";
import {
  buildMarkdownHardenOptions,
  buildMarkdownRehypePlugins,
  DEFAULT_MARKDOWN_ORIGIN,
} from "./security";
import { StreamdownView } from "./streamdown-view";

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

const createTestHarnessBlock = (controller: MermaidGateController) => {
  const HarnessBlock = (props: BlockProps) =>
    createElement(Block, {
      ...props,
      remarkPlugins: controller.resolveBlockRemarkPlugins(
        props.index,
        props.remarkPlugins
      ),
    });
  HarnessBlock.displayName = "TestMermaidGatedBlock";
  return HarnessBlock;
};

interface StreamdownGateHarnessProps {
  readonly content: string;
  readonly mode: MarkdownRenderMode;
  readonly controller: MermaidGateController;
  readonly mermaidPlugin?: DiagramPlugin | undefined;
}

const StreamdownGateHarness = ({
  content,
  mode,
  controller,
  mermaidPlugin,
}: StreamdownGateHarnessProps) => {
  const BlockComponent = useMemo(
    () => createTestHarnessBlock(controller),
    [controller]
  );
  const parseIncompleteMarkdown = useMemo(
    () => shouldParseIncompleteMarkdown(content, mode, parseMarkdownIntoBlocks),
    [content, mode]
  );
  const remarkPlugins = useMemo(
    () =>
      buildMarkdownRemarkPlugins(
        defaultRemarkPlugins,
        controller.lastBlockPlugin
      ),
    [controller]
  );
  const plugins = useMemo(
    () => ({
      cjk,
      ...(mermaidPlugin === undefined ? {} : { mermaid: mermaidPlugin }),
    }),
    [mermaidPlugin]
  );

  return createElement(
    Streamdown,
    {
      BlockComponent,
      controls: DEFAULT_MARKDOWN_CONTROLS,
      mode,
      parseIncompleteMarkdown,
      parseMarkdownIntoBlocksFn: controller.parseBlocks,
      plugins,
      remarkPlugins,
    },
    content
  );
};

const renderGatedStreamdown = async (
  content: string,
  mode: MarkdownRenderMode = "streaming"
): Promise<{
  readonly coldDetectedClosedMermaid: boolean;
  readonly coldMermaidBlocks: number;
  readonly warmDetectedClosedMermaid: boolean;
  readonly warmMermaidBlocks: number;
  readonly warmCodeBlocks: number;
  readonly warmCodeText: string;
}> => {
  const coldController = createMermaidGateController(parseMarkdownIntoBlocks);
  const coldContainer = await mountElement(
    createElement(StreamdownGateHarness, {
      content,
      controller: coldController,
      mode,
    })
  );

  const warmController = createMermaidGateController(parseMarkdownIntoBlocks);
  const warmContainer = await mountElement(
    createElement(StreamdownGateHarness, {
      content,
      controller: warmController,
      mermaidPlugin: stubMermaidFactory(),
      mode,
    })
  );

  const warmCodeText = [...warmContainer.querySelectorAll("code")]
    .map((node) => node.textContent)
    .join("\n");

  return {
    coldDetectedClosedMermaid: coldController.hasClosedMermaid(),
    coldMermaidBlocks: coldContainer.querySelectorAll(
      '[data-streamdown="mermaid-block"]'
    ).length,
    warmDetectedClosedMermaid: warmController.hasClosedMermaid(),
    warmMermaidBlocks: warmContainer.querySelectorAll(
      '[data-streamdown="mermaid-block"]'
    ).length,
    warmCodeBlocks: warmContainer.querySelectorAll(
      '[data-streamdown="code-block"]'
    ).length,
    warmCodeText,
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
  readonly expectedClosed: boolean;
  readonly expectedMermaidBlocks: number;
  readonly expectedCodeBlocks: number;
}

const MERMAID_GATE_CASES: readonly MermaidGateCase[] = [
  // Top-level fences
  {
    label: "top-level open fence",
    content: ["```mermaid", "flowchart LR", "  A --> B"].join("\n"),
    expectedClosed: false,
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "top-level partial closing fence",
    content: ["```mermaid", "flowchart LR", "  A --> B", "``"].join("\n"),
    expectedClosed: false,
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "top-level closed backtick fence",
    content: CLOSED_TOP_MERMAID,
    expectedClosed: true,
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label: "top-level closed tilde fence",
    content: ["~~~mermaid", "flowchart LR", "  A --> B", "~~~"].join("\n"),
    expectedClosed: true,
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
    expectedClosed: false,
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "4-space indented code block looking like mermaid fence",
    content: ["    ```mermaid", "    graph TD"].join("\n"),
    expectedClosed: false,
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "closed top-level fence followed by trailing open tilde fence",
    content: [CLOSED_TOP_MERMAID, "", "~~~mermaid", "graph TD", "  C -->"].join(
      "\n"
    ),
    expectedClosed: true,
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 1,
  },

  // Blockquote spaces and tabs
  {
    label: "blockquote space-indented open fence",
    content: ["> ```mermaid", "> graph TD", "> C -->"].join("\n"),
    expectedClosed: false,
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "blockquote space-indented closed fence",
    content: ["> ```mermaid", "> graph TD", "> A --> B", "> ```"].join("\n"),
    expectedClosed: true,
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label: "blockquote tab-indented open fence",
    content: [">\t```mermaid", ">\tgraph TD", ">\tC -->"].join("\n"),
    expectedClosed: false,
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "blockquote tab-indented closed fence",
    content: [">\t```mermaid", ">\tgraph TD", ">\tC --> D", ">\t```"].join(
      "\n"
    ),
    expectedClosed: true,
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
    expectedClosed: true,
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 1,
  },
  {
    label: "remend quote-tab trap: trailing >\\t",
    content: ">\t```mermaid\n>\tgraph TD\n>\t",
    expectedClosed: false,
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "remend quote-tab trap: trailing > space",
    content: ">\t```mermaid\n>\tgraph TD\n> ",
    expectedClosed: false,
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "remend quote-tab trap: trailing >",
    content: ">\t```mermaid\n>\tgraph TD\n>",
    expectedClosed: false,
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "remend quote-tab trap: trailing >\\n",
    content: ">\t```mermaid\n>\tgraph TD\n>\n",
    expectedClosed: false,
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "blockquote open fence with single trailing newline",
    content: "> ```mermaid\n> graph TD\n",
    expectedClosed: false,
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "blockquote open fence with trailing empty quote continuation",
    content: "> ```mermaid\n> graph TD\n> ",
    expectedClosed: false,
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label:
      "nested blockquote open fence with partial outer quote continuation prefix",
    content: "> > ```mermaid\n> > graph TD\n> ",
    expectedClosed: false,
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
    expectedClosed: true,
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 1,
  },
  {
    label: "fake 4-space indented closing fence inside blockquote stays open",
    content: ["> ```mermaid", "> A", ">     ```"].join("\n"),
    expectedClosed: false,
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label:
      "fake 4-space closing fence inside blockquote followed by real closer",
    content: ["> ```mermaid", "> A", ">     ```", "> ```"].join("\n"),
    expectedClosed: true,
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
    expectedClosed: true,
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label: "blockquote exit via trailing blank line closes fence",
    content: "> ```mermaid\n> A-->B\n\n",
    expectedClosed: true,
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },

  // Lists and empty list markers
  {
    label: "bullet list open fence",
    content: ["- ```mermaid", "  graph TD", "  C -->"].join("\n"),
    expectedClosed: false,
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "bullet list closed fence",
    content: ["- ```mermaid", "  graph TD", "  A --> B", "  ```"].join("\n"),
    expectedClosed: true,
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
    expectedClosed: true,
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 1,
  },
  {
    label: "empty dash list marker followed by open fence stays open",
    content: ["-", " ```mermaid", " graph TD", "A --> B"].join("\n"),
    expectedClosed: false,
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "empty ordered list marker followed by open fence stays open",
    content: ["1.", "  ```mermaid", "  graph TD", "A --> B"].join("\n"),
    expectedClosed: false,
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "empty dash list marker with properly indented closed fence",
    content: ["-", "  ```mermaid", "  graph TD", "  A --> B", "  ```"].join(
      "\n"
    ),
    expectedClosed: true,
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label: "indented code inside list item is not a mermaid fence",
    content: ["-     ```mermaid", "      graph TD"].join("\n"),
    expectedClosed: false,
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "fake 4-space closing fence inside list stays open",
    content: ["- ```mermaid", "  A", "      ```"].join("\n"),
    expectedClosed: false,
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "nested quote-list open fence",
    content: ["> - ```mermaid", ">   graph TD", ">   A -->"].join("\n"),
    expectedClosed: false,
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "nested quote-list closed fence",
    content: ["> - ```mermaid", ">   graph TD", ">   A --> B", ">   ```"].join(
      "\n"
    ),
    expectedClosed: true,
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label: "list exit closes fence in streaming mode",
    content: ["- ```mermaid", "  graph TD", "  A --> B", "", "Outside"].join(
      "\n"
    ),
    mode: "streaming",
    expectedClosed: true,
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label: "list exit closes fence in static mode",
    content: ["- ```mermaid", "  graph TD", "  A --> B", "", "Outside"].join(
      "\n"
    ),
    mode: "static",
    expectedClosed: true,
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label: "next list item implicitly closes previous list mermaid fence",
    content: ["- ```mermaid", "  graph TD", "  A --> B", "- Next item"].join(
      "\n"
    ),
    expectedClosed: true,
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label: "remend escaping earlier tilde in blockquote preserves closed fence",
    content: ["> 20~25", "> ```mermaid", "> A-->B", "> ```"].join("\n"),
    expectedClosed: true,
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label:
      "remend escaping earlier angle bracket in list preserves closed fence",
    content: ["- > 25", "  ```mermaid", "  A-->B", "  ```"].join("\n"),
    expectedClosed: true,
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },

  // Round 4 P1 #1: nested quote/list tab fences must not be corrupted by remend
  {
    label: "nested quote-list tab open fence with trailing > (streaming)",
    content: "> -\t```mermaid\n>",
    mode: "streaming",
    expectedClosed: false,
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label:
      "CRLF open quote-tab fence with single trailing CRLF stays open (static)",
    content: ">\t```mermaid\r\n>\tgraph TD\r\n",
    mode: "static",
    expectedClosed: false,
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label:
      "CRLF open quote-tab fence with single trailing CRLF stays open (streaming)",
    content: ">\t```mermaid\r\n>\tgraph TD\r\n",
    mode: "streaming",
    expectedClosed: false,
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label:
      "CRLF blockquote fence with trailing blank CRLF line closes (static)",
    content: ">\t```mermaid\r\n>\tgraph TD\r\n\r\n",
    mode: "static",
    expectedClosed: true,
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label:
      "CRLF blockquote fence with trailing blank CRLF line closes (streaming)",
    content: ">\t```mermaid\r\n>\tgraph TD\r\n\r\n",
    mode: "streaming",
    expectedClosed: true,
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label: "nested quote-list tab open fence with trailing > (static)",
    content: "> -\t```mermaid\n>",
    mode: "static",
    expectedClosed: false,
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "empty quote-list item followed by tab open fence (streaming)",
    content: "> -\n>\t```mermaid\n>\tA\n>",
    mode: "streaming",
    expectedClosed: false,
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "empty quote-list item followed by tab open fence (static)",
    content: "> -\n>\t```mermaid\n>\tA\n>",
    mode: "static",
    expectedClosed: false,
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label:
      "empty quote-list item tab open fence with blank quote line and continuation (streaming)",
    content: "> -\n>\t```mermaid\n>\tA\n>\n>   B\n",
    mode: "streaming",
    expectedClosed: false,
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label:
      "empty quote-list item tab open fence with blank quote line and continuation (static)",
    content: "> -\n>\t```mermaid\n>\tA\n>\n>   B\n",
    mode: "static",
    expectedClosed: false,
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },

  // Round 4 P2: structural MDAST isRightmost closure parity across streaming and static
  {
    label: "nested quote-list exited by nested blockquote (streaming)",
    content: "> - ```mermaid\n>   A\n> >",
    mode: "streaming",
    expectedClosed: true,
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label: "nested quote-list exited by nested blockquote (static)",
    content: "> - ```mermaid\n>   A\n> >",
    mode: "static",
    expectedClosed: true,
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label: "list exited by following blockquote (streaming)",
    content: "- ```mermaid\n  A\n> >",
    mode: "streaming",
    expectedClosed: true,
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label: "list exited by following blockquote (static)",
    content: "- ```mermaid\n  A\n> >",
    mode: "static",
    expectedClosed: true,
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label: "nested blockquote open fence with trailing > space (static)",
    content: "> > ```mermaid\n> > A\n> ",
    mode: "static",
    expectedClosed: false,
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "blockquote open fence with trailing > space (static)",
    content: "> ```mermaid\n> A\n> ",
    mode: "static",
    expectedClosed: false,
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "blockquote open fence keeps inner > line as code body (streaming)",
    content: "> ```mermaid\n> A\n> >",
    mode: "streaming",
    expectedClosed: false,
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "blockquote open fence keeps inner > line as code body (static)",
    content: "> ```mermaid\n> A\n> >",
    mode: "static",
    expectedClosed: false,
    expectedMermaidBlocks: 0,
    expectedCodeBlocks: 1,
  },
  {
    label: "nested quote-list exited by next empty list item (streaming)",
    content: "> - ```mermaid\n>   A\n> -",
    mode: "streaming",
    expectedClosed: true,
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label: "nested quote-list exited by next empty list item (static)",
    content: "> - ```mermaid\n>   A\n> -",
    mode: "static",
    expectedClosed: true,
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label: "list exited by next empty list item (streaming)",
    content: "- ```mermaid\n  A\n-",
    mode: "streaming",
    expectedClosed: true,
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
  {
    label: "list exited by next empty list item (static)",
    content: "- ```mermaid\n  A\n-",
    mode: "static",
    expectedClosed: true,
    expectedMermaidBlocks: 1,
    expectedCodeBlocks: 0,
  },
];

describe("Streamdown remark MDAST Mermaid fence gate", () => {
  afterEach(cleanupMountedRoots);

  it("enables remend only for streaming trailing prose blocks without fence tokens", () => {
    expect({
      streamingPlainProse: shouldParseIncompleteMarkdown(
        "Streaming **bold",
        "streaming",
        parseMarkdownIntoBlocks
      ),
      streamingTrailingProseAfterClosedMermaid: shouldParseIncompleteMarkdown(
        "```mermaid\nA-->B\n```\n\nNext **bold",
        "streaming",
        parseMarkdownIntoBlocks
      ),
      streamingTrailingFenceBlock: shouldParseIncompleteMarkdown(
        ">\t```mermaid\n>\tgraph TD\n>",
        "streaming",
        parseMarkdownIntoBlocks
      ),
      staticPlainProse: shouldParseIncompleteMarkdown(
        "Static **bold",
        "static",
        parseMarkdownIntoBlocks
      ),
    }).toStrictEqual({
      streamingPlainProse: true,
      streamingTrailingProseAfterClosedMermaid: true,
      streamingTrailingFenceBlock: false,
      staticPlainProse: false,
    });
  });

  it.each(MERMAID_GATE_CASES)(
    "$label",
    async ({
      content,
      mode = "streaming",
      expectedClosed,
      expectedMermaidBlocks,
      expectedCodeBlocks,
    }) => {
      const result = await renderGatedStreamdown(content, mode);

      expect({
        coldDetectedClosedMermaid: result.coldDetectedClosedMermaid,
        coldMermaidBlocks: result.coldMermaidBlocks,
        warmDetectedClosedMermaid: result.warmDetectedClosedMermaid,
        warmMermaidBlocks: result.warmMermaidBlocks,
        warmCodeBlocks: result.warmCodeBlocks,
      }).toStrictEqual({
        coldDetectedClosedMermaid: expectedClosed,
        coldMermaidBlocks: 0,
        warmDetectedClosedMermaid: expectedClosed,
        warmMermaidBlocks: expectedMermaidBlocks,
        warmCodeBlocks: expectedCodeBlocks,
      });
    }
  );

  it("prevents remend from injecting incomplete-link or synthetic closing fence tokens into open tab fences", async () => {
    const tildeResult = await renderGatedStreamdown(
      ">\t~~~mermaid\n>\tA[**bold",
      "streaming"
    );
    expect({
      coldDetectedClosedMermaid: tildeResult.coldDetectedClosedMermaid,
      warmMermaidBlocks: tildeResult.warmMermaidBlocks,
      warmCodeBlocks: tildeResult.warmCodeBlocks,
      hasInjectedIncompleteLink: tildeResult.warmCodeText.includes(
        "streamdown:incomplete-link"
      ),
    }).toStrictEqual({
      coldDetectedClosedMermaid: false,
      warmMermaidBlocks: 0,
      warmCodeBlocks: 1,
      hasInjectedIncompleteLink: false,
    });

    const listTabResult = await renderGatedStreamdown(
      "-\t```mermaid\n\tA -->",
      "streaming"
    );
    expect({
      coldDetectedClosedMermaid: listTabResult.coldDetectedClosedMermaid,
      warmMermaidBlocks: listTabResult.warmMermaidBlocks,
      warmCodeBlocks: listTabResult.warmCodeBlocks,
      hasSyntheticFenceCloser: listTabResult.warmCodeText.includes("```"),
    }).toStrictEqual({
      coldDetectedClosedMermaid: false,
      warmMermaidBlocks: 0,
      warmCodeBlocks: 1,
      hasSyntheticFenceCloser: false,
    });
  });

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
});
