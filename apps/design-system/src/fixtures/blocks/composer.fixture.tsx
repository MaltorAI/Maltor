import {
  Bug01Icon,
  BulbIcon,
  CheckListIcon,
  CloudIcon,
  File01Icon,
  File02Icon,
  FileCodeIcon,
  Folder01Icon,
  FolderOpenIcon,
  GitBranchIcon,
  LaptopIcon,
  Message01Icon,
  PencilEdit01Icon,
  Shield01Icon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  SourceCodeIcon,
  TestTube01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type {
  ComposerEffortLevel,
  ComposerFile,
  ComposerMenuItem,
  ComposerMessage,
  ComposerModelOption,
  ComposerOption,
  ComposerQueuedMessage,
  ComposerStatus,
  ComposerTokenPricing,
  ComposerUpload,
} from "@maltor/ui/blocks/composer/composer";
import {
  Composer,
  ComposerActions,
  ComposerAddMenu,
  ComposerAttachments,
  ComposerBody,
  ComposerContextUsage,
  ComposerDictation,
  ComposerFooter,
  ComposerInset,
  ComposerMenu,
  ComposerMeter,
  ComposerModel,
  ComposerQueue,
  ComposerSelect,
  ComposerSubmit,
  ComposerTextarea,
  ComposerTools,
  releaseComposerFiles,
  UploadError,
} from "@maltor/ui/blocks/composer/composer";
import { Button } from "@maltor/ui/components/ui/button";
import { toast } from "@maltor/ui/components/ui/toast";
import { useEffect, useMemo, useRef, useState } from "react";

const MODELS: readonly ComposerModelOption[] = [
  { value: "sonnet-4.6", label: "Claude Sonnet 4.6" },
  { value: "opus-4.6", label: "Claude Opus 4.6" },
  { value: "gemini-pro", label: "Gemini 2.5 Pro" },
];

const MODEL_SPECS: Readonly<
  Record<
    string,
    { readonly limit: number; readonly pricing: ComposerTokenPricing }
  >
> = {
  "sonnet-4.6": {
    limit: 200_000,
    pricing: { input: 3, cachedInput: 0.3, output: 15 },
  },
  "opus-4.6": {
    limit: 200_000,
    pricing: { input: 15, cachedInput: 1.5, output: 75 },
  },
  "gemini-pro": {
    limit: 1_000_000,
    pricing: { input: 1.25, cachedInput: 0.31, output: 10 },
  },
};

const DEFAULT_SPEC = {
  limit: 200_000,
  pricing: { input: 3, cachedInput: 0.3, output: 15 },
} as const;

const EFFORTS: readonly ComposerEffortLevel[] = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "extra", label: "Extra high" },
  { value: "max", label: "Max" },
];

const MODES: readonly ComposerOption[] = [
  {
    value: "code",
    label: "Code",
    icon: (
      <HugeiconsIcon
        aria-hidden="true"
        icon={SourceCodeIcon}
        strokeWidth={1.8}
      />
    ),
    description: "Edits files and runs commands",
  },
  {
    value: "plan",
    label: "Plan",
    icon: (
      <HugeiconsIcon
        aria-hidden="true"
        icon={CheckListIcon}
        strokeWidth={1.8}
      />
    ),
    description: "Reads the codebase and proposes steps",
  },
  {
    value: "ask",
    label: "Ask",
    icon: (
      <HugeiconsIcon
        aria-hidden="true"
        icon={Message01Icon}
        strokeWidth={1.8}
      />
    ),
    description: "Answers without modifying files",
  },
];

const MODE_PLACEHOLDERS: Readonly<Record<string, string>> = {
  code: "Describe a change, @mention a file, or type / for commands…",
  plan: "What feature or refactor should we plan?",
  ask: "Ask about architecture, protocols, or tests…",
};

