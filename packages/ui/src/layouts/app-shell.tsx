import {
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { ReactNode } from "react";

import { Button } from "../components/ui/button";
import { cn } from "../lib/utils";

// Structural check avoids coupling @maltor/ui to @maltor/contract's global Window augmentation.
const detectMacDesktopShell = (): boolean =>
  globalThis.window !== undefined &&
  Reflect.get(globalThis.window, "__MALTOR_DESKTOP__") !== undefined &&
  /mac/iu.test(globalThis.navigator.userAgent);

/** Props for the pure-slot `AppShell` L4 spatial layout. */
export interface AppShellProps {
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  toggleSidebarLabel: string;
  sidebarHeader: ReactNode;
  sidebarContent: ReactNode;
  mobileLeadingAction?: ReactNode;
  headerTitle: ReactNode;
  headerActions?: ReactNode;
  isMacDesktop?: boolean;
  children: ReactNode;
}

/** Pure-slot responsive application shell with desktop sidebar and titlebar drag regions. */
export const AppShell = ({
  sidebarOpen,
  onToggleSidebar,
  toggleSidebarLabel,
  sidebarHeader,
  sidebarContent,
  mobileLeadingAction,
  headerTitle,
  headerActions,
  isMacDesktop,
  children,
}: AppShellProps) => {
  const resolvedMacDesktop = isMacDesktop ?? detectMacDesktopShell();

  return (
    <div className="bg-background text-foreground flex min-h-dvh">
      {sidebarOpen ? (
        <aside className="border-sidebar-border bg-sidebar text-sidebar-foreground hidden w-72 shrink-0 flex-col border-r md:flex">
          <div
            className={cn(
              "border-sidebar-border shell-titlebar-drag flex min-h-11 items-center justify-between gap-2 border-b pr-3 md:h-11",
              resolvedMacDesktop ? "pl-21" : "pl-3"
            )}
          >
            {sidebarHeader}
          </div>
          <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-3">
            {sidebarContent}
          </div>
        </aside>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header
          className={cn(
            "border-border bg-card shell-titlebar-drag shell-titlebar-wco-right flex min-h-11 flex-wrap items-center justify-between gap-x-2 gap-y-1.5 border-b py-1.5 pl-4 md:h-11 md:flex-nowrap md:py-0",
            resolvedMacDesktop && !sidebarOpen ? "md:pl-21" : undefined
          )}
        >
          <div className="flex min-w-0 items-center gap-2">
            <div className="shell-titlebar-no-drag hidden md:inline-flex">
              <Button
                aria-label={toggleSidebarLabel}
                onClick={onToggleSidebar}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                {sidebarOpen ? (
                  <HugeiconsIcon
                    aria-hidden="true"
                    icon={PanelLeftCloseIcon}
                    strokeWidth={2}
                  />
                ) : (
                  <HugeiconsIcon
                    aria-hidden="true"
                    icon={PanelLeftOpenIcon}
                    strokeWidth={2}
                  />
                )}
              </Button>
            </div>
            {mobileLeadingAction === undefined ? null : (
              <div className="shell-titlebar-no-drag md:hidden">
                {mobileLeadingAction}
              </div>
            )}
            <div className="flex min-w-0 flex-col leading-tight">
              {headerTitle}
            </div>
          </div>

          {headerActions === undefined ? null : (
            <div className="shell-titlebar-no-drag flex flex-wrap items-center gap-2 md:shrink-0 md:flex-nowrap">
              {headerActions}
            </div>
          )}
        </header>

        <main className="flex-1 overflow-y-auto p-4">{children}</main>
      </div>
    </div>
  );
};
