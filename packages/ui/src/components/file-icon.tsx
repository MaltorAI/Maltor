import {
  createFileTreeIconResolver,
  getBuiltInSpriteSheet,
} from "@pierre/trees";
import { cn } from "cn";
import type { SVGProps } from "react";
import { useLayoutEffect, useRef } from "react";

/** Semantic base color key mirroring `@pierre/trees`'s built-in icon palette. */
export type FileIconColor =
  | "gray"
  | "red"
  | "vermilion"
  | "orange"
  | "yellow"
  | "green"
  | "teal"
  | "cyan"
  | "blue"
  | "indigo"
  | "purple"
  | "pink"
  | "mauve"
  | "current";

/** Resolved `@pierre/trees` sprite symbol metadata for a file or folder path. */
export interface ResolvedFileIcon {
  symbolId: string;
  token: string;
  color: FileIconColor;
  viewBox: string;
}

/** Props for the shared `@pierre/trees` `<FileIcon>` component. */
export interface FileIconProps extends Omit<
  SVGProps<SVGSVGElement>,
  "children"
> {
  path?: string;
  isFolder?: boolean;
  isExpanded?: boolean;
  colored?: boolean;
}

const FILE_ICON_SPRITE_ID = "maltor-pierre-trees-sprite";
const DEFAULT_VIEW_BOX = "0 0 16 16";

// Mirrors `--trees-file-icon-color-*` from `@pierre/trees/dist/style.js`;
// `objc` and `rolldown` use the dark vermilion literal there, and `vercel` uses `currentColor`.
const FILE_ICON_COLOR_BY_TOKEN: ReadonlyMap<string, FileIconColor> = new Map([
  ["default", "gray"],
  ["folder", "gray"],
  ["folder-open", "gray"],
  ["javascript-test", "red"],
  ["typescript-test", "red"],
  ["csharp", "purple"],
  ["objc", "vermilion"],
  ["file-symlink", "gray"],
  ["elixir", "purple"],
  ["kotlin", "pink"],
  ["prisma-legacy", "indigo"],
  ["pnpm", "orange"],
  ["vitest", "green"],
  ["rolldown", "vermilion"],
  ["agents", "gray"],
  ["drizzle", "green"],
  ["mise", "purple"],
  ["nuxt", "green"],
  ["prisma", "cyan"],
  ["vercel", "current"],
  ["astro", "purple"],
  ["babel", "yellow"],
  ["bash", "green"],
  ["biome", "blue"],
  ["bootstrap", "indigo"],
  ["browserslist", "yellow"],
  ["bun", "mauve"],
  ["c", "blue"],
  ["cpp", "blue"],
  ["claude", "orange"],
  ["css", "indigo"],
  ["database", "purple"],
  ["docker", "blue"],
  ["eslint", "indigo"],
  ["git", "vermilion"],
  ["go", "cyan"],
  ["graphql", "pink"],
  ["html", "orange"],
  ["image", "pink"],
  ["javascript", "yellow"],
  ["json", "orange"],
  ["markdown", "green"],
  ["mcp", "teal"],
  ["npm", "red"],
  ["oxc", "cyan"],
  ["postcss", "red"],
  ["prettier", "teal"],
  ["python", "blue"],
  ["react", "cyan"],
  ["ruby", "red"],
  ["rust", "orange"],
  ["sass", "pink"],
  ["svg", "orange"],
  ["svelte", "red"],
  ["svgo", "green"],
  ["swift", "orange"],
  ["table", "teal"],
  ["text", "gray"],
  ["tailwind", "cyan"],
  ["terraform", "indigo"],
  ["typescript", "blue"],
  ["vite", "purple"],
  ["vscode", "blue"],
  ["vue", "green"],
  ["wasm", "indigo"],
  ["webpack", "blue"],
  ["yml", "red"],
  ["zig", "orange"],
  ["zip", "orange"],
]);

type IconResolver = ReturnType<typeof createFileTreeIconResolver>;

let cachedResolver: IconResolver | undefined;

