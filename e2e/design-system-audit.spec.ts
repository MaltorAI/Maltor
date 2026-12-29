// oxlint-disable unicorn/consistent-function-scoping -- Helpers inside `page.evaluate` are serialized into the browser and must remain self-contained.
import { once } from "node:events";
import fs from "node:fs";
import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { AxeBuilder } from "@axe-core/playwright";
import type { Page, Request } from "@playwright/test";
import { expect, test } from "@playwright/test";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const DESIGN_DIST_DIR = path.join(REPO_ROOT, "apps", "design-system", "dist");
const DESIGN_FIXTURES_DIR = path.join(
  REPO_ROOT,
  "apps",
  "design-system",
  "src",
  "fixtures"
);
const DESIGN_INDEX_PATH = path.join(DESIGN_DIST_DIR, "index.html");

const KNOWN_FIXTURE_GROUP_RANK = new Map<string, number>([
  ["foundations", 0],
  ["primitives", 1],
  ["components", 2],
  ["blocks", 3],
  ["layouts", 4],
]);

interface DiscoveredFixtureGroupSpec {
  readonly group: string;
  readonly fixtureIds: readonly string[];
}

const discoverFixtureGroupSpecs = (): readonly DiscoveredFixtureGroupSpec[] => {
  const entries = fs.readdirSync(DESIGN_FIXTURES_DIR, { withFileTypes: true });
  const groups: DiscoveredFixtureGroupSpec[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue;
    }
    const groupDir = path.join(DESIGN_FIXTURES_DIR, entry.name);
    const fixtureIds = fs
      .readdirSync(groupDir, { withFileTypes: true })
      .filter((child) => child.isFile() && child.name.endsWith(".fixture.tsx"))
      .map(
        (child) =>
          `${entry.name}/${child.name.slice(0, -".fixture.tsx".length)}`
      )
      .toSorted((left, right) => left.localeCompare(right));
    if (fixtureIds.length > 0) {
      groups.push({ group: entry.name, fixtureIds });
    }
  }

  return groups.toSorted((left, right) => {
    const rankDiff =
      (KNOWN_FIXTURE_GROUP_RANK.get(left.group) ??
        KNOWN_FIXTURE_GROUP_RANK.size) -
      (KNOWN_FIXTURE_GROUP_RANK.get(right.group) ??
        KNOWN_FIXTURE_GROUP_RANK.size);
    return rankDiff === 0 ? left.group.localeCompare(right.group) : rankDiff;
  });
};

const DISCOVERED_FIXTURE_GROUPS = discoverFixtureGroupSpecs();
const TOTAL_DISCOVERED_FIXTURES = DISCOVERED_FIXTURE_GROUPS.reduce(
  (sum, item) => sum + item.fixtureIds.length,
  0
);

const TOPBAR_GROUP_SELECTORS = [
  '[data-testid="view-mode-toggle"]',
  '[data-testid="viewport-toggle"]',
  '[data-testid="appearance-toggle"]',
] as const;

const SELECTED_STATE_GROUP_SELECTORS = [
  ...TOPBAR_GROUP_SELECTORS,
  '[data-slot="segmented-control"]',
  '[role="radiogroup"]',
  "fieldset",
] as const;

const MIME_TYPES: Readonly<Record<string, string>> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".otf": "font/otf",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".wasm": "application/wasm",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

interface StaticServerHandle {
  readonly baseUrl: string;
  readonly close: () => Promise<void>;
}

interface NestedFocusableViolation {
  readonly child: string;
  readonly ancestor: string;
}

interface SelectedStateViolation {
  readonly group: string;
  readonly selected: string;
  readonly unselected: string;
  readonly selectedSignature: string;
  readonly unselectedSignature: string;
}

interface NetworkActivity {
  readonly pendingRequests: Set<Request>;
  lastActivityAt: number;
}

type AxeResults = Awaited<ReturnType<AxeBuilder["analyze"]>>;
type AxeViolation = AxeResults["violations"][number];

const isMissingFileError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === "ENOENT";

const readStaticAsset = async (filePath: string): Promise<Buffer | null> => {
  try {
    const stats = await fs.promises.stat(filePath);
    if (!stats.isFile()) {
      return null;
    }
    return await fs.promises.readFile(filePath);
  } catch (error) {
    if (isMissingFileError(error)) {
      return null;
    }
    throw error;
  }
};

