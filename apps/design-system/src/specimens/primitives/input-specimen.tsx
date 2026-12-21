import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@maltor/ui/components/ui/field";
import { Input } from "@maltor/ui/components/ui/input";
import { useId } from "react";
import { useTranslation } from "react-i18next";

export const InputSpecimen = () => {
  const { t } = useTranslation();
  const mobileInputId = useId();
  const invalidInputId = useId();
  const invalidErrorId = useId();

  return (
    <div className="mx-auto grid w-full max-w-2xl grid-cols-1 gap-5 md:grid-cols-2">
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor={mobileInputId}>
            {t("primitivesMatrix.inputLabel")}
          </FieldLabel>
          <Input
            id={mobileInputId}
            placeholder={t("primitivesMatrix.inputPlaceholder")}
          />
          <FieldDescription>{t("primitivesMatrix.inputHint")}</FieldDescription>
        </Field>
      </FieldGroup>

      <FieldGroup>
        <Field data-invalid="true">
          <FieldLabel htmlFor={invalidInputId}>
            {t("primitivesMatrix.invalidInputLabel")}
          </FieldLabel>
          <Input
            aria-describedby={invalidErrorId}
            aria-invalid="true"
            defaultValue={t("primitivesMatrix.invalidInputValue")}
            id={invalidInputId}
          />
          <FieldError id={invalidErrorId}>
            {t("primitivesMatrix.invalidInputError")}
          </FieldError>
        </Field>
      </FieldGroup>
    </div>
  );
};