const HOSTS: readonly ComposerOption[] = [
  {
    value: "local",
    label: "Local",
    icon: (
      <HugeiconsIcon aria-hidden="true" icon={LaptopIcon} strokeWidth={1.8} />
    ),
    description: "Runs on 127.0.0.1:14310",
  },
  {
    value: "cloud",
    label: "Remote Host",
    icon: (
      <HugeiconsIcon aria-hidden="true" icon={CloudIcon} strokeWidth={1.8} />
    ),
    description: "Runs in an isolated worktree sandbox",
  },
];

const FOLDERS: readonly ComposerOption[] = [
  {
    value: "~/Developer/MaltorAI/Maltor",
    label: "Maltor",
    icon: (
      <HugeiconsIcon aria-hidden="true" icon={Folder01Icon} strokeWidth={1.8} />
    ),
    description: "~/Developer/MaltorAI/Maltor",
  },
  {
    value: "~/Developer/MaltorAI/Maltor/packages/ui",
    label: "packages/ui",
    icon: (
      <HugeiconsIcon aria-hidden="true" icon={Folder01Icon} strokeWidth={1.8} />
    ),
    description: "Design system primitives and blocks",
  },
];

const BRANCHES: readonly ComposerOption[] = [
  {
    value: "feat/desktop-feel",
    label: "feat/desktop-feel",
    icon: (
      <HugeiconsIcon
        aria-hidden="true"
        icon={GitBranchIcon}
        strokeWidth={1.8}
      />
    ),
  },
  {
    value: "main",
    label: "main",
    icon: (
      <HugeiconsIcon
        aria-hidden="true"
        icon={GitBranchIcon}
        strokeWidth={1.8}
      />
    ),
  },
];

const PERMISSIONS: readonly ComposerOption[] = [
  {
    value: "ask",
    label: "Ask before edits",
    icon: (
      <HugeiconsIcon aria-hidden="true" icon={Shield01Icon} strokeWidth={1.8} />
    ),
    description: "Prompts before editing files or running shell commands",
  },
  {
    value: "auto-edit",
    label: "Auto-accept edits",
    icon: (
      <HugeiconsIcon
        aria-hidden="true"
        icon={ShieldCheckIcon}
        strokeWidth={1.8}
      />
    ),
    description: "Applies file edits automatically; asks before shell commands",
  },
  {
    value: "full-access",
    label: "Full access",
    tone: "warning",
    icon: (
      <HugeiconsIcon
        aria-hidden="true"
        icon={ShieldAlertIcon}
        strokeWidth={1.8}
      />
    ),
    description: "Runs edits and shell commands without confirmation",
  },
];

const MENTION_ITEMS: readonly ComposerMenuItem[] = [
  {
    value: "packages/ui/src/blocks/composer/composer.tsx",
    label: "composer.tsx",
    hint: "blocks/composer",
    group: "Files",
    icon: (
      <HugeiconsIcon aria-hidden="true" icon={FileCodeIcon} strokeWidth={1.8} />
    ),
  },
  {
    value: "apps/daemon/src/transport/ws.ts",
    label: "ws.ts",
    hint: "daemon/transport",
    group: "Files",
    icon: (
      <HugeiconsIcon aria-hidden="true" icon={FileCodeIcon} strokeWidth={1.8} />
    ),
  },
  {
    value: "specs/DESIGN.md",
    label: "DESIGN.md",
    hint: "specs",
    group: "Files",
    icon: (
      <HugeiconsIcon aria-hidden="true" icon={File02Icon} strokeWidth={1.8} />
    ),
  },
  {
    value: "symbol:HostConnectionPool",
    label: "HostConnectionPool",
    hint: "class",
    group: "Symbols",
    keywords: ["ws", "reconnect", "pool"],
    icon: (
      <HugeiconsIcon
        aria-hidden="true"
        icon={SourceCodeIcon}
        strokeWidth={1.8}
      />
    ),
  },
  {
    value: "symbol:useComposerFiles",
    label: "useComposerFiles",
    hint: "hook",
    group: "Symbols",
    keywords: ["upload", "attachments"],
    icon: (
      <HugeiconsIcon
        aria-hidden="true"
        icon={SourceCodeIcon}
        strokeWidth={1.8}
      />
    ),
  },
];

