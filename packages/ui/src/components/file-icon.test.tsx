// @vitest-environment happy-dom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FileIcon, ensureFileIconSprite, resolveFileIcon } from "./file-icon";

const SPRITE_ID = "maltor-pierre-trees-sprite";

describe("file-icon", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.querySelector(`#${SPRITE_ID}`)?.remove();
  });

  describe(resolveFileIcon, () => {
    it.each([
      {
        path: "src/index.ts",
        expected: {
          symbolId: "file-tree-builtin-typescript",
          token: "typescript",
          color: "blue",
          viewBox: "0 0 16 16",
        },
      },
      {
        path: "src/App.tsx",
        expected: {
          symbolId: "file-tree-builtin-react",
          token: "react",
          color: "cyan",
          viewBox: "0 0 16 16",
        },
      },
      {
        path: "config.json",
        expected: {
          symbolId: "file-tree-builtin-json",
          token: "json",
          color: "orange",
          viewBox: "0 0 16 16",
        },
      },
      {
        path: "package.json",
        expected: {
          symbolId: "file-tree-builtin-npm",
          token: "npm",
          color: "red",
          viewBox: "0 0 16 16",
        },
      },
      {
        path: "README.md",
        expected: {
          symbolId: "file-tree-builtin-markdown",
          token: "markdown",
          color: "green",
          viewBox: "0 0 16 16",
        },
      },
      {
        path: "src/main.rs",
        expected: {
          symbolId: "file-tree-builtin-rust",
          token: "rust",
          color: "orange",
          viewBox: "0 0 16 16",
        },
      },
      {
        path: "mystery.unknownext",
        expected: {
          symbolId: "file-tree-builtin-default",
          token: "default",
          color: "gray",
          viewBox: "0 0 16 16",
        },
      },
      {
        path: "vercel.json",
        expected: {
          symbolId: "file-tree-builtin-vercel",
          token: "vercel",
          color: "current",
          viewBox: "0 0 16 16",
        },
      },
      {
        path: "src/widget.m",
        expected: {
          symbolId: "file-tree-builtin-objc",
          token: "objc",
          color: "vermilion",
          viewBox: "0 0 16 16",
        },
      },
      {
        path: "src/widget.test.ts",
        expected: {
          symbolId: "file-tree-builtin-typescript-test",
          token: "typescript-test",
          color: "red",
          viewBox: "0 0 16 16",
        },
      },
      {
        path: "assets/inter.ttf",
        expected: {
          symbolId: "file-tree-builtin-font",
          token: "font",
          color: "gray",
          viewBox: "0 0 16 16",
        },
      },
    ])("resolves $path to $expected.symbolId", ({ path, expected }) => {
      expect(resolveFileIcon(path)).toStrictEqual(expected);
    });

    it("resolves closed and expanded folders", () => {
      expect({
        closed: resolveFileIcon("src", { isFolder: true }),
        expanded: resolveFileIcon("src", { isFolder: true, isExpanded: true }),
      }).toStrictEqual({
        closed: {
          symbolId: "file-tree-builtin-folder",
          token: "folder",
          color: "gray",
          viewBox: "0 0 16 16",
        },
        expanded: {
          symbolId: "file-tree-builtin-folder-open",
          token: "folder-open",
          color: "gray",
          viewBox: "0 0 16 16",
        },
      });
    });
  });

  describe(ensureFileIconSprite, () => {
    it("injects an inert off-flow sprite once per document and isolates separate documents", () => {
      ensureFileIconSprite(document);
      ensureFileIconSprite(document);

      const sprites = document.querySelectorAll<SVGSVGElement>(`#${SPRITE_ID}`);
      const [sprite] = sprites;
      expect(sprite).toBeDefined();

      expect({
        count: sprites.length,
        ariaHidden: sprite?.getAttribute("aria-hidden"),
        position: sprite?.style.position,
        width: sprite?.style.width,
        height: sprite?.style.height,
        overflow: sprite?.style.overflow,
        pointerEvents: sprite?.style.pointerEvents,
        isDisplayNone: sprite?.style.display === "none",
        hasFolder: sprite?.querySelector("#file-tree-builtin-folder") !== null,
        hasFolderOpen:
          sprite?.querySelector("#file-tree-builtin-folder-open") !== null,
        hasTypescript:
          sprite?.querySelector("#file-tree-builtin-typescript") !== null,
      }).toStrictEqual({
        count: 1,
        ariaHidden: "true",
        position: "fixed",
        width: "0px",
        height: "0px",
        overflow: "hidden",
        pointerEvents: "none",
        isDisplayNone: false,
        hasFolder: true,
        hasFolderOpen: true,
        hasTypescript: true,
      });

      const secondaryDoc = document.implementation.createHTMLDocument("iframe");
      ensureFileIconSprite(secondaryDoc);
      ensureFileIconSprite(secondaryDoc);
      expect({
        count: secondaryDoc.querySelectorAll(`#${SPRITE_ID}`).length,
        hasRust: secondaryDoc.querySelector("#file-tree-builtin-rust") !== null,
      }).toStrictEqual({
        count: 1,
        hasRust: true,
      });
    });

    it("is a no-op when document is unavailable", () => {
      vi.stubGlobal("document", undefined);
      expect(() => {
        ensureFileIconSprite();
      }).not.toThrow();
    });
  });

  describe(FileIcon, () => {
    it("mounts the sprite sheet and renders expected data attributes and <use> reference", () => {
      vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
      const container = document.createElement("div");
      document.body.append(container);
      const root = createRoot(container);

      act(() => {
        root.render(<FileIcon path="src/main.rs" className="size-3.5" />);
      });

      const svg = container.querySelector<SVGSVGElement>(
        'svg[data-slot="file-icon"]'
      );
      expect({
        token: svg?.dataset.iconToken,
        color: svg?.dataset.iconColor,
        ariaHidden: svg?.getAttribute("aria-hidden"),
        viewBox: svg?.getAttribute("viewBox"),
        hasSizeClass: svg?.classList.contains("size-3.5"),
        href: svg?.querySelector("use")?.getAttribute("href"),
        hasSprite: document.querySelector(`#${SPRITE_ID}`) !== null,
      }).toStrictEqual({
        token: "rust",
        color: "orange",
        ariaHidden: "true",
        viewBox: "0 0 16 16",
        hasSizeClass: true,
        href: "#file-tree-builtin-rust",
        hasSprite: true,
      });

      act(() => {
        root.render(<FileIcon path="src/main.rs" colored={false} />);
      });
      expect(svg?.dataset.iconColor).toBe("current");

      act(() => {
        root.render(<FileIcon path="src" isFolder isExpanded />);
      });
      expect({
        token: svg?.dataset.iconToken,
        href: svg?.querySelector("use")?.getAttribute("href"),
      }).toStrictEqual({
        token: "folder-open",
        href: "#file-tree-builtin-folder-open",
      });

      act(() => {
        root.unmount();
      });
      container.remove();
    });
  });
});