const serveStaticAsset = async (
  request: IncomingMessage,
  response: ServerResponse
): Promise<void> => {
  const method = request.method ?? "GET";
  if (method !== "GET" && method !== "HEAD") {
    response.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Method Not Allowed");
    return;
  }

  const requestUrl = new URL(request.url ?? "/", "http://127.0.0.1");
  let pathname: string;
  try {
    pathname = decodeURIComponent(requestUrl.pathname);
  } catch {
    response.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Bad Request");
    return;
  }

  const relativePath = pathname.replace(/^\/+/u, "");
  const resolvedPath = path.resolve(DESIGN_DIST_DIR, relativePath);
  const isInsideDist =
    resolvedPath === DESIGN_DIST_DIR ||
    resolvedPath.startsWith(`${DESIGN_DIST_DIR}${path.sep}`);
  if (!isInsideDist) {
    response.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Forbidden");
    return;
  }

  let body = await readStaticAsset(resolvedPath);
  let servedPath = resolvedPath;
  if (body === null && path.extname(pathname).length === 0) {
    body = await readStaticAsset(DESIGN_INDEX_PATH);
    servedPath = DESIGN_INDEX_PATH;
  }
  if (body === null) {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Not Found");
    return;
  }

  const contentType =
    MIME_TYPES[path.extname(servedPath).toLowerCase()] ??
    "application/octet-stream";
  response.writeHead(200, {
    "Cache-Control": "no-store",
    "Content-Length": body.byteLength,
    "Content-Type": contentType,
  });
  if (method === "HEAD") {
    response.end();
    return;
  }
  response.end(body);
};

const closeStaticServer = async (server: Server): Promise<void> => {
  server.closeAllConnections();
  const closed = once(server, "close");
  server.close();
  await closed;
};

const startStaticServer = async (): Promise<StaticServerHandle> => {
  if (!fs.existsSync(DESIGN_INDEX_PATH)) {
    throw new Error(
      `Design System workbench build not found at ${DESIGN_DIST_DIR}. Run "pnpm build:design" first.`
    );
  }

  const server = createServer((request, response) => {
    const handleRequest = async (): Promise<void> => {
      try {
        await serveStaticAsset(request, response);
      } catch (error: unknown) {
        if (!response.headersSent) {
          response.writeHead(500, {
            "Content-Type": "text/plain; charset=utf-8",
          });
        }
        response.end(
          error instanceof Error ? error.message : "Internal Server Error"
        );
      }
    };
    void handleRequest();
  });

  const listening = once(server, "listening");
  server.listen(0, "127.0.0.1");
  await listening;

  const address = server.address();
  if (address === null || typeof address === "string") {
    await closeStaticServer(server);
    throw new Error("Failed to resolve the Design System static server port");
  }

  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: async () => {
      await closeStaticServer(server);
    },
  };
};

const waitForDomQuiet = async (
  page: Page,
  quietMs = 200,
  timeoutMs = 2500
): Promise<void> => {
  await page.evaluate(
    async ({ quiet, timeout }) => {
      await document.fonts.ready;
      // oxlint-disable-next-line promise/avoid-new -- MutationObserver settling requires a manually resolved promise.
      await new Promise<void>((resolve) => {
        let quietTimer = 0;
        let timeoutTimer = 0;
        let observer: MutationObserver | null = null;
        const finish = (): void => {
          observer?.disconnect();
          window.clearTimeout(quietTimer);
          window.clearTimeout(timeoutTimer);
          resolve();
        };
        observer = new MutationObserver(() => {
          window.clearTimeout(quietTimer);
          quietTimer = window.setTimeout(finish, quiet);
        });
        observer.observe(document.body, {
          characterData: true,
          childList: true,
          subtree: true,
        });
        quietTimer = window.setTimeout(finish, quiet);
        timeoutTimer = window.setTimeout(finish, timeout);
      });
      // oxlint-disable-next-line promise/avoid-new -- requestAnimationFrame has no promise-returning API.
      await new Promise<void>((resolve) => {
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            resolve();
          });
        });
      });
    },
    { quiet: quietMs, timeout: timeoutMs }
  );
};

const waitForNetworkQuiet = async (
  networkActivity: NetworkActivity,
  quietMs = 200,
  timeoutMs = 2500,
  deadline = Date.now() + timeoutMs
): Promise<void> => {
  if (
    networkActivity.pendingRequests.size === 0 &&
    Date.now() - networkActivity.lastActivityAt >= quietMs
  ) {
    return;
  }
  if (Date.now() >= deadline) {
    return;
  }
  await delay(25);
  await waitForNetworkQuiet(networkActivity, quietMs, timeoutMs, deadline);
};