const COMMAND_ITEMS: readonly ComposerMenuItem[] = [
  {
    value: "explain",
    label: "explain",
    description: "Walk through code step by step",
    icon: (
      <HugeiconsIcon aria-hidden="true" icon={BulbIcon} strokeWidth={1.8} />
    ),
  },
  {
    value: "fix",
    label: "fix",
    description: "Find and fix a bug with a failing test first",
    icon: (
      <HugeiconsIcon aria-hidden="true" icon={Bug01Icon} strokeWidth={1.8} />
    ),
  },
  {
    value: "test",
    label: "test",
    description: "Add co-located Vitest unit coverage",
    icon: (
      <HugeiconsIcon
        aria-hidden="true"
        icon={TestTube01Icon}
        strokeWidth={1.8}
      />
    ),
  },
  {
    value: "plan",
    label: "plan",
    description: "Break work into parallel vertical slices",
    icon: (
      <HugeiconsIcon
        aria-hidden="true"
        icon={CheckListIcon}
        strokeWidth={1.8}
      />
    ),
  },
  {
    value: "rewrite",
    label: "rewrite",
    description: "Tighten prose and inline comments",
    icon: (
      <HugeiconsIcon
        aria-hidden="true"
        icon={PencilEdit01Icon}
        strokeWidth={1.8}
      />
    ),
  },
];

const mockUpload: ComposerUpload = async (file, { signal, onProgress }) =>
  // oxlint-disable-next-line promise/avoid-new -- Simulated progress timer for design-system workbench testing.
  await new Promise((resolve, reject) => {
    let progress = 0;
    const shouldFail = file.name.toLowerCase().includes("fail");
    const timer = setInterval(() => {
      progress += 25;
      if (shouldFail && progress >= 50) {
        clearInterval(timer);
        reject(new UploadError("Network interrupted. Retry upload."));
        return;
      }
      if (progress >= 100) {
        clearInterval(timer);
        resolve({ name: file.name });
        return;
      }
      onProgress(progress);
    }, 140);
    signal.addEventListener("abort", () => {
      clearInterval(timer);
    });
  });

const mockDictate = async (signal: AbortSignal): Promise<string> =>
  // oxlint-disable-next-line promise/avoid-new -- Simulated native dictation timer for workbench preview.
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      resolve("Audit @composer.tsx focus tiers and verify tray alignment");
    }, 1800);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    });
  });

