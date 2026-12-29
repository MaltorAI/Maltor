import type { HostId, PtyOutputPayload } from "@maltor/contract";
import type { ResyncReason } from "@maltor/contract/hosts";
import { Button } from "@maltor/ui/components/ui/button";
import { Kbd } from "@maltor/ui/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@maltor/ui/components/ui/tooltip";
import { WorkspacePanes } from "@maltor/ui/layouts/workspace-panes";
import {
  useWorkspaceShellControls,
  WorkspaceTitlebar,
} from "@maltor/ui/layouts/workspace-shell";
import {
  IconArrowsLeftRight,
  IconLayoutSidebarRight,
  IconLayoutSidebarRightFilled,
  IconTerminal2,
  IconTerminal2Filled,
  IconX,
} from "@tabler/icons-react";
import { lazy, Suspense, useState } from "react";
import { ErrorBoundary } from "react-error-boundary";
import { useTranslation } from "react-i18next";

import { webLogger } from "@/lib/logger";
import { formatAppShortcut } from "@/lib/shortcuts";

import { useWorkspaceLayoutStore } from "../store";

const LazyDockedWorkspaceTerminal = lazy(async () => {
  const module = await import("./docked-terminal");
  return { default: module.DockedWorkspaceTerminal };
});

interface DockedBottomSkeletonProps {
  readonly onClose: () => void;
}

const DockedBottomSkeleton = ({ onClose }: DockedBottomSkeletonProps) => {
  const { t } = useTranslation();

  return (
    <div
      className="bg-background flex h-full min-h-0 flex-col overflow-hidden"
      data-testid="workspace-docked-terminal"
    >
      <div className="bg-muted/40 flex h-7 shrink-0 items-center justify-between gap-2 px-3">
        <div className="flex min-w-0 items-center gap-1.5 text-xs font-medium">
          <IconTerminal2
            aria-hidden="true"
            className="text-muted-foreground size-3.5 shrink-0"
            stroke={1.75}
          />
          <span className="truncate">{t("workspace.terminalTitle")}</span>
        </div>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                aria-label={t("workspace.closeTerminal")}
                className="text-muted-foreground hover:text-foreground"
                onClick={onClose}
                size="icon-xs"
                type="button"
                variant="ghost"
              >
                <IconX aria-hidden="true" stroke={1.75} />
              </Button>
            }
          />
          <TooltipContent>
            <span>{t("workspace.closeTerminal")}</span>
            <Kbd>{formatAppShortcut("toggleTerminal")}</Kbd>
          </TooltipContent>
        </Tooltip>
      </div>
      <div className="bg-background min-h-0 flex-1" />
    </div>
  );
};

interface StageMainActionsProps {
  readonly isCompact: boolean;
  readonly swapped: boolean;
  readonly inspectOpen: boolean;
  readonly terminalOpen: boolean;
  readonly onToggleSwapped: () => void;
  readonly onToggleInspect: () => void;
  readonly onToggleTerminal: () => void;
}

const StageMainActions = ({
  isCompact,
  swapped,
  inspectOpen,
  terminalOpen,
  onToggleSwapped,
  onToggleInspect,
  onToggleTerminal,
}: StageMainActionsProps) => {
  const { t } = useTranslation();

  return (
    <>
      {isCompact ? null : (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                aria-label={t("workspace.swapPanes")}
                aria-pressed={swapped}
                className={
                  swapped
                    ? "text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }
                data-testid="workspace-swap-panes"
                onClick={onToggleSwapped}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <IconArrowsLeftRight aria-hidden="true" stroke={1.75} />
              </Button>
            }
          />
          <TooltipContent side="bottom">
            <span>{t("workspace.swapPanes")}</span>
            <Kbd>{formatAppShortcut("swapPanes")}</Kbd>
          </TooltipContent>
        </Tooltip>
      )}

      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              aria-label={t("workspace.toggleInspect")}
              aria-pressed={inspectOpen}
              className={
                inspectOpen
                  ? "text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }
              data-slot="workspace-panes-inspect-trigger"
              data-testid="workspace-toggle-inspect"
              onClick={onToggleInspect}
              size="icon-sm"
              type="button"
              variant="ghost"
            >
              {inspectOpen ? (
                <IconLayoutSidebarRightFilled aria-hidden="true" />
              ) : (
                <IconLayoutSidebarRight aria-hidden="true" stroke={1.75} />
              )}
            </Button>
          }
        />
        <TooltipContent side="bottom">
          <span>{t("workspace.toggleInspect")}</span>
          <Kbd>{formatAppShortcut("toggleInspect")}</Kbd>
        </TooltipContent>
      </Tooltip>

      {isCompact ? null : (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                aria-label={t("workspace.toggleTerminal")}
                aria-pressed={terminalOpen}
                className={
                  terminalOpen
                    ? "text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }
                data-testid="workspace-toggle-terminal"
                onClick={onToggleTerminal}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                {terminalOpen ? (
                  <IconTerminal2Filled aria-hidden="true" />
                ) : (
                  <IconTerminal2 aria-hidden="true" stroke={1.75} />
                )}
              </Button>
            }
          />
          <TooltipContent side="bottom">
            <span>{t("workspace.toggleTerminal")}</span>
            <Kbd>{formatAppShortcut("toggleTerminal")}</Kbd>
          </TooltipContent>
        </Tooltip>
      )}
    </>
  );
};

