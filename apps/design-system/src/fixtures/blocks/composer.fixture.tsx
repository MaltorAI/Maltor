import type { ComposerScenarioState } from "@maltor/ui/blocks/composer/tray-well";
import { TrayWellComposer } from "@maltor/ui/blocks/composer/tray-well";
import { toast } from "@maltor/ui/components/ui/toast";
import { useState } from "react";

const COMPOSER_LABELS = {
  textareaAriaLabel: "Prompt input",
  attachLabel: "Attach files",
  modeLabel: "Auto-approve edits",
  modelLabel: "Claude Sonnet",
  sendLabel: "Send prompt",
  stopLabel: "Stop run",
  hostBadgeLabel: "Local",
  contextLabel: "Context",
  approvalBanner: "Approval required · rm -rf dist && pnpm build",
  errorBanner: "Last turn failed · Daemon stream disconnected (exit 1)",
  streamingBanner: "Streaming turn 2/5 · Updating workspace files…",
} as const;

const LONG_MIXED_DRAFT =
  "中文混排长草稿测试：Please inspect apps/daemon/src/transport/http.ts:163 and verify non-blocking static file streaming under concurrent PTY bursts without breaking Mobile 390px layout or IME composition Enter guards.";

const LONG_DIRECTORY =
  "~/Developer/github/JoJoJotarou/MaltorAI/Maltor/packages/agents/src/drivers/acp-v1/sub-sessions";

const LONG_BRANCH =
  "feat/multi-host-worktree-reconnect-and-mobile-touch-composer-stress-test-0042";

interface ComposerCaseProps {
  readonly initialState: ComposerScenarioState;
  readonly initialValue?: string;
  readonly directory?: string;
  readonly branch?: string;
  readonly contextPercent?: number;
}

const ComposerCase = ({
  initialState,
  initialValue = "",
  directory = "~/Developer/MaltorAI/Maltor",
  branch = "feat/design-system",
  contextPercent = 24,
}: ComposerCaseProps) => {
  const [state, setState] = useState<ComposerScenarioState>(initialState);
  const [value, setValue] = useState(initialValue);

  return (
    <div className="mx-auto w-full max-w-3xl">
      <TrayWellComposer
        branch={branch}
        contextPercent={contextPercent}
        directory={directory}
        labels={COMPOSER_LABELS}
        onAttach={() => {
          toast.add({ title: "Attachment picker triggered", type: "info" });
        }}
        onChange={setValue}
        onStop={() => {
          setState("ready");
          toast.add({ title: "Run stopped", type: "info" });
        }}
        onSubmit={() => {
          setValue("");
          toast.add({ title: "Prompt submitted", type: "success" });
        }}
        placeholder="Ask an agent to plan, edit, or run checks…"
        state={state}
        value={value}
      />
    </div>
  );
};

export default {
  Ready: () => <ComposerCase initialState="ready" />,
  Streaming: () => (
    <ComposerCase contextPercent={58} initialState="streaming" />
  ),
  Approval: () => <ComposerCase contextPercent={41} initialState="approval" />,
  Error: () => <ComposerCase contextPercent={64} initialState="error" />,
  "Long Draft & Path": () => (
    <ComposerCase
      branch={LONG_BRANCH}
      contextPercent={96}
      directory={LONG_DIRECTORY}
      initialState="longPrompt"
      initialValue={LONG_MIXED_DRAFT}
    />
  ),
};