const AdeComposerCase = () => {
  const [status, setStatus] = useState<ComposerStatus>("ready");
  const [mode, setMode] = useState("code");
  const [model, setModel] = useState("sonnet-4.6");
  const [effort, setEffort] = useState("medium");
  const [thinking, setThinking] = useState(true);
  const [host, setHost] = useState("local");
  const [folder, setFolder] = useState("~/Developer/MaltorAI/Maltor");
  const [branch, setBranch] = useState("feat/desktop-feel");
  const [permission, setPermission] = useState("ask");
  const [lastSubmitted, setLastSubmitted] = useState<string | null>(null);
  const [turnTokens, setTurnTokens] = useState(28_400);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
    },
    []
  );

  const spec = MODEL_SPECS[model] ?? DEFAULT_SPEC;
  const activeModel = MODELS.find((entry) => entry.value === model);

  const handleSubmit = (message: ComposerMessage) => {
    releaseComposerFiles(message.files);
    setLastSubmitted(message.text || `${message.files.length} attachment(s)`);
    setStatus("streaming");
    setTurnTokens((prev) => prev + Math.max(800, message.text.length * 14));
    toast.add({
      title: `Submitted (${mode} · ${activeModel?.label ?? model})`,
      type: "success",
    });
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
    }
    timerRef.current = setTimeout(() => {
      setStatus("ready");
      timerRef.current = null;
    }, 2400);
  };

  const handleStop = () => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setStatus("ready");
    toast.add({ title: "Streaming stopped", type: "info" });
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3">
      <div className="text-muted-foreground flex items-center justify-between gap-2 text-xs">
        <span>
          Type <code className="text-foreground font-mono">@</code> for grouped
          files &amp; symbols,{" "}
          <code className="text-foreground font-mono">/</code> for slash
          commands, or click the mic to test dictation.
        </span>
        {lastSubmitted === null ? null : (
          <span className="text-foreground truncate font-mono">
            Last: {lastSubmitted}
          </span>
        )}
      </div>
      <Composer
        accept="image/*,.pdf,.txt,.md,.json,.ts,.tsx"
        layout="expanded"
        maxFileSize={10 * 1024 * 1024}
        maxLength={4000}
        onEditLast={() => lastSubmitted ?? undefined}
        onStop={handleStop}
        onSubmit={handleSubmit}
        status={status}
        upload={mockUpload}
      >
        <ComposerInset>
          <ComposerQueue />
          <ComposerBody>
            <ComposerAttachments />
            <ComposerTextarea
              className="group-data-[layout=expanded]/composer:min-h-16"
              placeholder={MODE_PLACEHOLDERS[mode] ?? MODE_PLACEHOLDERS.code}
            />
            <ComposerTools>
              <ComposerAddMenu />
              <ComposerSelect
                label="Mode"
                onValueChange={setMode}
                options={MODES}
                shortcut="alt+m"
                value={mode}
              />
            </ComposerTools>
            <ComposerActions>
              <ComposerMeter />
              <ComposerModel
                effort={effort}
                levels={EFFORTS}
                model={model}
                models={MODELS}
                onEffortChange={setEffort}
                onModelChange={setModel}
                onThinkingChange={setThinking}
                recommended="medium"
                thinking={thinking}
              />
              <ComposerDictation onDictate={mockDictate} />
              <ComposerSubmit />
            </ComposerActions>
          </ComposerBody>
          <ComposerFooter>
            <ComposerSelect
              label="Host"
              onValueChange={setHost}
              options={HOSTS}
              value={host}
            />
            {host === "local" ? (
              <ComposerSelect
                heading="Recent workspaces"
                icon={
                  <HugeiconsIcon
                    aria-hidden="true"
                    icon={FolderOpenIcon}
                    strokeWidth={1.8}
                  />
                }
                label="Workspace"
                onValueChange={setFolder}
                options={FOLDERS}
                value={folder}
              />
            ) : (
              <ComposerSelect
                icon={
                  <HugeiconsIcon
                    aria-hidden="true"
                    icon={GitBranchIcon}
                    strokeWidth={1.8}
                  />
                }
                label="Worktree branch"
                onValueChange={setBranch}
                options={BRANCHES}
                value={branch}
              />
            )}
            <ComposerSelect
              label="Permission"
              onValueChange={setPermission}
              options={PERMISSIONS}
              value={permission}
            />
            <ComposerContextUsage
              className="ms-auto"
              limit={spec.limit}
              limits={[
                {
                  label: "Session",
                  used: 0.42,
                  detail: "Resets in 1 hr 12 min",
                },
                {
                  label: "Weekly, all models",
                  used: 0.14,
                  detail: "Resets Tue 8:30 AM",
                },
              ]}
              model={activeModel?.label}
              onCompact={() => {
                setTurnTokens(12_400);
                toast.add({
                  title: "Earlier messages compacted",
                  type: "success",
                });
              }}
              pricing={spec.pricing}
              usage={{
                inputTokens: turnTokens,
                cachedInputTokens: 14_200,
                outputTokens: 4820,
                reasoningTokens: thinking ? 2150 : 0,
              }}
            />
          </ComposerFooter>
        </ComposerInset>
        <ComposerMenu items={MENTION_ITEMS} label="Context" trigger="@" />
        <ComposerMenu items={COMMAND_ITEMS} label="Commands" trigger="/" />
      </Composer>
    </div>
  );
};