const findNestedFocusables = async (
  page: Page
): Promise<readonly NestedFocusableViolation[]> =>
  await page.evaluate(() => {
    const nativeInteractiveTags = new Set([
      "BUTTON",
      "INPUT",
      "SELECT",
      "TEXTAREA",
      "SUMMARY",
    ]);
    const interactiveRoles = new Set([
      "button",
      "checkbox",
      "link",
      "menuitem",
      "option",
      "radio",
      "switch",
      "tab",
    ]);

    const parseTabIndex = (element: Element): number | null => {
      const rawTabIndex = element.getAttribute("tabindex");
      if (rawTabIndex === null) {
        return null;
      }
      const parsed = Math.trunc(Number(rawTabIndex));
      return Number.isFinite(parsed) ? parsed : null;
    };

    const isDisabled = (element: Element): boolean =>
      element.matches(":disabled");

    const isNativeInteractive = (element: Element): boolean => {
      const { tagName } = element;
      if (!nativeInteractiveTags.has(tagName) && tagName !== "A") {
        return false;
      }
      if (isDisabled(element)) {
        return false;
      }
      if (tagName === "A") {
        return element.hasAttribute("href");
      }
      if (element instanceof HTMLInputElement && element.type === "hidden") {
        return false;
      }
      return true;
    };

    const hasFocusableTabIndex = (element: Element): boolean => {
      const tabIndex = parseTabIndex(element);
      return tabIndex !== null && tabIndex >= 0;
    };

    const isFocusable = (element: Element): boolean => {
      if (isDisabled(element)) {
        return false;
      }
      return isNativeInteractive(element) || hasFocusableTabIndex(element);
    };

    const isRendered = (element: Element): boolean => {
      if (element.closest("[hidden], [inert]") !== null) {
        return false;
      }
      const style = window.getComputedStyle(element);
      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        style.visibility === "collapse"
      ) {
        return false;
      }
      return element.getClientRects().length > 0;
    };

    // Base UI ScrollArea viewports are intentionally keyboard-focusable (`tabindex=0`)
    // scroll containers; exclude non-interactive scroll regions so they do not mask
    // real nested focusables such as an interactive wrapper around a button.
    const isNonInteractiveScrollContainer = (element: Element): boolean => {
      if (isNativeInteractive(element)) {
        return false;
      }
      const role = element.getAttribute("role");
      if (role !== null && interactiveRoles.has(role)) {
        return false;
      }
      if (!hasFocusableTabIndex(element)) {
        return false;
      }
      const style = window.getComputedStyle(element);
      return (
        style.overflowX === "auto" ||
        style.overflowX === "scroll" ||
        style.overflowY === "auto" ||
        style.overflowY === "scroll"
      );
    };

    const describeElement = (element: Element): string => {
      const tagName = element.tagName.toLowerCase();
      const parts = [tagName];
      const attributes = [
        "data-slot",
        "data-testid",
        "aria-label",
        "role",
        "tabindex",
        "type",
      ];
      for (const attribute of attributes) {
        const value = element.getAttribute(attribute);
        if (value !== null && value.length > 0) {
          parts.push(`[${attribute}="${value.replaceAll('"', '\\"')}"]`);
        }
      }
      const text = (element.textContent ?? "")
        .replaceAll(/\s+/gu, " ")
        .trim()
        .slice(0, 80);
      const selector = parts.join("");
      return text.length > 0 ? `${selector} "${text}"` : selector;
    };

    const selector = [
      "button:not([disabled])",
      "a[href]",
      "input:not([disabled])",
      "select:not([disabled])",
      "textarea:not([disabled])",
      "[tabindex]",
    ].join(", ");
    const focusableElements = [...document.querySelectorAll(selector)].filter(
      (element) => isFocusable(element) && isRendered(element)
    );

    const violations: NestedFocusableViolation[] = [];
    for (const child of focusableElements) {
      let ancestor = child.parentElement;
      while (
        ancestor !== null &&
        ancestor !== document.body &&
        ancestor !== document.documentElement
      ) {
        if (
          isFocusable(ancestor) &&
          isRendered(ancestor) &&
          !isNonInteractiveScrollContainer(ancestor)
        ) {
          violations.push({
            ancestor: describeElement(ancestor),
            child: describeElement(child),
          });
          break;
        }
        ancestor = ancestor.parentElement;
      }
    }
    return violations;
  });

