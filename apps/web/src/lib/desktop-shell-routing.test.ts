import type { DesktopOpenTarget } from "@maltor/contract";
import { describe, expect, it } from "vitest";

import {
  formatAppWindowTitle,
  parseNotificationRoute,
  parseOpenTargetAction,
  shouldEnableWebShortcut,
} from "@/lib/desktop-shell-routing";
import type { AnyDesktopPlatform } from "@/lib/platform";

describe("desktop-shell-routing", () => {
  it.each([
    { route: "/", expected: { kind: "workspace" } },
    { route: "/workspace", expected: { kind: "workspace" } },
    { route: "/settings", expected: { kind: "settings", tab: "appearance" } },
    {
      route: "/settings/hosts?from=toast",
      expected: { kind: "settings", tab: "hosts" },
    },
    {
      route: "/settings/keybindings#top",
      expected: { kind: "settings", tab: "keybindings" },
    },
    {
      route: "/settings/unknown",
      expected: { kind: "settings", tab: "appearance" },
    },
    { route: "//evil.com/settings", expected: null },
    { route: "/\\evil.com", expected: null },
    { route: ["javascript", "alert(1)"].join(":"), expected: null },
    { route: "https://evil.com/settings", expected: null },
    { route: "", expected: null },
  ])("sanitizes notification click routes ($route)", ({ route, expected }) => {
    expect(parseNotificationRoute(route)).toStrictEqual(expected);
  });

  it.each<{ target: DesktopOpenTarget; expected: unknown }>([
    {
      target: { kind: "url", url: "maltor://settings" },
      expected: { kind: "settings", tab: "appearance" },
    },
    {
      target: { kind: "url", url: "maltor://settings/typography" },
      expected: { kind: "settings", tab: "typography" },
    },
    {
      target: { kind: "url", url: "maltor://workspace" },
      expected: { kind: "workspace" },
    },
    {
      target: { kind: "url", url: "maltor://threads/abc" },
      expected: { kind: "workspace", toastTitle: "maltor://threads/abc" },
    },
    {
      target: { kind: "path", filePath: "/tmp/docs/report.md" },
      expected: {
        kind: "open-path",
        filePath: "/tmp/docs/report.md",
        basename: "report.md",
      },
    },
    {
      target: { kind: "path", filePath: "C:\\Users\\demo\\notes.txt" },
      expected: {
        kind: "open-path",
        filePath: "C:\\Users\\demo\\notes.txt",
        basename: "notes.txt",
      },
    },
    {
      target: { kind: "path", filePath: "   " },
      expected: null,
    },
    {
      target: { kind: "url", url: ["javascript", "alert(1)"].join(":") },
      expected: null,
    },
    {
      target: { kind: "url", url: "https://evil.example/settings" },
      expected: null,
    },
    {
      target: { kind: "url", url: "not a valid url" },
      expected: null,
    },
  ])(
    "parses deep-link URLs and file open targets cleanly ($target.kind)",
    ({ target, expected }) => {
      expect(parseOpenTargetAction(target)).toStrictEqual(expected);
    }
  );

  it.each<{ platform: AnyDesktopPlatform | undefined; expected: boolean }>([
    { platform: "darwin", expected: false },
    { platform: "macos", expected: false },
    { platform: undefined, expected: true },
    { platform: "win32", expected: true },
    { platform: "windows", expected: true },
    { platform: "linux", expected: true },
  ])(
    "enables web shortcuts everywhere except macOS Electron ($platform)",
    ({ platform, expected }) => {
      expect(shouldEnableWebShortcut(platform)).toBe(expected);
    }
  );

  it.each([
    {
      hostLabel: null,
      representedFilename: "",
      documentEdited: false,
      expected: "Maltor",
    },
    {
      hostLabel: "Local Daemon",
      representedFilename: "",
      documentEdited: false,
      expected: "Local Daemon - Maltor",
    },
    {
      hostLabel: null,
      representedFilename: "/tmp/report.md",
      documentEdited: false,
      expected: "report.md - Maltor",
    },
    {
      hostLabel: "Local Daemon",
      representedFilename: "/tmp/report.md",
      documentEdited: false,
      expected: "report.md - Maltor",
    },
    {
      hostLabel: "Local Daemon",
      representedFilename: "C:\\work\\report.md",
      documentEdited: true,
      expected: "*report.md - Maltor",
    },
    {
      hostLabel: null,
      representedFilename: "",
      documentEdited: true,
      expected: "*Maltor",
    },
  ])(
    "formats window title matching non-Mac native document title so host connect never clobbers a represented file",
    ({ hostLabel, representedFilename, documentEdited, expected }) => {
      expect(
        formatAppWindowTitle(hostLabel, representedFilename, documentEdited)
      ).toBe(expected);
    }
  );
});