const PRELOADED_PASTE = [
  "FAIL apps/daemon/src/transport/ws.test.ts > reconnect cursor replay",
  "Expected seq 42 after burst reconnect, received 41",
  "  at verifyReplayCursor (apps/daemon/src/transport/ws.ts:163:11)",
  "  at processTicksAndRejections (node:internal/process/task_queues:105:5)",
].join("\n");

const createStreamingFiles = (): readonly ComposerFile[] => [
  {
    id: "fixture-file-1",
    file: new File(["export const ok = true;"], "reconnect.patch", {
      type: "text/plain",
    }),
    name: "reconnect.patch",
    size: 4820,
    type: "text/plain",
    state: "done",
  },
  {
    id: "fixture-file-2",
    file: new File([PRELOADED_PASTE], "Pasted text.txt", {
      type: "text/plain",
    }),
    name: "Pasted text.txt",
    size: PRELOADED_PASTE.length,
    type: "text/plain",
    state: "done",
    pasted: { text: PRELOADED_PASTE, lines: 4 },
  },
  {
    id: "fixture-file-3",
    file: new File(
      ["diff --git"],
      "kubernetes-production-rollout-manifest-v2.patch",
      {
        type: "text/plain",
      }
    ),
    name: "kubernetes-production-rollout-manifest-v2.patch",
    size: 18_420,
    type: "text/plain",
    state: "done",
  },
];

const createStreamingQueue = (): readonly ComposerQueuedMessage[] => [
  {
    id: "fixture-queued-1",
    text: "Run pnpm --filter @maltor/ui test after patching the cursor offset",
    files: [],
    mentions: [],
  },
  {
    id: "fixture-queued-2",
    text: "Verify narrow split-pane truncation and summarize the diff for review",
    files: [],
    mentions: [],
  },
];

