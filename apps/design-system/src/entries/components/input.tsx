import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@maltor/ui/components/ui/field";
import { Input } from "@maltor/ui/components/ui/input";
import { Label } from "@maltor/ui/components/ui/label";
import { useId } from "react";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, LiveCanvas } from "../../doc/section";

interface InputEntryProps {
  readonly entry: CatalogEntry;
}

/** Documents `input.tsx`, `field.tsx`, and `label.tsx` together as Maltor's form field surface. */
export const InputEntry = ({ entry }: InputEntryProps) => {
  const { t } = useTranslation();
  const defaultId = useId();
  const invalidId = useId();
  const invalidErrorId = useId();
  const disabledId = useId();

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("inputDoc.statesDesc")}
        title={t("inputDoc.statesTitle")}
      >
        <LiveCanvas>
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor={defaultId}>
                  {t("primitivesMatrix.inputLabel")}
                </FieldLabel>
                <Input
                  id={defaultId}
                  placeholder={t("primitivesMatrix.inputPlaceholder")}
                />
                <FieldDescription>
                  {t("primitivesMatrix.inputHint")}
                </FieldDescription>
              </Field>
            </FieldGroup>

            <FieldGroup>
              <Field data-invalid="true">
                <FieldLabel htmlFor={invalidId}>
                  {t("primitivesMatrix.invalidInputLabel")}
                </FieldLabel>
                <Input
                  aria-describedby={invalidErrorId}
                  aria-invalid="true"
                  defaultValue={t("primitivesMatrix.invalidInputValue")}
                  id={invalidId}
                />
                <FieldError id={invalidErrorId}>
                  {t("primitivesMatrix.invalidInputError")}
                </FieldError>
              </Field>
            </FieldGroup>
          </div>
        </LiveCanvas>
      </DocSection>

      <DocSection
        description={t("inputDoc.labelDesc")}
        title={t("inputDoc.labelTitle")}
      >
        <LiveCanvas>
          <div className="flex max-w-sm flex-col gap-2">
            <Label htmlFor={disabledId}>Disabled host endpoint</Label>
            <Input disabled id={disabledId} value="http://127.0.0.1:4310" />
          </div>
        </LiveCanvas>
      </DocSection>
    </DocPage>
  );
};
