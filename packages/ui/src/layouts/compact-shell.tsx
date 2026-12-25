import {
  Cancel01Icon,
  Menu01Icon,
  PanelRightIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { ReactNode } from "react";
import { useState } from "react";

import { Button } from "../components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "../components/ui/sheet";
import { cn } from "../lib/utils";

/** Props for the compact mobile / narrow-split shell (`< 768px`). */
export interface CompactShellProps {
  /** Navigation rail rendered inside the slide-over left `Sheet`. */
  sidebar?: ReactNode;
  sidebarTitle?: string;
  sidebarOpen?: boolean;
  defaultSidebarOpen?: boolean;
  onSidebarOpenChange?: (open: boolean) => void;
  /** Optional full-height inspection surface (approvals, diff, or terminal). */
  inspect?: ReactNode;
  inspectTitle?: string;
  inspectOpen?: boolean;
  defaultInspectOpen?: boolean;
  onInspectOpenChange?: (open: boolean) => void;
  headerLeading?: ReactNode;
  headerTitle?: ReactNode;
  headerActions?: ReactNode;
  /** Optional sticky bottom bar inheriting safe-area + `--keyboard-inset` padding. */
  bottomBar?: ReactNode;
  overlays?: ReactNode;
  openSidebarLabel?: string;
  openInspectLabel?: string;
  closeInspectLabel?: string;
  children: ReactNode;
  className?: string;
}

const hasNode = (node: ReactNode): boolean =>
  node !== undefined && node !== null && node !== false;

const useControlledOpen = (
  controlled: boolean | undefined,
  defaultValue: boolean,
  onChange: ((open: boolean) => void) | undefined
): readonly [boolean, (next: boolean) => void] => {
  const [uncontrolled, setUncontrolled] = useState(defaultValue);
  const handleOpenChange = (next: boolean): void => {
    if (controlled === undefined) {
      setUncontrolled(next);
    }
    onChange?.(next);
  };
  return [controlled ?? uncontrolled, handleOpenChange];
};

/**
 * Lean single-view shell for phones and narrow tablet split-screen (`< 768px`).
 *
 * Uses zero desktop panel resizers, zero native titlebar chrome logic, and zero `visualViewport`
 * JS listeners — safe areas and virtual keyboard insets are consumed purely via CSS
 * (`env(safe-area-inset-*)` and `--keyboard-inset`).
 */
export const CompactShell = ({
  sidebar,
  sidebarTitle = "Navigation",
  sidebarOpen,
  defaultSidebarOpen = false,
  onSidebarOpenChange,
  inspect,
  inspectTitle = "Inspect",
  inspectOpen,
  defaultInspectOpen = false,
  onInspectOpenChange,
  headerLeading,
  headerTitle,
  headerActions,
  bottomBar,
  overlays,
  openSidebarLabel = "Open navigation",
  openInspectLabel = "Open inspector",
  closeInspectLabel = "Close inspector",
  children,
  className,
}: CompactShellProps) => {
  const hasSidebar = hasNode(sidebar);
  const hasInspect = hasNode(inspect);
  const hasBottomBar = hasNode(bottomBar);
  const [rawSidebarOpen, handleSidebarOpenChange] = useControlledOpen(
    sidebarOpen,
    defaultSidebarOpen,
    onSidebarOpenChange
  );
  const [rawInspectOpen, handleInspectOpenChange] = useControlledOpen(
    inspectOpen,
    defaultInspectOpen,
    onInspectOpenChange
  );
  const resolvedSidebarOpen = hasSidebar && rawSidebarOpen;
  const resolvedInspectOpen = hasInspect && rawInspectOpen;

  return (
    <div
      className={cn(
        "bg-background text-foreground flex h-dvh min-h-0 w-full flex-col overflow-hidden",
        hasBottomBar ? undefined : "shell-safe-bottom",
        className
      )}
      data-inspect-open={String(resolvedInspectOpen)}
      data-sidebar-open={String(resolvedSidebarOpen)}
      data-slot="compact-shell"
    >
      <header
        className="border-border bg-background shell-safe-top sticky top-0 z-10 flex shrink-0 items-center justify-between gap-2 border-b px-3"
        data-slot="compact-shell-header"
      >
        <div className="flex min-h-12 min-w-0 flex-1 items-center gap-2 py-1.5">
          {hasSidebar ? (
            <Button
              aria-expanded={resolvedSidebarOpen}
              aria-label={openSidebarLabel}
              className="shrink-0"
              data-slot="compact-shell-nav-trigger"
              onClick={() => {
                handleSidebarOpenChange(true);
              }}
              size="icon-sm"
              type="button"
              variant="ghost"
            >
              <HugeiconsIcon
                aria-hidden="true"
                icon={Menu01Icon}
                strokeWidth={1.75}
              />
            </Button>
          ) : null}
          {headerLeading}
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            {headerTitle}
          </div>
        </div>
        <div
          className="flex shrink-0 items-center gap-1.5"
          data-slot="compact-shell-header-actions"
        >
          {headerActions}
          {hasInspect ? (
            <Button
              aria-expanded={resolvedInspectOpen}
              aria-label={openInspectLabel}
              data-slot="compact-shell-inspect-trigger"
              onClick={() => {
                handleInspectOpenChange(true);
              }}
              size="icon-sm"
              type="button"
              variant={resolvedInspectOpen ? "secondary" : "ghost"}
            >
              <HugeiconsIcon
                aria-hidden="true"
                icon={PanelRightIcon}
                strokeWidth={1.75}
              />
            </Button>
          ) : null}
        </div>
      </header>

      <main
        className="bg-background relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
        data-slot="compact-shell-main"
      >
        {children}
      </main>

      {hasBottomBar ? (
        <div
          className="border-border bg-background shell-safe-bottom shrink-0 border-t"
          data-slot="compact-shell-bottom"
        >
          {bottomBar}
        </div>
      ) : null}

      {hasSidebar ? (
        <Sheet
          onOpenChange={handleSidebarOpenChange}
          open={resolvedSidebarOpen}
        >
          <SheetContent
            className="bg-sidebar text-sidebar-foreground border-border shell-safe-top shell-safe-bottom flex h-full w-[min(85vw,20rem)] flex-col gap-0 border-r p-0"
            data-slot="compact-shell-nav-sheet"
            showCloseButton={false}
            side="left"
          >
            <SheetTitle className="sr-only">{sidebarTitle}</SheetTitle>
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden overscroll-contain">
              {sidebar}
            </div>
          </SheetContent>
        </Sheet>
      ) : null}

      {hasInspect ? (
        <Sheet
          onOpenChange={handleInspectOpenChange}
          open={resolvedInspectOpen}
        >
          <SheetContent
            className="bg-background text-foreground shell-safe-top shell-safe-bottom inset-0 flex h-dvh max-h-dvh w-full max-w-none flex-col gap-0 border-0 p-0"
            data-slot="compact-shell-inspect-sheet"
            showCloseButton={false}
            side="bottom"
          >
            <div className="border-border flex h-12 shrink-0 items-center justify-between gap-2 border-b px-3">
              <SheetTitle className="text-foreground truncate text-sm font-semibold">
                {inspectTitle}
              </SheetTitle>
              <Button
                aria-label={closeInspectLabel}
                data-slot="compact-shell-inspect-close"
                onClick={() => {
                  handleInspectOpenChange(false);
                }}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <HugeiconsIcon
                  aria-hidden="true"
                  icon={Cancel01Icon}
                  strokeWidth={1.75}
                />
              </Button>
            </div>
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden overscroll-contain">
              {inspect}
            </div>
          </SheetContent>
        </Sheet>
      ) : null}

      {overlays}
    </div>
  );
};