const findSelectedStateViolations = async (
  page: Page
): Promise<readonly SelectedStateViolation[]> =>
  await page.evaluate((groupSelectors) => {
    const getDataset = (element: Element): DOMStringMap | null =>
      element instanceof HTMLElement || element instanceof SVGElement
        ? element.dataset
        : null;

    const parseAlpha = (color: string): number => {
      if (color === "transparent") {
        return 0;
      }
      const slashAlpha = /\/\s*(?<alpha>[\d.]+)\s*\)$/u.exec(color);
      if (slashAlpha?.groups?.alpha !== undefined) {
        const alpha = Number(slashAlpha.groups.alpha);
        return Number.isNaN(alpha) ? 1 : alpha;
      }
      const commaAlpha = /^rgba\([^)]*,\s*(?<alpha>[\d.]+)\s*\)$/u.exec(color);
      if (commaAlpha?.groups?.alpha !== undefined) {
        const alpha = Number(commaAlpha.groups.alpha);
        return Number.isNaN(alpha) ? 1 : alpha;
      }
      return 1;
    };

    const isVisible = (element: Element): boolean => {
      if (element.closest("[hidden], [inert]") !== null) {
        return false;
      }
      const style = window.getComputedStyle(element);
      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        style.visibility === "collapse" ||
        Number(style.opacity) <= 0
      ) {
        return false;
      }
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const hasVisiblePaint = (style: CSSStyleDeclaration): boolean => {
      const paintedBackground = parseAlpha(style.backgroundColor) > 0;
      const paintedImage = style.backgroundImage !== "none";
      const borderTopWidth = Number(style.borderTopWidth.replace(/px$/u, ""));
      const paintedBorder =
        borderTopWidth > 0 && parseAlpha(style.borderTopColor) > 0;
      const paintedShadow = style.boxShadow !== "none";
      return (
        paintedBackground || paintedImage || paintedBorder || paintedShadow
      );
    };

    const isActiveIndicator = (element: Element): boolean => {
      if (!isVisible(element)) {
        return false;
      }
      const dataset = getDataset(element);
      if (
        dataset !== null &&
        (Object.hasOwn(dataset, "active") ||
          Object.hasOwn(dataset, "indicator"))
      ) {
        return true;
      }
      const style = window.getComputedStyle(element);
      const positioned =
        style.position === "absolute" ||
        style.position === "fixed" ||
        style.position === "sticky";
      return positioned && hasVisiblePaint(style);
    };

    const describeElement = (element: Element): string => {
      const tagName = element.tagName.toLowerCase();
      const parts = [tagName];
      const attributes = ["data-slot", "data-testid", "aria-label", "role"];
      for (const attribute of attributes) {
        const value = element.getAttribute(attribute);
        if (value !== null && value.length > 0) {
          parts.push(`[${attribute}="${value}"]`);
        }
      }
      const text = (element.textContent ?? "")
        .replaceAll(/\s+/gu, " ")
        .trim()
        .slice(0, 80);
      const selector = parts.join("");
      return text.length > 0 ? `${selector} "${text}"` : selector;
    };

    const describeGroup = (group: Element): string => {
      const parts = [group.tagName.toLowerCase()];
      const attributes = ["data-testid", "data-slot", "role", "aria-label"];
      for (const attribute of attributes) {
        const value = group.getAttribute(attribute);
        if (value !== null && value.length > 0) {
          parts.push(`[${attribute}="${value}"]`);
        }
      }
      return parts.join("");
    };

    const readSignature = (item: Element): string => {
      const style = window.getComputedStyle(item);
      const indicators = [...item.querySelectorAll("*")]
        .filter((descendant) => isActiveIndicator(descendant))
        .map((indicator) => {
          const indicatorStyle = window.getComputedStyle(indicator);
          return {
            backgroundColor: indicatorStyle.backgroundColor,
            borderColor: indicatorStyle.borderColor,
            boxShadow: indicatorStyle.boxShadow,
            opacity: indicatorStyle.opacity,
            position: indicatorStyle.position,
          };
        });
      // The selected state attribute itself is not visual; compare computed styles
      // and rendered child indicators so dead utility classes (e.g. ring-1.5) fail.
      return JSON.stringify({
        backgroundColor: style.backgroundColor,
        borderColor: style.borderColor,
        boxShadow: style.boxShadow,
        color: style.color,
        indicators,
        opacity: style.opacity,
        outline: `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`,
        transform: style.transform,
      });
    };

    const resolveItems = (group: Element): readonly Element[] => {
      const stateItems = [
        ...group.querySelectorAll(
          'button[aria-pressed], [role="radio"], [aria-checked]'
        ),
      ];
      if (stateItems.length > 0) {
        return stateItems;
      }
      return [...group.querySelectorAll("[data-active]")];
    };

    const isSelected = (item: Element): boolean => {
      const dataset = getDataset(item);
      return (
        item.getAttribute("aria-pressed") === "true" ||
        item.getAttribute("aria-checked") === "true" ||
        dataset?.active === "true"
      );
    };

    const candidates = [
      ...document.querySelectorAll(groupSelectors.join(", ")),
    ];
    const allElements = [...document.querySelectorAll("*")];
    const elementIndex = new Map<Element, number>(
      allElements.map((element, index) => [element, index])
    );
    const seenItemSets = new Set<string>();
    const violations: SelectedStateViolation[] = [];

    for (const group of candidates) {
      if (
        group.tagName === "FIELDSET" &&
        group.querySelector("button[aria-pressed]") === null
      ) {
        continue;
      }
      if (
        group.getAttribute("role") === "radiogroup" &&
        group.querySelector('[role="radio"], [aria-checked]') === null
      ) {
        continue;
      }

      const items = resolveItems(group);
      if (items.length < 2) {
        continue;
      }
      const itemSetKey = items
        .map((item) => elementIndex.get(item) ?? -1)
        .join(",");
      if (seenItemSets.has(itemSetKey)) {
        continue;
      }
      seenItemSets.add(itemSetKey);

      const selectedItems = items.filter(isSelected);
      const unselectedItems = items.filter((item) => !isSelected(item));
      if (selectedItems.length === 0 || unselectedItems.length === 0) {
        continue;
      }

      const signatures = new Map<Element, string>(
        items.map((item) => [item, readSignature(item)])
      );
      for (const selectedItem of selectedItems) {
        for (const unselectedItem of unselectedItems) {
          const selectedSignature = signatures.get(selectedItem) ?? "";
          const unselectedSignature = signatures.get(unselectedItem) ?? "";
          if (selectedSignature === unselectedSignature) {
            violations.push({
              group: describeGroup(group),
              selected: describeElement(selectedItem),
              selectedSignature,
              unselected: describeElement(unselectedItem),
              unselectedSignature,
            });
          }
        }
      }
    }

    return violations;
  }, SELECTED_STATE_GROUP_SELECTORS);

