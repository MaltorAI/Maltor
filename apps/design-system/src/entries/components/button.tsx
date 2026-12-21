import { Loading03Icon, RefreshIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Badge } from "@maltor/ui/components/ui/badge";
import { Button } from "@maltor/ui/components/ui/button";
import { cn } from "cn";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas, SpecTable } from "../../doc/section";

const INTERACTION_STATE_KEYS = [
  "primitivesMatrix.states.default",
  "primitivesMatrix.states.hover",
  "primitivesMatrix.states.active",
  "primitivesMatrix.states.focusVisible",
  "primitivesMatrix.states.selected",
  "primitivesMatrix.states.loading",
  "primitivesMatrix.states.disabled",
  "primitivesMatrix.states.error",
] as const;

interface ButtonEntryProps {
  readonly entry: CatalogEntry;
}

export const ButtonEntry = ({ entry }: ButtonEntryProps) => {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState(true);

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("buttonDoc.variantsDesc")}
        title={t("buttonDoc.variantsTitle")}
      >
        <LiveCanvas>
          <div className="flex flex-wrap items-center gap-2.5">
            <Button type="button" variant="default">
              Default
            </Button>
            <Button type="button" variant="secondary">
              Secondary
            </Button>
            <Button type="button" variant="outline">
              Outline
            </Button>
            <Button type="button" variant="ghost">
              Ghost
            </Button>
            <Button type="button" variant="destructive">
              Destructive
            </Button>
            <Button type="button" variant="link">
              Link
            </Button>
          </div>
        </LiveCanvas>
      </DocSection>

      <DocSection
        description={t("buttonDoc.sizesDesc")}
        title={t("buttonDoc.sizesTitle")}
      >
        <div className="flex flex-col gap-4">
          <LiveCanvas>
            <div className="flex flex-wrap items-center gap-2.5">
              <Button size="xs" type="button" variant="outline">
                xs (24px)
              </Button>
              <Button size="sm" type="button" variant="outline">
                sm (28px)
              </Button>
              <Button size="default" type="button" variant="outline">
                default (32px)
              </Button>
              <Button size="lg" type="button" variant="outline">
                lg (36px)
              </Button>
              <Button
                aria-label="Icon xs"
                size="icon-xs"
                type="button"
                variant="outline"
              >
                <HugeiconsIcon
                  aria-hidden="true"
                  icon={RefreshIcon}
                  strokeWidth={1.75}
                />
              </Button>
              <Button
                aria-label="Icon sm"
                size="icon-sm"
                type="button"
                variant="outline"
              >
                <HugeiconsIcon
                  aria-hidden="true"
                  icon={RefreshIcon}
                  strokeWidth={1.75}
                />
              </Button>
              <Button
                aria-label="Icon default"
                size="icon"
                type="button"
                variant="outline"
              >
                <HugeiconsIcon
                  aria-hidden="true"
                  icon={RefreshIcon}
                  strokeWidth={1.75}
                />
              </Button>
              <Button
                aria-label="Icon lg"
                size="icon-lg"
                type="button"
                variant="outline"
              >
                <HugeiconsIcon
                  aria-hidden="true"
                  icon={RefreshIcon}
                  strokeWidth={1.75}
                />
              </Button>
            </div>
          </LiveCanvas>
          <SpecTable
            headers={["Size", "Height", "Icon Size"]}
            rows={[
              {
                key: "xs",
                cells: ["xs / icon-xs", "24px (h-6)", "12px (size-3)"],
              },
              {
                key: "sm",
                cells: ["sm / icon-sm", "28px (h-7)", "14px (size-3.5)"],
              },
              {
                key: "default",
                cells: ["default / icon", "32px (h-8)", "16px (size-4)"],
              },
              {
                key: "lg",
                cells: ["lg / icon-lg", "36px (h-9)", "16px (size-4)"],
              },
            ]}
          />
        </div>
      </DocSection>

      <DocSection
        description={t("buttonDoc.statesDesc")}
        title={t("buttonDoc.statesTitle")}
      >
        <LiveCanvas>
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                aria-pressed={selected}
                onClick={() => {
                  setSelected((prev) => !prev);
                }}
                type="button"
                variant={selected ? "default" : "outline"}
              >
                {t("primitivesMatrix.selectedButton")}
              </Button>
              <Button
                disabled={loading}
                onClick={() => {
                  setLoading(true);
                }}
                type="button"
              >
                <HugeiconsIcon
                  aria-hidden="true"
                  className={cn(
                    "size-4 shrink-0",
                    loading && "animate-spin motion-reduce:animate-none"
                  )}
                  data-icon="inline-start"
                  icon={loading ? Loading03Icon : RefreshIcon}
                  strokeWidth={2}
                />
                {t("primitivesMatrix.loadingButton")}
              </Button>
              <Button
                onClick={() => {
                  setLoading((prev) => !prev);
                }}
                size="sm"
                type="button"
                variant="ghost"
              >
                {t("primitivesMatrix.toggleLoading")}
              </Button>
              <Button disabled type="button" variant="secondary">
                {t("primitivesMatrix.disabledButton")}
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {INTERACTION_STATE_KEYS.map((key) => (
                <Badge key={key} variant="outline">
                  {t(key)}
                </Badge>
              ))}
            </div>
          </div>
        </LiveCanvas>
      </DocSection>
    </DocPage>
  );
};
