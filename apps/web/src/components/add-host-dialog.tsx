import { HostIdSchema } from "@maltor/contract";
import { Plus } from "lucide-react";
import type { SyntheticEvent } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useHostPool } from "@/connection/host-pool-context";
import { focusScopeManager } from "@/host/focus-scope";

const createHostIdFromUrl = (rawUrl: string): string => {
  const parsed = new URL(rawUrl);
  const slug = parsed.host.replaceAll(/[^a-zA-Z0-9.-]/gu, "-");
  const suffix = Math.random().toString(36).slice(2, 6);
  return `host-${slug}-${suffix}`;
};

export interface AddHostDialogProps {
  onHostAdded?: () => void;
}

export const AddHostDialog = ({ onHostAdded }: AddHostDialogProps) => {
  const { t } = useTranslation();
  const pool = useHostPool();
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [baseUrl, setBaseUrl] = useState("http://127.0.0.1:14310");
  const [token, setToken] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const scopeTokenRef = useRef<number | null>(null);

  const labelId = useId();
  const baseUrlId = useId();
  const tokenId = useId();

  useEffect(() => {
    if (open && scopeTokenRef.current === null) {
      scopeTokenRef.current = focusScopeManager.pushScope("dialog-drawer");
    } else if (!open && scopeTokenRef.current !== null) {
      focusScopeManager.popScope(scopeTokenRef.current);
      scopeTokenRef.current = null;
    }

    return () => {
      if (scopeTokenRef.current !== null) {
        focusScopeManager.popScope(scopeTokenRef.current);
        scopeTokenRef.current = null;
      }
    };
  }, [open]);

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setErrorMessage(null);
    }
  };

  const handleSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedLabel = label.trim();
    const trimmedUrl = baseUrl.trim();
    const trimmedToken = token.trim();

    if (
      trimmedLabel.length === 0 ||
      trimmedUrl.length === 0 ||
      trimmedToken.length === 0
    ) {
      setErrorMessage(t("addHostDialog.requiredFields"));
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(trimmedUrl);
    } catch {
      setErrorMessage(t("addHostDialog.invalidUrl"));
      return;
    }

    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      setErrorMessage(t("addHostDialog.invalidUrl"));
      return;
    }

    const hostId = HostIdSchema.parse(createHostIdFromUrl(parsedUrl.origin));
    pool.addHost(
      {
        hostId,
        label: trimmedLabel,
        baseUrl: parsedUrl.origin,
        token: trimmedToken,
        isLocal:
          parsedUrl.hostname === "127.0.0.1" ||
          parsedUrl.hostname === "localhost",
      },
      { activate: true }
    );

    setLabel("");
    setToken("");
    setErrorMessage(null);
    setOpen(false);
    onHostAdded?.();
  };

  return (
    <Dialog onOpenChange={handleOpenChange} open={open}>
      <DialogTrigger
        render={
          <Button
            data-testid="add-host-trigger"
            size="sm"
            type="button"
            variant="outline"
          >
            <Plus className="size-3.5" />
            <span>{t("app.addHost")}</span>
          </Button>
        }
      />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("addHostDialog.title")}</DialogTitle>
          <DialogDescription>
            {t("addHostDialog.description")}
          </DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-3" onSubmit={handleSubmit}>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={labelId}>{t("addHostDialog.labelField")}</Label>
            <Input
              data-testid="add-host-label-input"
              id={labelId}
              onChange={(event) => {
                setLabel(event.target.value);
              }}
              placeholder={t("addHostDialog.labelPlaceholder")}
              value={label}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={baseUrlId}>{t("addHostDialog.baseUrlField")}</Label>
            <Input
              data-testid="add-host-url-input"
              id={baseUrlId}
              onChange={(event) => {
                setBaseUrl(event.target.value);
              }}
              placeholder={t("addHostDialog.baseUrlPlaceholder")}
              type="url"
              value={baseUrl}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={tokenId}>{t("addHostDialog.tokenField")}</Label>
            <Input
              data-testid="add-host-token-input"
              id={tokenId}
              onChange={(event) => {
                setToken(event.target.value);
              }}
              placeholder={t("addHostDialog.tokenPlaceholder")}
              type="password"
              value={token}
            />
          </div>
          {errorMessage === null ? null : (
            <p className="text-status-error text-xs" role="alert">
              {errorMessage}
            </p>
          )}
          <DialogFooter>
            <DialogClose
              render={
                <Button size="sm" type="button" variant="ghost">
                  {t("addHostDialog.cancel")}
                </Button>
              }
            />
            <Button
              data-testid="add-host-submit"
              size="sm"
              type="submit"
              variant="default"
            >
              {t("addHostDialog.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