const getResolver = (): IconResolver => {
  cachedResolver ??= createFileTreeIconResolver({ set: "complete" });
  return cachedResolver;
};

/**
 * Resolves a file or folder path to its `@pierre/trees` built-in sprite symbol,
 * token, base color key, and viewBox.
 */
export const resolveFileIcon = (
  path?: string,
  options?: { isFolder?: boolean; isExpanded?: boolean }
): ResolvedFileIcon => {
  if (options?.isFolder === true) {
    const isExpanded = options.isExpanded === true;
    return {
      symbolId: isExpanded
        ? "file-tree-builtin-folder-open"
        : "file-tree-builtin-folder",
      token: isExpanded ? "folder-open" : "folder",
      color: "gray",
      viewBox: DEFAULT_VIEW_BOX,
    };
  }

  const resolved = getResolver().resolveIcon("file-tree-icon-file", path ?? "");
  const token = resolved.token ?? "default";
  const color = FILE_ICON_COLOR_BY_TOKEN.get(token) ?? "gray";
  return {
    symbolId: resolved.name,
    token,
    color,
    viewBox: resolved.viewBox ?? DEFAULT_VIEW_BOX,
  };
};

/**
 * Idempotently injects the `@pierre/trees` built-in SVG sprite sheet into the
 * target `Document` (once per document, safe for SSR and iframes).
 */
export const ensureFileIconSprite = (doc?: Document): void => {
  const targetDoc =
    doc ?? (typeof document === "undefined" ? undefined : document);
  if (!targetDoc) {
    return;
  }
  if (targetDoc.querySelector(`#${FILE_ICON_SPRITE_ID}`) !== null) {
    return;
  }

  const ParserCtor =
    targetDoc.defaultView?.DOMParser ??
    (typeof DOMParser === "undefined" ? undefined : DOMParser);
  if (!ParserCtor) {
    return;
  }

  // Parse as `text/html` because the built-in sprite omits `xmlns` and uses boolean attributes (`data-icon-sprite`).
  const parsedDoc = new ParserCtor().parseFromString(
    getBuiltInSpriteSheet("complete"),
    "text/html"
  );
  const parsedRoot = parsedDoc.body.querySelector("svg");
  if (!parsedRoot) {
    return;
  }

  const spriteNode = targetDoc.importNode(parsedRoot, true);
  spriteNode.setAttribute("id", FILE_ICON_SPRITE_ID);
  spriteNode.setAttribute("aria-hidden", "true");
  spriteNode.setAttribute("focusable", "false");
  spriteNode.setAttribute("width", "0");
  spriteNode.setAttribute("height", "0");
  // Keep rendered box off-flow without `display: none`, which breaks `<use href>` lookups in browsers.
  spriteNode.style.position = "fixed";
  spriteNode.style.width = "0";
  spriteNode.style.height = "0";
  spriteNode.style.overflow = "hidden";
  spriteNode.style.pointerEvents = "none";

  const mountTarget = targetDoc.body ?? targetDoc.documentElement;
  mountTarget.append(spriteNode);
};

/**
 * Presentational file/folder icon backed by the shared `@pierre/trees` SVG sprite.
 * Injects the sprite sheet into the rendered element's `ownerDocument` once per document.
 */
export const FileIcon = ({
  path,
  isFolder = false,
  isExpanded = false,
  colored = true,
  className,
  ...props
}: FileIconProps) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const resolved = resolveFileIcon(path, { isFolder, isExpanded });

  useLayoutEffect(() => {
    ensureFileIconSprite(svgRef.current?.ownerDocument);
  }, []);

  return (
    <svg
      ref={svgRef}
      data-slot="file-icon"
      data-icon-token={resolved.token}
      data-icon-color={colored ? resolved.color : "current"}
      aria-hidden="true"
      viewBox={resolved.viewBox}
      className={cn("size-4 shrink-0 fill-current", className)}
      {...props}
    >
      <use href={`#${resolved.symbolId}`} />
    </svg>
  );
};
