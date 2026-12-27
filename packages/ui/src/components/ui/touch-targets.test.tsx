// @vitest-environment happy-dom

import type { ReactElement } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Button } from "./button";
import { Select, SelectTrigger, SelectValue } from "./select";
import { Switch } from "./switch";
import { Tabs, TabsList, TabsTrigger } from "./tabs";
import { Toggle } from "./toggle";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

interface TouchTargetCase {
  readonly name: string;
  readonly selector: string;
  readonly pseudo: "after" | "before";
  readonly expectedDesktopClasses: readonly string[];
  readonly render: () => ReactElement;
}

const CASES: readonly TouchTargetCase[] = [
  {
    name: "Button default",
    selector: '[data-slot="button"]',
    pseudo: "after",
    expectedDesktopClasses: ["h-8"],
    render: () => <Button>Action</Button>,
  },
  {
    name: "Button sm",
    selector: '[data-slot="button"]',
    pseudo: "after",
    expectedDesktopClasses: ["h-7"],
    render: () => <Button size="sm">Action</Button>,
  },
  {
    name: "Button xs",
    selector: '[data-slot="button"]',
    pseudo: "after",
    expectedDesktopClasses: ["h-6"],
    render: () => <Button size="xs">Action</Button>,
  },
  {
    name: "Button icon",
    selector: '[data-slot="button"]',
    pseudo: "after",
    expectedDesktopClasses: ["size-8"],
    render: () => (
      <Button aria-label="Action" size="icon">
        +
      </Button>
    ),
  },
  {
    name: "Button icon-sm",
    selector: '[data-slot="button"]',
    pseudo: "after",
    expectedDesktopClasses: ["size-7"],
    render: () => (
      <Button aria-label="Action" size="icon-sm">
        +
      </Button>
    ),
  },
  {
    name: "Button icon-xs",
    selector: '[data-slot="button"]',
    pseudo: "after",
    expectedDesktopClasses: ["size-6"],
    render: () => (
      <Button aria-label="Action" size="icon-xs">
        +
      </Button>
    ),
  },
  {
    name: "SelectTrigger default",
    selector: '[data-slot="select-trigger"]',
    pseudo: "after",
    expectedDesktopClasses: ["data-[size=default]:h-8"],
    render: () => (
      <Select>
        <SelectTrigger size="default">
          <SelectValue placeholder="Choose" />
        </SelectTrigger>
      </Select>
    ),
  },
  {
    name: "SelectTrigger sm",
    selector: '[data-slot="select-trigger"]',
    pseudo: "after",
    expectedDesktopClasses: ["data-[size=sm]:h-7"],
    render: () => (
      <Select>
        <SelectTrigger size="sm">
          <SelectValue placeholder="Choose" />
        </SelectTrigger>
      </Select>
    ),
  },
  {
    name: "TabsTrigger",
    selector: '[data-slot="tabs-trigger"]',
    pseudo: "before",
    expectedDesktopClasses: ["h-[calc(100%-1px)]"],
    render: () => (
      <Tabs defaultValue="a">
        <TabsList>
          <TabsTrigger value="a">Tab A</TabsTrigger>
        </TabsList>
      </Tabs>
    ),
  },
  {
    name: "Toggle default",
    selector: '[data-slot="toggle"]',
    pseudo: "after",
    expectedDesktopClasses: ["h-8", "min-w-8"],
    render: () => <Toggle>Bold</Toggle>,
  },
  {
    name: "Toggle sm",
    selector: '[data-slot="toggle"]',
    pseudo: "after",
    expectedDesktopClasses: ["h-7", "min-w-7"],
    render: () => <Toggle size="sm">Bold</Toggle>,
  },
  {
    name: "Toggle lg",
    selector: '[data-slot="toggle"]',
    pseudo: "after",
    expectedDesktopClasses: ["h-9", "min-w-9"],
    render: () => <Toggle size="lg">Bold</Toggle>,
  },
  {
    name: "Switch default",
    selector: '[data-slot="switch"]',
    pseudo: "after",
    expectedDesktopClasses: [
      "data-[size=default]:h-[18.4px]",
      "data-[size=default]:w-[32px]",
    ],
    render: () => <Switch aria-label="Toggle setting" size="default" />,
  },
  {
    name: "Switch sm",
    selector: '[data-slot="switch"]',
    pseudo: "after",
    expectedDesktopClasses: [
      "data-[size=sm]:h-[14px]",
      "data-[size=sm]:w-[24px]",
    ],
    render: () => <Switch aria-label="Toggle setting" size="sm" />,
  },
];

describe("coarse-pointer 44px touch targets", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it.each(CASES)(
    "preserves compact desktop sizing while expanding $name to >=44x44px on coarse pointers",
    ({ selector, pseudo, expectedDesktopClasses, render }) => {
      act(() => {
        root.render(render());
      });
      const el = container.querySelector(selector);
      if (!(el instanceof HTMLElement)) {
        throw new TypeError(`Expected HTMLElement matching "${selector}"`);
      }

      const tokens = new Set(el.className.split(/\s+/u).filter(Boolean));
      const requiredCoarseClasses = [
        `pointer-coarse:${pseudo}:absolute`,
        `pointer-coarse:${pseudo}:min-h-11`,
        `pointer-coarse:${pseudo}:min-w-11`,
      ];

      expect({
        hasRelative: tokens.has("relative"),
        missingDesktopClasses: expectedDesktopClasses.filter(
          (cls) => !tokens.has(cls)
        ),
        missingCoarseClasses: requiredCoarseClasses.filter(
          (cls) => !tokens.has(cls)
        ),
      }).toStrictEqual({
        hasRelative: true,
        missingDesktopClasses: [],
        missingCoarseClasses: [],
      });
    }
  );
});
