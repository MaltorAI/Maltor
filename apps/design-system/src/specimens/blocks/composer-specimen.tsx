import type { ComposerScenarioState } from "@maltor/ui/blocks/composer/tray-well";
import { TrayWellComposer } from "@maltor/ui/blocks/composer/tray-well";
import { toast } from "@maltor/ui/components/ui/toast";
import { useState } from "react";
import { useTranslation } from "react-i18next";

export const COMPOSER_SCENARIOS: readonly ComposerScenarioState[] = [
  "ready",
  "streaming",
  "approval",
  "longPrompt",
  "error",
];

/** Validates an untrusted string into a supported `ComposerScenarioState`. */
export const isComposerScenarioState = (
  value: string | null | undefined
): value is ComposerScenarioState =>
  value === "ready" ||
  value === "streaming" ||
  value === "approval" ||
  value === "longPrompt" ||
  value === "error";

interface ComposerSpecimenProps {
  initialState?: ComposerScenarioState | undefined;
}

export const ComposerSpecimen = ({
  initialState = "ready",
}: ComposerSpecimenProps) => {
  const { t } = useTranslation();
  const [state, setState] = useState<ComposerScenarioState>(initialState);
  const [value, setValue] = useState(() =>
    initialState === "longPrompt" ? t("composerScenarios.longPrompt") : ""
  );

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3">
      <TrayWellComposer
        branch="feat/design-system"
        contextPercent={state === "longPrompt" ? 86 : 24}
        directory="~/Developer/MaltorAI/Maltor"
        labels={{
          textareaAriaLabel: t("composerScenarios.textareaAriaLabel"),
          attachLabel: t("composerScenarios.attachLabel"),
          modeLabel: t("composerScenarios.modeLabel"),
          modelLabel: t("composerScenarios.modelLabel"),
          sendLabel: t("composerScenarios.sendLabel"),
          stopLabel: t("composerScenarios.stopLabel"),
          hostBadgeLabel: t("composerScenarios.hostBadgeLabel"),
          contextLabel: t("composerScenarios.contextLabel"),
          approvalBanner: t("composerScenarios.approvalBanner"),
          errorBanner: t("composerScenarios.errorBanner"),
          streamingBanner: t("composerScenarios.streamingBanner"),
        }}
        onAttach={() => {
          toast.add({
            title: t("composerScenarios.attachToast"),
            type: "info",
          });
        }}
        onChange={setValue}
        onStop={() => {
          setState("ready");
          toast.add({
            title: t("composerScenarios.stoppedToast"),
            type: "info",
          });
        }}
        onSubmit={() => {
          setValue("");
          toast.add({
            title: t("composerScenarios.submittedToast"),
            type: "success",
          });
        }}
        placeholder={t("composerScenarios.placeholder")}
        state={state}
        value={value}
      />
      <p className="text-muted-foreground text-xs">
        {t("composerScenarios.imeHint")}
      </p>
    </div>
  );
};
