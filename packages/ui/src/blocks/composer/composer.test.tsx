// @vitest-environment happy-dom

import { TooltipProvider } from "@maltor/ui/components/ui/tooltip";
import { MotionProvider } from "@maltor/ui/motion/provider";
import type { ReactNode } from "react";
import { act, useState } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  ComposerFile,
  ComposerMenuItem,
  ComposerMessage,
  ComposerOption,
  ComposerStatus,
  ComposerUpload,
} from "./composer";
import {
  Composer,
  ComposerActions,
  ComposerAddMenu,
  ComposerAttachments,
  ComposerBody,
  ComposerContextUsage,
  ComposerDictation,
  ComposerEffort,
  ComposerEffortSlider,
  ComposerFooter,
  ComposerInset,
  ComposerMenu,
  ComposerMeta,
  ComposerMeter,
  ComposerModel,
  ComposerModelSelect,
  ComposerQueue,
  ComposerSelect,
  ComposerSubmit,
  ComposerTextarea,
  ComposerTool,
  ComposerTools,
  EffortFill,
  filterItems,
  formatCost,
  formatTokens,
  getTokenBreakdown,
  haptic,
  HotkeyKbd,
  setHapticHandler,
  UploadError,
  useComposer,
  useComposerFiles,
} from "./composer";
import { findTrigger, isPlatformMod } from "./text";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const requireEl = (root: ParentNode, selector: string): HTMLElement => {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLElement)) {
    throw new TypeError(`Expected HTMLElement matching "${selector}"`);
  }
  return el;
};

const requireTextarea = (root: ParentNode): HTMLTextAreaElement => {
  const el = root.querySelector('[data-slot="composer-textarea"]');
  if (!(el instanceof HTMLTextAreaElement)) {
    throw new TypeError("Expected ComposerTextarea element");
  }
  return el;
};

const setTextareaValue = (
  textarea: HTMLTextAreaElement,
  value: string
): void => {
  const descriptor = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    "value"
  );
  descriptor?.set?.call(textarea, value);
  textarea.setSelectionRange(value.length, value.length);
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
};

const dispatchKey = (
  target: EventTarget,
  key: string,
  init: KeyboardEventInit = {}
): KeyboardEvent => {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  target.dispatchEvent(event);
  return event;
};

const Providers = ({ children }: { readonly children: ReactNode }) => (
  <MotionProvider>
    <TooltipProvider delay={0}>{children}</TooltipProvider>
  </MotionProvider>
);

const FILE_ITEMS: readonly ComposerMenuItem[] = [
  {
    value: "src/search.ts",
    label: "search.ts",
    hint: "src",
    group: "Files",
  },
  {
    value: "src/session.ts",
    label: "session.ts",
    hint: "src",
    group: "Files",
  },
  {
    value: "symbol:searchIndex",
    label: "searchIndex",
    hint: "fn",
    group: "Symbols",
  },
];

const SLASH_ITEMS: readonly ComposerMenuItem[] = [
  { value: "explain", label: "explain", description: "Explain code" },
  { value: "fix", label: "fix", description: "Fix a bug" },
];

const PERMISSION_OPTIONS: readonly ComposerOption[] = [
  { value: "ask", label: "Ask before edits" },
  { value: "full-access", label: "Full access", tone: "warning" },
  { value: "danger", label: "Unrestricted", tone: "destructive" },
];

const ContextProbe = () => {
  const ctx = useComposer("ContextProbe");
  const localFiles = useComposerFiles({});
  return (
    <span data-testid="context-probe">
      {ctx.status}:{localFiles.files.length}
    </span>
  );
};

const renderSubmitComposer = (
  targetRoot: Root,
  defaultFiles?: readonly ComposerFile[]
) => {
  act(() => {
    targetRoot.render(
      <Providers>
        <Composer
          defaultFiles={defaultFiles}
          key={defaultFiles === undefined ? "empty" : "files"}
          onSubmit={() => {
            // Unused in tooltip visibility test.
          }}
        >
          <ComposerBody>
            <ComposerAttachments />
            <ComposerTextarea />
            <ComposerActions>
              <ComposerSubmit />
            </ComposerActions>
          </ComposerBody>
        </Composer>
      </Providers>
    );
  });
};