const AttachmentsQueueStreamingCase = () => {
  const [status, setStatus] = useState<ComposerStatus>("streaming");
  const [mode, setMode] = useState("code");
  const [model, setModel] = useState("opus-4.6");
  const [effort, setEffort] = useState("high");
  const [host, setHost] = useState("local");
  const [folder, setFolder] = useState("~/Developer/MaltorAI/Maltor");
  const [branch, setBranch] = useState("feat/desktop-feel");
  const [permission, setPermission] = useState("auto-edit");
  const [usedTokens, setUsedTokens] = useState(172_000);
  const preloadedFiles = useMemo(() => createStreamingFiles(), []);
  const preloadedQueue = useMemo(() => createStreamingQueue(), []);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3">
      <div className="text-muted-foreground flex items-center justify-between gap-2 text-xs">
        <span>
          Streaming turn active — queued follow-up sits inside the top recessed
          tray lip, and context ring is at 86% with Compact ready.
        </span>
        <Button
          onClick={() => {
            setStatus((current) =>
              current === "streaming" ? "ready" : "streaming"
            );
          }}
          shape="pill"
          size="xs"
          type="button"
          variant="outline"
        >
          {status === "streaming" ? "Simulate Ready" : "Simulate Streaming"}
        </Button>
      </div>
      <Composer
        defaultFiles={preloadedFiles}
        defaultMentions={[
          {
            id: "apps/daemon/src/transport/ws.ts",
            label: "ws.ts",
            icon: (
              <HugeiconsIcon
                aria-hidden="true"
                icon={File01Icon}
                strokeWidth={1.8}
              />
            ),
          },
          {
            id: "specs/DESIGN.md",
            label: "DESIGN.md",
            icon: (
              <HugeiconsIcon
                aria-hidden="true"
                icon={File02Icon}
                strokeWidth={1.8}
              />
            ),
          },
          {
            id: "symbol:HostConnectionPool",
            label: "HostConnectionPool",
            icon: (
              <HugeiconsIcon
                aria-hidden="true"
                icon={SourceCodeIcon}
                strokeWidth={1.8}
              />
            ),
          },
        ]}
        defaultQueue={preloadedQueue}
        layout="expanded"
        onStop={() => {
          setStatus("ready");
          toast.add({
            title: "Stopped current run; next queued item ready",
            type: "info",
          });
        }}
        onSubmit={(message) => {
          releaseComposerFiles(message.files);
          toast.add({
            title: `Delivered: ${message.text || "Attachments"}`,
            type: "success",
          });
        }}
        status={status}
      >
        <ComposerInset>
          <ComposerQueue />
          <ComposerBody>
            <ComposerAttachments />
            <ComposerTextarea
              className="group-data-[layout=expanded]/composer:min-h-16"
              placeholder="Queue a follow-up while the agent streams…"
            />
            <ComposerTools>
              <ComposerAddMenu />
              <ComposerSelect
                label="Mode"
                onValueChange={setMode}
                options={MODES}
                value={mode}
              />
            </ComposerTools>
            <ComposerActions>
              <ComposerModel
                effort={effort}
                levels={EFFORTS}
                model={model}
                models={MODELS}
                onEffortChange={setEffort}
                onModelChange={setModel}
                recommended="medium"
              />
              <ComposerDictation onDictate={mockDictate} shortcut={false} />
              <ComposerSubmit />
            </ComposerActions>
          </ComposerBody>
          <ComposerFooter>
            <ComposerSelect
              label="Host"
              onValueChange={setHost}
              options={HOSTS}
              value={host}
            />
            {host === "local" ? (
              <ComposerSelect
                heading="Recent workspaces"
                icon={
                  <HugeiconsIcon
                    aria-hidden="true"
                    icon={FolderOpenIcon}
                    strokeWidth={1.8}
                  />
                }
                label="Workspace"
                onValueChange={setFolder}
                options={FOLDERS}
                value={folder}
              />
            ) : (
              <ComposerSelect
                icon={
                  <HugeiconsIcon
                    aria-hidden="true"
                    icon={GitBranchIcon}
                    strokeWidth={1.8}
                  />
                }
                label="Worktree branch"
                onValueChange={setBranch}
                options={BRANCHES}
                value={branch}
              />
            )}
            <ComposerSelect
              label="Permission"
              onValueChange={setPermission}
              options={PERMISSIONS}
              value={permission}
            />
            <ComposerContextUsage
              className="ms-auto"
              limit={200_000}
              model="Claude Opus 4.6"
              onCompact={() => {
                setUsedTokens(24_000);
                toast.add({
                  title: "Compacted context down to 12%",
                  type: "success",
                });
              }}
              pricing={{ input: 15, cachedInput: 1.5, output: 75 }}
              usage={{
                inputTokens: usedTokens - 18_000,
                cachedInputTokens: 64_000,
                outputTokens: 18_000,
                reasoningTokens: 7400,
              }}
            />
          </ComposerFooter>
        </ComposerInset>
        <ComposerMenu items={MENTION_ITEMS} label="Context" trigger="@" />
        <ComposerMenu items={COMMAND_ITEMS} label="Commands" trigger="/" />
      </Composer>
    </div>
  );
};

const createUploadStateFiles = (): readonly ComposerFile[] => [
  {
    id: "fixture-uploading-1",
    file: new File(["{}"], "trace-capture.json", {
      type: "application/json",
    }),
    name: "trace-capture.json",
    size: 245_760,
    type: "application/json",
    state: "uploading",
    progress: 65,
  },
  {
    id: "fixture-error-1",
    file: new File(["stack trace"], "daemon-crash.log", {
      type: "text/plain",
    }),
    name: "daemon-crash.log",
    size: 18_420,
    type: "text/plain",
    state: "error",
    error: "Network interrupted",
    retryable: true,
  },
];