const formatRuntimeErrors = (
  fixtureId: string,
  consoleErrors: readonly string[],
  pageErrors: readonly string[]
): string => {
  const lines = [
    ...consoleErrors.map((message) => `  - console.error: ${message}`),
    ...pageErrors.map((error) => `  - pageerror: ${error}`),
  ];
  return `Fixture "${fixtureId}" emitted runtime errors:\n${lines.join("\n")}`;
};

const formatNestedFocusables = (
  fixtureId: string,
  violations: readonly NestedFocusableViolation[]
): string =>
  `Fixture "${fixtureId}" has nested focusable elements:\n${violations
    .map((violation) => `  - ${violation.child} inside ${violation.ancestor}`)
    .join("\n")}`;

const formatAxeViolations = (
  fixtureId: string,
  violations: readonly AxeViolation[]
): string => {
  const violationsText = violations
    .map((violation) => {
      const nodesText = violation.nodes
        .map((node) => {
          const target = node.target
            .map((part) => (Array.isArray(part) ? part.join(" >>> ") : part))
            .join(" ");
          const html =
            node.html.length > 240 ? `${node.html.slice(0, 240)}…` : node.html;
          const failure =
            node.failureSummary === undefined
              ? ""
              : `\n      ${node.failureSummary.replaceAll("\n", "\n      ")}`;
          return `      ${target}\n      ${html}${failure}`;
        })
        .join("\n");
      return `  - [${violation.impact ?? "unknown"}] ${violation.id}: ${violation.help}\n${nodesText}`;
    })
    .join("\n");
  return `Fixture "${fixtureId}" axe structural violations:\n${violationsText}`;
};

const formatSelectedStateViolations = (
  fixtureId: string,
  violations: readonly SelectedStateViolation[]
): string =>
  `Fixture "${fixtureId}" has indistinguishable selected/unselected states:\n${violations
    .map(
      (violation) =>
        `  - group ${violation.group}: selected ${violation.selected} vs unselected ${violation.unselected}\n    selected=${violation.selectedSignature}\n    unselected=${violation.unselectedSignature}`
    )
    .join("\n")}`;

const runStructuralAxeAudit = async (
  page: Page,
  hasNestedShell: boolean
): Promise<AxeResults> => {
  const disabledRules = [
    // Aesthetic/non-text contrast is intentionally outside this mechanical audit;
    // text AA contrast is verified deterministically in `contrast.ts`.
    "color-contrast",
    // Best-practice document rule: the workbench is a component harness that renders
    // multiple fixture cases under `<h2>` headings rather than a single page document.
    "page-has-heading-one",
    ...(hasNestedShell
      ? [
          // Full-shell fixtures (`WorkspaceShell`) intentionally render
          // their own `<main>` inside the harness's `<main>`, which is expected in a
          // component workbench rather than a landmark bug in the shell itself.
          "landmark-main-is-top-level",
          "landmark-no-duplicate-main",
          "landmark-unique",
        ]
      : []),
  ];
  const builder = new AxeBuilder({ page }).disableRules(disabledRules);

  // `@pierre/diffs` renders scrollable code inside its own shadow root without a
  // focusable tabindex. Exclude only that third-party host when present so
  // first-party scrollable code regions remain audited.
  if ((await page.locator("diffs-container").count()) > 0) {
    builder.exclude("diffs-container");
  }

  return await builder.analyze();
};

const attachAuditListeners = (
  page: Page
): {
  readonly consoleErrors: string[];
  readonly pageErrors: string[];
  readonly networkActivity: NetworkActivity;
} => {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const networkActivity: NetworkActivity = {
    lastActivityAt: Date.now(),
    pendingRequests: new Set<Request>(),
  };
  page.on("console", (message) => {
    if (message.type() === "error") {
      consoleErrors.push(message.text());
    }
  });
  page.on("pageerror", (error) => {
    pageErrors.push(error.stack ?? error.message);
  });
  page.on("request", (request) => {
    networkActivity.pendingRequests.add(request);
    networkActivity.lastActivityAt = Date.now();
  });
  page.on("requestfinished", (request) => {
    networkActivity.pendingRequests.delete(request);
    networkActivity.lastActivityAt = Date.now();
  });
  page.on("requestfailed", (request) => {
    networkActivity.pendingRequests.delete(request);
    networkActivity.lastActivityAt = Date.now();
  });
  return { consoleErrors, pageErrors, networkActivity };
};