describe("Composer block", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    delete document.documentElement.dataset.platform;
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    delete document.documentElement.dataset.platform;
    setHapticHandler(null);
    vi.restoreAllMocks();
  });

  it("defaults to expanded layout, submits on Enter, guards Shift/IME Enter, and keeps Tier-1 ambient focus + text-sm", () => {
    const submitted: ComposerMessage[] = [];

    act(() => {
      root.render(
        <Providers>
          <Composer
            onSubmit={(message) => {
              submitted.push(message);
            }}
          >
            <ComposerInset>
              <ComposerBody>
                <ComposerTextarea />
                <ComposerActions>
                  <ComposerSubmit />
                </ComposerActions>
              </ComposerBody>
            </ComposerInset>
          </Composer>
        </Providers>
      );
    });

    const body = requireEl(container, '[data-slot="composer-body"]');
    const textarea = requireTextarea(container);
    const defaultLayout = body.dataset.layout;

    act(() => {
      setTextareaValue(textarea, "Hello composer");
    });

    // Shift+Enter should not submit.
    act(() => {
      dispatchKey(textarea, "Enter", { shiftKey: true });
    });

    // IME composition Enter should not submit.
    act(() => {
      dispatchKey(textarea, "Enter", { isComposing: true });
    });
    const afterGuardedEnters = submitted.length;

    // Plain Enter submits and resets input.
    act(() => {
      dispatchKey(textarea, "Enter");
    });

    expect({
      defaultLayout,
      afterGuardedEnters,
      bodyFocusTier: body.dataset.focusTier,
      textareaFocusTier: textarea.dataset.focusTier,
      usesDesktopTextSm:
        textarea.className.includes("text-sm") &&
        !textarea.className.includes("text-base"),
      noBackdropBlur: !container.innerHTML.includes("backdrop-blur"),
      noCursorPointer: !container.innerHTML.includes("cursor-pointer"),
      submittedTexts: submitted.map((entry) => entry.text),
      clearedValue: textarea.value,
    }).toStrictEqual({
      defaultLayout: "expanded",
      afterGuardedEnters: 0,
      bodyFocusTier: "ambient",
      textareaFocusTier: "ambient",
      usesDesktopTextSm: true,
      noBackdropBlur: true,
      noCursorPointer: true,
      submittedTexts: ["Hello composer"],
      clearedValue: "",
    });
  });

  it("omits tooltip on empty inactive Submit and enables tooltip when active or blocked", () => {
    renderSubmitComposer(root);
    const emptySubmit = requireEl(container, '[data-slot="composer-submit"]');
    act(() => {
      emptySubmit.focus();
    });
    const emptyTooltipCount = document.body.querySelectorAll(
      '[data-slot="tooltip-content"]'
    ).length;
    const emptyAriaDisabled = emptySubmit.getAttribute("aria-disabled");

    // Typing makes Submit active and wraps it in Tooltip.
    const textarea = requireTextarea(container);
    act(() => {
      setTextareaValue(textarea, "Ship it");
    });
    const activeSubmit = requireEl(container, '[data-slot="composer-submit"]');
    act(() => {
      activeSubmit.focus();
    });
    const activeTooltipText =
      document.body.querySelector('[data-slot="tooltip-content"]')
        ?.textContent ?? "";

    // Uploading file blocks Submit and exposes the blocked reason tooltip.
    renderSubmitComposer(root, [
      {
        id: "up-1",
        file: new File(["{}"], "trace.json", { type: "application/json" }),
        name: "trace.json",
        size: 120,
        type: "application/json",
        state: "uploading",
        progress: 65,
      },
    ]);
    const blockedSubmit = requireEl(container, '[data-slot="composer-submit"]');
    act(() => {
      blockedSubmit.focus();
    });
    const blockedTooltipText =
      document.body.querySelector('[data-slot="tooltip-content"]')
        ?.textContent ?? "";
    const progressEl = container.querySelector(
      '[data-slot="attachment-progress"][role="progressbar"]'
    );

    expect({
      emptyTooltipCount,
      emptyAriaDisabled,
      activeTooltipStartsWithSend: activeTooltipText.startsWith("Send"),
      blockedTooltipText,
      progressValueNow: progressEl?.getAttribute("aria-valuenow"),
    }).toStrictEqual({
      emptyTooltipCount: 0,
      emptyAriaDisabled: "true",
      activeTooltipStartsWithSend: true,
      blockedTooltipText: "Waiting for files to finish uploading",
      progressValueNow: "65",
    });
  });

  it("morphs layout from compact to expanded on multiline input when layout=auto", () => {
    act(() => {
      root.render(
        <Providers>
          <Composer
            layout="auto"
            onSubmit={() => {
              // Unused in layout morph test.
            }}
          >
            <ComposerBody>
              <ComposerTextarea />
            </ComposerBody>
          </Composer>
        </Providers>
      );
    });

    const body = requireEl(container, '[data-slot="composer-body"]');
    const textarea = requireTextarea(container);
    const initialLayout = body.dataset.layout;

    act(() => {
      setTextareaValue(textarea, "Line 1\nLine 2");
    });
    const multilineLayout = body.dataset.layout;

    act(() => {
      setTextareaValue(textarea, "");
    });
    const clearedLayout = body.dataset.layout;

    expect({ initialLayout, multilineLayout, clearedLayout }).toStrictEqual({
      initialLayout: "compact",
      multilineLayout: "expanded",
      clearedLayout: "compact",
    });
  });

  it("opens, filters, navigates, selects, and dismisses @ mention and / slash menus", () => {
    const selected: string[] = [];

    act(() => {
      root.render(
        <Providers>
          <Composer
            onSubmit={() => {
              // Unused in menu interaction test.
            }}
          >
            <ComposerBody>
              <ComposerAttachments />
              <ComposerTextarea />
            </ComposerBody>
            <ComposerMenu
              items={FILE_ITEMS}
              label="Context"
              onSelect={(item) => {
                selected.push(item.value);
              }}
              trigger="@"
            />
            <ComposerMenu
              items={SLASH_ITEMS}
              label="Commands"
              onSelect={(item) => {
                selected.push(item.value);
              }}
              trigger="/"
            />
          </Composer>
        </Providers>
      );
    });

    const textarea = requireTextarea(container);

    act(() => {
      textarea.focus();
      setTextareaValue(textarea, "Check @se");
    });

    const menu = document.body.querySelector('[data-slot="composer-menu"]');
    const optionsAfterFilter =
      menu?.querySelectorAll('[role="option"]').length ?? 0;
    const groupsCount = menu?.querySelectorAll('[role="group"]').length ?? 0;

    act(() => {
      dispatchKey(textarea, "ArrowDown");
    });
    const activeOptionText =
      document.body.querySelector('[role="option"][aria-selected="true"]')
        ?.textContent ?? "";

    act(() => {
      dispatchKey(textarea, "Enter");
    });
    const hasMentionChip =
      container.querySelector('[data-slot="composer-attachments"]')
        ?.textContent ?? "";

    act(() => {
      setTextareaValue(textarea, "/ex");
    });
    const slashOpenBeforeEsc =
      document.body.querySelector('[data-slot="composer-menu"]') !== null;

    act(() => {
      dispatchKey(textarea, "Escape");
    });
    const slashOpenAfterEsc =
      document.body.querySelector('[data-slot="composer-menu"]') !== null;

    const midSentenceTrigger = findTrigger("hello /ex", 9, ["/"]);

    expect({
      optionsAfterFilter,
      groupsCount,
      activeOptionText,
      selected,
      hasMentionChip,
      slashOpenBeforeEsc,
      slashOpenAfterEsc,
      midSentenceTrigger,
    }).toStrictEqual({
      optionsAfterFilter: 3,
      groupsCount: 2,
      activeOptionText: "session.tssrc",
      selected: ["src/session.ts"],
      hasMentionChip: "session.ts",
      slashOpenBeforeEsc: true,
      slashOpenAfterEsc: false,
      midSentenceTrigger: null,
    });
  });

  it("validates attachments, retries failed uploads via UploadError, and removes files cleanly", async () => {
    const rejected: string[] = [];
    let attempt = 0;

    const upload = vi.fn<ComposerUpload>(async (file: File) => {
      await Promise.resolve();
      attempt += 1;
      if (attempt === 1) {
        throw new UploadError("Transient network failure", { retryable: true });
      }
      return { uploaded: file.name };
    });

    act(() => {
      root.render(
        <Providers>
          <Composer
            accept=".ts,.txt"
            maxFileSize={100}
            maxFiles={2}
            onReject={(file, reason) => {
              rejected.push(`${file.name}:${reason}`);
            }}
            onSubmit={() => {
              // Unused in attachment lifecycle test.
            }}
            upload={upload}
          >
            <ComposerBody>
              <ComposerAttachments />
              <ComposerTools>
                <ComposerAddMenu />
              </ComposerTools>
              <ComposerTextarea />
              <ComposerActions>
                <ComposerSubmit />
              </ComposerActions>
            </ComposerBody>
          </Composer>
        </Providers>
      );
    });

    const fileInput = container.querySelector('input[type="file"]');
    if (!(fileInput instanceof HTMLInputElement)) {
      throw new TypeError("Expected hidden file input");
    }

    const validFile = new File(["const x = 1;"], "ok.ts", {
      type: "text/plain",
    });
    const invalidFile = new File(["bin"], "bad.exe", {
      type: "application/octet-stream",
    });

    await act(async () => {
      Object.defineProperty(fileInput, "files", {
        configurable: true,
        value: [validFile, invalidFile],
      });
      fileInput.dispatchEvent(new Event("change", { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    const retryButton = container.querySelector(
      'button[aria-label="Retry ok.ts"]'
    );
    const hasRetryBeforeClick = retryButton instanceof HTMLButtonElement;

    await act(async () => {
      if (retryButton instanceof HTMLButtonElement) {
        retryButton.click();
      }
      await Promise.resolve();
      await Promise.resolve();
    });

    const hasRetryAfterSuccess =
      container.querySelector('button[aria-label="Retry ok.ts"]') !== null;

    act(() => {
      requireEl(container, 'button[aria-label="Remove ok.ts"]').click();
    });
    const remainingAttachments = container.querySelectorAll(
      '[data-slot="attachment"]'
    ).length;

    expect({
      rejected,
      uploadCalls: upload.mock.calls.length,
      hasRetryBeforeClick,
      hasRetryAfterSuccess,
      remainingAttachments,
    }).toStrictEqual({
      rejected: ["bad.exe:This file type isn’t supported"],
      uploadCalls: 2,
      hasRetryBeforeClick: true,
      hasRetryAfterSuccess: false,
      remainingAttachments: 1,
    });
  });

  it("renders ComposerQueue inside ComposerInset above ComposerBody, supports Edit/Remove, and drains when ready", () => {
    vi.useFakeTimers();
    const submitted: string[] = [];
    const stopped = vi.fn<() => void>();

    const Harness = () => {
      const [status, setStatus] = useState<ComposerStatus>("streaming");
      return (
        <Providers>
          <button
            data-testid="finish-stream"
            onClick={() => {
              setStatus("ready");
            }}
            type="button"
          >
            Finish
          </button>
          <Composer
            onStop={() => {
              stopped();
              setStatus("ready");
            }}
            onSubmit={(message) => {
              submitted.push(message.text);
            }}
            status={status}
          >
            <ComposerInset>
              <ComposerQueue />
              <ComposerBody>
                <ComposerTextarea />
                <ComposerActions>
                  <ComposerSubmit />
                </ComposerActions>
              </ComposerBody>
            </ComposerInset>
          </Composer>
        </Providers>
      );
    };

    try {
      act(() => {
        root.render(<Harness />);
      });

      const submitBtn = requireEl(container, '[data-slot="composer-submit"]');
      const initialMode = submitBtn.dataset.mode;
      const idleStopIsRed = submitBtn.className.includes("text-destructive");
      const textarea = requireTextarea(container);

      act(() => {
        setTextareaValue(textarea, "First queued");
      });
      const companionStopBtn = container.querySelector(
        '[data-slot="composer-stop"]'
      );
      const companionStopIsRed =
        companionStopBtn?.className.includes("text-destructive") ?? false;
      act(() => {
        dispatchKey(textarea, "Enter");
      });
      act(() => {
        setTextareaValue(textarea, "Second queued");
      });
      act(() => {
        dispatchKey(textarea, "Enter");
      });

      const inset = requireEl(container, '[data-slot="composer-inset"]');
      const queue = requireEl(container, '[data-slot="composer-queue"]');
      const body = requireEl(container, '[data-slot="composer-body"]');
      const queueInsideInsetAboveBody =
        queue.parentElement === inset && queue.nextElementSibling === body;
      const queuedCountAfterAdd = queue.querySelectorAll("li").length;

      const removeButtons = container.querySelectorAll(
        'button[aria-label="Remove from queue"]'
      );
      act(() => {
        const [, secondRemove] = removeButtons;
        if (secondRemove instanceof HTMLButtonElement) {
          secondRemove.click();
        }
      });
      const queuedCountAfterRemove = container.querySelectorAll(
        '[data-slot="composer-queue"] li'
      ).length;

      act(() => {
        requireEl(
          container,
          'button[aria-label="Edit queued message"]'
        ).click();
      });
      const editedDraft = textarea.value;

      act(() => {
        dispatchKey(textarea, "Enter");
      });

      act(() => {
        requireEl(container, '[data-testid="finish-stream"]').click();
      });
      act(() => {
        vi.advanceTimersByTime(10);
      });

      expect({
        initialMode,
        idleStopIsRed,
        companionStopIsRed,
        queueInsideInsetAboveBody,
        queuedCountAfterAdd,
        queuedCountAfterRemove,
        editedDraft,
        submitted,
      }).toStrictEqual({
        initialMode: "stop",
        idleStopIsRed: true,
        companionStopIsRed: true,
        queueInsideInsetAboveBody: true,
        queuedCountAfterAdd: 2,
        queuedCountAfterRemove: 1,
        editedDraft: "First queued",
        submitted: ["First queued"],
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("supports ComposerSelect warning/destructive tones and ComposerDictation hide-by-default vs onDictate", async () => {
    let resolveDictation: ((text: string) => void) | null = null;
    let aborted = false;

    const onDictate = vi.fn<(signal: AbortSignal) => Promise<string>>(
      async (signal) =>
        // oxlint-disable-next-line promise/avoid-new -- Controlled promise for deterministic dictation test assertions.
        await new Promise((resolve, reject) => {
          resolveDictation = resolve;
          signal.addEventListener("abort", () => {
            aborted = true;
            reject(new DOMException("Aborted", "AbortError"));
          });
        })
    );

    const Harness = () => {
      const [permission, setPermission] = useState("full-access");
      return (
        <Providers>
          <Composer
            onSubmit={() => {
              // Unused in dictation and tone test.
            }}
          >
            <ComposerInset>
              <ComposerBody>
                <ComposerTextarea />
                <ComposerActions>
                  <ComposerDictation />
                  <ComposerDictation onDictate={onDictate} />
                </ComposerActions>
              </ComposerBody>
              <ComposerFooter>
                <ComposerSelect
                  label="Permission"
                  onValueChange={setPermission}
                  options={PERMISSION_OPTIONS}
                  value={permission}
                />
              </ComposerFooter>
            </ComposerInset>
          </Composer>
        </Providers>
      );
    };

    act(() => {
      root.render(<Harness />);
    });

    const permissionTrigger = requireEl(
      container,
      'button[aria-label="Permission: Full access"]'
    );
    const micButtons = container.querySelectorAll(
      'button[aria-label="Voice input"]'
    );
    const hiddenByDefaultCount = micButtons.length;

    // Start onDictate -> opens dictation bar and inserts transcript on resolve.
    act(() => {
      const [activeMic] = micButtons;
      if (activeMic instanceof HTMLButtonElement) {
        activeMic.click();
      }
    });
    const recordingBarVisible =
      container.querySelector('fieldset[aria-label="Dictation"]') !== null;

    await act(async () => {
      resolveDictation?.("Patched ws reconnect cursor");
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    const insertedText = requireTextarea(container).value;

    // Start again and cancel via Cancel button -> aborts AbortSignal cleanly.
    act(() => {
      requireEl(container, 'button[aria-label="Voice input"]').click();
    });
    act(() => {
      requireEl(container, 'button[aria-label="Cancel dictation"]').click();
    });
    const recordingBarAfterCancel =
      container.querySelector('fieldset[aria-label="Dictation"]') !== null;

    expect({
      permissionTone: permissionTrigger.dataset.tone,
      hasWarningTextClass: permissionTrigger.className.includes(
        "text-warning-foreground"
      ),
      hiddenByDefaultCount,
      recordingBarVisible,
      insertedText,
      aborted,
      recordingBarAfterCancel,
    }).toStrictEqual({
      permissionTone: "warning",
      hasWarningTextClass: true,
      hiddenByDefaultCount: 1,
      recordingBarVisible: true,
      insertedText: "Patched ws reconnect cursor",
      aborted: true,
      recordingBarAfterCancel: false,
    });
  });

  it("enforces strict single-platform modifier checks and OS-specific HotkeyKbd labels", () => {
    const submitted: string[] = [];

    const renderWithPlatform = (platform: "macos" | "win32") => {
      document.documentElement.dataset.platform = platform;
      act(() => {
        root.render(
          <Providers>
            <div data-testid="hotkey-display">
              <HotkeyKbd keys="mod+enter" />
            </div>
            <Composer
              onSubmit={(message) => {
                submitted.push(`${platform}:${message.text}`);
              }}
              submitOn="mod+enter"
            >
              <ComposerBody>
                <ComposerTextarea />
              </ComposerBody>
            </Composer>
          </Providers>
        );
      });
    };

    renderWithPlatform("macos");
    const macKbd = requireEl(
      container,
      '[data-testid="hotkey-display"]'
    ).textContent;
    const macModCheck = {
      cmdOnly: isPlatformMod({ metaKey: true, ctrlKey: false }),
      ctrlOnly: isPlatformMod({ metaKey: false, ctrlKey: true }),
    };
    const macTextarea = requireTextarea(container);
    act(() => {
      setTextareaValue(macTextarea, "mac msg");
    });
    act(() => {
      dispatchKey(macTextarea, "Enter", { ctrlKey: true, metaKey: false });
    });
    const submittedAfterMacCtrl = [...submitted];
    act(() => {
      dispatchKey(macTextarea, "Enter", { metaKey: true, ctrlKey: false });
    });

    renderWithPlatform("win32");
    const winKbd = requireEl(
      container,
      '[data-testid="hotkey-display"]'
    ).textContent;
    const winModCheck = {
      ctrlOnly: isPlatformMod({ metaKey: false, ctrlKey: true }),
      metaOnly: isPlatformMod({ metaKey: true, ctrlKey: false }),
    };
    const winTextarea = requireTextarea(container);
    act(() => {
      setTextareaValue(winTextarea, "win msg");
    });
    act(() => {
      dispatchKey(winTextarea, "Enter", { metaKey: true, ctrlKey: false });
    });
    const submittedAfterWinMeta = [...submitted];
    act(() => {
      dispatchKey(winTextarea, "Enter", { ctrlKey: true, metaKey: false });
    });

    expect({
      macKbd,
      macModCheck,
      submittedAfterMacCtrl,
      winKbd,
      winModCheck,
      submittedAfterWinMeta,
      submitted,
    }).toStrictEqual({
      macKbd: "⌘↵",
      macModCheck: { cmdOnly: true, ctrlOnly: false },
      submittedAfterMacCtrl: [],
      winKbd: "CtrlEnter",
      winModCheck: { ctrlOnly: true, metaOnly: false },
      submittedAfterWinMeta: ["macos:mac msg"],
      submitted: ["macos:mac msg", "win32:win msg"],
    });
  });

  it("renders auxiliary controls, haptics, and computes token/filter helpers", () => {
    const hapticsLog: string[] = [];
    setHapticHandler((kind, intensity) => {
      hapticsLog.push(`${kind}:${intensity}`);
    });
    haptic("tick", 0.5);

    act(() => {
      root.render(
        <Providers>
          <Composer
            defaultValue="123456789"
            maxLength={10}
            onSubmit={() => {
              // Unused in controls snapshot test.
            }}
          >
            <ComposerBody>
              <ComposerTools>
                <ComposerTool
                  icon={<span aria-hidden="true">*</span>}
                  onRemove={() => {
                    // Controlled no-op.
                  }}
                >
                  Patch
                </ComposerTool>
              </ComposerTools>
              <ComposerTextarea />
              <ComposerActions>
                <ComposerMeter showAt={0.5} />
                <ComposerModelSelect
                  models={[{ value: "sonnet", label: "Claude Sonnet" }]}
                  onValueChange={() => {
                    // Controlled no-op.
                  }}
                  value="sonnet"
                />
                <ComposerEffort
                  levels={[
                    { value: "low", label: "Low" },
                    { value: "medium", label: "Medium" },
                  ]}
                  onValueChange={() => {
                    // Controlled no-op.
                  }}
                  value="medium"
                />
                <ComposerModel
                  effort="medium"
                  levels={[
                    { value: "low", label: "Low" },
                    { value: "medium", label: "Medium" },
                  ]}
                  model="sonnet"
                  models={[{ value: "sonnet", label: "Claude Sonnet" }]}
                  onEffortChange={() => {
                    // Controlled no-op.
                  }}
                  onModelChange={() => {
                    // Controlled no-op.
                  }}
                />
                <ComposerDictation unavailableMode="disable" />
              </ComposerActions>
            </ComposerBody>
            <ComposerMeta>
              <ComposerContextUsage
                limit={200_000}
                model="Claude Sonnet"
                pricing={{ input: 3, cachedInput: 0.3, output: 15 }}
                usage={{
                  inputTokens: 50_000,
                  cachedInputTokens: 20_000,
                  outputTokens: 5000,
                  reasoningTokens: 1000,
                }}
              />
              <ContextProbe />
            </ComposerMeta>
          </Composer>
          <ComposerEffortSlider
            levels={[
              { value: "low", label: "Low" },
              { value: "high", label: "High" },
            ]}
            onValueChange={() => {
              // Controlled no-op.
            }}
            value="high"
          />
          <EffortFill level={0.5} />
        </Providers>
      );
    });

    const contextButton = requireEl(
      container,
      'button[aria-label="28% of context used"]'
    );
    const disabledDictationButtons = container.querySelectorAll(
      'button[aria-label="Voice dictation is unavailable in this environment"][disabled]'
    ).length;
    const probeText = requireEl(
      container,
      '[data-testid="context-probe"]'
    ).textContent;

    expect({
      hapticsLog,
      probeText,
      contextAriaLabel: contextButton.getAttribute("aria-label"),
      disabledDictationButtons,
      hasEffortFillSlot:
        container.querySelector('[data-slot="composer-effort-fill"]') !== null,
      formattedTokens: [
        formatTokens(850),
        formatTokens(14_200),
        formatTokens(1_500_000),
      ],
      formattedCosts: [formatCost(0), formatCost(5e-5), formatCost(1.234)],
      breakdown: getTokenBreakdown({
        inputTokens: 50_000,
        cachedInputTokens: 20_000,
        outputTokens: 5000,
        reasoningTokens: 1000,
      }),
      filteredValues: filterItems(FILE_ITEMS, "search", 5).map(
        (item) => item.value
      ),
    }).toStrictEqual({
      hapticsLog: ["tick:0.5"],
      probeText: "ready:0",
      contextAriaLabel: "28% of context used",
      disabledDictationButtons: 1,
      hasEffortFillSlot: true,
      formattedTokens: ["850", "14.2k", "1.5M"],
      formattedCosts: ["$0.00", "<$0.0001", "$1.23"],
      breakdown: {
        input: 30_000,
        cached: 20_000,
        output: 4000,
        reasoning: 1000,
      },
      filteredValues: ["src/search.ts", "symbol:searchIndex"],
    });
  });
});
