import {
  ArrowLeftRightIcon,
  Cancel01Icon,
  PanelRightIcon,
  TerminalIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { HostId, PtyOutputPayload } from "@maltor/contract";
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
import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";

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
          <HugeiconsIcon
            aria-hidden="true"
            className="text-muted-foreground size-3.5 shrink-0"
            icon={TerminalIcon}
            strokeWidth={1.75}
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
                <HugeiconsIcon
                  aria-hidden="true"
                  icon={Cancel01Icon}
                  strokeWidth={1.75}
                />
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

export interface WorkspaceStageProps {
  readonly title: string;
  readonly activeHostId: HostId | null;
  readonly subscribePtyOutput:
    | ((listener: (payload: PtyOutputPayload) => void) => () => void)
    | null;
}

/** Unified responsive 4-pane workspace stage (center main + inspect pane/sheet + bottom terminal). */
export const WorkspaceStage = ({
  title,
  activeHostId,
  subscribePtyOutput,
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

  const mainLeadingEdge = isCompact || !inspectOpen || !swapped;
  const mainTrailingEdge = isCompact || !inspectOpen || swapped;

  const mainActions = (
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
                onClick={toggleSwapped}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <HugeiconsIcon
                  aria-hidden="true"
                  icon={ArrowLeftRightIcon}
                  strokeWidth={1.75}
                />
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
              onClick={toggleInspect}
              size="icon-sm"
              type="button"
              variant="ghost"
            >
              <HugeiconsIcon
                aria-hidden="true"
                icon={PanelRightIcon}
                strokeWidth={1.75}
              />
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
                onClick={toggleTerminal}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <HugeiconsIcon
                  aria-hidden="true"
                  icon={TerminalIcon}
                  strokeWidth={1.75}
                />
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

  const bottomPane =
    activeHostId !== null && subscribePtyOutput !== null ? (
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
          subscribePtyOutput={subscribePtyOutput}
        />
      </Suspense>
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
                    <HugeiconsIcon
                      aria-hidden="true"
                      icon={Cancel01Icon}
                      strokeWidth={1.75}
                    />
                  </Button>
                }
              />
              <TooltipContent side="bottom">
                <span>{t("workspace.closeInspect")}</span>
                <Kbd>{formatAppShortcut("toggleInspect")}</Kbd>
              </TooltipContent>
            </Tooltip>
          }
          leadingEdge={swapped}
          title={
            <span className="text-muted-foreground truncate text-xs font-medium">
              {t("workspace.inspectTitle")}
            </span>
          }
          trailingEdge={!swapped}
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
