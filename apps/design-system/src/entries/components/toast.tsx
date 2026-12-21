import { Button } from "@maltor/ui/components/ui/button";
import { toast } from "@maltor/ui/components/ui/toast";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas } from "../../doc/section";

interface ToastEntryProps {
  readonly entry: CatalogEntry;
}

export const ToastEntry = ({ entry }: ToastEntryProps) => {
  const { t } = useTranslation();

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("toastSpecimen.note")}
        title={t("componentsDoc.interactiveTitle")}
      >
        <LiveCanvas>
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              onClick={() => {
                toast.add({
                  title: t("primitivesMatrix.toastSampleInfo"),
                  type: "info",
                });
              }}
              size="sm"
              type="button"
              variant="outline"
            >
              {t("primitivesMatrix.triggerInfoToast")}
            </Button>
            <Button
              onClick={() => {
                toast.add({
                  title: t("primitivesMatrix.toastSampleSuccess"),
                  type: "success",
                });
              }}
              size="sm"
              type="button"
              variant="outline"
            >
              {t("primitivesMatrix.triggerSuccessToast")}
            </Button>
            <Button
              onClick={() => {
                toast.add({
                  title: t("primitivesMatrix.toastSampleError"),
                  type: "error",
                });
              }}
              size="sm"
              type="button"
              variant="destructive"
            >
              {t("primitivesMatrix.triggerErrorToast")}
            </Button>
          </div>
        </LiveCanvas>
      </DocSection>
    </DocPage>
  );
};