const PermissionWarningAndUploadStatesCase = () => {
  const [mode, setMode] = useState("code");
  const [model, setModel] = useState("sonnet-4.6");
  const [effort, setEffort] = useState("medium");
  const [host, setHost] = useState("cloud");
  const [folder, setFolder] = useState("~/Developer/MaltorAI/Maltor");
  const [branch, setBranch] = useState("feat/desktop-feel");
  const [permission, setPermission] = useState("full-access");
  const uploadFiles = useMemo(() => createUploadStateFiles(), []);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3">
      <div className="text-muted-foreground flex items-center justify-between gap-2 text-xs">
        <span>
          Full-access warning tone in footer, uploading hairline progress bar
          (65%), and retryable error capsule blocking submit with an explanatory
          tooltip.
        </span>
      </div>
      <Composer
        defaultFiles={uploadFiles}
        layout="expanded"
        onSubmit={(message) => {
          releaseComposerFiles(message.files);
          toast.add({
            title: `Sent with ${message.files.length} file(s)`,
            type: "success",
          });
        }}
        upload={mockUpload}
      >
        <ComposerInset>
          <ComposerQueue />
          <ComposerBody>
            <ComposerAttachments />
            <ComposerTextarea
              className="group-data-[layout=expanded]/composer:min-h-16"
              placeholder="Describe a change, @mention a file, or type / for commands…"
            />
            <ComposerTools>
              <ComposerAddMenu />
              <ComposerSelect
                label="Mode"
                onValueChange={setMode}
                options={MODES}
                value={mode}
              />
            </ComposerTools>
            <ComposerActions>
              <ComposerModel
                effort={effort}
                levels={EFFORTS}
                model={model}
                models={MODELS}
                onEffortChange={setEffort}
                onModelChange={setModel}
                recommended="medium"
              />
              <ComposerDictation onDictate={mockDictate} shortcut={false} />
              <ComposerSubmit />
            </ComposerActions>
          </ComposerBody>
          <ComposerFooter>
            <ComposerSelect
              label="Host"
              onValueChange={setHost}
              options={HOSTS}
              value={host}
            />
            {host === "local" ? (
              <ComposerSelect
                heading="Recent workspaces"
                icon={
                  <HugeiconsIcon
                    aria-hidden="true"
                    icon={FolderOpenIcon}
                    strokeWidth={1.8}
                  />
                }
                label="Workspace"
                onValueChange={setFolder}
                options={FOLDERS}
                value={folder}
              />
            ) : (
              <ComposerSelect
                icon={
                  <HugeiconsIcon
                    aria-hidden="true"
                    icon={GitBranchIcon}
                    strokeWidth={1.8}
                  />
                }
                label="Worktree branch"
                onValueChange={setBranch}
                options={BRANCHES}
                value={branch}
              />
            )}
            <ComposerSelect
              label="Permission"
              onValueChange={setPermission}
              options={PERMISSIONS}
              value={permission}
            />
            <ComposerContextUsage
              className="ms-auto"
              limit={200_000}
              model="Claude Sonnet 4.6"
              pricing={DEFAULT_SPEC.pricing}
              usage={{
                inputTokens: 54_000,
                cachedInputTokens: 18_000,
                outputTokens: 14_000,
                reasoningTokens: 3200,
              }}
            />
          </ComposerFooter>
        </ComposerInset>
        <ComposerMenu items={MENTION_ITEMS} label="Context" trigger="@" />
        <ComposerMenu items={COMMAND_ITEMS} label="Commands" trigger="/" />
      </Composer>
    </div>
  );
};

export default {
  "ADE Composer": () => <AdeComposerCase />,
  "Attachments, Queue & Streaming": () => <AttachmentsQueueStreamingCase />,
  "Permission Warning & Upload States": () => (
    <PermissionWarningAndUploadStatesCase />
  ),
};
