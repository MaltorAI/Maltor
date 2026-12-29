// @vitest-environment happy-dom

import { TooltipProvider } from "@maltor/ui/components/ui/tooltip";
import { MotionProvider } from "@maltor/ui/motion/provider";
import type { ReactNode } from "react";
import { act, useState } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  ComposerCapabilities,
  ComposerFile,
  ComposerMention,
  ComposerMenuItem,
  ComposerMessage,
  ComposerOption,
  ComposerStatus,
  ComposerSubmitMeta,
  ComposerUpload,
} from "./composer";
import {
  buildDocFromMessage,
  Composer,
  ComposerActions,
  ComposerAddMenu,
  ComposerBody,
  ComposerContextUsage,
  ComposerDictation,
  ComposerEditor,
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
  ComposerTool,
  ComposerTools,
  EffortFill,
  filterItems,
  formatCost,
  formatTokens,
  getTokenBreakdown,
  haptic,
  HotkeyKbd,
  parseMentionQuery,
  releaseComposerFiles,
  setHapticHandler,
  UploadError,
  useComposer,
  useComposerFiles,
} from "./composer";
import { splitFilenameForDisplay } from "./composer-editor";
import { findTrigger, isPlatformMod } from "./text";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const zeroRect = (): DOMRect => ({
  x: 0,
  y: 0,
  left: 0,
  top: 0,
  right: 0,
  bottom: 0,
  width: 0,
  height: 0,
  toJSON: () => ({}),
});

const emptyRectList = (): DOMRectList => {
  const list: DOMRect[] = [];
  return Object.assign(list, {
    item: (index: number): DOMRect | null => list[index] ?? null,
  });
};

// HappyDOM omits some DOM geometry APIs queried by ProseMirror selection/coord logic.
const installHappyDomGeometryGuards = (): void => {
  if (typeof Range !== "undefined") {
    if (typeof Range.prototype.getClientRects !== "function") {
      Range.prototype.getClientRects = emptyRectList;
    }
    if (typeof Range.prototype.getBoundingClientRect !== "function") {
      Range.prototype.getBoundingClientRect = zeroRect;
    }
  }
  if (typeof Element !== "undefined") {
    if (typeof Element.prototype.getClientRects !== "function") {
      Element.prototype.getClientRects = emptyRectList;
    }
    if (typeof Element.prototype.scrollIntoView !== "function") {
      Element.prototype.scrollIntoView = () => {
        // No scrolling viewport in HappyDOM.
      };
    }
  }
};

installHappyDomGeometryGuards();

const requireEl = (root: ParentNode, selector: string): HTMLElement => {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLElement)) {
    throw new TypeError(`Expected HTMLElement matching "${selector}"`);
  }
  return el;
};

const requireEditor = (root: ParentNode): HTMLElement => {
  const el = root.querySelector('[data-slot="composer-textarea"]');
  if (
    !(el instanceof HTMLElement) ||
    !el.isContentEditable ||
    el.getAttribute("role") !== "textbox"
  ) {
    throw new TypeError(
      "Expected contenteditable ProseMirror ComposerEditor element"
    );
  }
  return el;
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

const dispatchPasteText = (editor: HTMLElement, text: string): void => {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    configurable: true,
    value: {
      files: [],
      types: ["text/plain"],
      getData: (type: string) => (type === "text/plain" ? text : ""),
    },
  });
  editor.dispatchEvent(event);
};

const typeInEditor = (editor: HTMLElement, text: string): void => {
  editor.focus();
  if (text.length > 0) {
    dispatchPasteText(editor, text);
  }
};

const clearAndTypeInEditor = (editor: HTMLElement, text: string): void => {
  editor.focus();
  dispatchKey(editor, "a", {
    metaKey: isPlatformMod({ metaKey: true, ctrlKey: false }),
    ctrlKey: isPlatformMod({ metaKey: false, ctrlKey: true }),
  });
  dispatchKey(editor, "Backspace");
  if (text.length > 0) {
    dispatchPasteText(editor, text);
  }
};

const dispatchFileInput = (
  container: HTMLElement,
  files: readonly File[]
): void => {
  const fileInput = container.querySelector('input[type="file"]');
  if (!(fileInput instanceof HTMLInputElement)) {
    throw new TypeError("Expected hidden file input");
  }
  Object.defineProperty(fileInput, "files", {
    configurable: true,
    value: files,
  });
  fileInput.dispatchEvent(new Event("change", { bubbles: true }));
};

const makeTestImage = (
  id: string,
  name: string,
  preview: string
): ComposerFile => ({
  id,
  file: new File(["png"], name, { type: "image/png" }),
  name,
  size: 256,
  type: "image/png",
  state: "done",
  preview,
});

const getEditorText = (editor: HTMLElement): string => editor.textContent ?? "";

const flushMicrotasks = async (): Promise<void> => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};

const Providers = ({ children }: { readonly children: ReactNode }) => (
  <MotionProvider>
    <TooltipProvider delay={0}>{children}</TooltipProvider>
  </MotionProvider>
);

const readChipMeta = (editor: HTMLElement, rootEl: HTMLElement) => {
  const chip = editor.querySelector('[data-slot="composer-mention-chip"]');
  if (!(chip instanceof HTMLElement)) {
    return null;
  }
  const chipLabel = chip.querySelector(
    '[data-slot="composer-pill-body"] > span'
  );
  return {
    id: chip.dataset.mentionId,
    kind: chip.dataset.mentionKind,
    hasFileIcon: chip.querySelector('[data-slot="file-icon"]') !== null,
    usesBaselineAlignment:
      chip.className.includes("items-baseline") &&
      (chipLabel?.className.includes("overflow-clip") ?? false),
    nestedFocusables: chip.querySelector("button, [tabindex]") !== null,
    attachmentsStrip: rootEl.querySelector(
      '[data-slot="composer-attachments"]'
    ),
  };
};

interface AsyncSearchResolver {
  readonly query: string;
  readonly resolve: (items: readonly ComposerMenuItem[]) => void;
}

const FILE_ITEMS: readonly ComposerMenuItem[] = [
  {
    value: "src/search.ts",
    label: "search.ts",
    path: "src/search.ts",
    kind: "file",
    hint: "src",
    group: "Files",
  },
  {
    value: "src/session.ts",
    label: "session.ts",
    path: "src/session.ts",
    kind: "file",
    hint: "src",
    group: "Files",
  },
  {
    value: "symbol:searchIndex",
    label: "searchIndex",
    kind: "symbol",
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

interface ControlledEditorProbeProps {
  readonly onMount: (setText: (value: string) => void) => void;
}

const ControlledEditorProbe = ({ onMount }: ControlledEditorProbeProps) => {
  const { setText } = useComposer("ControlledEditorProbe");
  onMount(setText);
  return null;
};

const renderSubmitComposer = async (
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
            <ComposerEditor />
            <ComposerActions>
              <ComposerSubmit />
            </ComposerActions>
          </ComposerBody>
        </Composer>
      </Providers>
    );
  });
  await flushMicrotasks();
};

const hoverEnter = (
  el: HTMLElement,
  relatedTarget: EventTarget | null = null
) => {
  el.dispatchEvent(
    new MouseEvent("mouseover", {
      bubbles: true,
      cancelable: true,
      relatedTarget,
    })
  );
  el.dispatchEvent(
    new MouseEvent("mouseenter", { bubbles: false, relatedTarget })
  );
};

const hoverLeave = (
  el: HTMLElement,
  relatedTarget: EventTarget | null = null
) => {
  el.dispatchEvent(
    new MouseEvent("mouseout", {
      bubbles: true,
      cancelable: true,
      relatedTarget,
    })
  );
  el.dispatchEvent(
    new MouseEvent("mouseleave", { bubbles: false, relatedTarget })
  );
};

const triggerNativeUndo = (editor: HTMLElement): void => {
  const isMacAgent = /Mac|iPhone|iPad|iPod/iu.test(
    navigator.platform || navigator.userAgent
  );
  dispatchKey(editor, "z", isMacAgent ? { metaKey: true } : { ctrlKey: true });
};

const dispatchPasteFiles = (
  editor: HTMLElement,
  files: readonly File[]
): void => {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    configurable: true,
    value: {
      files,
      types: ["Files"],
      getData: () => "",
    },
  });
  editor.dispatchEvent(event);
};

