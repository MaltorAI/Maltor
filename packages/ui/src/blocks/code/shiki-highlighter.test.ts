// @vitest-environment happy-dom

import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import type { HighlightResult } from "streamdown";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CODE_THEME_PAIRS } from "../../theme/code-themes";
import { createCuratedStreamdownCodePlugin } from "../markdown/streamdown-code-plugin";
import { CodeBlock } from "./code-block";
import {
  CURATED_SHIKI_LANGUAGES,
  inferCuratedLanguageFromFilename,
  loadCodeHighlighter,
  resolveCuratedLanguage,
} from "./shiki-highlighter";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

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
};

describe("curated Shiki 28-language allowlist and highlighter", () => {
  afterEach(cleanupMountedRoots);

  it("curates 28 common dev languages and excludes oversized exotic grammars", () => {
    expect({
      count: CURATED_SHIKI_LANGUAGES.length,
      resolvedAliases: {
        ts: resolveCuratedLanguage("ts"),
        tsx: resolveCuratedLanguage("TSX"),
        js: resolveCuratedLanguage("js"),
        bash: resolveCuratedLanguage("bash"),
        zsh: resolveCuratedLanguage("zsh"),
        sh: resolveCuratedLanguage("sh"),
        py: resolveCuratedLanguage("py"),
        rs: resolveCuratedLanguage("rs"),
        yml: resolveCuratedLanguage("yml"),
        dockerfile: resolveCuratedLanguage("dockerfile"),
        gql: resolveCuratedLanguage("gql"),
        cpp: resolveCuratedLanguage("c++"),
        csharp: resolveCuratedLanguage("c#"),
        ansi: resolveCuratedLanguage("ansi"),
      },
      excludedOrPlain: {
        emacsLisp: resolveCuratedLanguage("emacs-lisp"),
        wolfram: resolveCuratedLanguage("wolfram"),
        agda: resolveCuratedLanguage("agda"),
        fortran: resolveCuratedLanguage("fortran-free-form"),
        racket: resolveCuratedLanguage("racket"),
        text: resolveCuratedLanguage("text"),
        empty: resolveCuratedLanguage(""),
      },
    }).toStrictEqual({
      count: 28,
      resolvedAliases: {
        ts: "typescript",
        tsx: "tsx",
        js: "javascript",
        bash: "shellscript",
        zsh: "shellscript",
        sh: "shellscript",
        py: "python",
        rs: "rust",
        yml: "yaml",
        dockerfile: "docker",
        gql: "graphql",
        cpp: "cpp",
        csharp: "csharp",
        ansi: "ansi",
      },
      excludedOrPlain: {
        emacsLisp: null,
        wolfram: null,
        agda: null,
        fortran: null,
        racket: null,
        text: null,
        empty: null,
      },
    });
  });

  it("infers curated languages from filenames and returns null for unknown extensions", () => {
    expect({
      ts: inferCuratedLanguageFromFilename("packages/ui/src/theme/terminal.ts"),
      dockerfile: inferCuratedLanguageFromFilename("infra/Dockerfile"),
      yaml: inferCuratedLanguageFromFilename(".github/workflows/ci.yml"),
      shell: inferCuratedLanguageFromFilename("scripts/release.sh"),
      plainLog: inferCuratedLanguageFromFilename("logs/daemon.log"),
      exoticElisp: inferCuratedLanguageFromFilename("init.el"),
    }).toStrictEqual({
      ts: "typescript",
      dockerfile: "docker",
      yaml: "yaml",
      shell: "shellscript",
      plainLog: null,
      exoticElisp: null,
    });
  });

  it("returns null immediately for excluded languages and highlights curated languages across all 4 Maltor Shiki theme pairs", async () => {
    await expect(loadCodeHighlighter("emacs-lisp")).resolves.toBeNull();
    await expect(loadCodeHighlighter("wolfram")).resolves.toBeNull();
    await expect(loadCodeHighlighter("text")).resolves.toBeNull();

    const loadedHighlighters = await Promise.all(
      CODE_THEME_PAIRS.map(async (pair) => ({
        pair,
        highlighter: await loadCodeHighlighter("ts", pair.id),
      }))
    );

    for (const { pair, highlighter } of loadedHighlighters) {
      expect(highlighter).not.toBeNull();
      const first = highlighter?.highlight("const count = 42;");
      const second = highlighter?.highlight(
        "export const doubled = count * 2;",
        first?.state
      );

      expect({
        pairId: pair.id,
        firstLines: first?.lines.length,
        secondLines: second?.lines.length,
        hasState: first?.state !== undefined,
      }).toStrictEqual({
        pairId: pair.id,
        firstLines: 1,
        secondLines: 1,
        hasState: true,
      });
    }
  });

  it("powers Streamdown code highlighting with plain-text fallback and warm synchronous hits", async () => {
    const plugin = createCuratedStreamdownCodePlugin({
      themes: ["github-light", "github-dark"],
    });

    expect({
      supportsTs: plugin.supportsLanguage("ts"),
      supportsRust: plugin.supportsLanguage("rust"),
      supportsExotic: plugin.supportsLanguage("emacs-lisp"),
      supportedCount: plugin.getSupportedLanguages().length,
    }).toStrictEqual({
      supportsTs: true,
      supportsRust: true,
      supportsExotic: false,
      supportedCount: 28,
    });

    // Unsupported language returns plain-text tokens synchronously without async Shiki load.
    const plainResult = plugin.highlight({
      code: "(defun hello () 'world)",
      language: "emacs-lisp",
      themes: ["github-light", "github-dark"],
    });
    expect(plainResult?.tokens[0]?.[0]?.content).toBe(
      "(defun hello () 'world)"
    );

    // Warm curated language resolves cleanly and serves subsequent streaming ticks synchronously.
    let asyncResult: HighlightResult | null = null;
    const syncOrNull = plugin.highlight(
      {
        code: "const a = 1;\nconst b = 2;",
        language: "ts",
        themes: ["github-light", "github-dark"],
        isIncomplete: true,
      },
      (result) => {
        asyncResult = result;
      }
    );

    await vi.waitFor(() => {
      expect(syncOrNull ?? asyncResult).not.toBeNull();
    });

    const warmStreamingResult = plugin.highlight({
      code: "const a = 1;\nconst b = 2;\nconst c = 3;",
      language: "ts",
      themes: ["github-light", "github-dark"],
      isIncomplete: true,
    });

    expect({
      initialResolved: syncOrNull !== null || asyncResult !== null,
      warmSyncLineCount: warmStreamingResult?.tokens.length,
    }).toStrictEqual({
      initialResolved: true,
      warmSyncLineCount: 3,
    });
  });

  it("renders CodeBlock plain-text fast path, destructive variant, sm size, startLine, and Shiki tokens", async () => {
    const plainContainer = await mountElement(
      createElement(CodeBlock, {
        contents: "Error: EACCES\n    at bindSocket (http.ts:42)",
        disableLineNumbers: true,
        name: "stderr",
        overflow: "wrap",
        plainText: true,
        size: "sm",
        variant: "destructive",
      })
    );

    const root = plainContainer.querySelector<HTMLElement>(
      '[data-slot="code-block"]'
    );
    const content = plainContainer.querySelector<HTMLElement>(
      '[data-slot="code-block-content"]'
    );
    expect({
      size: root?.dataset.size,
      variant: root?.dataset.variant,
      hasWrap: content?.dataset.wrap !== undefined,
      hasCopyButton:
        plainContainer.querySelector('[data-slot="code-block-copy-button"]') !==
        null,
      tokenCount: plainContainer.querySelectorAll(
        '[data-slot="code-block-token"]'
      ).length,
    }).toStrictEqual({
      size: "sm",
      variant: "destructive",
      hasWrap: true,
      hasCopyButton: true,
      tokenCount: 0,
    });

    const shikiContainer = await mountElement(
      createElement(CodeBlock, {
        appearance: "dark",
        codeThemeId: "vitesse",
        contents: "export const ready = true;\n",
        name: "src/ready.ts",
        startLine: 10,
      })
    );

    await vi.waitFor(() => {
      expect(
        shikiContainer.querySelectorAll('[data-slot="code-block-token"]').length
      ).toBeGreaterThan(0);
    });

    const shikiRoot = shikiContainer.querySelector<HTMLElement>(
      '[data-slot="code-block"]'
    );
    const shikiPre = shikiContainer.querySelector<HTMLElement>(
      '[data-slot="code-block-content"]'
    );
    expect({
      appearance: shikiRoot?.dataset.appearance,
      counterReset: shikiPre?.style.counterReset ?? "",
      hasTokens:
        shikiContainer.querySelectorAll('[data-slot="code-block-token"]')
          .length > 0,
    }).toStrictEqual({
      appearance: "dark",
      counterReset: "line 9",
      hasTokens: true,
    });
  });
});
