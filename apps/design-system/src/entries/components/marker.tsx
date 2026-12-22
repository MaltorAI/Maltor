import {
  CheckmarkCircle02Icon,
  GitBranchIcon,
  InformationCircleIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Marker,
  MarkerContent,
  MarkerIcon,
} from "@maltor/ui/components/ui/marker";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas } from "../../doc/section";

interface MarkerEntryProps {
  readonly entry: CatalogEntry;
}

export const MarkerEntry = ({ entry }: MarkerEntryProps) => {
  const { t } = useTranslation();

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("markerDoc.variantsDesc")}
        title={t("markerDoc.variantsTitle")}
      >
        <LiveCanvas>
          <div className="mx-auto flex w-full max-w-xl flex-col gap-5">
            <Marker variant="default">
              <MarkerIcon>
                <HugeiconsIcon
                  aria-hidden="true"
                  icon={InformationCircleIcon}
                  strokeWidth={1.75}
                />
              </MarkerIcon>
              <MarkerContent>{t("markerSpecimen.defaultNote")}</MarkerContent>
            </Marker>

            <Marker variant="separator">
              <MarkerContent>{t("markerSpecimen.separatorDate")}</MarkerContent>
            </Marker>

            <Marker variant="separator">
              <MarkerIcon>
                <HugeiconsIcon
                  aria-hidden="true"
                  icon={GitBranchIcon}
                  strokeWidth={1.75}
                />
              </MarkerIcon>
              <MarkerContent>{t("markerSpecimen.checkpoint")}</MarkerContent>
            </Marker>

            <Marker variant="border">
              <MarkerIcon>
                <HugeiconsIcon
                  aria-hidden="true"
                  icon={CheckmarkCircle02Icon}
                  strokeWidth={1.75}
                />
              </MarkerIcon>
              <MarkerContent>{t("markerSpecimen.borderNote")}</MarkerContent>
            </Marker>
          </div>
        </LiveCanvas>
      </DocSection>
    </DocPage>
  );
};