const setCaretInEditor = (editor: HTMLElement, offset: number): void => {
  const paragraph = editor.querySelector("p");
  const textNode = paragraph?.firstChild;
  if (!(textNode instanceof Text)) {
    throw new TypeError("Expected text node inside editor paragraph");
  }
  const selection = window.getSelection();
  if (selection === null) {
    throw new TypeError("Expected window.getSelection()");
  }
  const range = document.createRange();
  range.setStart(textNode, offset);
  range.setEnd(textNode, offset);
  selection.removeAllRanges();
  selection.addRange(range);
  editor.focus();
  document.dispatchEvent(new Event("selectionchange"));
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
                <ComposerEditor />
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
    const editor = requireEditor(container);
    const defaultLayout = body.dataset.layout;

    act(() => {
      typeInEditor(editor, "Hello composer");
    });

    act(() => {
      dispatchKey(editor, "Enter", { shiftKey: true });
      dispatchKey(editor, "Enter", { isComposing: true });
    });
    const afterGuardedEnters = submitted.length;

    act(() => {
      dispatchKey(editor, "Enter");
    });

    expect({
      defaultLayout,
      afterGuardedEnters,
      bodyFocusTier: body.dataset.focusTier,
      editorFocusTier: editor.dataset.focusTier,
      usesDesktopTextSm:
        editor.className.includes("text-sm") &&
        !editor.className.includes("text-base"),
      noBackdropBlur: !container.innerHTML.includes("backdrop-blur"),
      noCursorPointer: !container.innerHTML.includes("cursor-pointer"),
      submittedTexts: submitted.map((entry) => entry.text),
      clearedValue: getEditorText(editor),
    }).toStrictEqual({
      defaultLayout: "expanded",
      afterGuardedEnters: 0,
      bodyFocusTier: "ambient",
      editorFocusTier: "ambient",
      usesDesktopTextSm: true,
      noBackdropBlur: true,
      noCursorPointer: true,
      submittedTexts: ["Hello composer"],
      clearedValue: "",
    });
  });

  it("omits tooltip on empty inactive Submit and enables tooltip when active or blocked", async () => {
    await renderSubmitComposer(root);
    const emptySubmit = requireEl(container, '[data-slot="composer-submit"]');
    act(() => {
      emptySubmit.focus();
    });
    const emptyTooltipCount = document.body.querySelectorAll(
      '[data-slot="tooltip-content"]'
    ).length;
    const emptyAriaDisabled = emptySubmit.getAttribute("aria-disabled");

    const editor = requireEditor(container);
    act(() => {
      typeInEditor(editor, "Ship it");
    });
    const activeSubmit = requireEl(container, '[data-slot="composer-submit"]');
    act(() => {
      activeSubmit.focus();
    });
    const activeTooltipText =
      document.body.querySelector('[data-slot="tooltip-content"]')
        ?.textContent ?? "";

    await renderSubmitComposer(root, [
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
      '[data-slot="composer-pill-progress"]'
    );
    const attachmentsStrip = container.querySelector(
      '[data-slot="composer-attachments"]'
    );

    expect({
      emptyTooltipCount,
      emptyAriaDisabled,
      activeTooltipStartsWithSend: activeTooltipText.startsWith("Send"),
      blockedTooltipText,
      hasProgressRing: progressEl !== null,
      attachmentsStrip,
    }).toStrictEqual({
      emptyTooltipCount: 0,
      emptyAriaDisabled: "true",
      activeTooltipStartsWithSend: true,
      blockedTooltipText: "Waiting for files to finish uploading",
      hasProgressRing: true,
      attachmentsStrip: null,
    });
  });

  it("morphs layout from compact to expanded on multiline input when layout=auto", () => {
    let setExternalText: ((value: string) => void) | null = null;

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
              <ComposerEditor />
              <ControlledEditorProbe
                onMount={(fn) => {
                  setExternalText = fn;
                }}
              />
            </ComposerBody>
          </Composer>
        </Providers>
      );
    });

    const body = requireEl(container, '[data-slot="composer-body"]');
    const initialLayout = body.dataset.layout;

    act(() => {
      setExternalText?.("Line 1\nLine 2");
    });
    const multilineLayout = body.dataset.layout;

    act(() => {
      setExternalText?.("");
    });
    const clearedLayout = body.dataset.layout;

    expect({ initialLayout, multilineLayout, clearedLayout }).toStrictEqual({
      initialLayout: "compact",
      multilineLayout: "expanded",
      clearedLayout: "compact",
    });
  });

  it("inserts inline atomic @mention chips with FileIcon, emits ordered text+mentions, supports defaultMentions, and deletes atomically on Backspace", async () => {
    const selected: string[] = [];
    const submitted: ComposerMessage[] = [];

    act(() => {
      root.render(
        <Providers>
          <Composer
            onSubmit={(message) => {
              submitted.push(message);
            }}
          >
            <ComposerBody>
              <ComposerEditor />
              <ComposerActions>
                <ComposerSubmit />
              </ComposerActions>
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

    const editor = requireEditor(container);

    act(() => {
      typeInEditor(editor, "Check @se");
    });

    const menu = document.body.querySelector('[data-slot="composer-menu"]');
    const optionsAfterFilter =
      menu?.querySelectorAll('[role="option"]').length ?? 0;
    const groupsCount = menu?.querySelectorAll('[role="group"]').length ?? 0;

    act(() => {
      dispatchKey(editor, "ArrowDown");
    });
    const activeOptionText =
      document.body.querySelector('[role="option"][aria-selected="true"]')
        ?.textContent ?? "";

    act(() => {
      dispatchKey(editor, "Enter");
    });
    await flushMicrotasks();

    const chipMeta = readChipMeta(editor, container);

    // Slash menu opens on line start and dismisses on Escape.
    act(() => {
      clearAndTypeInEditor(editor, "/ex");
    });
    const slashOpenBeforeEsc =
      document.body.querySelector('[data-slot="composer-menu"]') !== null;
    act(() => {
      dispatchKey(editor, "Escape");
    });
    const slashOpenAfterEsc =
      document.body.querySelector('[data-slot="composer-menu"]') !== null;

    // Re-insert mention inside a sentence and verify submit payload order.
    act(() => {
      clearAndTypeInEditor(editor, "Inspect @se");
    });
    act(() => {
      dispatchKey(editor, "ArrowDown");
    });
    act(() => {
      dispatchKey(editor, "Enter");
    });
    await flushMicrotasks();
    act(() => {
      typeInEditor(editor, "please");
    });
    act(() => {
      dispatchKey(editor, "Enter");
    });

    // Mount with defaultMentions + autoFocus (caret at end right after chip) and verify atomic Backspace.
    act(() => {
      root.render(
        <Providers>
          <Composer
            defaultMentions={[
              {
                id: "src/search.ts",
                label: "search.ts",
                path: "src/search.ts",
                kind: "file",
              },
            ]}
            defaultValue="Review @search.ts"
            key="default-mentions"
            onSubmit={() => {
              // Unused in defaultMentions check.
            }}
          >
            <ComposerBody>
              <ComposerEditor autoFocus />
            </ComposerBody>
          </Composer>
        </Providers>
      );
    });
    await flushMicrotasks();

    const mountedEditor = requireEditor(container);
    const defaultChipCountBefore = mountedEditor.querySelectorAll(
      '[data-slot="composer-mention-chip"]'
    ).length;
    const defaultAttachmentsStrip = container.querySelector(
      '[data-slot="composer-attachments"]'
    );

    act(() => {
      dispatchKey(mountedEditor, "Backspace");
    });
    await flushMicrotasks();
    const defaultChipCountAfter = mountedEditor.querySelectorAll(
      '[data-slot="composer-mention-chip"]'
    ).length;

    const duplicateDoc = buildDocFromMessage({
      text: "Compare @index.ts and @index.ts",
      mentions: [
        { id: "src/a/index.ts", label: "index.ts", path: "src/a/index.ts" },
        { id: "src/b/index.ts", label: "index.ts", path: "src/b/index.ts" },
      ],
    });
    const duplicateMentionIds =
      duplicateDoc.content?.[0]?.content
        ?.filter((node) => node.type === "composerMention")
        .map((node) => String(node.attrs?.id ?? "")) ?? [];

    expect({
      optionsAfterFilter,
      groupsCount,
      activeOptionText,
      selected,
      chipMeta,
      slashOpenBeforeEsc,
      slashOpenAfterEsc,
      midSentenceTrigger: findTrigger("hello /ex", 9, ["/"]),
      submittedText: submitted[0]?.text,
      submittedMentionIds: submitted[0]?.mentions.map((item) => item.id),
      defaultChipCountBefore,
      defaultAttachmentsStrip,
      defaultChipCountAfter,
      duplicateMentionIds,
    }).toStrictEqual({
      optionsAfterFilter: 3,
      groupsCount: 2,
      activeOptionText: "session.tssrc",
      selected: ["src/session.ts", "src/session.ts"],
      chipMeta: {
        id: "src/session.ts",
        kind: "file",
        hasFileIcon: true,
        usesBaselineAlignment: true,
        nestedFocusables: false,
        attachmentsStrip: null,
      },
      slashOpenBeforeEsc: true,
      slashOpenAfterEsc: false,
      midSentenceTrigger: null,
      submittedText: "Inspect #session.ts please",
      submittedMentionIds: ["src/session.ts"],
      defaultChipCountBefore: 1,
      defaultAttachmentsStrip: null,
      defaultChipCountAfter: 0,
      duplicateMentionIds: ["src/a/index.ts", "src/b/index.ts"],
    });
  });

  it("validates inline attachments, retries failed uploads via pill body click, and deletes via icon-hover x", async () => {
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
              <ComposerTools>
                <ComposerAddMenu />
              </ComposerTools>
              <ComposerEditor />
              <ComposerActions>
                <ComposerSubmit />
              </ComposerActions>
            </ComposerBody>
          </Composer>
        </Providers>
      );
    });

    const validFile = new File(["const x = 1;"], "ok.ts", {
      type: "text/plain",
    });
    const invalidFile = new File(["bin"], "bad.exe", {
      type: "application/octet-stream",
    });

    await act(async () => {
      dispatchFileInput(container, [validFile, invalidFile]);
      await Promise.resolve();
      await Promise.resolve();
    });
    await flushMicrotasks();

    const pill = requireEl(container, '[data-slot="composer-mention-chip"]');
    const errorStateBeforeRetry = {
      fileState: pill.dataset.fileState,
      errorReason: pill.dataset.errorReason,
      title: pill.getAttribute("title"),
      attachmentsStrip: container.querySelector(
        '[data-slot="composer-attachments"]'
      ),
    };

    await act(async () => {
      requireEl(pill, '[data-slot="composer-pill-body"]').click();
      await Promise.resolve();
      await Promise.resolve();
    });
    await flushMicrotasks();

    const fileStateAfterRetry = requireEl(
      container,
      '[data-slot="composer-mention-chip"]'
    ).dataset.fileState;

    const iconHotzone = requireEl(
      container,
      '[data-slot="composer-pill-icon"]'
    );
    const hasRemoveBeforeHover =
      container.querySelector('[data-slot="composer-mention-remove"]') !== null;
    act(() => {
      hoverEnter(iconHotzone);
    });
    const hasRemoveOnHover =
      container.querySelector('[data-slot="composer-mention-remove"]') !== null;
    act(() => {
      iconHotzone.click();
    });
    await flushMicrotasks();
    const remainingPills = container.querySelectorAll(
      '[data-slot="composer-mention-chip"]'
    ).length;

    expect({
      rejected,
      uploadCalls: upload.mock.calls.length,
      errorStateBeforeRetry,
      fileStateAfterRetry,
      hasRemoveBeforeHover,
      hasRemoveOnHover,
      remainingPills,
    }).toStrictEqual({
      rejected: ["bad.exe:This file type isn’t supported"],
      uploadCalls: 2,
      errorStateBeforeRetry: {
        fileState: "error",
        errorReason: "Transient network failure",
        title: null,
        attachmentsStrip: null,
      },
      fileStateAfterRetry: "done",
      hasRemoveBeforeHover: false,
      hasRemoveOnHover: true,
      remainingPills: 0,
    });
  });

  it("morphs the single primary Stop/Queue/Steer/Interrupt button, honors Mod+Enter and 500ms stop cooldown, and auto-pauses queued messages", () => {
    vi.useFakeTimers();
    const submitted: { text: string; mode: ComposerSubmitMeta["mode"] }[] = [];
    const steered: string[] = [];
    const stopped = vi.fn<() => void>();

    const Harness = ({
      capabilities,
      transitionOnStop,
    }: {
      readonly capabilities: ComposerCapabilities;
      readonly transitionOnStop: boolean;
    }) => {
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
            capabilities={capabilities}
            onSteer={(message) => {
              steered.push(message.text);
            }}
            onStop={() => {
              stopped();
              if (transitionOnStop) {
                setStatus("ready");
              }
            }}
            onSubmit={(message, meta) => {
              submitted.push({ text: message.text, mode: meta.mode });
            }}
            status={status}
          >
            <ComposerInset>
              <ComposerQueue />
              <ComposerBody>
                <ComposerEditor />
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
      document.documentElement.dataset.platform = "macos";
      act(() => {
        root.render(
          <Harness capabilities={{ steer: true }} transitionOnStop={false} />
        );
      });

      const stopBtn = requireEl(container, '[data-slot="composer-submit"]');
      const initialStopState = {
        mode: stopBtn.dataset.mode,
        isSolidRed: stopBtn.className.includes("bg-destructive"),
        primaryCount: container.querySelectorAll(
          '[data-slot="composer-submit"]'
        ).length,
        hasLegacyStop:
          container.querySelector('[data-slot="composer-stop"]') !== null,
      };

      // Typing morphs the same primary button to send/queue.
      const editor = requireEditor(container);
      act(() => {
        typeInEditor(editor, "First queued");
      });
      const morphToQueue = {
        mode: stopBtn.dataset.mode,
        deliveryMode: stopBtn.dataset.deliveryMode,
        hasLegacyStop:
          container.querySelector('[data-slot="composer-stop"]') !== null,
      };

      // Holding Meta on macOS flips queue -> steer live.
      act(() => {
        dispatchKey(window, "Meta", { metaKey: true });
      });
      const steerWhenModHeld = stopBtn.dataset.deliveryMode;
      act(() => {
        window.dispatchEvent(
          new KeyboardEvent("keyup", { key: "Meta", bubbles: true })
        );
      });

      // Mod+Enter dispatches onSteer when capabilities.steer === true.
      act(() => {
        dispatchKey(editor, "Enter", { metaKey: true });
      });

      // Queue two items while streaming.
      act(() => {
        typeInEditor(editor, "First queued");
      });
      act(() => {
        dispatchKey(editor, "Enter");
      });
      act(() => {
        typeInEditor(editor, "Second queued");
      });
      act(() => {
        dispatchKey(editor, "Enter");
      });

      const inset = requireEl(container, '[data-slot="composer-inset"]');
      const queue = requireEl(container, '[data-slot="composer-queue"]');
      const body = requireEl(container, '[data-slot="composer-body"]');
      const queueInsideInsetAboveBody =
        queue.parentElement === inset && queue.nextElementSibling === body;

      // Queue row quick-action says "Steer" when steer is supported.
      const queueSteerBtn = requireEl(container, 'button[aria-label="Steer"]');
      act(() => {
        queueSteerBtn.click();
      });

      // Click Stop twice within 500ms: guard blocks the second click and auto-pauses queue.
      act(() => {
        requireEl(container, '[data-slot="composer-submit"]').click();
      });
      act(() => {
        vi.advanceTimersByTime(200);
        requireEl(container, '[data-slot="composer-submit"]').click();
      });
      const stopCallsAfterDoubleClick = stopped.mock.calls.length;
      const pausedVisibleAfterStop =
        container.querySelector('[data-slot="composer-queue-paused"]') !== null;

      // Transitioning to ready must NOT auto-drain while paused.
      act(() => {
        requireEl(container, '[data-testid="finish-stream"]').click();
      });
      act(() => {
        vi.advanceTimersByTime(600);
      });
      const submittedWhilePaused = submitted.length;

      // Resume drains the queued message.
      act(() => {
        requireEl(container, '[data-slot="composer-queue-paused"]')
          .querySelector("button")
          ?.click();
      });
      act(() => {
        vi.advanceTimersByTime(10);
      });
      const submittedAfterResume = submitted.map((entry) => entry.text);

      // Re-mount without steer capability (non-Mac uses Control).
      stopped.mockClear();
      submitted.length = 0;
      document.documentElement.dataset.platform = "win32";
      act(() => {
        root.render(
          <Harness
            capabilities={{ steer: false }}
            key="no-steer"
            transitionOnStop
          />
        );
      });

      const noSteerEditor = requireEditor(container);
      const noSteerBtn = requireEl(container, '[data-slot="composer-submit"]');
      act(() => {
        typeInEditor(noSteerEditor, "Interrupt me");
      });
      act(() => {
        dispatchKey(window, "Control", { ctrlKey: true });
      });
      const interruptWhenCtrlHeld = noSteerBtn.dataset.deliveryMode;
      act(() => {
        window.dispatchEvent(
          new KeyboardEvent("keyup", { key: "Control", bubbles: true })
        );
      });
      act(() => {
        dispatchKey(noSteerEditor, "Enter", { ctrlKey: true });
      });
      const afterModEnterInterrupt = {
        stopCalls: stopped.mock.calls.length,
        submitted: [...submitted],
      };

      // Verify typing a brand-new prompt within 500ms of Stop still submits cleanly via Enter.
      const quickSubmitLog: string[] = [];
      const QuickAfterStopHarness = () => {
        const [quickStatus, setQuickStatus] =
          useState<ComposerStatus>("streaming");
        return (
          <Providers>
            <Composer
              onStop={() => {
                setQuickStatus("ready");
              }}
              onSubmit={(message) => {
                quickSubmitLog.push(message.text);
              }}
              status={quickStatus}
            >
              <ComposerBody>
                <ComposerEditor />
                <ComposerActions>
                  <ComposerSubmit />
                </ComposerActions>
              </ComposerBody>
            </Composer>
          </Providers>
        );
      };
      act(() => {
        root.render(<QuickAfterStopHarness key="quick-send-after-stop" />);
      });
      act(() => {
        requireEl(container, '[data-slot="composer-submit"]').click();
      });
      act(() => {
        vi.advanceTimersByTime(100);
        const quickEditor = requireEditor(container);
        typeInEditor(quickEditor, "Fresh prompt right after stop");
      });
      act(() => {
        dispatchKey(requireEditor(container), "Enter");
      });

      // Verify Clear empties paused queue, revokes queued blob URLs, and shows "Send now" when !steer.
      const revokeSpy = vi
        .spyOn(URL, "revokeObjectURL")
        .mockImplementation(() => {
          // Observed for queued blob cleanup verification.
        });
      const queuedBlobImage = new File(["png"], "queued.png", {
        type: "image/png",
      });
      act(() => {
        root.render(
          <Providers>
            <Composer
              capabilities={{ steer: false }}
              defaultFiles={[
                {
                  id: "queued-img-1",
                  file: queuedBlobImage,
                  name: "queued.png",
                  size: 64,
                  type: "image/png",
                  state: "done",
                  preview: "blob:queued-leak-check",
                },
              ]}
              key="clear-and-send-now"
              onStop={stopped}
              onSubmit={() => {
                // Unused in clear-queue test.
              }}
              status="streaming"
            >
              <ComposerInset>
                <ComposerQueue />
                <ComposerBody>
                  <ComposerEditor />
                  <ComposerActions>
                    <ComposerSubmit />
                  </ComposerActions>
                </ComposerBody>
              </ComposerInset>
            </Composer>
          </Providers>
        );
      });
      const clearEditor = requireEditor(container);
      act(() => {
        typeInEditor(clearEditor, "Queued for clear");
      });
      act(() => {
        dispatchKey(clearEditor, "Enter");
      });
      const hasSendNowAction =
        container.querySelector('button[aria-label="Send now"]') !== null;
      act(() => {
        requireEl(container, '[data-slot="composer-submit"]').click();
      });
      const clearButton = [
        ...requireEl(
          container,
          '[data-slot="composer-queue-paused"]'
        ).querySelectorAll("button"),
      ].find((btn) => btn.textContent?.trim() === "Clear");
      act(() => {
        clearButton?.click();
      });
      const queueRemovedAfterClear =
        container.querySelector('[data-slot="composer-queue"]') === null;
      const revokedQueuedBlob = revokeSpy.mock.calls.some(
        ([url]) => url === "blob:queued-leak-check"
      );
      revokeSpy.mockRestore();

      expect({
        initialStopState,
        morphToQueue,
        steerWhenModHeld,
        steered,
        queueInsideInsetAboveBody,
        stopCallsAfterDoubleClick,
        pausedVisibleAfterStop,
        submittedWhilePaused,
        submittedAfterResume,
        interruptWhenCtrlHeld,
        afterModEnterInterrupt,
        quickSubmitLog,
        hasSendNowAction,
        queueRemovedAfterClear,
        revokedQueuedBlob,
      }).toStrictEqual({
        initialStopState: {
          mode: "stop",
          isSolidRed: true,
          primaryCount: 1,
          hasLegacyStop: false,
        },
        morphToQueue: {
          mode: "send",
          deliveryMode: "queue",
          hasLegacyStop: false,
        },
        steerWhenModHeld: "steer",
        steered: ["First queued", "First queued"],
        queueInsideInsetAboveBody: true,
        stopCallsAfterDoubleClick: 1,
        pausedVisibleAfterStop: true,
        submittedWhilePaused: 0,
        submittedAfterResume: ["Second queued"],
        interruptWhenCtrlHeld: "interrupt",
        afterModEnterInterrupt: {
          stopCalls: 1,
          submitted: [{ text: "Interrupt me", mode: "interrupt" }],
        },
        quickSubmitLog: ["Fresh prompt right after stop"],
        hasSendNowAction: true,
        queueRemovedAfterClear: true,
        revokedQueuedBlob: true,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("supports queue Edit/Remove and drains on ready", () => {
    vi.useFakeTimers();
    const submitted: string[] = [];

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
            onSubmit={(message) => {
              submitted.push(message.text);
            }}
            status={status}
          >
            <ComposerInset>
              <ComposerQueue />
              <ComposerBody>
                <ComposerEditor />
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
      const editor = requireEditor(container);

      act(() => {
        typeInEditor(editor, "First queued");
      });
      act(() => {
        dispatchKey(editor, "Enter");
      });
      act(() => {
        typeInEditor(editor, "Second queued");
      });
      act(() => {
        dispatchKey(editor, "Enter");
      });

      const queuedCountAfterAdd = container.querySelectorAll(
        '[data-slot="composer-queue"] li'
      ).length;

      const [, secondRemove] = container.querySelectorAll(
        'button[aria-label="Remove from queue"]'
      );
      act(() => {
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
      const editedDraft = getEditorText(editor);

      act(() => {
        dispatchKey(editor, "Enter");
      });
      act(() => {
        requireEl(container, '[data-testid="finish-stream"]').click();
      });
      act(() => {
        vi.advanceTimersByTime(10);
      });

      expect({
        queuedCountAfterAdd,
        queuedCountAfterRemove,
        editedDraft,
        submitted,
      }).toStrictEqual({
        queuedCountAfterAdd: 2,
        queuedCountAfterRemove: 1,
        editedDraft: "First queued",
        submitted: ["First queued"],
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("supports fuzzy/@path search, Ctrl+N/P & Home/End navigation, Mod+Enter pass-through, and async onSearch abort", async () => {
    const submitted: string[] = [];
    const abortedQueries: string[] = [];
    let activeResolvers: AsyncSearchResolver[] = [];

    const onSearch = async (
      query: string,
      signal: AbortSignal
    ): Promise<readonly ComposerMenuItem[]> =>
      // oxlint-disable-next-line promise/avoid-new -- Controlled promise verifies abort & stale-while-revalidate.
      await new Promise((resolve) => {
        signal.addEventListener("abort", () => {
          abortedQueries.push(query);
        });
        activeResolvers.push({ query, resolve });
      });

    act(() => {
      root.render(
        <Providers>
          <Composer
            onSubmit={(message) => {
              submitted.push(message.text);
            }}
          >
            <ComposerBody>
              <ComposerEditor />
              <ComposerMenu mode="mention" onSearch={onSearch} trigger="@" />
            </ComposerBody>
          </Composer>
        </Providers>
      );
    });

    const editor = requireEditor(container);
    act(() => {
      typeInEditor(editor, "Check @e");
    });
    const firstQuery = activeResolvers.at(-1);
    act(() => {
      typeInEditor(editor, "nv");
    });
    const secondQuery = activeResolvers.at(-1);

    await act(async () => {
      secondQuery?.resolve([
        {
          value: "../shared/src/envelope.ts",
          label: "envelope.ts",
          path: "src/envelope.ts",
          rootLabel: "shared",
          hint: "src",
          kind: "file",
        },
        {
          value: "src/env.ts",
          label: "env.ts",
          path: "src/env.ts",
          kind: "file",
        },
        {
          value: "src/events.ts",
          label: "events.ts",
          path: "src/events.ts",
          kind: "file",
        },
      ]);
      await Promise.resolve();
    });
    activeResolvers = [];

    const menuEl = document.body.querySelector('[data-slot="composer-menu"]');
    const hasRootBadge = menuEl?.textContent?.includes("shared") ?? false;

    // Ctrl+N moves down, End jumps to last, Home jumps to first, Ctrl+P wraps to last.
    act(() => {
      dispatchKey(editor, "n", { ctrlKey: true });
    });
    const afterCtrlN =
      document.body.querySelector('[role="option"][aria-selected="true"]')
        ?.textContent ?? "";

    act(() => {
      dispatchKey(editor, "End");
    });
    const afterEnd =
      document.body.querySelector('[role="option"][aria-selected="true"]')
        ?.textContent ?? "";

    act(() => {
      dispatchKey(editor, "Home");
    });
    const afterHome =
      document.body.querySelector('[role="option"][aria-selected="true"]')
        ?.textContent ?? "";

    act(() => {
      dispatchKey(editor, "p", { ctrlKey: true });
    });
    const afterCtrlP =
      document.body.querySelector('[role="option"][aria-selected="true"]')
        ?.textContent ?? "";

    // Mod+Enter must NOT be intercepted by ComposerMenu and must submit the prompt instead.
    document.documentElement.dataset.platform = "macos";
    act(() => {
      dispatchKey(editor, "Enter", { metaKey: true });
    });

    const fuzzyItems: readonly ComposerMenuItem[] = [
      {
        value: "packages/ui/src/blocks/composer/composer.tsx",
        label: "composer.tsx",
        path: "packages/ui/src/blocks/composer/composer.tsx",
      },
      {
        value: "../shared-protocol/src/envelope.ts",
        label: "envelope.ts",
        path: "src/envelope.ts",
        rootLabel: "shared-protocol",
      },
    ];

    expect({
      firstQueryAborted:
        firstQuery !== undefined && abortedQueries.includes(firstQuery.query),
      hasRootBadge,
      afterCtrlN,
      afterEnd,
      afterHome,
      afterCtrlP,
      submittedOnModEnter: submitted,
      subsequenceMatch: filterItems(fuzzyItems, "cptsx", 5).map(
        (item) => item.label
      ),
      multiRootPathMatch: filterItems(fuzzyItems, "shared/env", 5).map(
        (item) => item.label
      ),
      parsedLines: [
        parseMentionQuery("composer.tsx:120-145"),
        parseMentionQuery("ws.ts:42"),
        parseMentionQuery("ws.ts#L10-L24"),
        parseMentionQuery("composer.tsx:"),
      ],
    }).toStrictEqual({
      firstQueryAborted: true,
      hasRootBadge: true,
      afterCtrlN: "env.ts",
      afterEnd: "events.ts",
      afterHome: "envelope.tssharedsrc",
      afterCtrlP: "events.ts",
      submittedOnModEnter: ["Check @env"],
      subsequenceMatch: ["composer.tsx"],
      multiRootPathMatch: ["envelope.ts"],
      parsedLines: [
        {
          searchQuery: "composer.tsx",
          lineRange: { start: 120, end: 145 },
        },
        { searchQuery: "ws.ts", lineRange: { start: 42 } },
        { searchQuery: "ws.ts", lineRange: { start: 10, end: 24 } },
        { searchQuery: "composer.tsx", lineRange: undefined },
      ],
    });
  });

  it("supports Scheme A (@ agent, # code with #123 guard), single-row root/kind filter bar, long-path footer, and file:lines chip insertion", async () => {
    const submitted: ComposerMessage[] = [];
    const agentItems: readonly ComposerMenuItem[] = [
      {
        value: "agent:reviewer",
        label: "reviewer",
        kind: "agent",
        description: "P0/P1 audit",
        group: "Agents",
      },
    ];
    const codeItems: readonly ComposerMenuItem[] = [
      {
        value: "packages/ui/src/blocks/composer/composer.tsx",
        label: "composer.tsx",
        path: "packages/ui/src/blocks/composer/composer.tsx",
        hint: "apps/daemon/src/infrastructure/worktree/deep/composer",
        kind: "file",
      },
      {
        value: "../shared-protocol/src/envelope.ts",
        label: "envelope.ts",
        path: "src/envelope.ts",
        rootLabel: "shared-protocol",
        kind: "file",
      },
      {
        value: "packages/ui",
        label: "packages/ui",
        path: "packages/ui",
        kind: "folder",
      },
    ];

    act(() => {
      root.render(
        <Providers>
          <Composer
            onSubmit={(message) => {
              submitted.push(message);
            }}
          >
            <ComposerBody>
              <ComposerEditor />
              <ComposerMenu items={agentItems} mode="mention" trigger="@" />
              <ComposerMenu
                items={codeItems}
                mode="mention"
                roots={[
                  { id: "maltor", label: "Maltor", primary: true },
                  { id: "shared-protocol", label: "shared-protocol" },
                ]}
                trigger="#"
              />
            </ComposerBody>
          </Composer>
        </Providers>
      );
    });

    const editor = requireEditor(container);

    // Pure-digit `#123` issue reference must NOT open the `#` code menu.
    act(() => {
      typeInEditor(editor, "Fixes #123");
    });
    const menuOpenForIssueNumber =
      document.body.querySelector('[data-slot="composer-menu"]') !== null;

    // `@` opens Agents menu cleanly with zero code clutter.
    act(() => {
      clearAndTypeInEditor(editor, "Ask @rev");
    });
    act(() => {
      dispatchKey(editor, "Enter");
    });
    await flushMicrotasks();
    const agentChipKind = requireEl(
      editor,
      '[data-slot="composer-mention-chip"]'
    ).dataset.mentionKind;

    // `#` opens Code Context menu with single-row filter bar + full-path footer.
    act(() => {
      typeInEditor(editor, "inspect #");
    });

    const hasSingleFilterRow =
      document.body.querySelector('[data-slot="composer-menu-filters"]') !==
      null;
    const hasRootSwitch =
      document.body.querySelector('[data-slot="composer-menu-root-switch"]') !==
      null;
    const hasKindStrip =
      document.body.querySelector('[data-slot="composer-menu-kinds"]') !== null;
    const footerEl = document.body.querySelector(
      '[data-slot="composer-menu-footer"]'
    );
    const footerPath =
      footerEl?.textContent?.includes(
        "packages/ui/src/blocks/composer/composer.tsx"
      ) ?? false;
    const menuEl = document.body.querySelector('[data-slot="composer-menu"]');
    const footerKbdTexts = new Set(
      [...(footerEl?.querySelectorAll('[data-slot="kbd"]') ?? [])].map((el) =>
        el.textContent?.trim()
      )
    );
    const headerKbdTexts = [
      ...(menuEl?.querySelectorAll('[data-slot="kbd"]') ?? []),
    ]
      .filter((el) => footerEl === null || !footerEl.contains(el))
      .map((el) => el.textContent?.trim());

    // Click "Folders" kind filter: only folder item remains.
    const foldersTab = [
      ...document.body.querySelectorAll(
        '[data-slot="composer-menu-kinds"] button'
      ),
    ].find((btn) => btn.textContent?.trim() === "Folders");
    act(() => {
      if (foldersTab instanceof HTMLButtonElement) {
        foldersTab.click();
      }
    });
    const folderOnlyLabels = [
      ...document.body.querySelectorAll('[role="option"]'),
    ].map((opt) => opt.textContent?.trim());

    // Shift+Tab cycles kind back to All, then Alt+ArrowRight twice selects "shared-protocol".
    act(() => {
      dispatchKey(editor, "Tab", { shiftKey: true });
    });
    act(() => {
      dispatchKey(editor, "ArrowRight", { altKey: true });
    });
    act(() => {
      dispatchKey(editor, "ArrowRight", { altKey: true });
    });
    const activeRootAfterAltRight =
      document.body
        .querySelector('[data-slot="composer-menu-root-switch"]')
        ?.textContent?.trim() ?? "";
    const sharedOnlyCount =
      document.body.querySelectorAll('[role="option"]').length;

    // Alt+ArrowRight wraps back to "All dirs", then type `#composer.tsx:120-145` and press Enter.
    act(() => {
      dispatchKey(editor, "ArrowRight", { altKey: true });
    });
    act(() => {
      typeInEditor(editor, "composer.tsx:120-145");
    });
    const linePreviewBadge =
      document.body
        .querySelector('[data-slot="composer-menu-line-range"]')
        ?.textContent?.trim() ?? "";
    act(() => {
      dispatchKey(editor, "Enter");
    });
    await flushMicrotasks();
    const chipTexts = [
      ...editor.querySelectorAll('[data-slot="composer-mention-chip"]'),
    ].map((el) => el.textContent?.trim());
    act(() => {
      dispatchKey(editor, "Enter");
    });

    expect({
      menuOpenForIssueNumber,
      agentChipKind,
      hasSingleFilterRow,
      hasRootSwitch,
      hasKindStrip,
      footerPath,
      headerHasTabKbd: headerKbdTexts.includes("Tab"),
      footerHasArrowKbds: footerKbdTexts.has("←") && footerKbdTexts.has("→"),
      folderOnlyLabels,
      activeRootAfterAltRight,
      sharedOnlyCount,
      linePreviewBadge,
      chipTexts,
      submittedText: submitted[0]?.text,
      submittedLineRange: submitted[0]?.mentions[1]?.lineRange,
    }).toStrictEqual({
      menuOpenForIssueNumber: false,
      agentChipKind: "agent",
      hasSingleFilterRow: true,
      hasRootSwitch: true,
      hasKindStrip: true,
      footerPath: true,
      headerHasTabKbd: true,
      footerHasArrowKbds: true,
      folderOnlyLabels: ["packages/ui"],
      activeRootAfterAltRight: "shared-protocol",
      sharedOnlyCount: 1,
      linePreviewBadge: ":120-145",
      chipTexts: ["reviewer", "composer.tsx:120-145"],
      submittedText: "Ask @reviewer inspect #composer.tsx:120-145",
      submittedLineRange: { start: 120, end: 145 },
    });
  });

  it("handles focused mid-sentence vs unfocused end insertion and updates pasted screenshot label/uri after upload", async () => {
    const submitted: ComposerMessage[] = [];
    const uploadResolvers: ((result: unknown) => void)[] = [];
    const upload = vi.fn<ComposerUpload>(
      async () =>
        // oxlint-disable-next-line promise/avoid-new -- Controlled promise verifies upload metadata promotion.
        await new Promise((resolve) => {
          uploadResolvers.push(resolve);
        })
    );

    act(() => {
      root.render(
        <Providers>
          <Composer
            onSubmit={(message) => {
              submitted.push(message);
            }}
            upload={upload}
          >
            <ComposerBody>
              <ComposerEditor />
            </ComposerBody>
          </Composer>
        </Providers>
      );
    });

    const editor = requireEditor(container);

    // 1. Focused mid-sentence: paste 2 files sequentially at caret, preserving surrounding text.
    act(() => {
      typeInEditor(editor, "alpha beta");
    });
    act(() => {
      setCaretInEditor(editor, 6);
    });
    const img1 = new File(["png"], "image.png", { type: "image/png" });
    const img2 = new File(["png"], "diagram.png", { type: "image/png" });
    act(() => {
      dispatchPasteFiles(editor, [img1, img2]);
    });
    await flushMicrotasks();

    const midSentencePills = [
      ...editor.querySelectorAll('[data-slot="composer-mention-chip"]'),
    ].map((el) => ({
      kind: el instanceof HTMLElement ? el.dataset.mentionKind : undefined,
      text: el.textContent?.trim(),
    }));
    const textAroundPills = editor.textContent ?? "";
    const startsWithAlpha = textAroundPills.startsWith("alpha ");
    const endsWithBeta = textAroundPills.endsWith("beta");

    // 2. Upload resolves with canonical name & uri → pill label and serialized uri update in place.
    await act(async () => {
      uploadResolvers[0]?.({
        name: "screenshot-2209.png",
        uri: "/api/blobs/abc",
        previewUrl: "blob:uploaded-shot",
      });
      uploadResolvers[1]?.({
        uri: "/api/blobs/def",
        previewUrl: "blob:uploaded-diagram",
      });
      await Promise.resolve();
      await Promise.resolve();
    });
    await flushMicrotasks();

    const updatedFirstLabel =
      editor
        .querySelectorAll('[data-slot="composer-mention-chip"]')[0]
        ?.textContent?.trim() ?? "";

    // 3. Unfocused editor: adding a file appends at the end and focuses the editor.
    act(() => {
      editor.blur();
    });
    const noteFile = new File(["hi"], "notes.txt", { type: "text/plain" });
    act(() => {
      dispatchFileInput(container, [noteFile]);
    });
    await flushMicrotasks();
    await act(async () => {
      uploadResolvers[2]?.({ uri: "/api/blobs/notes" });
      await Promise.resolve();
      await Promise.resolve();
    });
    await flushMicrotasks();

    const focusedAfterUnfocusedAdd = document.activeElement === editor;
    const allPillLabelsAfterAppend = [
      ...editor.querySelectorAll('[data-slot="composer-mention-chip"]'),
    ].map((el) => el.textContent?.trim());

    act(() => {
      dispatchKey(editor, "Enter");
    });

    const firstImageBlock = submitted[0]?.blocks.find(
      (block) => block.type === "image"
    );

    expect({
      midSentencePills,
      startsWithAlpha,
      endsWithBeta,
      textAroundPills,
      updatedFirstLabel,
      focusedAfterUnfocusedAdd,
      allPillLabelsAfterAppend,
      firstImageBlockName:
        firstImageBlock?.type === "image" ? firstImageBlock.name : null,
      firstImageBlockUri:
        firstImageBlock?.type === "image" ? firstImageBlock.uri : null,
      attachmentsStrip: container.querySelector(
        '[data-slot="composer-attachments"]'
      ),
    }).toStrictEqual({
      midSentencePills: [
        { kind: "image", text: "Image" },
        { kind: "image", text: "diagram.png" },
      ],
      startsWithAlpha: true,
      endsWithBeta: true,
      textAroundPills: "alpha Image diagram.png beta",
      updatedFirstLabel: "screenshot-2209.png",
      focusedAfterUnfocusedAdd: true,
      allPillLabelsAfterAppend: [
        "screenshot-2209.png",
        "diagram.png",
        "notes.txt",
      ],
      firstImageBlockName: "screenshot-2209.png",
      firstImageBlockUri: "/api/blobs/abc",
      attachmentsStrip: null,
    });
  });

  it("shows 150ms image hover preview, hides on icon hover, opens Lightbox on body click, and gates capabilities.image=false", async () => {
    vi.useFakeTimers();
    const rejected: string[] = [];
    const imageFile = new File(["png"], "diagram.png", { type: "image/png" });
    const secondImage = new File(["png"], "trace.png", { type: "image/png" });

    try {
      act(() => {
        root.render(
          <Providers>
            <Composer
              defaultFiles={[
                {
                  id: "img-1",
                  file: imageFile,
                  name: "diagram.png",
                  size: 1024,
                  type: "image/png",
                  state: "done",
                  source: "pasted",
                  preview: "blob:diagram-preview",
                },
                {
                  id: "img-2",
                  file: secondImage,
                  name: "trace.png",
                  size: 2048,
                  type: "image/png",
                  state: "done",
                  source: "uploaded",
                  preview: "blob:trace-preview",
                },
              ]}
              onSubmit={() => {
                // Unused in hover preview and lightbox test.
              }}
            >
              <ComposerBody>
                <ComposerEditor />
              </ComposerBody>
            </Composer>
          </Providers>
        );
      });
      await flushMicrotasks();

      const editor = requireEditor(container);
      const [firstPill] = editor.querySelectorAll(
        '[data-slot="composer-mention-chip"][data-mention-kind="image"]'
      );
      if (!(firstPill instanceof HTMLElement)) {
        throw new TypeError("Expected first inline image pill");
      }
      const pillBody = requireEl(firstPill, '[data-slot="composer-pill-body"]');
      const pillIcon = requireEl(firstPill, '[data-slot="composer-pill-icon"]');

      // Hover body: NOT visible before 150ms, appears at >=150ms.
      act(() => {
        hoverEnter(pillBody);
        vi.advanceTimersByTime(149);
      });
      const previewBefore150 =
        document.body.querySelector(
          '[data-slot="composer-image-hover-preview"]'
        ) !== null;

      act(() => {
        vi.advanceTimersByTime(1);
      });
      const previewAt150 =
        document.body.querySelector(
          '[data-slot="composer-image-hover-preview"]'
        ) !== null;

      // Sliding mouse onto left icon immediately hides preview and swaps to × remove badge.
      act(() => {
        hoverLeave(pillBody, pillIcon);
        hoverEnter(pillIcon, pillBody);
      });
      const previewAfterIconHover =
        document.body.querySelector(
          '[data-slot="composer-image-hover-preview"]'
        ) !== null;
      const removeBadgeOnIconHover =
        pillIcon.querySelector('[data-slot="composer-mention-remove"]') !==
        null;

      // Sliding straight from left icon back onto body in the same tick still schedules the 150ms preview.
      act(() => {
        hoverLeave(pillIcon, pillBody);
        hoverEnter(pillBody, pillIcon);
        vi.advanceTimersByTime(150);
      });
      const previewReopenedFromIcon =
        document.body.querySelector(
          '[data-slot="composer-image-hover-preview"]'
        ) !== null;

      // Clicking body opens image-lightbox (hiding hover preview).
      act(() => {
        pillBody.click();
      });
      const lightbox = document.body.querySelector(
        '[data-slot="image-lightbox"]'
      );
      const lightboxOpened = lightbox instanceof HTMLElement;

      // Deleting the first image inside Lightbox removes its inline pill and advances to the second image.
      act(() => {
        const removeBtn = document.body.querySelector(
          '[data-slot="image-lightbox-remove"]'
        );
        if (removeBtn instanceof HTMLButtonElement) {
          removeBtn.click();
        }
      });
      await flushMicrotasks();

      const lightboxAfterRemove = document.body.querySelector(
        '[data-slot="image-lightbox"]'
      );
      const advancedToSecondImage =
        lightboxAfterRemove instanceof HTMLElement &&
        (lightboxAfterRemove.textContent?.includes("trace.png") ?? false);
      const remainingImagePills = editor.querySelectorAll(
        '[data-slot="composer-mention-chip"][data-mention-kind="image"]'
      ).length;

      // Switch to real timers before closing Lightbox so focus restoration matches normal runtime.
      vi.useRealTimers();
      act(() => {
        if (lightboxAfterRemove instanceof HTMLElement) {
          dispatchKey(lightboxAfterRemove, "Escape");
        }
      });
      await flushMicrotasks();
      const lightboxClosed =
        document.body.querySelector('[data-slot="image-lightbox"]') === null;
      const editorFocusedAfterClose = document.activeElement === editor;

      // Gated mode: capabilities.image === false rejects images from both file input and paste,
      // and shows the unsupported row in the add menu.
      act(() => {
        root.render(
          <Providers>
            <Composer
              capabilities={{ image: false }}
              key="no-images"
              onReject={(file, reason) => {
                rejected.push(`${file.name}:${reason}`);
              }}
              onSubmit={() => {
                // Unused in capability gating test.
              }}
            >
              <ComposerBody>
                <ComposerTools>
                  <ComposerAddMenu />
                </ComposerTools>
                <ComposerEditor />
              </ComposerBody>
            </Composer>
          </Providers>
        );
      });
      act(() => {
        dispatchFileInput(container, [
          new File(["png"], "blocked.png", { type: "image/png" }),
        ]);
        dispatchPasteFiles(requireEditor(container), [
          new File(["png"], "pasted-blocked.png", { type: "image/png" }),
        ]);
      });
      act(() => {
        requireEl(container, 'button[aria-label="Add files and more"]').click();
      });
      const hasUnsupportedMenuItem =
        document.body.querySelector(
          '[data-slot="composer-images-unsupported"]'
        ) !== null;

      expect({
        previewBefore150,
        previewAt150,
        previewAfterIconHover,
        removeBadgeOnIconHover,
        previewReopenedFromIcon,
        lightboxOpened,
        advancedToSecondImage,
        remainingImagePills,
        lightboxClosed,
        editorFocusedAfterClose,
        rejected,
        hasUnsupportedMenuItem,
        attachmentsStrip: container.querySelector(
          '[data-slot="composer-attachments"]'
        ),
      }).toStrictEqual({
        previewBefore150: false,
        previewAt150: true,
        previewAfterIconHover: false,
        removeBadgeOnIconHover: true,
        previewReopenedFromIcon: true,
        lightboxOpened: true,
        advancedToSecondImage: true,
        remainingImagePills: 1,
        lightboxClosed: true,
        editorFocusedAfterClose: true,
        rejected: [
          "blocked.png:Current model does not support image attachments",
          "pasted-blocked.png:Current model does not support image attachments",
        ],
        hasUnsupportedMenuItem: true,
        attachmentsStrip: null,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("replaces a pasted long-text pill in-place when clicking Insert as text in the reading dialog", async () => {
    const longPaste = "LINE_ONE\nLINE_TWO\nLINE_THREE";

    act(() => {
      root.render(
        <Providers>
          <Composer
            onSubmit={() => {
              // Unused in pasted text replacement test.
            }}
            pasteLimit={15}
          >
            <ComposerBody>
              <ComposerEditor />
            </ComposerBody>
          </Composer>
        </Providers>
      );
    });

    const editor = requireEditor(container);
    act(() => {
      typeInEditor(editor, "before  after");
    });
    act(() => {
      setCaretInEditor(editor, 7);
    });
    act(() => {
      dispatchPasteText(editor, longPaste);
    });
    await flushMicrotasks();

    const pastedPill = requireEl(
      editor,
      '[data-slot="composer-mention-chip"][data-mention-kind="attachment"]'
    );
    act(() => {
      requireEl(pastedPill, '[data-slot="composer-pill-body"]').click();
    });
    const dialog = document.body.querySelector('[role="dialog"]');
    const dialogOpened = dialog instanceof HTMLElement;
    const insertBtn = [...(dialog?.querySelectorAll("button") ?? [])].find(
      (btn) => btn.textContent?.trim() === "Insert as text"
    );
    act(() => {
      insertBtn?.click();
    });
    await flushMicrotasks();

    const dialogClosed =
      document.body.querySelector('[role="dialog"]') === null;
    const remainingPills = editor.querySelectorAll(
      '[data-slot="composer-mention-chip"]'
    ).length;
    const textAfterReplace = editor.textContent ?? "";

    expect({
      dialogOpened,
      dialogClosed,
      insertBtnText: insertBtn?.textContent?.trim() ?? null,
      remainingPills,
      textAfterReplace,
      replacedInPlace:
        textAfterReplace.startsWith("before ") &&
        textAfterReplace.includes("LINE_ONE") &&
        textAfterReplace.includes("LINE_THREE") &&
        textAfterReplace.endsWith(" after"),
    }).toStrictEqual({
      dialogOpened: true,
      dialogClosed: true,
      insertBtnText: "Insert as text",
      remainingPills: 0,
      textAfterReplace: "before LINE_ONELINE_TWOLINE_THREE  after",
      replacedInPlace: true,
    });
  });

  it("soft-deletes pills for real Mod+Z resurrection (icon x and Lightbox delete) and manages blob URL cleanup on submit and unmount", async () => {
    const revoked: string[] = [];
    vi.spyOn(URL, "revokeObjectURL").mockImplementation((url) => {
      revoked.push(url);
    });
    const submitted: ComposerMessage[] = [];

    act(() => {
      root.render(
        <Providers>
          <Composer
            defaultFiles={[
              makeTestImage("soft-1", "one.png", "blob:soft-one"),
              makeTestImage("soft-2", "two.png", "blob:soft-two"),
            ]}
            key="soft-delete-undo"
            onSubmit={(message) => {
              submitted.push(message);
            }}
          >
            <ComposerBody>
              <ComposerEditor />
            </ComposerBody>
          </Composer>
        </Providers>
      );
    });
    await flushMicrotasks();

    const editor = requireEditor(container);

    // 1. Delete img-1 via icon-hover × → NOT revoked yet; Mod+Z resurrects pill + preview <img>.
    const firstIcon = requireEl(
      editor.querySelectorAll('[data-slot="composer-mention-chip"]')[0] ??
        editor,
      '[data-slot="composer-pill-icon"]'
    );
    act(() => {
      hoverEnter(firstIcon);
      firstIcon.click();
    });
    await flushMicrotasks();
    const countAfterIconDelete = editor.querySelectorAll(
      '[data-slot="composer-mention-chip"]'
    ).length;
    const revokedAfterIconDelete = [...revoked];

    act(() => {
      editor.focus();
      triggerNativeUndo(editor);
    });
    await flushMicrotasks();
    const revivedAfterIconUndo = editor.querySelectorAll(
      '[data-slot="composer-mention-chip"]'
    );
    const revivedFirstImgSrc =
      revivedAfterIconUndo[0]?.querySelector("img")?.getAttribute("src") ??
      null;

    // 2. Delete img-1 via Lightbox → NOT revoked yet; Mod+Z resurrects pill + preview <img>.
    act(() => {
      requireEl(
        revivedAfterIconUndo[0] ?? editor,
        '[data-slot="composer-pill-body"]'
      ).click();
    });
    act(() => {
      const removeBtn = document.body.querySelector(
        '[data-slot="image-lightbox-remove"]'
      );
      if (removeBtn instanceof HTMLButtonElement) {
        removeBtn.click();
      }
    });
    await flushMicrotasks();
    const lightboxAfterDelete = document.body.querySelector(
      '[data-slot="image-lightbox"]'
    );
    act(() => {
      if (lightboxAfterDelete instanceof HTMLElement) {
        dispatchKey(lightboxAfterDelete, "Escape");
      }
    });
    await flushMicrotasks();
    const revokedAfterLightboxDelete = [...revoked];

    act(() => {
      editor.focus();
      triggerNativeUndo(editor);
    });
    await flushMicrotasks();
    const countAfterLightboxUndo = editor.querySelectorAll(
      '[data-slot="composer-mention-chip"]'
    ).length;

    // 3. Delete img-2 and submit WITHOUT undoing:
    //    taken done img-1 MUST NOT be revoked; soft-deleted img-2 MUST be revoked immediately.
    const secondPill = [
      ...editor.querySelectorAll('[data-slot="composer-mention-chip"]'),
    ].find(
      (el) => el instanceof HTMLElement && el.dataset.mentionId === "soft-2"
    );
    if (!(secondPill instanceof HTMLElement)) {
      throw new TypeError("Expected soft-2 pill");
    }
    act(() => {
      requireEl(secondPill, '[data-slot="composer-pill-icon"]').click();
    });
    await flushMicrotasks();
    act(() => {
      dispatchKey(editor, "Enter");
    });
    const revokedAfterSubmit = [...revoked];
    const submittedFileIds = submitted[0]?.files.map((file) => file.id);

    // 3b. Mod+Z immediately after submit MUST NOT resurrect already-sent ghost pills.
    act(() => {
      editor.focus();
      triggerNativeUndo(editor);
    });
    await flushMicrotasks();
    const pillsAfterPostSubmitUndo = editor.querySelectorAll(
      '[data-slot="composer-mention-chip"]'
    ).length;
    const textAfterPostSubmitUndo = editor.textContent?.trim() ?? "";

    // 4. Unmount revokes remaining active + soft-deleted blob URLs.
    revoked.length = 0;
    act(() => {
      root.render(
        <Providers>
          <Composer
            defaultFiles={[
              makeTestImage("active-1", "active.png", "blob:active-unmount"),
              makeTestImage("pooled-1", "pooled.png", "blob:pooled-unmount"),
            ]}
            key="unmount-cleanup"
            onSubmit={() => {
              // Unused in unmount cleanup test.
            }}
          >
            <ComposerBody>
              <ComposerEditor />
            </ComposerBody>
          </Composer>
        </Providers>
      );
    });
    await flushMicrotasks();
    const unmountEditor = requireEditor(container);
    const pooledPill = [
      ...unmountEditor.querySelectorAll('[data-slot="composer-mention-chip"]'),
    ].find(
      (el) => el instanceof HTMLElement && el.dataset.mentionId === "pooled-1"
    );
    if (!(pooledPill instanceof HTMLElement)) {
      throw new TypeError("Expected pooled-1 pill");
    }
    act(() => {
      requireEl(pooledPill, '[data-slot="composer-pill-icon"]').click();
    });
    await flushMicrotasks();
    const revokedBeforeUnmount = [...revoked];
    act(() => {
      root.unmount();
    });
    const revokedOnUnmount = [...revoked];
    // Re-create root so afterEach unmount succeeds cleanly.
    root = createRoot(container);

    expect({
      countAfterIconDelete,
      revokedAfterIconDelete,
      revivedCountAfterIconUndo: revivedAfterIconUndo.length,
      revivedFirstImgSrc,
      revokedAfterLightboxDelete,
      countAfterLightboxUndo,
      submittedFileIds,
      revokedAfterSubmit,
      pillsAfterPostSubmitUndo,
      textAfterPostSubmitUndo,
      revokedBeforeUnmount,
      revokedOnUnmount: revokedOnUnmount.toSorted(),
    }).toStrictEqual({
      countAfterIconDelete: 1,
      revokedAfterIconDelete: [],
      revivedCountAfterIconUndo: 2,
      revivedFirstImgSrc: "blob:soft-one",
      revokedAfterLightboxDelete: [],
      countAfterLightboxUndo: 2,
      submittedFileIds: ["soft-1"],
      revokedAfterSubmit: ["blob:soft-two"],
      pillsAfterPostSubmitUndo: 0,
      textAfterPostSubmitUndo: "",
      revokedBeforeUnmount: [],
      revokedOnUnmount: ["blob:active-unmount", "blob:pooled-unmount"],
    });
  });

  it("serializes 1:1 interleaved ContentBlock[], downgrades oversized or unsupported images to resource_link, and rolls back failed submits losslessly", async () => {
    const submitted: ComposerMessage[] = [];
    let shouldFail = false;

    const img1: ComposerFile = {
      id: "img-1",
      file: new File(["a"], "one.png", { type: "image/png" }),
      name: "one.png",
      size: 100,
      type: "image/png",
      state: "done",
      preview: "blob:one",
    };
    const img2: ComposerFile = {
      id: "img-2",
      file: new File(["b"], "two.png", { type: "image/png" }),
      name: "two.png",
      size: 100,
      type: "image/png",
      state: "done",
      preview: "blob:two",
    };
    const traceFile: ComposerFile = {
      id: "file-trace",
      file: new File(["{}"], "trace.json", { type: "application/json" }),
      name: "trace.json",
      size: 40,
      type: "application/json",
      state: "done",
    };
    const agentMentions: readonly ComposerMention[] = [
      { id: "agent:reviewer", label: "reviewer", kind: "agent" },
      {
        id: "packages/ui/src/blocks/composer/composer.tsx",
        label: "composer.tsx",
        path: "packages/ui/src/blocks/composer/composer.tsx",
        kind: "file",
        lineRange: { start: 120, end: 145 },
      },
      { id: "img-1", label: "one.png", kind: "image" },
      { id: "img-2", label: "two.png", kind: "image" },
      { id: "file-trace", label: "trace.json", kind: "attachment" },
    ];

    const onSubmit = vi.fn<(message: ComposerMessage) => Promise<void>>(
      // oxlint-disable-next-line typescript/require-await -- Deliberately rejects synchronously on first microtask to exercise the submit/restore ref race.
      async (message) => {
        submitted.push(message);
        if (shouldFail) {
          throw new Error("network down");
        }
      }
    );

    act(() => {
      root.render(
        <Providers>
          <Composer
            defaultFiles={[img1, img2, traceFile]}
            defaultMentions={agentMentions}
            defaultValue="Ask @reviewer compare [Image one.png] with #composer.tsx:120-145 and [Image two.png] plus [trace.json]"
            key="interleaved"
            onSubmit={onSubmit}
          >
            <ComposerBody>
              <ComposerEditor />
            </ComposerBody>
          </Composer>
        </Providers>
      );
    });
    await flushMicrotasks();

    // First submit fails → rollback must restore exact inline doc + files losslessly.
    shouldFail = true;
    const editor = requireEditor(container);
    await act(async () => {
      dispatchKey(editor, "Enter");
      await Promise.resolve();
      await Promise.resolve();
    });
    await flushMicrotasks();

    const restoredMentionIds = [
      ...editor.querySelectorAll('[data-slot="composer-mention-chip"]'),
    ].map((el) => (el instanceof HTMLElement ? el.dataset.mentionId : null));

    // Second submit succeeds → verify 1:1 interleaved block sequence.
    shouldFail = false;
    act(() => {
      dispatchKey(editor, "Enter");
    });

    const interleavedSummary = (submitted[1]?.blocks ?? []).map((block) => {
      if (block.type === "text") {
        return { type: "text", text: block.text };
      }
      if (block.type === "image") {
        return { type: "image", fileId: block.fileId };
      }
      return {
        type: "resource_link",
        name: block.name,
        mentionKind: block.mentionKind,
        ...(block.lineRange === undefined
          ? {}
          : { lineRange: block.lineRange }),
      };
    });

    // Oversized image (size > maxInlineImageBytes) degrades to resource_link.
    const oversizedSubmitted: ComposerMessage[] = [];
    act(() => {
      root.render(
        <Providers>
          <Composer
            defaultFiles={[
              {
                ...img1,
                id: "big-img",
                name: "huge.png",
                size: 500,
                preview: "blob:huge",
              },
            ]}
            key="oversized"
            maxInlineImageBytes={200}
            onSubmit={(message) => {
              oversizedSubmitted.push(message);
            }}
          >
            <ComposerBody>
              <ComposerEditor />
            </ComposerBody>
          </Composer>
        </Providers>
      );
    });
    await flushMicrotasks();
    act(() => {
      dispatchKey(requireEditor(container), "Enter");
    });

    // Pre-attached image under capabilities={{ image: false }} degrades to resource_link.
    const downgradedSubmitted: ComposerMessage[] = [];
    act(() => {
      root.render(
        <Providers>
          <Composer
            capabilities={{ image: false }}
            defaultFiles={[
              {
                ...img1,
                id: "pre-img",
                name: "pre.png",
                preview: "blob:pre",
              },
            ]}
            key="downgraded"
            onSubmit={(message) => {
              downgradedSubmitted.push(message);
            }}
          >
            <ComposerBody>
              <ComposerEditor />
            </ComposerBody>
          </Composer>
        </Providers>
      );
    });
    await flushMicrotasks();
    act(() => {
      dispatchKey(requireEditor(container), "Enter");
    });

    expect({
      restoredMentionIds,
      interleavedSummary,
      oversizedBlock: oversizedSubmitted[0]?.blocks[0],
      downgradedBlock: downgradedSubmitted[0]?.blocks[0],
    }).toStrictEqual({
      restoredMentionIds: [
        "agent:reviewer",
        "img-1",
        "packages/ui/src/blocks/composer/composer.tsx",
        "img-2",
        "file-trace",
      ],
      interleavedSummary: [
        { type: "text", text: "Ask @reviewer compare" },
        { type: "image", fileId: "img-1" },
        { type: "text", text: "with" },
        {
          type: "resource_link",
          name: "composer.tsx",
          mentionKind: "file",
          lineRange: { start: 120, end: 145 },
        },
        { type: "text", text: "and" },
        { type: "image", fileId: "img-2" },
        { type: "text", text: "plus" },
        {
          type: "resource_link",
          name: "trace.json",
          mentionKind: "attachment",
        },
      ],
      oversizedBlock: {
        type: "resource_link",
        fileId: "big-img",
        name: "huge.png",
        uri: "blob:huge",
        mimeType: "image/png",
        size: 500,
        description: "Oversized image sent as resource link",
        mentionKind: "image",
      },
      downgradedBlock: {
        type: "resource_link",
        fileId: "pre-img",
        name: "pre.png",
        uri: "blob:pre",
        mimeType: "image/png",
        size: 100,
        description: "Image downgraded for text-only model",
        mentionKind: "image",
      },
    });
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
                <ComposerEditor />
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
    const insertedText = getEditorText(requireEditor(container));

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
              key={platform}
              onSubmit={(message) => {
                submitted.push(`${platform}:${message.text}`);
              }}
              submitOn="mod+enter"
            >
              <ComposerBody>
                <ComposerEditor />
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
    const macEditor = requireEditor(container);
    act(() => {
      typeInEditor(macEditor, "mac msg");
    });
    act(() => {
      dispatchKey(macEditor, "Enter", { ctrlKey: true, metaKey: false });
    });
    const submittedAfterMacCtrl = [...submitted];
    act(() => {
      dispatchKey(macEditor, "Enter", { metaKey: true, ctrlKey: false });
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
    const winEditor = requireEditor(container);
    act(() => {
      typeInEditor(winEditor, "win msg");
    });
    act(() => {
      dispatchKey(winEditor, "Enter", { metaKey: true, ctrlKey: false });
    });
    const submittedAfterWinMeta = [...submitted];
    act(() => {
      dispatchKey(winEditor, "Enter", { ctrlKey: true, metaKey: false });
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
              <ComposerEditor />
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

  it("splits long filenames while keeping short extensions intact and ignores dotfiles/invalid suffixes", () => {
    expect({
      zip: splitFilenameForDisplay(
        "0c5bc1540564e256b1ab5491aabd35039b6eeae6 (1).zip"
      ),
      tarGz: splitFilenameForDisplay("bundle.tar.gz"),
      dotfile: splitFilenameForDisplay(".gitignore"),
      trailingDot: splitFilenameForDisplay("notes."),
      tooLongExt: splitFilenameForDisplay("archive.longextension"),
      spaceInExt: splitFilenameForDisplay("file.tar gz"),
      slashInExt: splitFilenameForDisplay("dir.name/file"),
      noExt: splitFilenameForDisplay("README"),
    }).toStrictEqual({
      zip: {
        stem: "0c5bc1540564e256b1ab5491aabd35039b6eeae6 (1)",
        ext: ".zip",
      },
      tarGz: { stem: "bundle.tar", ext: ".gz" },
      dotfile: { stem: ".gitignore", ext: "" },
      trailingDot: { stem: "notes.", ext: "" },
      tooLongExt: { stem: "archive.longextension", ext: "" },
      spaceInExt: { stem: "file.tar gz", ext: "" },
      slashInExt: { stem: "dir.name/file", ext: "" },
      noExt: { stem: "README", ext: "" },
    });
  });

  it("keeps remove icon background-free, truncates long filenames inside overflow-clip pills, and uses crisp ink-step hover tone", async () => {
    const longZipName = "0c5bc1540564e256b1ab5491aabd35039b6eeae6 (1).zip";
    const zipFile: ComposerFile = {
      id: "zip-1",
      file: new File(["pk"], longZipName, { type: "application/zip" }),
      name: longZipName,
      size: 2048,
      type: "application/zip",
      state: "done",
    };

    act(() => {
      root.render(
        <Providers>
          <Composer
            defaultFiles={[zipFile]}
            defaultMentions={[
              { id: "zip-1", label: longZipName, kind: "attachment" },
              {
                id: "folder-1",
                label: "my.config.dir",
                path: "packages/my.config.dir",
                kind: "folder",
              },
            ]}
            defaultValue={`[${longZipName}] #my.config.dir`}
            onSubmit={() => {
              // Unused in pill truncation & styling test.
            }}
          >
            <ComposerBody>
              <ComposerEditor />
            </ComposerBody>
          </Composer>
        </Providers>
      );
    });
    await flushMicrotasks();

    const attachmentPill = requireEl(
      container,
      '[data-slot="composer-mention-chip"][data-mention-id="zip-1"]'
    );
    const folderPill = requireEl(
      container,
      '[data-slot="composer-mention-chip"][data-mention-id="folder-1"]'
    );
    const pillBody = requireEl(
      attachmentPill,
      '[data-slot="composer-pill-body"]'
    );
    const bodySpans = [...pillBody.querySelectorAll(":scope > span")].map(
      (el) => ({
        text: el.textContent,
        className: el.className,
      })
    );
    const folderSpans = [
      ...requireEl(
        folderPill,
        '[data-slot="composer-pill-body"]'
      ).querySelectorAll(":scope > span"),
    ].map((el) => el.textContent);

    const iconHotzone = requireEl(
      attachmentPill,
      '[data-slot="composer-pill-icon"]'
    );
    act(() => {
      hoverEnter(iconHotzone);
    });
    const removeBadge = requireEl(
      iconHotzone,
      '[data-slot="composer-mention-remove"]'
    );
    const removeHasBgClass = removeBadge.className
      .split(/\s+/u)
      .some((cls) => cls.startsWith("bg-"));

    expect({
      chipHasOverflowClip: attachmentPill.className.includes("overflow-clip"),
      chipHasMaxWidthClamp: attachmentPill.className.includes(
        "max-w-[min(14rem,calc(100%-0.5rem))]"
      ),
      chipHasNoTitle: attachmentPill.getAttribute("title") === null,
      chipUsesInkTone:
        attachmentPill.className.includes("bg-foreground/[0.055]") &&
        attachmentPill.className.includes("hover:bg-foreground/[0.11]") &&
        !attachmentPill.className.includes("bg-muted/75") &&
        !attachmentPill.className.includes("hover:bg-muted"),
      bodyHasContainment:
        pillBody.className.includes("min-w-0") &&
        pillBody.className.includes("flex-1") &&
        pillBody.className.includes("overflow-clip"),
      bodyLabelText: bodySpans[0]?.text,
      bodyLabelHasMinW0AndEllipsis:
        (bodySpans[0]?.className.includes("min-w-0") ?? false) &&
        (bodySpans[0]?.className.includes("text-ellipsis") ?? false),
      bodySpanCount: bodySpans.length,
      folderUnsplitSpans: folderSpans,
      removeHasBgClass,
    }).toStrictEqual({
      chipHasOverflowClip: true,
      chipHasMaxWidthClamp: true,
      chipHasNoTitle: true,
      chipUsesInkTone: true,
      bodyHasContainment: true,
      bodyLabelText: "0c5bc1540564e256…6 (1).zip",
      bodyLabelHasMinW0AndEllipsis: true,
      bodySpanCount: 1,
      folderUnsplitSpans: ["my.config.dir"],
      removeHasBgClass: false,
    });
  });

  it("shows unified 150ms hover info cards for non-image files, code mentions with lines, pasted text, and errors", async () => {
    vi.useFakeTimers();
    try {
      const longZipName = "0c5bc1540564e256b1ab5491aabd35039b6eeae6 (1).zip";
      const zipFile: ComposerFile = {
        id: "zip-1",
        file: new File(["pk"], longZipName, { type: "application/zip" }),
        name: longZipName,
        size: 2048,
        type: "application/zip",
        state: "done",
      };
      const pastedFile: ComposerFile = {
        id: "paste-1",
        file: new File(["line 1\nline 2\nline 3"], "pasted-text.txt", {
          type: "text/plain",
        }),
        name: "Pasted text",
        size: 20,
        type: "text/plain",
        state: "done",
        source: "pasted",
        pasted: { text: "line 1\nline 2\nline 3", lines: 3 },
      };
      const errorFile: ComposerFile = {
        id: "err-1",
        file: new File(["{}"], "payload.json", { type: "application/json" }),
        name: "payload.json",
        size: 512,
        type: "application/json",
        state: "error",
        error: "Upload rejected by server",
        retryable: true,
      };

      act(() => {
        root.render(
          <Providers>
            <Composer
              defaultFiles={[zipFile, pastedFile, errorFile]}
              defaultMentions={[
                { id: "zip-1", label: longZipName, kind: "attachment" },
                { id: "paste-1", label: "Pasted text", kind: "attachment" },
                { id: "err-1", label: "payload.json", kind: "attachment" },
                {
                  id: "file-1",
                  label: "composer-editor.tsx",
                  path: "packages/ui/src/blocks/composer/composer-editor.tsx",
                  kind: "file",
                  lineRange: { start: 120, end: 145 },
                },
              ]}
              defaultValue={`[${longZipName}] [Pasted text] [payload.json] #composer-editor.tsx:120-145`}
              onSubmit={() => {
                // Unused in unified hover card test.
              }}
            >
              <ComposerBody>
                <ComposerEditor />
              </ComposerBody>
            </Composer>
          </Providers>
        );
      });
      await flushMicrotasks();

      const readCardAfterHover = (mentionId: string) => {
        const chip = requireEl(
          container,
          `[data-slot="composer-mention-chip"][data-mention-id="${mentionId}"]`
        );
        const body = requireEl(chip, '[data-slot="composer-pill-body"]');
        const icon = requireEl(chip, '[data-slot="composer-pill-icon"]');

        act(() => {
          hoverEnter(body);
          vi.advanceTimersByTime(149);
        });
        const before150 =
          document.body.querySelector(
            '[data-slot="composer-pill-hover-card"]'
          ) !== null;

        act(() => {
          vi.advanceTimersByTime(1);
        });
        const cardText =
          document.body.querySelector('[data-slot="composer-pill-hover-card"]')
            ?.textContent ?? "";

        act(() => {
          hoverLeave(body, icon);
          hoverEnter(icon, body);
        });
        const afterIconHover =
          document.body.querySelector(
            '[data-slot="composer-pill-hover-card"]'
          ) !== null;

        act(() => {
          hoverLeave(icon);
        });

        return { before150, cardText, afterIconHover };
      };

      const zipCard = readCardAfterHover("zip-1");
      const fileCard = readCardAfterHover("file-1");
      const pastedCard = readCardAfterHover("paste-1");
      const errorCard = readCardAfterHover("err-1");

      expect({
        zipBefore150: zipCard.before150,
        zipAfterIconHover: zipCard.afterIconHover,
        zipHasFullName: zipCard.cardText.includes(longZipName),
        zipHasType: zipCard.cardText.includes("ZIP"),
        zipHasSize: zipCard.cardText.includes("2.0 KB"),
        fileHasPathAndLines: fileCard.cardText.includes(
          "packages/ui/src/blocks/composer/composer-editor.tsx:120-145"
        ),
        fileHasKindSubtitle: fileCard.cardText.includes("File"),
        pastedHasLines: pastedCard.cardText.includes("3 lines"),
        pastedHasSnippet: pastedCard.cardText.includes(
          "line 1\nline 2\nline 3"
        ),
        errorHasType: errorCard.cardText.includes("JSON"),
        errorHasReason: errorCard.cardText.includes(
          "Upload rejected by server"
        ),
      }).toStrictEqual({
        zipBefore150: false,
        zipAfterIconHover: false,
        zipHasFullName: true,
        zipHasType: true,
        zipHasSize: true,
        fileHasPathAndLines: true,
        fileHasKindSubtitle: true,
        pastedHasLines: true,
        pastedHasSnippet: true,
        errorHasType: true,
        errorHasReason: true,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("guards WebKit IME keys in open menus and anchors downward menus below ComposerInset", async () => {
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
                <ComposerEditor />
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
    await flushMicrotasks();

    const inset = requireEl(container, '[data-slot="composer-inset"]');
    const editor = requireEditor(container);

    // Position the composer near the top of the viewport so the menu opens downward below ComposerInset.
    vi.spyOn(inset, "getBoundingClientRect").mockReturnValue(
      new DOMRect(20, 40, 600, 180)
    );
    vi.spyOn(editor, "getBoundingClientRect").mockReturnValue(
      new DOMRect(28, 52, 580, 64)
    );

    act(() => {
      typeInEditor(editor, "@se");
    });
    await flushMicrotasks();

    const menu = requireEl(document.body, '[data-slot="composer-menu"]');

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
      editor.dispatchEvent(webkitEnter);
      editor.dispatchEvent(processArrow);
    });

    const selectedAfterIme = [...selected];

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
      webkitEnterPrevented: webkitEnter.defaultPrevented,
      processArrowPrevented: processArrow.defaultPrevented,
      selectedAfterIme,
      selectedAfterClick: selected,
    }).toStrictEqual({
      side: "bottom",
      menuY: "226px",
      webkitEnterPrevented: false,
      processArrowPrevented: false,
      selectedAfterIme: [],
      selectedAfterClick: ["src/session.ts"],
    });
  });

  it("revokes submitted preview URLs via releaseComposerFiles and aborts in-flight uploads on unmount", async () => {
    let urlCounter = 0;
    const createdUrls: string[] = [];
    const revokedUrls: string[] = [];
    vi.spyOn(URL, "createObjectURL").mockImplementation(() => {
      urlCounter += 1;
      const url = `blob:composer-release-${urlCounter}`;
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
                <ComposerEditor />
                <ComposerActions>
                  <ComposerSubmit />
                </ComposerActions>
              </ComposerBody>
            </Composer>
          </Providers>
        );
      });
    };

    renderWithUpload();
    await flushMicrotasks();
    act(() => {
      dispatchFileInput(container, [
        new File(["img"], "send-me.png", { type: "image/png" }),
      ]);
    });
    await flushMicrotasks();

    act(() => {
      dispatchKey(requireEditor(container), "Enter");
    });
    const revokedRightAfterSubmit = [...revokedUrls];

    const [firstSubmitted] = submitted;
    if (firstSubmitted !== undefined) {
      releaseComposerFiles(firstSubmitted.files);
    }
    const revokedAfterRelease = [...revokedUrls];

    renderWithUpload(pendingUpload);
    await flushMicrotasks();
    act(() => {
      dispatchFileInput(container, [
        new File(["img"], "unmount-me.png", { type: "image/png" }),
      ]);
    });
    await flushMicrotasks();

    const abortedBeforeUnmount = signals[0]?.aborted ?? false;
    act(() => {
      root.unmount();
    });
    root = createRoot(container);

    expect({
      createdUrls,
      revokedRightAfterSubmit,
      revokedAfterRelease,
      abortedBeforeUnmount,
      abortedAfterUnmount: signals[0]?.aborted ?? false,
      revokedAfterUnmount: revokedUrls,
    }).toStrictEqual({
      createdUrls: ["blob:composer-release-1", "blob:composer-release-2"],
      revokedRightAfterSubmit: [],
      revokedAfterRelease: ["blob:composer-release-1"],
      abortedBeforeUnmount: false,
      abortedAfterUnmount: true,
      revokedAfterUnmount: [
        "blob:composer-release-1",
        "blob:composer-release-2",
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
                <ComposerEditor />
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
      act(() => {
        vi.advanceTimersByTime(50);
      });
      const activeIntervalsAfterSyncThrow = vi.getTimerCount();
      const recordingBarAfterSyncThrow =
        container.querySelector('fieldset[aria-label="Dictation"]') !== null;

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
                  <ComposerEditor />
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

        act(() => {
          requireEl(container, 'button[aria-label="Voice input"]').click();
        });
        act(() => {
          requireEl(container, 'button[aria-label="Cancel dictation"]').click();
        });
        act(() => {
          requireEl(container, 'button[aria-label="Voice input"]').click();
        });

        await act(async () => {
          deferredRejects[0]?.(new Error("Permission dismissed"));
          await Promise.resolve();
          await Promise.resolve();
        });

        const session2StillRecording =
          container.querySelector('fieldset[aria-label="Dictation"]') !== null;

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
                  <ComposerEditor />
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

  it("runs blur filter keyframes on Linux, darwin, and macos while skipping animation under prefers-reduced-motion", async () => {
    const recordedByKey: Record<string, Keyframe[][]> = {};
    const originalDescriptor = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      "animate"
    );
    const originalMatchMediaDescriptor = Object.getOwnPropertyDescriptor(
      window,
      "matchMedia"
    );
    let activeKey = "";

    Object.defineProperty(HTMLElement.prototype, "animate", {
      configurable: true,
      writable: true,
      value(keyframes: Keyframe[]) {
        const list = recordedByKey[activeKey] ?? [];
        list.push(keyframes);
        recordedByKey[activeKey] = list;
        return {
          finished: Promise.resolve(),
          cancel: noopStub,
        };
      },
    });

    const captureEffortAnimation = async (
      platform: "linux" | "darwin" | "macos",
      reducedMotion = false
    ) => {
      activeKey = reducedMotion ? `${platform}-reduced` : platform;
      document.documentElement.dataset.platform = platform;
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        writable: true,
        value: (query: string) => ({
          matches: reducedMotion && query.includes("prefers-reduced-motion"),
          media: query,
          addEventListener: noopStub,
          removeEventListener: noopStub,
        }),
      });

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
      await captureEffortAnimation("linux", true);

      const hasFilter = (key: string) =>
        (recordedByKey[key] ?? []).some((frames) =>
          frames.some((frame) => "filter" in frame)
        );

      expect({
        linuxAnimated: (recordedByKey.linux ?? []).length > 0,
        linuxHasFilter: hasFilter("linux"),
        darwinAnimated: (recordedByKey.darwin ?? []).length > 0,
        darwinHasFilter: hasFilter("darwin"),
        macosAnimated: (recordedByKey.macos ?? []).length > 0,
        macosHasFilter: hasFilter("macos"),
        reducedAnimated: (recordedByKey["linux-reduced"] ?? []).length > 0,
      }).toStrictEqual({
        linuxAnimated: true,
        linuxHasFilter: true,
        darwinAnimated: true,
        darwinHasFilter: true,
        macosAnimated: true,
        macosHasFilter: true,
        reducedAnimated: false,
      });
    } finally {
      if (originalMatchMediaDescriptor === undefined) {
        Reflect.deleteProperty(window, "matchMedia");
      } else {
        Object.defineProperty(
          window,
          "matchMedia",
          originalMatchMediaDescriptor
        );
      }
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
              <ComposerEditor />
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
