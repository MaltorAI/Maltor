import {
  ArrowLeftRightIcon,
  ComputerTerminal01Icon,
  PanelRightIcon,
  PencilEdit02Icon,
  Settings01Icon,
  SidebarLeftIcon,
} from "@hugeicons/core-free-icons";
import { IconButton } from "@maltor/ui/components/icon-button";
import { useState } from "react";

const InteractiveTitlebarDemo = () => {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [inspectOpen, setInspectOpen] = useState(true);
  const [terminalOpen, setTerminalOpen] = useState(false);

  return (
    <div className="border-border bg-background flex h-[var(--shell-titlebar-height)] w-full max-w-lg items-center justify-between rounded-lg border px-2">
      <div className="flex items-center gap-1">
        <IconButton
          active={sidebarOpen}
          icon={SidebarLeftIcon}
          label="Toggle sidebar"
          onClick={() => {
            setSidebarOpen((prev) => !prev);
          }}
          shortcut="⌘B"
          titlebar
        />
        <IconButton
          icon={PencilEdit02Icon}
          label="New thread"
          shortcut="⌘N"
          titlebar
        />
      </div>

      <div className="flex items-center gap-1">
        <IconButton
          active={inspectOpen}
          icon={PanelRightIcon}
          label="Toggle inspect"
          onClick={() => {
            setInspectOpen((prev) => !prev);
          }}
          shortcut="⌘."
          titlebar
        />
        <IconButton
          active={terminalOpen}
          icon={ComputerTerminal01Icon}
          label="Toggle terminal"
          onClick={() => {
            setTerminalOpen((prev) => !prev);
          }}
          shortcut="⌘J"
          titlebar
        />
        <IconButton
          icon={Settings01Icon}
          label="Settings"
          shortcut="⌘,"
          titlebar
        />
      </div>
    </div>
  );
};

export default {
  "Titlebar Toolbar (Ink Prominence + Shortcuts)": () => (
    <InteractiveTitlebarDemo />
  ),
  "Sizes & States": () => (
    <div className="flex flex-wrap items-center gap-3">
      <IconButton
        icon={PencilEdit02Icon}
        label="Compact action (icon-xs · 24px)"
        size="icon-xs"
      />
      <IconButton
        icon={PanelRightIcon}
        label="Titlebar default (icon-sm · 28px)"
        shortcut="⌘."
        size="icon-sm"
      />
      <IconButton
        active
        icon={ArrowLeftRightIcon}
        label="Active toggle (ink prominence only)"
        shortcut="⌘⇧S"
        size="icon"
      />
      <IconButton
        disabled
        icon={Settings01Icon}
        label="Disabled action"
        size="icon-sm"
      />
    </div>
  ),
};
