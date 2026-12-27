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
  releaseComposerFiles,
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

const noopStub = (): void => {
  // Unused stub method for mocked browser APIs.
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

  it("guards WebKit IME keys in open menus, supports pointer click selection, hides duplicate group heading, and anchors downward menus below ComposerInset", () => {
    const selected: string[] = [];

    act(() => {
      root.render(
        <Providers>
          <Composer
            onSubmit={() => {
              // Unused in menu IME and positioning test.
            }}
          >
            <ComposerInset>
              <ComposerBody>
                <ComposerAttachments />
                <ComposerTextarea />
              </ComposerBody>
              <ComposerFooter>
                <span>Footer control</span>
              </ComposerFooter>
            </ComposerInset>
            <ComposerMenu
              items={FILE_ITEMS}
              label="Context"
              onSelect={(item) => {
                selected.push(item.value);
              }}
              trigger="@"
            />
          </Composer>
        </Providers>
      );
    });

    const inset = requireEl(container, '[data-slot="composer-inset"]');
    const textarea = requireTextarea(container);

    // Position the composer near the top of the viewport so the menu must open downward.
    vi.spyOn(inset, "getBoundingClientRect").mockReturnValue(
      new DOMRect(20, 40, 600, 180)
    );
    vi.spyOn(textarea, "getBoundingClientRect").mockReturnValue(
      new DOMRect(28, 52, 580, 64)
    );

    act(() => {
      textarea.focus();
      setTextareaValue(textarea, "@se");
    });

    const menu = requireEl(document.body, '[data-slot="composer-menu"]');
    const outerHeading = menu.querySelector(
      `#${CSS.escape(requireEl(menu, '[role="listbox"]').getAttribute("aria-labelledby") ?? "")}`
    );

    // WebKit IME Enter (`keyCode: 229`, `isComposing: false`) and `"Process"` must neither select nor preventDefault.
    const webkitEnter = new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
      isComposing: false,
    });
    Object.defineProperty(webkitEnter, "keyCode", { value: 229 });
    const processArrow = new KeyboardEvent("keydown", {
      key: "Process",
      bubbles: true,
      cancelable: true,
      isComposing: false,
    });

    act(() => {
      textarea.dispatchEvent(webkitEnter);
      textarea.dispatchEvent(processArrow);
    });

    const selectedAfterIme = [...selected];

    // Clicking an option selects it and replaces the inline trigger text.
    const options = menu.querySelectorAll('[role="option"]');
    act(() => {
      const [, secondOption] = options;
      if (secondOption instanceof HTMLElement) {
        secondOption.click();
      }
    });

    expect({
      side: menu.dataset.side,
      menuY: menu.style.getPropertyValue("--menu-y"),
      outerHeadingSrOnly: outerHeading?.className.includes("sr-only") ?? false,
      webkitEnterPrevented: webkitEnter.defaultPrevented,
      processArrowPrevented: processArrow.defaultPrevented,
      selectedAfterIme,
      selectedAfterClick: selected,
      textareaValue: textarea.value,
    }).toStrictEqual({
      side: "bottom",
      menuY: "226px",
      outerHeadingSrOnly: true,
      webkitEnterPrevented: false,
      processArrowPrevented: false,
      selectedAfterIme: [],
      selectedAfterClick: ["src/session.ts"],
      textareaValue: "@session.ts ",
    });
  });

  it("attaches pasted images, converts long pastes into attachments, and accepts form drag-and-drop files", () => {
    act(() => {
      root.render(
        <Providers>
          <Composer
            onSubmit={() => {
              // Unused in paste and drag-drop test.
            }}
            pasteLimit={20}
          >
            <ComposerBody>
              <ComposerAttachments />
              <ComposerTextarea />
            </ComposerBody>
          </Composer>
        </Providers>
      );
    });

    const form = requireEl(container, '[data-slot="composer"]');
    const textarea = requireTextarea(container);

    // Paste an image file.
    const pastedImage = new File(["png-bytes"], "diagram.png", {
      type: "image/png",
    });
    const imagePaste = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(imagePaste, "clipboardData", {
      value: {
        files: [pastedImage],
        getData: () => "",
      },
    });
    act(() => {
      textarea.dispatchEvent(imagePaste);
    });

    // Paste long plain text exceeding pasteLimit=20.
    const longText = "line 1\nline 2\nline 3 exceeding paste limit";
    const textPaste = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(textPaste, "clipboardData", {
      value: {
        files: [],
        getData: (type: string) => (type === "text/plain" ? longText : ""),
      },
    });
    act(() => {
      textarea.dispatchEvent(textPaste);
    });

    // Drag and drop a file onto the composer form.
    const droppedFile = new File(["export {}"], "dropped.ts", {
      type: "text/plain",
    });
    const dropEvent = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(dropEvent, "dataTransfer", {
      value: {
        types: ["Files"],
        files: [droppedFile],
      },
    });
    act(() => {
      form.dispatchEvent(dropEvent);
    });

    const titles = [
      ...container.querySelectorAll('[data-slot="attachment-title"]'),
    ].map((el) => el.textContent);

    expect({
      imagePastePrevented: imagePaste.defaultPrevented,
      textPastePrevented: textPaste.defaultPrevented,
      dropPrevented: dropEvent.defaultPrevented,
      titles,
    }).toStrictEqual({
      imagePastePrevented: true,
      textPastePrevented: true,
      dropPrevented: true,
      titles: ["diagram.png", "Pasted text.txt", "dropped.ts"],
    });
  });

  it("revokes preview blob URLs on remove, releaseComposerFiles after submit, and unmount while aborting in-flight uploads", () => {
    let urlCounter = 0;
    const createdUrls: string[] = [];
    const revokedUrls: string[] = [];
    vi.spyOn(URL, "createObjectURL").mockImplementation(() => {
      urlCounter += 1;
      const url = `blob:composer-test-${urlCounter}`;
      createdUrls.push(url);
      return url;
    });
    vi.spyOn(URL, "revokeObjectURL").mockImplementation((url) => {
      revokedUrls.push(url);
    });

    const submitted: ComposerMessage[] = [];
    const signals: AbortSignal[] = [];
    const pendingUpload: ComposerUpload = async (_file, { signal }) => {
      signals.push(signal);
      // oxlint-disable-next-line promise/avoid-new -- Intentionally unsettled upload to verify unmount abort.
      return await new Promise(() => {
        // Stays pending until aborted on unmount.
      });
    };

    const renderWithUpload = (upload?: ComposerUpload) => {
      act(() => {
        root.render(
          <Providers>
            <Composer
              key={upload === undefined ? "direct" : "uploading"}
              onSubmit={(message) => {
                submitted.push(message);
              }}
              upload={upload}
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

    const attachImages = (names: readonly string[]) => {
      const input = container.querySelector('input[type="file"]');
      if (!(input instanceof HTMLInputElement)) {
        throw new TypeError("Expected hidden file input");
      }
      const files = names.map(
        (name) => new File(["img"], name, { type: "image/png" })
      );
      act(() => {
        Object.defineProperty(input, "files", {
          configurable: true,
          value: files,
        });
        input.dispatchEvent(new Event("change", { bubbles: true }));
      });
    };

    // 1. Remove revokes removed preview; submit keeps sent preview until releaseComposerFiles.
    renderWithUpload();
    attachImages(["remove-me.png", "send-me.png"]);

    act(() => {
      requireEl(container, 'button[aria-label="Remove remove-me.png"]').click();
    });
    const revokedAfterRemove = [...revokedUrls];

    act(() => {
      dispatchKey(requireTextarea(container), "Enter");
    });
    const revokedRightAfterSubmit = [...revokedUrls];

    const [firstSubmitted] = submitted;
    if (firstSubmitted !== undefined) {
      releaseComposerFiles(firstSubmitted.files);
    }
    const revokedAfterRelease = [...revokedUrls];

    // 2. Unmount revokes staged image preview AND aborts in-flight upload controller.
    renderWithUpload(pendingUpload);
    attachImages(["unmount-me.png"]);

    const abortedBeforeUnmount = signals[0]?.aborted ?? false;
    act(() => {
      root.unmount();
    });
    // Recreate root so afterEach unmount stays clean.
    root = createRoot(container);

    expect({
      createdUrls,
      revokedAfterRemove,
      revokedRightAfterSubmit,
      revokedAfterRelease,
      abortedBeforeUnmount,
      abortedAfterUnmount: signals[0]?.aborted ?? false,
      revokedAfterUnmount: revokedUrls,
    }).toStrictEqual({
      createdUrls: [
        "blob:composer-test-1",
        "blob:composer-test-2",
        "blob:composer-test-3",
      ],
      revokedAfterRemove: ["blob:composer-test-1"],
      revokedRightAfterSubmit: ["blob:composer-test-1"],
      revokedAfterRelease: ["blob:composer-test-1", "blob:composer-test-2"],
      abortedBeforeUnmount: false,
      abortedAfterUnmount: true,
      revokedAfterUnmount: [
        "blob:composer-test-1",
        "blob:composer-test-2",
        "blob:composer-test-3",
      ],
    });
  });

  it("releases WebGL resources on shader failure with semantic fallback and stops after one frame under reduced motion", () => {
    const loseContextFailure = vi.fn<() => void>();
    const deleteShaderFailure = vi.fn<() => void>();
    const deleteProgramFailure = vi.fn<() => void>();

    const failingGl = {
      VERTEX_SHADER: 1,
      FRAGMENT_SHADER: 2,
      COMPILE_STATUS: 3,
      LINK_STATUS: 4,
      createShader: () => ({}),
      shaderSource: noopStub,
      compileShader: noopStub,
      getShaderParameter: () => false,
      deleteShader: deleteShaderFailure,
      createProgram: () => ({}),
      deleteProgram: deleteProgramFailure,
      getExtension: () => ({ loseContext: loseContextFailure }),
    };

    const originalGetContextDesc = Object.getOwnPropertyDescriptor(
      HTMLCanvasElement.prototype,
      "getContext"
    );
    const originalMatchMedia = window.matchMedia;
    let activeGl: object = failingGl;
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      configurable: true,
      value: () => activeGl,
    });

    try {
      act(() => {
        root.render(<EffortFill level={0.6} />);
      });

      const fallbackSlot = requireEl(
        container,
        '[data-slot="composer-effort-fill"]'
      );
      const hasFallbackGradient =
        fallbackSlot.className.includes("bg-linear-to-r");

      // Now test reduced-motion single-frame stop + unmount resource cleanup.
      const loseContextSuccess = vi.fn<() => void>();
      const deleteBufferSuccess = vi.fn<() => void>();
      const deleteProgramSuccess = vi.fn<() => void>();
      const deleteShaderSuccess = vi.fn<() => void>();
      const drawArrays = vi.fn<() => void>();

      activeGl = {
        VERTEX_SHADER: 1,
        FRAGMENT_SHADER: 2,
        COMPILE_STATUS: 3,
        LINK_STATUS: 4,
        ARRAY_BUFFER: 5,
        STATIC_DRAW: 6,
        FLOAT: 7,
        COLOR_BUFFER_BIT: 8,
        TRIANGLES: 9,
        createShader: () => ({}),
        shaderSource: noopStub,
        compileShader: noopStub,
        getShaderParameter: () => true,
        deleteShader: deleteShaderSuccess,
        createProgram: () => ({}),
        attachShader: noopStub,
        linkProgram: noopStub,
        getProgramParameter: () => true,
        deleteProgram: deleteProgramSuccess,
        useProgram: noopStub,
        createBuffer: () => ({}),
        bindBuffer: noopStub,
        bufferData: noopStub,
        deleteBuffer: deleteBufferSuccess,
        getAttribLocation: () => 0,
        enableVertexAttribArray: noopStub,
        vertexAttribPointer: noopStub,
        getUniformLocation: () => ({}),
        viewport: noopStub,
        uniform2f: noopStub,
        uniform1f: noopStub,
        uniform3fv: noopStub,
        clearColor: noopStub,
        clear: noopStub,
        drawArrays,
        getExtension: () => ({ loseContext: loseContextSuccess }),
      };

      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        value: (query: string) => ({
          matches: query === "(prefers-reduced-motion: reduce)",
          media: query,
          addEventListener: noopStub,
          removeEventListener: noopStub,
        }),
      });

      const rafFrames: FrameRequestCallback[] = [];
      vi.spyOn(window, "requestAnimationFrame").mockImplementation(
        (frameFn) => {
          rafFrames.push(frameFn);
          return rafFrames.length;
        }
      );
      vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {
        // Tracked via spy.
      });

      act(() => {
        root.render(<EffortFill key="reduced" level={0.8} />);
      });
      // Execute the single queued frame under reduced motion.
      act(() => {
        rafFrames[0]?.(100);
      });

      const rafCountAfterFirstDraw = rafFrames.length;
      const drawCountAfterFirstDraw = drawArrays.mock.calls.length;

      act(() => {
        root.unmount();
      });
      root = createRoot(container);

      expect({
        hasFallbackGradient,
        loseContextOnFailure: loseContextFailure.mock.calls.length,
        deletedShadersOnFailure: deleteShaderFailure.mock.calls.length >= 1,
        rafCountAfterFirstDraw,
        drawCountAfterFirstDraw,
        loseContextOnUnmount: loseContextSuccess.mock.calls.length,
        deleteBufferOnUnmount: deleteBufferSuccess.mock.calls.length,
        deleteProgramOnUnmount: deleteProgramSuccess.mock.calls.length,
        deleteShaderOnUnmount: deleteShaderSuccess.mock.calls.length,
      }).toStrictEqual({
        hasFallbackGradient: true,
        loseContextOnFailure: 1,
        deletedShadersOnFailure: true,
        rafCountAfterFirstDraw: 1,
        drawCountAfterFirstDraw: 1,
        loseContextOnUnmount: 1,
        deleteBufferOnUnmount: 1,
        deleteProgramOnUnmount: 1,
        deleteShaderOnUnmount: 2,
      });
    } finally {
      if (originalGetContextDesc !== undefined) {
        Object.defineProperty(
          HTMLCanvasElement.prototype,
          "getContext",
          originalGetContextDesc
        );
      }
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        value: originalMatchMedia,
      });
    }
  });

  it("guards dictation against sync throw leaks, getUserMedia cancel-restart races, and post-unmount autoSend", async () => {
    vi.useFakeTimers();
    const submitted: string[] = [];

    try {
      // 1. Synchronous throw from onDictate must not leak waveform interval or leave recording stuck.
      const syncThrow = vi.fn<(signal: AbortSignal) => Promise<string>>(() => {
        throw new Error("boom");
      });

      act(() => {
        root.render(
          <Providers>
            <Composer
              onSubmit={(msg) => {
                submitted.push(msg.text);
              }}
            >
              <ComposerBody>
                <ComposerTextarea />
                <ComposerActions>
                  <ComposerDictation onDictate={syncThrow} />
                </ComposerActions>
              </ComposerBody>
            </Composer>
          </Providers>
        );
      });

      const activeTimersBefore = vi.getTimerCount();
      act(() => {
        requireEl(container, 'button[aria-label="Voice input"]').click();
      });
      // Advance past one-shot refocus rAF so only leaked repeating intervals remain.
      act(() => {
        vi.advanceTimersByTime(50);
      });
      const activeIntervalsAfterSyncThrow = vi.getTimerCount();
      const recordingBarAfterSyncThrow =
        container.querySelector('fieldset[aria-label="Dictation"]') !== null;

      // 2. Cancel session 1 during pending getUserMedia -> start session 2 -> reject session 1 -> session 2 stays active.
      const deferredRejects: ((reason: Error) => void)[] = [];
      const mockGetUserMedia = vi.fn<() => Promise<MediaStream>>(
        async () =>
          // oxlint-disable-next-line promise/avoid-new -- Controlled getUserMedia rejection order for race testing.
          await new Promise<MediaStream>((_resolve, reject) => {
            deferredRejects.push(reject);
          })
      );
      const originalMediaDevices = navigator.mediaDevices;
      Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: { getUserMedia: mockGetUserMedia },
      });

      try {
        act(() => {
          root.render(
            <Providers>
              <Composer
                key="race"
                onSubmit={(msg) => {
                  submitted.push(msg.text);
                }}
              >
                <ComposerBody>
                  <ComposerTextarea />
                  <ComposerActions>
                    <ComposerDictation
                      transcribe={async () => {
                        await Promise.resolve();
                        return "ok";
                      }}
                    />
                  </ComposerActions>
                </ComposerBody>
              </Composer>
            </Providers>
          );
        });

        // Start session 1, cancel it, then start session 2.
        act(() => {
          requireEl(container, 'button[aria-label="Voice input"]').click();
        });
        act(() => {
          requireEl(container, 'button[aria-label="Cancel dictation"]').click();
        });
        act(() => {
          requireEl(container, 'button[aria-label="Voice input"]').click();
        });

        // Reject session 1's stale getUserMedia promise while session 2 is active.
        await act(async () => {
          deferredRejects[0]?.(new Error("Permission dismissed"));
          await Promise.resolve();
          await Promise.resolve();
        });

        const session2StillRecording =
          container.querySelector('fieldset[aria-label="Dictation"]') !== null;

        // 3. autoSend timer must be cleared on unmount so onSubmit never fires after unmount.
        let resolveAutoSend: ((text: string) => void) | null = null;
        act(() => {
          root.render(
            <Providers>
              <Composer
                key="autosend"
                onSubmit={(msg) => {
                  submitted.push(msg.text);
                }}
              >
                <ComposerBody>
                  <ComposerTextarea />
                  <ComposerActions>
                    <ComposerDictation
                      autoSend
                      onDictate={async () =>
                        // oxlint-disable-next-line promise/avoid-new -- Controlled promise for autoSend unmount test.
                        await new Promise<string>((resolve) => {
                          resolveAutoSend = resolve;
                        })
                      }
                    />
                  </ComposerActions>
                </ComposerBody>
              </Composer>
            </Providers>
          );
        });

        act(() => {
          requireEl(container, 'button[aria-label="Voice input"]').click();
        });
        await act(async () => {
          resolveAutoSend?.("Should not send after unmount");
          await Promise.resolve();
          await Promise.resolve();
        });

        act(() => {
          root.unmount();
        });
        root = createRoot(container);

        act(() => {
          vi.advanceTimersByTime(500);
        });

        expect({
          intervalLeakedOnSyncThrow:
            activeIntervalsAfterSyncThrow > activeTimersBefore,
          recordingBarAfterSyncThrow,
          session2StillRecording,
          submittedAfterUnmount: submitted,
        }).toStrictEqual({
          intervalLeakedOnSyncThrow: false,
          recordingBarAfterSyncThrow: false,
          session2StillRecording: true,
          submittedAfterUnmount: [],
        });
      } finally {
        Object.defineProperty(navigator, "mediaDevices", {
          configurable: true,
          value: originalMediaDevices,
        });
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("renders separated usage limit detail/percentage spans and aligns breakdown cost precision consistently", () => {
    act(() => {
      root.render(
        <Providers>
          <Composer
            onSubmit={() => {
              // Unused in context usage formatting test.
            }}
          >
            <ComposerFooter>
              <ComposerContextUsage
                limit={200_000}
                limits={[
                  {
                    label: "Session",
                    used: 0.42,
                    detail: "Resets in 1 hr 12 min",
                  },
                ]}
                model="Claude Sonnet 4.6"
                pricing={{ input: 3, cachedInput: 0.3, output: 15 }}
                usage={{
                  inputTokens: 28_400,
                  cachedInputTokens: 14_200,
                  outputTokens: 4820,
                  reasoningTokens: 2150,
                }}
              />
            </ComposerFooter>
          </Composer>
        </Providers>
      );
    });

    act(() => {
      requireEl(container, 'button[aria-label="17% of context used"]').click();
    });

    const costCells = [
      ...document.body.querySelectorAll(
        '[data-slot="composer-context-breakdown"] tbody tr td:last-child'
      ),
    ].map((cell) => cell.textContent);
    const totalCostText =
      document.body.querySelector(
        '[data-slot="composer-context-cost"] span:last-child'
      )?.textContent ?? "";
    const detailSpan = document.body.querySelector(
      '[data-slot="composer-usage-detail"]'
    );
    const percentSpan = document.body.querySelector(
      '[data-slot="composer-usage-percent"]'
    );

    expect({
      costCells,
      totalCostText,
      detailText: detailSpan?.textContent ?? null,
      percentText: percentSpan?.textContent ?? null,
      separateElements:
        detailSpan !== null &&
        percentSpan !== null &&
        detailSpan !== percentSpan,
    }).toStrictEqual({
      costCells: ["$0.0426", "$0.0043", "$0.0401", "$0.0323"],
      totalCostText: "$0.1192",
      detailText: "Resets in 1 hr 12 min",
      percentText: "42%",
      separateElements: true,
    });
  });

  it("omits blur filter keyframes on Linux WebKitGTK while preserving them on macOS", async () => {
    const recordedByPlatform: Record<string, Keyframe[][]> = {};
    const originalDescriptor = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      "animate"
    );
    let activePlatform = "";

    Object.defineProperty(HTMLElement.prototype, "animate", {
      configurable: true,
      writable: true,
      value(keyframes: Keyframe[]) {
        const list = recordedByPlatform[activePlatform] ?? [];
        list.push(keyframes);
        recordedByPlatform[activePlatform] = list;
        return {
          finished: Promise.resolve(),
          cancel: noopStub,
        };
      },
    });

    const captureEffortAnimation = async (
      platform: "linux" | "darwin" | "macos"
    ) => {
      activePlatform = platform;
      document.documentElement.dataset.platform = platform;

      const renderEffort = (value: string) => {
        act(() => {
          root.render(
            <Providers>
              <Composer
                onSubmit={() => {
                  // Unused in FlowText animation test.
                }}
              >
                <ComposerBody>
                  <ComposerActions>
                    <ComposerEffort
                      levels={[
                        { value: "low", label: "Low" },
                        { value: "high", label: "High" },
                      ]}
                      onValueChange={() => {
                        // Controlled no-op.
                      }}
                      value={value}
                    />
                  </ComposerActions>
                </ComposerBody>
              </Composer>
            </Providers>
          );
        });
      };

      renderEffort("low");
      act(() => {
        const trigger = requireEl(
          container,
          'button[aria-haspopup="menu"], button[aria-expanded]'
        );
        trigger.click();
      });
      await act(async () => {
        renderEffort("high");
        await Promise.resolve();
      });

      act(() => {
        root.unmount();
      });
      root = createRoot(container);
    };

    try {
      await captureEffortAnimation("linux");
      await captureEffortAnimation("darwin");
      await captureEffortAnimation("macos");

      const hasFilter = (platform: string) =>
        (recordedByPlatform[platform] ?? []).some((frames) =>
          frames.some((frame) => "filter" in frame)
        );

      expect({
        linuxAnimated: (recordedByPlatform.linux ?? []).length > 0,
        linuxHasFilter: hasFilter("linux"),
        darwinAnimated: (recordedByPlatform.darwin ?? []).length > 0,
        darwinHasFilter: hasFilter("darwin"),
        macosAnimated: (recordedByPlatform.macos ?? []).length > 0,
        macosHasFilter: hasFilter("macos"),
      }).toStrictEqual({
        linuxAnimated: true,
        linuxHasFilter: false,
        darwinAnimated: true,
        darwinHasFilter: true,
        macosAnimated: true,
        macosHasFilter: true,
      });
    } finally {
      if (originalDescriptor === undefined) {
        Reflect.deleteProperty(HTMLElement.prototype, "animate");
      } else {
        Object.defineProperty(
          HTMLElement.prototype,
          "animate",
          originalDescriptor
        );
      }
    }
  });

  it("ignores global dictation and select-cycle hotkeys inside editable targets while still cancelling active dictation on Escape", () => {
    const modeChanges: string[] = [];
    const onDictate = vi.fn<() => Promise<string>>(async () => {
      // oxlint-disable-next-line promise/avoid-new -- Keep dictation pending until Escape cancels.
      await new Promise<string>(() => {
        // Stay pending until Escape cancels.
      });
      return "ignored";
    });

    act(() => {
      root.render(
        <Providers>
          <input data-testid="external-input" type="text" />
          <Composer
            onSubmit={() => {
              // Unused in editable-target hotkey guard test.
            }}
          >
            <ComposerBody>
              <ComposerTextarea />
              <ComposerActions>
                <ComposerSelect
                  label="Mode"
                  onValueChange={(next) => {
                    modeChanges.push(next);
                  }}
                  options={[
                    { value: "ask", label: "Ask" },
                    { value: "agent", label: "Agent" },
                  ]}
                  shortcut="alt+m"
                  value="ask"
                />
                <ComposerDictation onDictate={onDictate} shortcut="alt+d" />
              </ComposerActions>
            </ComposerBody>
          </Composer>
        </Providers>
      );
    });

    const externalInput = requireEl(
      container,
      '[data-testid="external-input"]'
    );
    act(() => {
      externalInput.dispatchEvent(
        new KeyboardEvent("keydown", {
          altKey: true,
          bubbles: true,
          cancelable: true,
          key: "m",
        })
      );
      externalInput.dispatchEvent(
        new KeyboardEvent("keydown", {
          altKey: true,
          bubbles: true,
          cancelable: true,
          key: "d",
        })
      );
    });

    const changesFromInput = [...modeChanges];
    const dictateCallsFromInput = onDictate.mock.calls.length;

    // Non-editable target still triggers both shortcuts.
    act(() => {
      document.body.dispatchEvent(
        new KeyboardEvent("keydown", {
          altKey: true,
          bubbles: true,
          cancelable: true,
          key: "m",
        })
      );
      document.body.dispatchEvent(
        new KeyboardEvent("keydown", {
          altKey: true,
          bubbles: true,
          cancelable: true,
          key: "d",
        })
      );
    });

    const recordingBeforeEsc =
      container.querySelector('fieldset[aria-label="Dictation"]') !== null;

    // Escape cancels active dictation even when dispatched from an editable target.
    act(() => {
      externalInput.dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          key: "Escape",
        })
      );
    });

    expect({
      changesFromBody: modeChanges,
      changesFromInput,
      dictateCallsFromBody: onDictate.mock.calls.length,
      dictateCallsFromInput,
      recordingAfterEsc:
        container.querySelector('fieldset[aria-label="Dictation"]') !== null,
      recordingBeforeEsc,
    }).toStrictEqual({
      changesFromBody: ["agent"],
      changesFromInput: [],
      dictateCallsFromBody: 1,
      dictateCallsFromInput: 0,
      recordingAfterEsc: false,
      recordingBeforeEsc: true,
    });
  });
});
