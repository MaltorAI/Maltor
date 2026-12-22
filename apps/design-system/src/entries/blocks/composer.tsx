import type { ComposerScenarioState } from "@maltor/ui/blocks/composer/tray-well";
import { TrayWellComposer } from "@maltor/ui/blocks/composer/tray-well";
import { Label } from "@maltor/ui/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@maltor/ui/components/ui/select";
import { Switch } from "@maltor/ui/components/ui/switch";
import { toast } from "@maltor/ui/components/ui/toast";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import type { CatalogEntry } from "../../catalog/schema";
import { DocPage } from "../../doc/page";
import { DocSection, SpecTable } from "../../doc/section";
import { ViewportSandbox } from "../../preview/sandbox";
import { navigateTo } from "../../routing/navigation";
import type { PreviewQueryState } from "../../routing/query";
import { serializePreviewQuery } from "../../routing/query";

const COMPOSER_SCENARIOS: readonly ComposerScenarioState[] = [
  "ready",
  "streaming",
  "approval",
  "longPrompt",
  "error",
];

const COMPOSER_SCENARIO_KEYS: Record<
  ComposerScenarioState,
  | "composerScenarios.states.ready"
  | "composerScenarios.states.streaming"
  | "composerScenarios.states.approval"
  | "composerScenarios.states.longPrompt"
  | "composerScenarios.states.error"
> = {
  ready: "composerScenarios.states.ready",
  streaming: "composerScenarios.states.streaming",
  approval: "composerScenarios.states.approval",
  longPrompt: "composerScenarios.states.longPrompt",
  error: "composerScenarios.states.error",
};

/** Validates an untrusted string into a supported `ComposerScenarioState`. */
export const isComposerScenarioState = (
  value: string | null | undefined
): value is ComposerScenarioState =>
  value === "ready" ||
  value === "streaming" ||
  value === "approval" ||
  value === "longPrompt" ||
  value === "error";

interface ComposerPreviewProps {
  readonly initialState?: ComposerScenarioState;
  readonly breakMode?: boolean;
}

const HOSTILE_DIRECTORY =
  "~/Developer/github/JoJoJotarou/MaltorAI/Maltor/packages/agents/src/drivers/acp-v1/sub-sessions";
const HOSTILE_BRANCH =
  "feat/multi-host-worktree-reconnect-and-mobile-touch-composer-stress-test-0042";

const resolveContextPercent = (
  breakMode: boolean,
  state: ComposerScenarioState
): number => {
  if (breakMode) {
    return 96;
  }
  return state === "longPrompt" ? 86 : 24;
};

/** Pure isolated Composer preview rendered inside `/preview/blocks/composer`. */
export const ComposerPreview = ({
  initialState = "ready",
  breakMode = false,
}: ComposerPreviewProps) => {
  const { t } = useTranslation();
  const [state, setState] = useState<ComposerScenarioState>(initialState);
  const [value, setValue] = useState(() => {
    if (breakMode) {
      return `${t("composerScenarios.longPrompt")} ${t("composerScenarios.longPrompt")}`;
    }
    return initialState === "longPrompt"
      ? t("composerScenarios.longPrompt")
      : "";
  });

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3">
      <TrayWellComposer
        branch={breakMode ? HOSTILE_BRANCH : "feat/design-system"}
        contextPercent={resolveContextPercent(breakMode, state)}
        directory={
          breakMode ? HOSTILE_DIRECTORY : "~/Developer/MaltorAI/Maltor"
        }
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

interface ComposerEntryProps {
  readonly entry: CatalogEntry;
  readonly query: PreviewQueryState;
}

export const ComposerEntry = ({ entry, query }: ComposerEntryProps) => {
  const { t } = useTranslation();
  const breakSwitchId = useId();
  const initialScenario: ComposerScenarioState = isComposerScenarioState(
    query.state
  )
    ? query.state
    : "ready";
  const [scenario, setScenario] =
    useState<ComposerScenarioState>(initialScenario);
  const [breakMode, setBreakMode] = useState(query.breakMode);

  const syncUrl = (nextState: ComposerScenarioState, nextBreak: boolean) => {
    const search = serializePreviewQuery({
      state: nextState === "ready" ? null : nextState,
      variant: query.variant,
      breakMode: nextBreak,
      viewport: query.viewport,
    });
    navigateTo(`${entry.path}${search}`, { replace: true });
  };

  return (
    <DocPage entry={entry}>
      <DocSection
        description={t("composerDoc.sandboxDesc")}
        title={t("composerDoc.sandboxTitle")}
      >
        <ViewportSandbox
          breakMode={breakMode}
          controls={
            <div className="flex flex-wrap items-center gap-2.5">
              <Select
                onValueChange={(nextValue) => {
                  if (isComposerScenarioState(nextValue)) {
                    setScenario(nextValue);
                    syncUrl(nextValue, breakMode);
                  }
                }}
                value={scenario}
              >
                <SelectTrigger
                  aria-label={t("preview.scenarioLabel")}
                  className="w-36"
                  data-testid="composer-state-select"
                  size="sm"
                >
                  <SelectValue>
                    {t(COMPOSER_SCENARIO_KEYS[scenario])}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {COMPOSER_SCENARIOS.map((item) => (
                      <SelectItem key={item} value={item}>
                        {t(COMPOSER_SCENARIO_KEYS[item])}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>

              <div className="flex items-center gap-1.5">
                <Switch
                  checked={breakMode}
                  data-testid="break-mode-toggle"
                  id={breakSwitchId}
                  onCheckedChange={(checked) => {
                    setBreakMode(checked);
                    syncUrl(scenario, checked);
                  }}
                  size="sm"
                />
                <Label htmlFor={breakSwitchId}>
                  {t("preview.breakModeLabel")}
                </Label>
              </div>
            </div>
          }
          entry={entry}
          initialViewport={query.viewport}
          state={scenario}
          variant={query.variant}
        />
      </DocSection>

      <DocSection
        description={t("composerDoc.surfacesDesc")}
        title={t("composerDoc.surfacesTitle")}
      >
        <SpecTable
          headers={[
            t("composerDoc.table.axis"),
            t("composerDoc.table.desktop"),
            t("composerDoc.table.mobile"),
          ]}
          rows={[
            {
              key: "input",
              cells: [
                t("composerDoc.table.inputAxis"),
                "14px (text-sm) compact multi-line",
                "16px (text-base) prevents iOS Safari auto-zoom",
              ],
            },
            {
              key: "toolbar",
              cells: [
                t("composerDoc.table.toolbarAxis"),
                t("composerDoc.table.toolbarDesktop"),
                t("composerDoc.table.toolbarMobile"),
              ],
            },
            {
              key: "ime",
              cells: [
                t("composerDoc.table.imeAxis"),
                "Enter sends, Shift+Enter newline, IME 229 guard",
                "Touch Send button, soft-keyboard safe inset",
              ],
            },
          ]}
        />
      </DocSection>
    </DocPage>
  );
};
