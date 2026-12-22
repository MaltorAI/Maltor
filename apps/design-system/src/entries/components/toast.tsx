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

  const handleAsyncToast = () => {
    // oxlint-disable-next-line promise/avoid-new -- Simulated timer delay for interactive toast.promise() showcase.
    const task = new Promise<string>((resolve) => {
      globalThis.setTimeout(() => {
        resolve("ok");
      }, 900);
    });
    void toast.promise(task, {
      loading: t("primitivesMatrix.toastSampleLoading"),
      success: t("primitivesMatrix.toastSampleSuccess"),
      error: t("primitivesMatrix.toastSampleError"),
    });
  };

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("toastSpecimen.note")}
        title={t("toastDoc.interactiveTitle")}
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
                  title: t("primitivesMatrix.toastSampleWarning"),
                  type: "warning",
                });
              }}
              size="sm"
              type="button"
              variant="outline"
            >
              {t("primitivesMatrix.triggerWarningToast")}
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
            <Button
              onClick={() => {
                toast.add({
                  title: t("primitivesMatrix.toastSampleUndoTitle"),
                  description: t("primitivesMatrix.toastSampleUndoDesc"),
                  type: "info",
                  actionProps: {
                    children: t("primitivesMatrix.toastUndoAction"),
                    onClick: () => {
                      toast.add({
                        title: t("primitivesMatrix.toastUndoneResult"),
                        type: "success",
                      });
                    },
                  },
                });
              }}
              size="sm"
              type="button"
              variant="secondary"
            >
              {t("primitivesMatrix.triggerUndoToast")}
            </Button>
            <Button
              onClick={handleAsyncToast}
              size="sm"
              type="button"
              variant="secondary"
            >
              {t("primitivesMatrix.triggerAsyncToast")}
            </Button>
          </div>
        </LiveCanvas>
      </DocSection>
    </DocPage>
  );
};
