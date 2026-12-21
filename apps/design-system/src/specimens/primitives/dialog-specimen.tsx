import { Button } from "@maltor/ui/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@maltor/ui/components/ui/dialog";
import { toast } from "@maltor/ui/components/ui/toast";
import { useState } from "react";
import { useTranslation } from "react-i18next";

const LONG_HOST_IDENTIFIER =
  "host-prod-ap-southeast-1-super-long-cluster-node-identifier-0042";

export const DialogSpecimen = () => {
  const { t } = useTranslation();
  const [confirmOpen, setConfirmOpen] = useState(false);

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <Dialog>
          <DialogTrigger
            render={<Button size="default" type="button" variant="outline" />}
          >
            {t("dialogSpecimen.openStandard")}
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("dialogSpecimen.standardTitle")}</DialogTitle>
              <DialogDescription>
                {t("dialogSpecimen.standardDesc")}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter showCloseButton />
          </DialogContent>
        </Dialog>

        <Dialog onOpenChange={setConfirmOpen} open={confirmOpen}>
          <DialogTrigger
            render={
              <Button size="default" type="button" variant="destructive" />
            }
          >
            {t("dialogSpecimen.openDestructive")}
          </DialogTrigger>
          <DialogContent>
            <DialogHeader className="min-w-0">
              <DialogTitle>{t("dialogSpecimen.destructiveTitle")}</DialogTitle>
              <DialogDescription>
                <span className="break-all">
                  {t("dialogSpecimen.destructiveDesc", {
                    name: LONG_HOST_IDENTIFIER,
                  })}
                </span>
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <DialogClose
                render={<Button size="sm" type="button" variant="outline" />}
              >
                {t("deletePackDialog.cancel")}
              </DialogClose>
              <Button
                onClick={() => {
                  setConfirmOpen(false);
                  toast.add({
                    title: t("dialogSpecimen.confirmedToast"),
                    type: "info",
                  });
                }}
                size="sm"
                type="button"
                variant="destructive"
              >
                {t("dialogSpecimen.confirmAction")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <p className="text-muted-foreground max-w-prose text-xs leading-relaxed">
        {t("dialogSpecimen.note")}
      </p>
    </div>
  );
};