const auditSingleFixtureRoute = async (
  page: Page,
  baseUrl: string,
  fixtureId: string,
  state: ReturnType<typeof attachAuditListeners>,
  failures: string[]
): Promise<void> => {
  state.consoleErrors.length = 0;
  state.pageErrors.length = 0;

  await page.goto(`${baseUrl}/${fixtureId}`);
  const workbenchSidebar = page.locator('[data-slot="sidebar-rail"]').first();
  await expect(workbenchSidebar).toBeVisible();
  await expect(
    workbenchSidebar.locator(
      '[data-slot="sidebar-item-trigger"][data-active="true"]'
    )
  ).toHaveCount(1);
  await expect(page.getByTestId("grid-stage")).toBeVisible();
  await expect(page.getByTestId("mode-grid")).toHaveAttribute(
    "data-active",
    "true"
  );
  await expect(page.locator("[data-case-card]").first()).toBeVisible();

  const resolvedPath = decodeURIComponent(
    new URL(page.url()).pathname.replace(/^\/+/u, "")
  );
  expect(resolvedPath).toBe(fixtureId);

  await waitForDomQuiet(page);
  await waitForNetworkQuiet(state.networkActivity);
  await waitForDomQuiet(page);
  await page.mouse.move(0, 0);

  await Promise.all(
    TOPBAR_GROUP_SELECTORS.map(async (selector) => {
      await expect(
        page.locator(selector),
        `Fixture "${fixtureId}" is missing workbench topbar group ${selector}`
      ).toBeVisible();
    })
  );

  if (state.consoleErrors.length > 0 || state.pageErrors.length > 0) {
    failures.push(
      formatRuntimeErrors(fixtureId, state.consoleErrors, state.pageErrors)
    );
  }

  const nestedFocusables = await findNestedFocusables(page);
  if (nestedFocusables.length > 0) {
    failures.push(formatNestedFocusables(fixtureId, nestedFocusables));
  }

  const hasNestedShell =
    (await page
      .locator(
        '[data-slot="workspace-shell-canvas"] [data-slot="workspace-shell"]'
      )
      .count()) > 0;
  const axeResults = await runStructuralAxeAudit(page, hasNestedShell);
  if (axeResults.violations.length > 0) {
    failures.push(formatAxeViolations(fixtureId, axeResults.violations));
  }

  const selectedStateViolations = await findSelectedStateViolations(page);
  if (selectedStateViolations.length > 0) {
    failures.push(
      formatSelectedStateViolations(fixtureId, selectedStateViolations)
    );
  }
};

