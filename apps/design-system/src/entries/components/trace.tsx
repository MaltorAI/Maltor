import {
  Alert02Icon,
  Brain02Icon,
  File01Icon,
  Search01Icon,
  TerminalIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@maltor/ui/components/ui/trace";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas } from "../../doc/section";

interface TraceEntryProps {
  readonly entry: CatalogEntry;
}

export const TraceEntry = ({ entry }: TraceEntryProps) => {
  const { t } = useTranslation();

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("traceDoc.statesDesc")}
        title={t("traceDoc.statesTitle")}
      >
        <LiveCanvas>
          <div className="mx-auto flex w-full max-w-xl flex-col gap-5">
            <Trace>
              <TraceLine status="running">
                <TraceIcon>
                  <HugeiconsIcon
                    aria-hidden="true"
                    icon={Search01Icon}
                    strokeWidth={1.75}
                  />
                </TraceIcon>
                <TraceTitle>{t("traceSpecimen.runningTitle")}</TraceTitle>
                <TraceDescription>1.2s</TraceDescription>
              </TraceLine>

              <TraceCollapsible defaultOpen>
                <TraceCollapsibleTrigger>
                  <TraceLine>
                    <TraceIcon>
                      <HugeiconsIcon
                        aria-hidden="true"
                        icon={Brain02Icon}
                        strokeWidth={1.75}
                      />
                    </TraceIcon>
                    <TraceTitle>{t("traceSpecimen.thoughtTitle")}</TraceTitle>
                    <TraceDescription>420ms</TraceDescription>
                  </TraceLine>
                </TraceCollapsibleTrigger>
                <TraceCollapsibleContent>
                  {t("traceSpecimen.thoughtBody")}
                </TraceCollapsibleContent>
              </TraceCollapsible>

              <TraceCollapsible>
                <TraceCollapsibleTrigger>
                  <TraceLine>
                    <TraceIcon>
                      <HugeiconsIcon
                        aria-hidden="true"
                        icon={TerminalIcon}
                        strokeWidth={1.75}
                      />
                    </TraceIcon>
                    <TraceTitle>{t("traceSpecimen.nestedTitle")}</TraceTitle>
                    <TraceDescription>2 steps</TraceDescription>
                  </TraceLine>
                </TraceCollapsibleTrigger>
                <TraceCollapsibleContent>
                  <Trace>
                    <TraceLine>
                      <TraceIcon>
                        <HugeiconsIcon
                          aria-hidden="true"
                          icon={File01Icon}
                          strokeWidth={1.75}
                        />
                      </TraceIcon>
                      <TraceTitle>packages/ui/src/styles/prose.css</TraceTitle>
                      <TraceDescription>+42 -8</TraceDescription>
                    </TraceLine>
                    <TraceLine status="pending">
                      <TraceIcon>
                        <HugeiconsIcon
                          aria-hidden="true"
                          icon={TerminalIcon}
                          strokeWidth={1.75}
                        />
                      </TraceIcon>
                      <TraceTitle>{t("traceSpecimen.pendingTitle")}</TraceTitle>
                    </TraceLine>
                  </Trace>
                </TraceCollapsibleContent>
              </TraceCollapsible>

              <TraceLine status="error">
                <TraceIcon>
                  <HugeiconsIcon
                    aria-hidden="true"
                    icon={Alert02Icon}
                    strokeWidth={1.75}
                  />
                </TraceIcon>
                <TraceTitle>{t("traceSpecimen.errorTitle")}</TraceTitle>
                <TraceDescription>exit 1</TraceDescription>
              </TraceLine>
            </Trace>
          </div>
        </LiveCanvas>
      </DocSection>
    </DocPage>
  );
};
