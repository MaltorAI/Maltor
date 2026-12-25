import { PlusSignIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { HostIdSchema } from "@maltor/contract";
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
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@maltor/ui/components/ui/field";
import { Input } from "@maltor/ui/components/ui/input";
import { toast } from "@maltor/ui/components/ui/toast";
import type { SyntheticEvent } from "react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { useFocusScope } from "@/hooks/use-focus-scope";

import { useHostPool } from "../pool-context";

const createHostIdFromUrl = (rawUrl: string): string => {
  const parsed = new URL(rawUrl);
  const slug = parsed.host.replaceAll(/[^a-zA-Z0-9.-]/gu, "-");
  const suffix = Math.random().toString(36).slice(2, 6);
  return `host-${slug}-${suffix}`;
};

type InvalidField = "required" | "url" | null;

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
  const [invalidField, setInvalidField] = useState<InvalidField>(null);

  const labelId = useId();
  const baseUrlId = useId();
  const tokenId = useId();

  useFocusScope("dialog-drawer", open);

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setErrorMessage(null);
      setInvalidField(null);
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
      setInvalidField("required");
      setErrorMessage(t("addHostDialog.requiredFields"));
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(trimmedUrl);
    } catch {
      setInvalidField("url");
      setErrorMessage(t("addHostDialog.invalidUrl"));
      return;
    }

    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      setInvalidField("url");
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

    toast.add({
      title: t("addHostDialog.toastAdded"),
      description: `${trimmedLabel} (${parsedUrl.origin})`,
      type: "success",
    });

    setLabel("");
    setToken("");
    setErrorMessage(null);
    setInvalidField(null);
    setOpen(false);
    onHostAdded?.();
  };

  const labelInvalid = invalidField === "required" && label.trim().length === 0;
  const urlInvalid =
    invalidField === "url" ||
    (invalidField === "required" && baseUrl.trim().length === 0);
  const tokenInvalid = invalidField === "required" && token.trim().length === 0;

  return (
    <Dialog onOpenChange={handleOpenChange} open={open}>
      <DialogTrigger
        render={
          <Button
            data-testid="add-host-trigger"
            size="sm"
            type="button"
            variant="outline"
          />
        }
      >
        <HugeiconsIcon
          aria-hidden="true"
          data-icon="inline-start"
          icon={PlusSignIcon}
          strokeWidth={2}
        />
        {t("app.addHost")}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("addHostDialog.title")}</DialogTitle>
          <DialogDescription>
            {t("addHostDialog.description")}
          </DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
          <FieldGroup>
            <Field data-invalid={labelInvalid || undefined}>
              <FieldLabel htmlFor={labelId}>
                {t("addHostDialog.labelField")}
              </FieldLabel>
              <Input
                aria-invalid={labelInvalid || undefined}
                data-testid="add-host-label-input"
                id={labelId}
                onChange={(event) => {
                  setLabel(event.target.value);
                }}
                placeholder={t("addHostDialog.labelPlaceholder")}
                value={label}
              />
            </Field>
            <Field data-invalid={urlInvalid || undefined}>
              <FieldLabel htmlFor={baseUrlId}>
                {t("addHostDialog.baseUrlField")}
              </FieldLabel>
              <Input
                aria-invalid={urlInvalid || undefined}
                autoCapitalize="off"
                autoComplete="off"
                autoCorrect="off"
                data-testid="add-host-url-input"
                id={baseUrlId}
                onChange={(event) => {
                  setBaseUrl(event.target.value);
                }}
                placeholder={t("addHostDialog.baseUrlPlaceholder")}
                spellCheck={false}
                type="url"
                value={baseUrl}
              />
            </Field>
            <Field data-invalid={tokenInvalid || undefined}>
              <FieldLabel htmlFor={tokenId}>
                {t("addHostDialog.tokenField")}
              </FieldLabel>
              <Input
                aria-invalid={tokenInvalid || undefined}
                autoCapitalize="off"
                autoComplete="off"
                autoCorrect="off"
                data-testid="add-host-token-input"
                id={tokenId}
                onChange={(event) => {
                  setToken(event.target.value);
                }}
                placeholder={t("addHostDialog.tokenPlaceholder")}
                spellCheck={false}
                type="password"
                value={token}
              />
            </Field>
          </FieldGroup>
          {errorMessage === null ? null : (
            <FieldError>{errorMessage}</FieldError>
          )}
          <DialogFooter>
            <DialogClose
              render={<Button size="sm" type="button" variant="ghost" />}
            >
              {t("addHostDialog.cancel")}
            </DialogClose>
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
