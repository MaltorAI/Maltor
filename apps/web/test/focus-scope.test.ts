import { describe, expect, it } from "vitest";

import { createFocusScopeManager } from "@/host/focus-scope";

describe("createFocusScopeManager layered focus priority", () => {
  it("defaults to global and allows global/route shortcuts", () => {
    const manager = createFocusScopeManager();
    expect(manager.getActiveScope()).toBe("global");
    expect(
      manager.shouldHandleGlobalShortcut({ key: "k", metaKey: true })
    ).toBeTruthy();
    expect(manager.shouldHandleRouteShortcut({ key: "j" })).toBeTruthy();
  });

  it("blocks global and route shortcuts when dialog-drawer or terminal scope is pushed", () => {
    const manager = createFocusScopeManager();
    manager.pushScope("route");
    manager.pushScope("dialog-drawer");

    expect(manager.getActiveScope()).toBe("dialog-drawer");
    expect(
      manager.shouldHandleGlobalShortcut({ key: "k", metaKey: true })
    ).toBeFalsy();
    expect(manager.shouldHandleRouteShortcut({ key: "j" })).toBeFalsy();

    manager.pushScope("terminal");
    expect(manager.getActiveScope()).toBe("terminal");
    expect(
      manager.shouldHandleGlobalShortcut({ key: "c", ctrlKey: true })
    ).toBeFalsy();
  });

  it("restores previous scope priority order as layers are popped", () => {
    const manager = createFocusScopeManager();
    const routeId = manager.pushScope("route");
    const dialogId = manager.pushScope("dialog-drawer");
    const terminalId = manager.pushScope("terminal");

    manager.popScope(terminalId);
    expect(manager.getActiveScope()).toBe("dialog-drawer");

    manager.popScope(dialogId);
    expect(manager.getActiveScope()).toBe("route");
    expect(
      manager.shouldHandleGlobalShortcut({ key: "k", metaKey: true })
    ).toBeTruthy();

    manager.popScope(routeId);
    expect(manager.getActiveScope()).toBe("global");
  });

  it("blocks global shortcuts when event target is an editable DOM element", () => {
    const manager = createFocusScopeManager();
    expect(
      manager.shouldHandleGlobalShortcut({
        key: "k",
        target: { tagName: "INPUT" },
      })
    ).toBeFalsy();
    expect(
      manager.shouldHandleGlobalShortcut({
        key: "k",
        target: { isContentEditable: true },
      })
    ).toBeFalsy();
  });
});
