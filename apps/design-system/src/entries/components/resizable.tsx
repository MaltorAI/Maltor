import { RefreshIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { SegmentedControl } from "@maltor/ui/components/segmented-control";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import type { ResizableLayout } from "@maltor/ui/components/ui/resizable";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  usePanelRef,
} from "@maltor/ui/components/ui/resizable";
import { useCallback, useId, useState } from "react";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas, SpecTable } from "../../doc/section";

type HandleStyleMode = "hairline" | "grip";

interface ResizableEntryProps {
  readonly entry: CatalogEntry;
}

const DEFAULT_LEFT_PCT = 62;
const DEFAULT_RIGHT_PCT = 38;
const DEFAULT_TOP_PCT = 64;
const DEFAULT_BOTTOM_PCT = 36;

export const ResizableEntry = ({ entry }: ResizableEntryProps) => {
  const { t } = useTranslation();
  const baseId = useId();
  const [handleStyle, setHandleStyle] = useState<HandleStyleMode>("grip");
  const [horizontalSizes, setHorizontalSizes] = useState({
    left: DEFAULT_LEFT_PCT,
    right: DEFAULT_RIGHT_PCT,
  });
  const [verticalSizes, setVerticalSizes] = useState({
    bottom: DEFAULT_BOTTOM_PCT,
    top: DEFAULT_TOP_PCT,
  });

  const leftPanelRef = usePanelRef();
  const rightPanelRef = usePanelRef();
  const topPanelRef = usePanelRef();
  const bottomPanelRef = usePanelRef();

  const leftId = `${baseId}-left`;
  const rightId = `${baseId}-right`;
  const topId = `${baseId}-top`;
  const bottomId = `${baseId}-bottom`;

  const handleHorizontalLayoutChange = useCallback(
    (layout: ResizableLayout) => {
      const left = layout[leftId];
      const right = layout[rightId];
      if (left !== undefined && right !== undefined) {
        setHorizontalSizes({
          left: Math.round(left),
          right: Math.round(right),
        });
      }
    },
    [leftId, rightId]
  );

  const handleVerticalLayoutChange = useCallback(
    (layout: ResizableLayout) => {
      const top = layout[topId];
      const bottom = layout[bottomId];
      if (top !== undefined && bottom !== undefined) {
        setVerticalSizes({
          bottom: Math.round(bottom),
          top: Math.round(top),
        });
      }
    },
    [bottomId, topId]
  );

  const resetHorizontal = useCallback(() => {
    leftPanelRef.current?.resize(`${DEFAULT_LEFT_PCT}%`);
    rightPanelRef.current?.resize(`${DEFAULT_RIGHT_PCT}%`);
  }, [leftPanelRef, rightPanelRef]);

  const resetVertical = useCallback(() => {
    topPanelRef.current?.resize(`${DEFAULT_TOP_PCT}%`);
    bottomPanelRef.current?.resize(`${DEFAULT_BOTTOM_PCT}%`);
  }, [bottomPanelRef, topPanelRef]);

  const resetAll = useCallback(() => {
    resetHorizontal();
    resetVertical();
  }, [resetHorizontal, resetVertical]);

  const showGrip = handleStyle === "grip";

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("resizableDoc.interactiveDesc")}
        title={t("resizableDoc.interactiveTitle")}
      >
        <div className="flex flex-col gap-4">
          <LiveCanvas flush>
            <div className="border-hairline bg-muted/40 flex flex-wrap items-center justify-between gap-2.5 border-b px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <SegmentedControl<HandleStyleMode>
                  ariaLabel={t("resizableDoc.handleStyleLabel")}
                  layoutId="resizable-handle-mode"
                  onValueChange={setHandleStyle}
                  options={[
                    {
                      label: t("resizableDoc.gripMode"),
                      value: "grip",
                    },
                    {
                      label: t("resizableDoc.hairlineMode"),
                      value: "hairline",
                    },
                  ]}
                  size="sm"
                  value={handleStyle}
                />
                <Badge variant="outline">
                  <span className="font-mono tabular-nums">
                    {horizontalSizes.left}% / {horizontalSizes.right}%
                  </span>
                </Badge>
                <Badge variant="outline">
                  <span className="font-mono tabular-nums">
                    {verticalSizes.top}% / {verticalSizes.bottom}%
                  </span>
                </Badge>
              </div>

              <Button
                onClick={resetAll}
                size="sm"
                type="button"
                variant="ghost"
              >
                <HugeiconsIcon
                  aria-hidden="true"
                  data-icon="inline-start"
                  icon={RefreshIcon}
                  strokeWidth={1.75}
                />
                {t("resizableDoc.resetSizes")}
              </Button>
            </div>

            <div className="bg-background h-84 w-full">
              <ResizablePanelGroup
                onLayoutChange={handleHorizontalLayoutChange}
                orientation="horizontal"
              >
                <ResizablePanel
                  defaultSize={`${DEFAULT_LEFT_PCT}%`}
                  id={leftId}
                  minSize="30%"
                  panelRef={leftPanelRef}
                >
                  <ResizablePanelGroup
                    onLayoutChange={handleVerticalLayoutChange}
                    orientation="vertical"
                  >
                    <ResizablePanel
                      defaultSize={`${DEFAULT_TOP_PCT}%`}
                      id={topId}
                      minSize="25%"
                      panelRef={topPanelRef}
                    >
                      <div className="bg-card flex h-full flex-col justify-between p-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-foreground text-sm font-medium">
                            {t("resizableDoc.primaryLabel")}
                          </span>
                          <Badge variant="secondary">
                            <span className="font-mono tabular-nums">
                              {horizontalSizes.left}% × {verticalSizes.top}%
                            </span>
                          </Badge>
                        </div>
                        <p className="text-muted-foreground text-xs leading-relaxed">
                          {t("resizableDoc.primaryHint")}
                        </p>
                      </div>
                    </ResizablePanel>

                    <ResizableHandle
                      aria-label={t("resizableDoc.secondaryLabel")}
                      disableDoubleClick
                      onDoubleClick={resetVertical}
                      withHandle={showGrip}
                    />

                    <ResizablePanel
                      defaultSize={`${DEFAULT_BOTTOM_PCT}%`}
                      id={bottomId}
                      minSize="20%"
                      panelRef={bottomPanelRef}
                    >
                      <div className="bg-muted/35 flex h-full flex-col justify-between p-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-foreground text-sm font-medium">
                            {t("resizableDoc.secondaryLabel")}
                          </span>
                          <Badge variant="outline">
                            <span className="font-mono tabular-nums">
                              {verticalSizes.bottom}%
                            </span>
                          </Badge>
                        </div>
                        <p className="text-muted-foreground text-xs leading-relaxed">
                          {t("resizableDoc.secondaryHint")}
                        </p>
                      </div>
                    </ResizablePanel>
                  </ResizablePanelGroup>
                </ResizablePanel>

                <ResizableHandle
                  aria-label={t("resizableDoc.inspectorLabel")}
                  disableDoubleClick
                  onDoubleClick={resetHorizontal}
                  withHandle={showGrip}
                />

                <ResizablePanel
                  defaultSize={`${DEFAULT_RIGHT_PCT}%`}
                  id={rightId}
                  minSize="22%"
                  panelRef={rightPanelRef}
                >
                  <div className="bg-sidebar flex h-full flex-col justify-between p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sidebar-foreground text-sm font-medium">
                        {t("resizableDoc.inspectorLabel")}
                      </span>
                      <Badge variant="secondary">
                        <span className="font-mono tabular-nums">
                          {horizontalSizes.right}%
                        </span>
                      </Badge>
                    </div>
                    <p className="text-muted-foreground text-xs leading-relaxed">
                      {t("resizableDoc.inspectorHint")}
                    </p>
                  </div>
                </ResizablePanel>
              </ResizablePanelGroup>
            </div>

            <div className="border-hairline bg-muted/25 border-t px-4 py-2.5">
              <p className="text-muted-foreground text-xs">
                {t("resizableDoc.interactionHint")}
              </p>
            </div>
          </LiveCanvas>

          <SpecTable
            headers={[
              t("resizableDoc.table.part"),
              t("resizableDoc.table.behavior"),
            ]}
            rows={[
              {
                key: "group",
                cells: [
                  <code className="font-mono" key="p">
                    ResizablePanelGroup / ResizablePanel
                  </code>,
                  t("resizableDoc.table.groupBehavior"),
                ],
              },
              {
                key: "handle",
                cells: [
                  <code className="font-mono" key="p">
                    ResizableHandle (expanded-hit-target)
                  </code>,
                  t("resizableDoc.table.handleBehavior"),
                ],
              },
              {
                key: "seamless",
                cells: [
                  <code className="font-mono" key="p">
                    ResizableHandle (seamless-handle-appearance)
                  </code>,
                  t("resizableDoc.table.seamlessBehavior"),
                ],
              },
              {
                key: "refs",
                cells: [
                  <code className="font-mono" key="p">
                    usePanelRef / useGroupRef (imperative-ref-exports)
                  </code>,
                  t("resizableDoc.table.refsBehavior"),
                ],
              },
            ]}
          />
        </div>
      </DocSection>
    </DocPage>
  );
};