test.describe("Design System Mechanical Compliance Audit E2E", () => {
  // Keep full-shell fixtures above `WorkspaceShell`'s 1024px overlay breakpoint so
  // they render docked instead of opening a modal Sheet that marks `#root` inert.
  test.use({ viewport: { width: 1440, height: 900 } });

  const serverState: {
    baseUrl: string;
    staticServer: StaticServerHandle | null;
  } = {
    baseUrl: "",
    staticServer: null,
  };

  test.beforeAll(async () => {
    const server = await startStaticServer();
    serverState.staticServer = server;
    serverState.baseUrl = server.baseUrl;
  });

  test.afterAll(async () => {
    if (serverState.staticServer !== null) {
      await serverState.staticServer.close();
      serverState.staticServer = null;
    }
  });

  test("renders every discovered filesystem fixture in the workbench sidebar", async ({
    page,
  }) => {
    expect(TOTAL_DISCOVERED_FIXTURES).toBeGreaterThan(0);
    await page.goto(serverState.baseUrl);
    await expect(page.locator('[data-slot="sidebar-rail"]')).toBeVisible();
    const fixtureButtons = page.locator(
      '[data-slot="sidebar-rail"] [data-slot="sidebar-item-trigger"]'
    );
    await expect(fixtureButtons).toHaveCount(TOTAL_DISCOVERED_FIXTURES);
  });

  for (const { group, fixtureIds } of DISCOVERED_FIXTURE_GROUPS) {
    test(`audits ${group} fixtures (${fixtureIds.length}) in Grid view for runtime errors, nested focusables, structural a11y, and visible selected states`, async ({
      page,
    }) => {
      const state = attachAuditListeners(page);
      const failures: string[] = [];

      const runNext = async (index: number): Promise<void> => {
        const fixtureId = fixtureIds[index];
        if (fixtureId === undefined) {
          return;
        }
        await auditSingleFixtureRoute(
          page,
          serverState.baseUrl,
          fixtureId,
          state,
          failures
        );
        await runNext(index + 1);
      };

      await runNext(0);

      expect(
        failures,
        `Design System mechanical audit failed for group "${group}" (${fixtureIds.length} fixtures):\n\n${failures.join("\n\n")}`
      ).toEqual([]);
    });
  }

  test("audits Composer long-filename containment, pill hover cards, transparent remove icon, and Lightbox HUD hover/alignment", async ({
    page,
  }) => {
    const sampleBackgroundRgba = async (
      selector: string
    ): Promise<readonly [number, number, number, number]> =>
      await page.evaluate((targetSelector) => {
        const element = document.querySelector(targetSelector);
        if (!(element instanceof HTMLElement)) {
          throw new TypeError(
            `Missing element for selector: ${targetSelector}`
          );
        }
        const rawColor = getComputedStyle(element).backgroundColor;
        const canvas = document.createElement("canvas");
        canvas.width = 1;
        canvas.height = 1;
        const context = canvas.getContext("2d");
        if (context === null) {
          throw new Error("Could not create 2D canvas context");
        }
        context.clearRect(0, 0, 1, 1);
        context.fillStyle = rawColor;
        context.fillRect(0, 0, 1, 1);
        const [red = 0, green = 0, blue = 0, alpha = 0] = context.getImageData(
          0,
          0,
          1,
          1
        ).data;
        return [red, green, blue, alpha] as const;
      }, selector);

    const maxRgbaDelta = (
      first: readonly [number, number, number, number],
      second: readonly [number, number, number, number]
    ): number =>
      Math.max(
        Math.abs(first[0] - second[0]),
        Math.abs(first[1] - second[1]),
        Math.abs(first[2] - second[2]),
        Math.abs(first[3] - second[3])
      );

    const maxRgbDelta = (
      first: readonly [number, number, number, number],
      second: readonly [number, number, number, number]
    ): number =>
      Math.max(
        Math.abs(first[0] - second[0]),
        Math.abs(first[1] - second[1]),
        Math.abs(first[2] - second[2])
      );

    const longZipId = "gated-long-zip-1";
    const longZipName = "0c5bc1540564e256b1ab5491aabd35039b6eeae6 (1).zip";
    const longZipSelector = `[data-mention-id="${longZipId}"]`;
    const longZipBodySelector = `${longZipSelector} [data-slot="composer-pill-body"]`;
    const longZipIconSelector = `${longZipSelector} [data-slot="composer-pill-icon"]`;
    const longZipRemoveSelector = `${longZipSelector} [data-slot="composer-mention-remove"]`;

    await page.goto(serverState.baseUrl);
    const sidebar = page.locator('[data-slot="sidebar-rail"]');
    await expect(sidebar).toBeVisible();

    const composerTrigger = sidebar
      .locator('[data-slot="sidebar-item-trigger"]')
      .filter({
        has: page.locator('[data-slot="sidebar-item-label"]', {
          hasText: /^Composer$/u,
        }),
      });
    await composerTrigger.click();
    await expect(composerTrigger).toHaveAttribute("data-active", "true");
    await expect(
      page.locator('[data-slot="composer-mention-chip"]').first()
    ).toBeVisible();

    const longZipChip = page.locator(longZipSelector);
    await longZipChip.scrollIntoViewIfNeeded();
    await expect(longZipChip).toBeVisible();
    await expect(longZipChip).toContainText(".zip");

    // 1. Long filename containment & zero overlap with adjacent CJK text.
    const containment = await longZipChip.evaluate((chip) => {
      const chipRect = chip.getBoundingClientRect();
      const body = chip.querySelector('[data-slot="composer-pill-body"]');
      const bodyRect = body?.getBoundingClientRect() ?? null;
      const overflowingChild = [...(body?.querySelectorAll("*") ?? [])].find(
        (child) => {
          const rect = child.getBoundingClientRect();
          return rect.width > 0 && rect.right > chipRect.right + 1;
        }
      );

      const walker = document.createTreeWalker(
        chip.closest("p") ?? document.body,
        NodeFilter.SHOW_TEXT
      );
      let nextTextNode: Text | null = null;
      let cursor: Node | null = walker.nextNode();
      while (cursor !== null) {
        const position = chip.compareDocumentPosition(cursor);
        if (
          !chip.contains(cursor) &&
          // oxlint-disable-next-line no-bitwise -- DOM compareDocumentPosition returns bit flags.
          (position & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 &&
          cursor instanceof Text &&
          (cursor.textContent?.trim().length ?? 0) > 0
        ) {
          nextTextNode = cursor;
          break;
        }
        cursor = walker.nextNode();
      }

      let nextCharRect: { left: number; top: number } | null = null;
      let nextTextSnippet = "";
      if (nextTextNode !== null) {
        const content = nextTextNode.textContent ?? "";
        const firstNonSpace = content.search(/\S/u);
        if (firstNonSpace >= 0) {
          const range = document.createRange();
          range.setStart(nextTextNode, firstNonSpace);
          range.setEnd(nextTextNode, firstNonSpace + 1);
          const rect = range.getBoundingClientRect();
          nextCharRect = { left: rect.left, top: rect.top };
          nextTextSnippet = content.trim().slice(0, 12);
        }
      }

      return {
        chipWidth: chipRect.width,
        chipRight: chipRect.right,
        chipTop: chipRect.top,
        chipHeight: chipRect.height,
        bodyRight: bodyRect?.right ?? null,
        overflowingChildTag: overflowingChild?.tagName ?? null,
        nextCharRect,
        nextTextSnippet,
      };
    });

    expect(containment.chipWidth).toBeLessThanOrEqual(232);
    expect(containment.bodyRight).not.toBeNull();
    expect(containment.bodyRight ?? 0).toBeLessThanOrEqual(
      containment.chipRight + 1
    );
    expect(containment.overflowingChildTag).toBeNull();
    expect(containment.nextTextSnippet).toContain("校验归档内容");
    expect(containment.nextCharRect).not.toBeNull();
    if (
      containment.nextCharRect !== null &&
      Math.abs(containment.nextCharRect.top - containment.chipTop) <
        containment.chipHeight
    ) {
      expect(containment.nextCharRect.left).toBeGreaterThanOrEqual(
        containment.chipRight - 1
      );
    }

    // 2. Non-image file pill hover contrast & 150ms info card.
    await page.mouse.move(0, 0);
    await delay(140);
    const restingPillBg = await sampleBackgroundRgba(longZipSelector);

    await page.locator(longZipBodySelector).hover();
    await expect
      .poll(async () => {
        const hoveredBg = await sampleBackgroundRgba(longZipSelector);
        return maxRgbaDelta(restingPillBg, hoveredBg);
      })
      .toBeGreaterThanOrEqual(4);

    const hoverCard = page.locator('[data-slot="composer-pill-hover-card"]');
    await expect(hoverCard).toBeVisible();
    await expect(hoverCard).toContainText(longZipName);
    await expect(hoverCard).toContainText("ZIP");

    // 3. Instant hover card dismiss & transparent `×` remove icon on icon hover.
    await page.locator(longZipIconSelector).hover();
    await expect(hoverCard).toHaveCount(0);
    const removeIcon = page.locator(longZipRemoveSelector);
    await expect(removeIcon).toBeVisible();
    const removeBg = await sampleBackgroundRgba(longZipRemoveSelector);
    expect(removeBg[3]).toBe(0);

    // 4. Lightbox `< > X` hover contrast & top HUD baseline alignment.
    const adeImageBody = page.locator(
      '[data-mention-id="ade-img-1"] [data-slot="composer-pill-body"]'
    );
    await adeImageBody.scrollIntoViewIfNeeded();
    await adeImageBody.click();

    const lightbox = page.locator('[data-slot="image-lightbox"]');
    await expect(lightbox).toBeVisible();

    const lightboxButtonSelectors = [
      '[data-slot="image-lightbox-close"]',
      '[data-slot="image-lightbox-prev"]',
      '[data-slot="image-lightbox-next"]',
    ] as const;

    const assertLightboxHoverContrast = async (
      index: number
    ): Promise<void> => {
      const selector = lightboxButtonSelectors[index];
      if (selector === undefined) {
        return;
      }
      const button = page.locator(selector);
      await expect(button).toBeVisible();
      await page.mouse.move(0, 0);
      await delay(140);
      const restingBg = await sampleBackgroundRgba(selector);
      await button.hover();
      await delay(160);
      const hoveredBg = await sampleBackgroundRgba(selector);
      expect(
        maxRgbDelta(restingBg, hoveredBg),
        `Expected Lightbox button ${selector} hover RGB delta >= 18, got ${JSON.stringify({ restingBg, hoveredBg })}`
      ).toBeGreaterThanOrEqual(18);
      await assertLightboxHoverContrast(index + 1);
    };

    await assertLightboxHoverContrast(0);

    const hudAlignment = await page.evaluate(() => {
      const topHud = document.querySelector(
        '[data-slot="image-lightbox-hud-top"]'
      );
      const title = topHud?.querySelector('[data-slot="dialog-title"]');
      const meta = topHud?.querySelector('[data-slot="image-lightbox-meta"]');
      const capsule = title?.closest(".rounded-full");
      if (
        !(title instanceof HTMLElement) ||
        !(meta instanceof HTMLElement) ||
        !(capsule instanceof HTMLElement)
      ) {
        return null;
      }
      const titleRect = title.getBoundingClientRect();
      const metaRect = meta.getBoundingClientRect();
      const capsuleRect = capsule.getBoundingClientRect();
      return {
        titleCenterY: titleRect.top + titleRect.height / 2,
        metaCenterY: metaRect.top + metaRect.height / 2,
        titleInside:
          titleRect.left >= capsuleRect.left - 1 &&
          titleRect.right <= capsuleRect.right + 1 &&
          titleRect.top >= capsuleRect.top - 1 &&
          titleRect.bottom <= capsuleRect.bottom + 1,
        metaInside:
          metaRect.left >= capsuleRect.left - 1 &&
          metaRect.right <= capsuleRect.right + 1 &&
          metaRect.top >= capsuleRect.top - 1 &&
          metaRect.bottom <= capsuleRect.bottom + 1,
      };
    });

    expect(hudAlignment).not.toBeNull();
    expect(hudAlignment?.titleInside).toBe(true);
    expect(hudAlignment?.metaInside).toBe(true);
    expect(
      Math.abs(
        (hudAlignment?.titleCenterY ?? 0) - (hudAlignment?.metaCenterY ?? 0)
      )
    ).toBeLessThanOrEqual(2);

    await page.keyboard.press("Escape");
    await expect(lightbox).toBeHidden();
  });
});