export interface WorkspaceStageProps {
  readonly title: string;
  readonly activeHostId: HostId | null;
  readonly subscribePtyOutput:
    | ((listener: (payload: PtyOutputPayload) => void) => () => void)
    | null;
  readonly subscribeResync?:
    | ((listener: (reason: ResyncReason) => void) => () => void)
    | null;
}

/** Unified responsive 4-pane workspace stage (center main + inspect pane/sheet + bottom terminal). */
export const WorkspaceStage = ({
  title,
  activeHostId,
  subscribePtyOutput,
  subscribeResync = null,
}: WorkspaceStageProps) => {
  const { t } = useTranslation();
  const { isCompact } = useWorkspaceShellControls();
  const inspectOpen = useWorkspaceLayoutStore((state) => state.inspectOpen);
  const terminalOpen = useWorkspaceLayoutStore((state) => state.terminalOpen);
  const swapped = useWorkspaceLayoutStore((state) => state.swapped);
  const toggleInspect = useWorkspaceLayoutStore((state) => state.toggleInspect);
  const setInspectOpen = useWorkspaceLayoutStore(
    (state) => state.setInspectOpen
  );
  const toggleTerminal = useWorkspaceLayoutStore(
    (state) => state.toggleTerminal
  );
  const setTerminalOpen = useWorkspaceLayoutStore(
    (state) => state.setTerminalOpen
  );
  const toggleSwapped = useWorkspaceLayoutStore((state) => state.toggleSwapped);
  const [terminalMounted, setTerminalMounted] = useState(terminalOpen);
  if (terminalOpen && !terminalMounted) {
    setTerminalMounted(true);
  }

  const mainLeadingEdge = isCompact || !inspectOpen || !swapped;
  const mainTrailingEdge = isCompact || !inspectOpen || swapped;

  const mainActions = (
    <StageMainActions
      inspectOpen={inspectOpen}
      isCompact={isCompact}
      onToggleInspect={toggleInspect}
      onToggleSwapped={toggleSwapped}
      onToggleTerminal={toggleTerminal}
      swapped={swapped}
      terminalOpen={terminalOpen}
    />
  );

  const bottomPane =
    terminalMounted && activeHostId !== null && subscribePtyOutput !== null ? (
      <ErrorBoundary
        fallback={
          <DockedBottomSkeleton
            onClose={() => {
              setTerminalOpen(false);
            }}
          />
        }
        onError={(error) => {
          webLogger.error("Docked terminal pane crashed", { error });
        }}
        resetKeys={[activeHostId]}
      >
        <Suspense
          fallback={
            <DockedBottomSkeleton
              onClose={() => {
                setTerminalOpen(false);
              }}
            />
          }
        >
          <LazyDockedWorkspaceTerminal
            hostId={activeHostId}
            onClose={() => {
              setTerminalOpen(false);
            }}
            open={terminalOpen}
            subscribePtyOutput={subscribePtyOutput}
            {...(subscribeResync === null ? {} : { subscribeResync })}
          />
        </Suspense>
      </ErrorBoundary>
    ) : (
      <DockedBottomSkeleton
        onClose={() => {
          setTerminalOpen(false);
        }}
      />
    );

  return (
    <WorkspacePanes
      closeInspectLabel={t("workspace.closeInspect")}
      inspect={
        <div
          className="bg-background flex min-h-0 flex-1"
          data-testid="workspace-inspect-pane"
        />
      }
      inspectHeader={
        <WorkspaceTitlebar
          actions={
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    aria-label={t("workspace.closeInspect")}
                    className="text-muted-foreground hover:text-foreground"
                    data-testid="workspace-close-inspect"
                    onClick={() => {
                      setInspectOpen(false);
                    }}
                    size="icon-sm"
                    type="button"
                    variant="ghost"
                  >
                    <IconX aria-hidden="true" stroke={1.75} />
                  </Button>
                }
              />
              <TooltipContent side="bottom">
                <span>{t("workspace.closeInspect")}</span>
                <Kbd>{formatAppShortcut("toggleInspect")}</Kbd>
              </TooltipContent>
            </Tooltip>
          }
          leadingEdge={!isCompact && swapped && inspectOpen}
          title={
            <span className="text-muted-foreground truncate text-xs font-medium">
              {t("workspace.inspectTitle")}
            </span>
          }
          trailingEdge={!isCompact && !swapped && inspectOpen}
        />
      }
      inspectOpen={inspectOpen}
      inspectResizeLabel={t("workspace.resizeInspect")}
      inspectTitle={t("workspace.inspectTitle")}
      main={
        <div
          className="bg-background flex min-h-0 flex-1"
          data-testid="workspace-main-pane"
        />
      }
      mainHeader={
        <WorkspaceTitlebar
          actions={mainActions}
          as="header"
          leadingEdge={mainLeadingEdge}
          title={
            <h1
              className="text-foreground truncate text-sm font-semibold tracking-[-0.01em]"
              data-testid="workspace-header-title"
            >
              {title}
            </h1>
          }
          trailingEdge={mainTrailingEdge}
        />
      }
      onInspectOpenChange={setInspectOpen}
      swapped={swapped}
      terminal={bottomPane}
      terminalOpen={terminalOpen}
      terminalResizeLabel={t("workspace.resizeTerminal")}
    />
  );
};
