"use client";

import {
  ArrowUp02Icon,
  Attachment01Icon,
  Cancel01Icon,
  File01Icon,
  PencilEdit01Icon,
  RefreshIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTitle,
  AttachmentTrigger,
} from "@maltor/ui/components/ui/attachment";
import { Button } from "@maltor/ui/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@maltor/ui/components/ui/dialog";
import { ScrollArea } from "@maltor/ui/components/ui/scroll-area";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@maltor/ui/components/ui/tooltip";
import { useMergedRef } from "@maltor/ui/hooks/use-merged-ref";
import {
  prefersReducedMotion,
  useSizeMorph,
} from "@maltor/ui/hooks/use-size-morph";
import { MOTION_DURATIONS, MOTION_EASE_OUT } from "@maltor/ui/motion/presets";
import { cn } from "cn";
import { AnimatePresence, m } from "motion/react";
import type { ComponentProps, ReactNode } from "react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { HotkeyKbd } from "./composer-controls";
import { haptic } from "./haptics";
import {
  formatBytes,
  insertText,
  isImeComposing,
  isPlatformMod,
  useIsMacPlatform,
} from "./text";
import type {
  ComposerContextValue,
  ComposerFile,
  ComposerFileOptions,
  ComposerLabels,
  ComposerMention,
  ComposerMenuHandle,
  ComposerMessage,
  ComposerQueuedMessage,
  ComposerStatus,
} from "./use-composer-files";
import {
  ComposerContext,
  DEFAULT_COMPOSER_LABELS,
  releaseComposerFiles,
  useComposer,
  useComposerFiles,
} from "./use-composer-files";

const noop = (): void => {
  // No cleanup needed for inactive effect branches.
};

const EMPTY_MENTIONS: readonly ComposerMention[] = [];
const EMPTY_QUEUE: readonly ComposerQueuedMessage[] = [];

const parsePx = (value: string): number => Number(value.replace(/px$/u, ""));

const subscribeCoarse = (onStoreChange: () => void): (() => void) => {
  if (typeof window.matchMedia !== "function") {
    return () => {
      // No media query listener available.
    };
  }
  const query = window.matchMedia("(pointer: coarse)");
  query.addEventListener("change", onStoreChange);
  return () => {
    query.removeEventListener("change", onStoreChange);
  };
};

const readCoarse = (): boolean =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(pointer: coarse)").matches;

const useCoarsePointer = (): boolean =>
  useSyncExternalStore(subscribeCoarse, readCoarse, () => false);

const shake = (element: HTMLElement | null): void => {
  if (
    element === null ||
    prefersReducedMotion() ||
    typeof element.animate !== "function"
  ) {
    return;
  }
  element.animate(
    [
      { translate: "0 0" },
      { translate: "-4px 0" },
      { translate: "4px 0" },
      { translate: "-2px 0" },
      { translate: "2px 0" },
      { translate: "0 0" },
    ],
    { duration: 280, easing: "ease-out" }
  );
};

const hasFiles = (event: DragEvent | React.DragEvent): boolean =>
  [...(event.dataTransfer?.types ?? [])].includes("Files");

const readDraft = (key: string): string => {
  try {
    return window.localStorage.getItem(`composer-draft:${key}`) ?? "";
  } catch {
    return "";
  }
};

const writeDraft = (key: string, value: string): void => {
  try {
    if (value.length > 0) {
      window.localStorage.setItem(`composer-draft:${key}`, value);
    } else {
      window.localStorage.removeItem(`composer-draft:${key}`);
    }
  } catch {
    // Storage quota or private browsing restrictions should never break typing.
  }
};

const isPrintable = (event: KeyboardEvent): boolean =>
  event.key.length === 1 &&
  event.key !== " " &&
  !event.ctrlKey &&
  !event.metaKey &&
  !event.altKey &&
  !event.isComposing;

const isEditable = (element: Element | null): boolean =>
  element instanceof HTMLElement &&
  (element.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(element.tagName));

const resolveBlockedReason = ({
  textLength,
  maxLength,
  uploading,
  failed,
  labels,
}: {
  readonly textLength: number;
  readonly maxLength?: number | undefined;
  readonly uploading: boolean;
  readonly failed: boolean;
  readonly labels: ComposerLabels;
}): string | null => {
  if (maxLength !== undefined && textLength > maxLength) {
    return labels.overMaxLength(maxLength);
  }
  if (uploading) {
    return labels.waitingUploads;
  }
  if (failed) {
    return labels.failedUploads;
  }
  return null;
};

const useWindowDropFiles = ({
  enabled,
  onFiles,
  setDragging,
  textareaRef,
}: {
  readonly enabled: boolean;
  readonly onFiles: (files: readonly File[]) => void;
  readonly setDragging: (value: boolean) => void;
  readonly textareaRef: React.RefObject<HTMLTextAreaElement | null>;
}): void => {
  useEffect(() => {
    if (!enabled) {
      return noop;
    }
    let depth = 0;
    const enter = (event: DragEvent) => {
      if (!hasFiles(event)) {
        return;
      }
      depth += 1;
      setDragging(true);
    };
    const over = (event: DragEvent) => {
      if (hasFiles(event)) {
        event.preventDefault();
      }
    };
    const leave = (event: DragEvent) => {
      if (!hasFiles(event)) {
        return;
      }
      depth = Math.max(0, depth - 1);
      if (depth === 0) {
        setDragging(false);
      }
    };
    const drop = (event: DragEvent) => {
      if (!hasFiles(event)) {
        return;
      }
      event.preventDefault();
      depth = 0;
      setDragging(false);
      onFiles([...(event.dataTransfer?.files ?? [])]);
      textareaRef.current?.focus();
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, [enabled, onFiles, setDragging, textareaRef]);
};

const useFocusOnType = (
  enabled: boolean,
  textareaRef: React.RefObject<HTMLTextAreaElement | null>
): void => {
  useEffect(() => {
    if (!enabled) {
      return noop;
    }
    const onKey = (event: KeyboardEvent) => {
      const active = document.activeElement;
      if (
        event.defaultPrevented ||
        !isPrintable(event) ||
        (active !== null && active !== document.body) ||
        isEditable(active) ||
        document.querySelector(
          "[aria-modal=true], [role=dialog][data-open]"
        ) !== null
      ) {
        return;
      }
      textareaRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [enabled, textareaRef]);
};

const GlobalDropOverlay = ({
  visible,
  label,
}: {
  readonly visible: boolean;
  readonly label: string;
}) => (
  <AnimatePresence>
    {visible ? (
      <m.div
        animate={{ opacity: 1 }}
        aria-hidden="true"
        className="bg-background/90 pointer-events-none fixed inset-0 z-50 flex items-center justify-center"
        exit={{ opacity: 0 }}
        initial={{ opacity: 0 }}
        transition={{
          duration: MOTION_DURATIONS.fast,
          ease: MOTION_EASE_OUT,
        }}
      >
        <div className="border-foreground/25 bg-card/95 text-muted-foreground flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed px-10 py-8 text-sm shadow-lg">
          <HugeiconsIcon
            aria-hidden="true"
            className="text-foreground size-6"
            icon={Attachment01Icon}
            strokeWidth={1.8}
          />
          {label}
        </div>
      </m.div>
    ) : null}
  </AnimatePresence>
);

const useDrainQueue = ({
  busy,
  queue,
  setQueue,
  deliver,
}: {
  readonly busy: boolean;
  readonly queue: readonly ComposerQueuedMessage[];
  readonly setQueue: (next: ComposerQueuedMessage[]) => void;
  readonly deliver: (message: ComposerMessage) => void;
}): void => {
  // Drain the next queued message asynchronously once streaming finishes so the
  // completed turn commits cleanly before dispatching the queued follow-up.
  useEffect(() => {
    if (busy || queue.length === 0) {
      return noop;
    }
    const [first, ...rest] = queue;
    if (first === undefined) {
      return noop;
    }
    const timer = setTimeout(() => {
      setQueue(rest);
      deliver(first);
    }, 0);
    return () => {
      clearTimeout(timer);
    };
  }, [busy, queue, setQueue, deliver]);
};

const useComposerQueue = ({
  defaultQueue,
  busy,
  deliver,
  onStop,
  restoreFiles,
  setMentions,
  setText,
  textareaRef,
}: {
  readonly defaultQueue: readonly ComposerQueuedMessage[];
  readonly busy: boolean;
  readonly deliver: (message: ComposerMessage) => void;
  readonly onStop?: (() => void) | undefined;
  readonly restoreFiles: (entries: readonly ComposerFile[]) => void;
  readonly setMentions: React.Dispatch<React.SetStateAction<ComposerMention[]>>;
  readonly setText: (next: string) => void;
  readonly textareaRef: React.RefObject<HTMLTextAreaElement | null>;
}) => {
  const [queue, setQueue] = useState<ComposerQueuedMessage[]>(() => [
    ...defaultQueue,
  ]);
  const queueRef = useRef(queue);

  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

  useEffect(
    () => () => {
      for (const item of queueRef.current) {
        releaseComposerFiles(item.files);
      }
    },
    []
  );

  useDrainQueue({ busy, queue, setQueue, deliver });

  const enqueue = useCallback((message: ComposerMessage) => {
    queuedCounter += 1;
    setQueue((list) => [
      ...list,
      { ...message, id: `queued-${queuedCounter}` },
    ]);
  }, []);

  const editQueued = useCallback(
    (id: string) => {
      const target = queue.find((entry) => entry.id === id);
      if (target === undefined) {
        return;
      }
      setQueue((list) => list.filter((entry) => entry.id !== id));
      const current = textareaRef.current?.value ?? "";
      setText(
        current.length > 0 && target.text.length > 0
          ? `${target.text}\n${current}`
          : target.text || current
      );
      if (target.files.length > 0) {
        restoreFiles(target.files);
      }
      if (target.mentions.length > 0) {
        setMentions((list) => [
          ...target.mentions,
          ...list.filter(
            (item) => !target.mentions.some((entry) => entry.id === item.id)
          ),
        ]);
      }
      requestAnimationFrame(() => {
        const field = textareaRef.current;
        if (field !== null) {
          field.focus();
          field.setSelectionRange(field.value.length, field.value.length);
        }
      });
    },
    [queue, restoreFiles, setMentions, setText, textareaRef]
  );

  const removeQueued = useCallback((id: string) => {
    const target = queueRef.current.find((item) => item.id === id);
    if (target !== undefined) {
      releaseComposerFiles(target.files);
    }
    setQueue((list) => list.filter((item) => item.id !== id));
  }, []);

  const sendQueuedNow = useCallback(
    (id: string) => {
      setQueue((list) => {
        const item = list.find((entry) => entry.id === id);
        return item === undefined
          ? list
          : [item, ...list.filter((entry) => entry.id !== id)];
      });
      onStop?.();
    },
    [onStop]
  );

  return { queue, enqueue, editQueued, removeQueued, sendQueuedNow };
};

const resolveSubmitHint = (
  submitOn: "enter" | "mod+enter",
  isMac: boolean,
  labels: ComposerLabels
): string => {
  if (submitOn === "enter") {
    return labels.enterHint;
  }
  return isMac ? labels.macModEnterHint : labels.otherModEnterHint;
};

const computeSubmissionGate = ({
  text,
  files,
  mentionsCount,
  disabled,
  maxLength,
  labels,
}: {
  readonly text: string;
  readonly files: readonly ComposerFile[];
  readonly mentionsCount: number;
  readonly disabled: boolean;
  readonly maxLength?: number | undefined;
  readonly labels: ComposerLabels;
}) => {
  const uploading = files.some((file) => file.state === "uploading");
  const failed = files.some(
    (file) => file.state === "error" && file.retryable === true
  );
  const readyCount = files.filter((file) => file.state === "done").length;
  const empty =
    text.trim().length === 0 && readyCount === 0 && mentionsCount === 0;
  const blockedReason = resolveBlockedReason({
    textLength: text.length,
    maxLength,
    uploading,
    failed,
    labels,
  });
  return {
    canSubmit: !disabled && !empty && blockedReason === null,
    blockedReason,
  };
};

let queuedCounter = 0;

export type ComposerProps = Omit<
  ComponentProps<"form">,
  "onSubmit" | "defaultValue"
> &
  ComposerFileOptions & {
    readonly onSubmit: (message: ComposerMessage) => unknown;
    readonly status?: ComposerStatus;
    readonly onStop?: () => void;
    readonly onEditLast?: () => string | undefined;
    readonly value?: string;
    readonly defaultValue?: string;
    readonly onValueChange?: (value: string) => void;
    readonly defaultMentions?: readonly ComposerMention[];
    readonly defaultQueue?: readonly ComposerQueuedMessage[];
    readonly submitOn?: "enter" | "mod+enter";
    readonly pasteLimit?: number | false;
    readonly maxLength?: number;
    readonly draftKey?: string;
    readonly globalDrop?: boolean;
    readonly focusOnType?: boolean;
    readonly disabled?: boolean;
    readonly layout?: "expanded" | "auto" | "compact";
    readonly labels?: Partial<ComposerLabels>;
  };

/**
 * Compound ADE prompt composer featuring a unified recessed tray (`ComposerInset`),
 * fixed expanded writing well (`ComposerBody`), inline attachments/mentions, `@`/`/` menus,
 * inside-tray follow-up queue, voice dictation, and ambient Tier-1 focus.
 */
export const Composer = ({
  onSubmit,
  status = "ready",
  onStop,
  onEditLast,
  value,
  defaultValue = "",
  onValueChange,
  defaultFiles,
  defaultMentions = EMPTY_MENTIONS,
  defaultQueue = EMPTY_QUEUE,
  submitOn = "enter",
  pasteLimit = 5000,
  maxLength,
  draftKey,
  globalDrop = false,
  focusOnType = false,
  disabled = false,
  layout = "expanded",
  accept,
  maxFiles,
  maxFileSize,
  upload,
  onReject,
  fileLabels,
  labels: labelOverrides,
  className,
  children,
  onDragEnter,
  onDragOver,
  onDragLeave,
  onDrop,
  ...props
}: ComposerProps) => {
  const isMac = useIsMacPlatform();
  const labels = useMemo<ComposerLabels>(
    () => ({ ...DEFAULT_COMPOSER_LABELS, ...labelOverrides }),
    [labelOverrides]
  );

  const [ownText, setOwnText] = useState(() =>
    draftKey === undefined ? defaultValue : readDraft(draftKey) || defaultValue
  );
  const text = value ?? ownText;
  const [caret, setCaret] = useState(0);
  const [focused, setFocused] = useState(false);
  const [dictating, setDictating] = useState(false);
  const [autoExpanded, setAutoExpanded] = useState(false);
  const expanded = layout === "expanded" || (layout === "auto" && autoExpanded);
  const [mentions, setMentions] = useState<ComposerMention[]>(() => [
    ...defaultMentions,
  ]);
  const [menu, setMenu] = useState<ComposerMenuHandle | null>(null);
  const [tools, setTools] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const groupRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const hintId = useId();
  const busy = status === "submitted" || status === "streaming";

  const announce = useCallback((message: string) => {
    setAnnouncement((current) =>
      current === message ? `${message}\u00A0` : message
    );
  }, []);

  const setText = useCallback(
    (next: string) => {
      if (value === undefined) {
        setOwnText(next);
      }
      onValueChange?.(next);
    },
    [value, onValueChange]
  );

  const files = useComposerFiles({
    accept,
    defaultFiles,
    fileLabels,
    maxFiles,
    maxFileSize,
    upload,
    onReject: (file, reason) => {
      announce(labels.fileNotAddedAnnouncement(file.name || "File", reason));
      onReject?.(file, reason);
    },
  });

  useEffect(() => {
    if (draftKey !== undefined) {
      writeDraft(draftKey, text);
    }
  }, [draftKey, text]);

  const addFiles = useCallback(
    (incoming: readonly File[], extra?: { readonly pasted?: string }) => {
      if (incoming.length === 0) {
        return;
      }
      const { accepted } = files.add(incoming, extra);
      if (accepted.length > 0) {
        announce(
          extra?.pasted === undefined
            ? labels.filesAttachedAnnouncement(accepted.length)
            : labels.pastedAttachmentAnnouncement
        );
      }
    },
    [files, announce, labels]
  );

  const restore = useCallback(
    (message: ComposerMessage) => {
      const current = textareaRef.current?.value ?? "";
      setText(
        current.length > 0 ? `${message.text}\n${current}` : message.text
      );
      files.restore(message.files);
      setMentions((list) => [
        ...message.mentions,
        ...list.filter(
          (item) => !message.mentions.some((entry) => entry.id === item.id)
        ),
      ]);
      announce(labels.sendFailedAnnouncement);
    },
    [files, setText, announce, labels]
  );

  const deliver = useCallback(
    (message: ComposerMessage) => {
      const runDeliver = async () => {
        try {
          await onSubmit(message);
        } catch {
          restore(message);
        }
      };
      void runDeliver();
    },
    [onSubmit, restore]
  );

  const { queue, enqueue, editQueued, removeQueued, sendQueuedNow } =
    useComposerQueue({
      defaultQueue,
      busy,
      deliver,
      onStop,
      restoreFiles: files.restore,
      setMentions,
      setText,
      textareaRef,
    });

  const { canSubmit, blockedReason } = computeSubmissionGate({
    text,
    files: files.files,
    mentionsCount: mentions.length,
    disabled,
    maxLength,
    labels,
  });

  const submit = useCallback(() => {
    const field = textareaRef.current;
    if (!canSubmit) {
      haptic("success");
      shake(groupRef.current);
      field?.focus();
      if (blockedReason !== null) {
        announce(blockedReason);
      }
      return;
    }
    haptic("tap");
    const message: ComposerMessage = {
      text: text.trim(),
      files: files.take(),
      mentions,
    };
    setText("");
    setMentions([]);
    if (draftKey !== undefined) {
      writeDraft(draftKey, "");
    }
    if (busy) {
      enqueue(message);
      announce(labels.queuedAnnouncement);
    } else {
      deliver(message);
      announce(labels.sentAnnouncement);
    }
    field?.focus();
  }, [
    canSubmit,
    blockedReason,
    text,
    files,
    mentions,
    busy,
    draftKey,
    setText,
    enqueue,
    deliver,
    announce,
    labels,
  ]);

  const stop = useMemo(
    () =>
      onStop === undefined
        ? undefined
        : () => {
            haptic("tap");
            onStop();
            announce(labels.stoppedAnnouncement);
            textareaRef.current?.focus();
          },
    [onStop, announce, labels.stoppedAnnouncement]
  );

  const registerTool = useCallback(() => {
    setTools((count) => count + 1);
    return () => {
      setTools((count) => count - 1);
    };
  }, []);

  useFocusOnType(focusOnType, textareaRef);
  useWindowDropFiles({
    enabled: globalDrop && !disabled,
    onFiles: addFiles,
    setDragging,
    textareaRef,
  });

  const addMention = useCallback((mention: ComposerMention) => {
    setMentions((list) =>
      list.some((item) => item.id === mention.id) ? list : [...list, mention]
    );
  }, []);

  const removeMention = useCallback((id: string) => {
    setMentions((list) => list.filter((item) => item.id !== id));
  }, []);

  const openFileDialog = useCallback(() => {
    inputRef.current?.click();
  }, []);

  const context = useMemo<ComposerContextValue>(
    () => ({
      text,
      setText,
      caret,
      setCaret,
      focused,
      setFocused,
      dictating,
      setDictating,
      expanded,
      setExpanded: setAutoExpanded,
      layout,
      textareaRef,
      groupRef,
      status,
      busy,
      disabled,
      submitOn,
      maxLength,
      pasteLimit,
      files: files.files,
      addFiles,
      removeFile: files.remove,
      retryFile: files.retry,
      openFileDialog,
      mentions,
      addMention,
      removeMention,
      tools,
      registerTool,
      queue,
      editQueued,
      removeQueued,
      sendQueuedNow,
      submit,
      stop,
      onEditLast,
      menu,
      setMenu,
      dragging,
      globalDrop,
      announce,
      hintId,
      canSubmit,
      blockedReason,
      labels,
    }),
    [
      text,
      setText,
      caret,
      focused,
      dictating,
      expanded,
      layout,
      status,
      busy,
      disabled,
      submitOn,
      maxLength,
      pasteLimit,
      files.files,
      addFiles,
      files.remove,
      files.retry,
      openFileDialog,
      mentions,
      addMention,
      removeMention,
      tools,
      registerTool,
      queue,
      editQueued,
      removeQueued,
      sendQueuedNow,
      submit,
      stop,
      onEditLast,
      menu,
      dragging,
      globalDrop,
      announce,
      hintId,
      canSubmit,
      blockedReason,
      labels,
    ]
  );

  const hintText = resolveSubmitHint(submitOn, isMac, labels);

  return (
    <ComposerContext.Provider value={context}>
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- File drag-and-drop drop zone bound directly to the composer form. */}
      <form
        className={cn(
          "relative flex min-w-0 flex-col gap-2 [--composer-radius-inner:calc(var(--composer-radius)-1px)] [--composer-radius-outer:calc(var(--composer-radius)+0.375rem)] [--composer-radius:1.625rem]",
          className
        )}
        data-slot="composer"
        data-status={status}
        onDragEnter={(event) => {
          onDragEnter?.(event);
          if (globalDrop || disabled || !hasFiles(event)) {
            return;
          }
          dragDepth.current += 1;
          setDragging(true);
        }}
        onDragLeave={(event) => {
          onDragLeave?.(event);
          if (globalDrop || !hasFiles(event)) {
            return;
          }
          dragDepth.current = Math.max(0, dragDepth.current - 1);
          if (dragDepth.current === 0) {
            setDragging(false);
          }
        }}
        onDragOver={(event) => {
          onDragOver?.(event);
          if (!globalDrop && hasFiles(event)) {
            event.preventDefault();
          }
        }}
        onDrop={(event) => {
          onDrop?.(event);
          if (globalDrop || disabled || !hasFiles(event)) {
            return;
          }
          event.preventDefault();
          dragDepth.current = 0;
          setDragging(false);
          addFiles([...event.dataTransfer.files]);
          textareaRef.current?.focus();
        }}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        {...props}
      >
        {children}
        <input
          accept={accept}
          aria-hidden="true"
          className="hidden"
          multiple
          onChange={(event) => {
            addFiles([...(event.currentTarget.files ?? [])]);
            event.currentTarget.value = "";
            textareaRef.current?.focus();
          }}
          ref={inputRef}
          tabIndex={-1}
          type="file"
        />
        <span className="hidden" id={hintId}>
          {hintText}
        </span>
        <output className="sr-only">{announcement}</output>
        <GlobalDropOverlay
          label={labels.dropFiles}
          visible={globalDrop && dragging}
        />
      </form>
    </ComposerContext.Provider>
  );
};

export const ComposerBody = ({
  className,
  children,
  onMouseDown,
  ...props
}: ComponentProps<"div">) => {
  const context = useComposer("ComposerBody");
  const morphRef = useSizeMorph<HTMLDivElement>({
    axis: "height",
    duration: 240,
  });
  const setRef = useMergedRef(context.groupRef, morphRef);

  return (
    // Ambient Tier-1 focus shell: delegates clicks on non-control padding directly to the textarea.
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions
    <div
      className={cn(
        "group/composer bg-background border-input ease-out-quint focus-within:border-foreground/25 relative flex min-w-0 cursor-text flex-wrap items-center gap-1.5 rounded-(--composer-radius) border p-2 transition-colors duration-150 outline-none data-disabled:cursor-not-allowed data-disabled:opacity-50 data-morphing:overflow-clip motion-reduce:transition-none",
        className
      )}
      data-dictating={context.dictating ? "" : undefined}
      data-disabled={context.disabled ? "" : undefined}
      data-focus-tier="ambient"
      data-layout={context.expanded ? "expanded" : "compact"}
      data-slot="composer-body"
      onMouseDown={(event) => {
        onMouseDown?.(event);
        const target =
          event.target instanceof HTMLElement ? event.target : null;
        if (
          event.defaultPrevented ||
          target?.closest(
            "button, a, input, textarea, [role=button], [tabindex]"
          ) !== null
        ) {
          return;
        }
        event.preventDefault();
        context.textareaRef.current?.focus();
      }}
      ref={setRef}
      {...props}
    >
      {children}

      <AnimatePresence>
        {context.dragging && !context.globalDrop ? (
          <m.div
            animate={{ opacity: 1 }}
            aria-hidden="true"
            className="border-foreground/25 bg-background/95 text-muted-foreground pointer-events-none absolute inset-0 z-10 flex items-center justify-center gap-2 rounded-(--composer-radius) border-2 border-dashed text-sm"
            exit={{ opacity: 0 }}
            initial={{ opacity: 0 }}
            transition={{
              duration: MOTION_DURATIONS.fast,
              ease: MOTION_EASE_OUT,
            }}
          >
            <HugeiconsIcon
              aria-hidden="true"
              className="text-foreground size-4"
              icon={Attachment01Icon}
              strokeWidth={1.8}
            />
            {context.labels.dropFiles}
          </m.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
};

const trySubmitOnEnter = (
  event: React.KeyboardEvent<HTMLTextAreaElement>,
  context: ComposerContextValue,
  coarse: boolean
): void => {
  if (event.shiftKey || event.altKey) {
    return;
  }
  const mod = isPlatformMod(event.nativeEvent);
  const hasAnyMod = event.metaKey || event.ctrlKey;
  if (mod || (context.submitOn === "enter" && !coarse && !hasAnyMod)) {
    event.preventDefault();
    context.submit();
  }
};

const tryEditLastOnArrowUp = (
  event: React.KeyboardEvent<HTMLTextAreaElement>,
  context: ComposerContextValue
): void => {
  const hasModifier =
    event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
  if (
    hasModifier ||
    context.text.length > 0 ||
    context.onEditLast === undefined
  ) {
    return;
  }
  const previous = context.onEditLast();
  if (typeof previous !== "string") {
    return;
  }
  event.preventDefault();
  context.setText(previous);
  requestAnimationFrame(() => {
    context.textareaRef.current?.setSelectionRange(
      previous.length,
      previous.length
    );
  });
};

const handleTextareaKeyDown = (
  event: React.KeyboardEvent<HTMLTextAreaElement>,
  context: ComposerContextValue,
  coarse: boolean
): void => {
  if (
    event.defaultPrevented ||
    context.menu?.handleKey(event) === true ||
    isImeComposing(event.nativeEvent)
  ) {
    return;
  }
  if (event.key === "Enter") {
    trySubmitOnEnter(event, context, coarse);
    return;
  }
  if (event.key === "Escape" && context.busy && context.stop !== undefined) {
    event.preventDefault();
    context.stop();
    return;
  }
  if (event.key === "ArrowUp") {
    tryEditLastOnArrowUp(event, context);
  }
};

export const ComposerTextarea = ({
  className,
  autoFocus,
  onKeyDown,
  onPaste,
  onSelect,
  onFocus,
  onBlur,
  placeholder,
  ...props
}: ComponentProps<"textarea">) => {
  const context = useComposer("ComposerTextarea");
  const coarse = useCoarsePointer();
  const {
    textareaRef,
    text,
    files,
    mentions,
    tools,
    expanded,
    setExpanded,
    layout,
  } = context;

  useEffect(() => {
    if (autoFocus === true && !readCoarse()) {
      textareaRef.current?.focus({ preventScroll: true });
    }
  }, [autoFocus, textareaRef]);

  const empty =
    text.length === 0 &&
    files.length === 0 &&
    mentions.length === 0 &&
    tools === 0;
  const forced =
    text.includes("\n") || files.length > 0 || mentions.length > 0 || tools > 0;

  useLayoutEffect(() => {
    const field = textareaRef.current;
    if (field === null || layout !== "auto") {
      return noop;
    }
    if (empty) {
      if (expanded) {
        setExpanded(false);
      }
      return noop;
    }
    if (expanded) {
      return noop;
    }
    const check = () => {
      const style = getComputedStyle(field);
      const parsedLine = parsePx(style.lineHeight);
      const line = Number.isFinite(parsedLine) ? parsedLine : 20;
      const paddingTop = parsePx(style.paddingTop);
      const paddingBottom = parsePx(style.paddingBottom);
      const padding =
        (Number.isFinite(paddingTop) ? paddingTop : 0) +
        (Number.isFinite(paddingBottom) ? paddingBottom : 0);
      if (forced || field.scrollHeight - padding > line * 1.5) {
        setExpanded(true);
      }
    };
    check();
    if (typeof ResizeObserver === "undefined") {
      return noop;
    }
    const observer = new ResizeObserver(check);
    observer.observe(field);
    return () => {
      observer.disconnect();
    };
  }, [textareaRef, empty, forced, expanded, setExpanded, layout]);

  return (
    <textarea
      aria-activedescendant={context.menu?.activeId}
      aria-autocomplete="list"
      aria-controls={context.menu?.listId}
      aria-describedby={context.hintId}
      aria-invalid={
        context.maxLength !== undefined && text.length > context.maxLength
          ? true
          : undefined
      }
      aria-label={props["aria-label"] ?? context.labels.messageAriaLabel}
      autoCapitalize="sentences"
      autoComplete="off"
      className={cn(
        "text-foreground placeholder:text-muted-foreground order-2 field-sizing-content max-h-52 min-h-8 min-w-0 flex-1 basis-0 cursor-text resize-none bg-transparent px-2.5 pt-1.5 pb-1 text-sm outline-none group-data-dictating/composer:invisible group-data-[layout=expanded]/composer:order-1 group-data-[layout=expanded]/composer:min-h-14 group-data-[layout=expanded]/composer:basis-full disabled:cursor-not-allowed",
        className
      )}
      data-focus-tier="ambient"
      data-slot="composer-textarea"
      dir="auto"
      disabled={context.disabled}
      enterKeyHint={coarse || context.submitOn !== "enter" ? "enter" : "send"}
      name="message"
      onBlur={(event) => {
        onBlur?.(event);
        context.setFocused(false);
      }}
      onChange={(event) => {
        context.setText(event.currentTarget.value);
        context.setCaret(event.currentTarget.selectionEnd);
      }}
      onFocus={(event) => {
        onFocus?.(event);
        context.setFocused(true);
        context.setCaret(event.currentTarget.selectionEnd);
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        handleTextareaKeyDown(event, context, coarse);
      }}
      onPaste={(event) => {
        onPaste?.(event);
        if (event.defaultPrevented) {
          return;
        }
        const data = event.clipboardData;
        const pasted = [...data.files];
        const plain = data.getData("text/plain");
        if (pasted.length > 0) {
          if (plain.length === 0) {
            event.preventDefault();
          }
          context.addFiles(pasted);
          return;
        }
        if (context.pasteLimit !== false && plain.length > context.pasteLimit) {
          event.preventDefault();
          context.addFiles(
            [
              new File([plain], context.labels.pastedTextFileName, {
                type: "text/plain",
              }),
            ],
            { pasted: plain }
          );
        }
      }}
      onSelect={(event) => {
        onSelect?.(event);
        context.setCaret(event.currentTarget.selectionEnd);
      }}
      placeholder={placeholder ?? context.labels.placeholder}
      ref={textareaRef}
      rows={1}
      spellCheck
      value={text}
      {...props}
    />
  );
};

export const ComposerTools = ({
  className,
  ...props
}: ComponentProps<"div">) => (
  <div
    className={cn(
      "order-1 flex min-w-0 items-center gap-1.5 group-data-dictating/composer:invisible group-data-[layout=expanded]/composer:order-2",
      className
    )}
    data-slot="composer-tools"
    {...props}
  />
);

export const ComposerActions = ({
  className,
  ...props
}: ComponentProps<"div">) => (
  <div
    className={cn(
      "order-3 ms-auto flex min-w-0 items-center gap-1.5",
      className
    )}
    data-slot="composer-actions"
    {...props}
  />
);

const renderSubmitTooltip = ({
  stopping,
  queueing,
  context,
}: {
  readonly stopping: boolean;
  readonly queueing: boolean;
  readonly context: ComposerContextValue;
}): ReactNode => {
  if (stopping) {
    return (
      <>
        {context.labels.stop} <HotkeyKbd keys="escape" />
      </>
    );
  }
  return (
    context.blockedReason ?? (
      <>
        {queueing ? context.labels.queue : context.labels.send}{" "}
        <HotkeyKbd
          keys={context.submitOn === "enter" ? "enter" : "mod+enter"}
        />
      </>
    )
  );
};

const STOP_BUTTON_CLASS = "border-destructive/25";

const StopGlyph = ({ className }: { readonly className?: string }) => (
  <span
    aria-hidden="true"
    className={cn("size-2.5 rounded-[2px] bg-current", className)}
  />
);

const resolveSubmitState = (context: ComposerContextValue) => {
  const hasContent =
    context.text.trim().length > 0 ||
    context.files.length > 0 ||
    context.mentions.length > 0;
  const stopping = context.busy && !hasContent && context.stop !== undefined;
  const queueing = context.busy && hasContent;
  const active = stopping || context.canSubmit;
  const showTooltip = active || context.blockedReason !== null;
  let label = context.labels.sendMessage;
  if (stopping) {
    label = context.labels.stop;
  } else if (queueing) {
    label = context.labels.queueMessage;
  }
  let variant: "default" | "destructive" | "ghost" = "ghost";
  if (stopping) {
    variant = "destructive";
  } else if (active) {
    variant = "default";
  }
  return {
    hasContent,
    stopping,
    queueing,
    active,
    showTooltip,
    label,
    variant,
  };
};

export const ComposerSubmit = ({
  className,
}: {
  readonly className?: string;
}) => {
  const context = useComposer("ComposerSubmit");
  const {
    hasContent,
    stopping,
    queueing,
    active,
    showTooltip,
    label,
    variant,
  } = resolveSubmitState(context);

  const submitIcon = (
    <span className="grid place-items-center *:col-start-1 *:row-start-1">
      <HugeiconsIcon
        aria-hidden="true"
        className="transition duration-150 ease-out group-data-[mode=stop]/submit:scale-50 group-data-[mode=stop]/submit:opacity-0 motion-reduce:transition-none"
        icon={ArrowUp02Icon}
        strokeWidth={2}
      />
      <StopGlyph className="scale-50 opacity-0 transition duration-150 ease-out group-data-[mode=stop]/submit:scale-100 group-data-[mode=stop]/submit:opacity-100 motion-reduce:transition-none" />
    </span>
  );

  const submitButtonProps = {
    "aria-disabled": active ? undefined : true,
    "aria-label": label,
    className: cn(
      "group/submit",
      stopping && STOP_BUTTON_CLASS,
      !active &&
        "bg-muted text-muted-foreground/50 hover:bg-muted hover:text-muted-foreground/50"
    ),
    "data-mode": stopping ? "stop" : "send",
    "data-slot": "composer-submit",
    onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
      if (stopping) {
        event.preventDefault();
        context.stop?.();
      }
    },
    shape: "pill" as const,
    size: "icon" as const,
    type: stopping ? ("button" as const) : ("submit" as const),
    variant,
  };

  return (
    <div
      className={cn("flex shrink-0 items-center gap-1.5", className)}
      data-slot="composer-submit-group"
    >
      {context.busy && hasContent && context.stop !== undefined ? (
        <span className="motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-95 flex duration-150">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  aria-label={context.labels.stop}
                  className={STOP_BUTTON_CLASS}
                  data-slot="composer-stop"
                  onClick={() => {
                    context.stop?.();
                  }}
                  shape="pill"
                  size="icon"
                  type="button"
                  variant="destructive"
                />
              }
            >
              <StopGlyph />
            </TooltipTrigger>
            <TooltipContent>
              {context.labels.stop} <HotkeyKbd keys="escape" />
            </TooltipContent>
          </Tooltip>
        </span>
      ) : null}
      {showTooltip ? (
        <Tooltip>
          <TooltipTrigger render={<Button {...submitButtonProps} />}>
            {submitIcon}
          </TooltipTrigger>
          <TooltipContent>
            {renderSubmitTooltip({ stopping, queueing, context })}
          </TooltipContent>
        </Tooltip>
      ) : (
        <Button {...submitButtonProps}>{submitIcon}</Button>
      )}
    </div>
  );
};

const fileDescription = (
  file: ComposerFile,
  labels: ComposerLabels
): string => {
  if (file.state === "error") {
    return file.error ?? labels.uploadErrorFallback;
  }
  if (file.state === "uploading") {
    return file.progress === undefined
      ? labels.uploading
      : labels.uploadingPercent(file.progress);
  }
  if (file.pasted !== undefined) {
    return labels.lineCount(file.pasted.lines);
  }
  return formatBytes(file.size);
};

export const ComposerAttachments = ({
  className,
}: {
  readonly className?: string;
}) => {
  const context = useComposer("ComposerAttachments");
  const [preview, setPreview] = useState<ComposerFile | null>(null);

  if (context.files.length === 0 && context.mentions.length === 0) {
    return null;
  }

  return (
    <div
      className={cn(
        "order-first mb-1 min-w-0 basis-full [--attachment-radius:1.25rem] [--attachment-xs-radius:1rem]",
        className
      )}
      data-slot="composer-attachments"
    >
      <ScrollArea
        className="w-full [&>[data-slot=scroll-area-viewport]]:max-h-36"
        data-edge-fade="vertical"
      >
        <div className="flex min-w-0 flex-col gap-1.5 py-0.5">
          {context.files.length > 0 ? (
            <AttachmentGroup
              className="max-h-none w-full overflow-visible py-0"
              layout="wrap"
            >
              {context.files.map((file) => (
                <Attachment
                  className="max-w-72 [&_[data-slot=attachment-progress]>span]:inset-x-2.5 [&_[data-slot=attachment-progress]>span]:bottom-0.5 [&_[data-slot=attachment-progress]>span]:rounded-full"
                  key={file.id}
                  progress={file.progress}
                  size="sm"
                  state={file.state}
                  title={file.name}
                >
                  {file.pasted === undefined ? null : (
                    <AttachmentTrigger
                      aria-label={context.labels.previewLabel(file.name)}
                      onClick={() => {
                        setPreview(file);
                      }}
                    />
                  )}
                  {file.preview === undefined ? (
                    <AttachmentMedia>
                      <HugeiconsIcon
                        aria-hidden="true"
                        icon={
                          file.pasted === undefined
                            ? Attachment01Icon
                            : File01Icon
                        }
                        strokeWidth={1.8}
                      />
                    </AttachmentMedia>
                  ) : (
                    <AttachmentMedia variant="image">
                      <img alt="" src={file.preview} />
                    </AttachmentMedia>
                  )}
                  <AttachmentContent>
                    <AttachmentTitle>{file.name}</AttachmentTitle>
                    <AttachmentDescription>
                      {fileDescription(file, context.labels)}
                    </AttachmentDescription>
                  </AttachmentContent>
                  <AttachmentActions>
                    {file.state === "error" && file.retryable === true ? (
                      <AttachmentAction
                        aria-label={context.labels.retryLabel(file.name)}
                        onClick={() => {
                          context.retryFile(file.id);
                        }}
                      >
                        <HugeiconsIcon
                          aria-hidden="true"
                          icon={RefreshIcon}
                          strokeWidth={2}
                        />
                      </AttachmentAction>
                    ) : null}
                    <AttachmentAction
                      aria-label={context.labels.removeLabel(file.name)}
                      onClick={() => {
                        context.removeFile(file.id);
                        context.textareaRef.current?.focus();
                      }}
                    >
                      <HugeiconsIcon
                        aria-hidden="true"
                        icon={Cancel01Icon}
                        strokeWidth={2}
                      />
                    </AttachmentAction>
                  </AttachmentActions>
                </Attachment>
              ))}
            </AttachmentGroup>
          ) : null}
          {context.mentions.length > 0 ? (
            <AttachmentGroup
              className="max-h-none w-full overflow-visible py-0"
              layout="wrap"
            >
              {context.mentions.map((mention) => (
                <Attachment key={mention.id} size="xs" title={mention.label}>
                  {mention.icon === undefined ? null : (
                    <AttachmentMedia>{mention.icon}</AttachmentMedia>
                  )}
                  <AttachmentContent>
                    <AttachmentTitle>{mention.label}</AttachmentTitle>
                  </AttachmentContent>
                  <AttachmentActions>
                    <AttachmentAction
                      aria-label={context.labels.removeLabel(mention.label)}
                      onClick={() => {
                        context.removeMention(mention.id);
                        context.textareaRef.current?.focus();
                      }}
                    >
                      <HugeiconsIcon
                        aria-hidden="true"
                        icon={Cancel01Icon}
                        strokeWidth={2}
                      />
                    </AttachmentAction>
                  </AttachmentActions>
                </Attachment>
              ))}
            </AttachmentGroup>
          ) : null}
        </div>
      </ScrollArea>
      <Dialog
        onOpenChange={(open) => {
          if (!open) {
            setPreview(null);
          }
        }}
        open={preview !== null}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{context.labels.pastedTextTitle}</DialogTitle>
            <DialogDescription>
              {preview === null
                ? null
                : `${fileDescription(preview, context.labels)}. `}
              {context.labels.pastedTextDescription}
            </DialogDescription>
          </DialogHeader>
          <pre className="bg-muted max-h-80 overflow-auto rounded-lg p-3 font-mono text-xs/5 whitespace-pre-wrap">
            {preview?.pasted?.text}
          </pre>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              {context.labels.close}
            </DialogClose>
            <Button
              onClick={() => {
                const field = context.textareaRef.current;
                if (preview?.pasted === undefined || field === null) {
                  return;
                }
                const pastedText = preview.pasted.text;
                context.removeFile(preview.id);
                setPreview(null);
                requestAnimationFrame(() => {
                  insertText(field, pastedText);
                });
              }}
              type="button"
            >
              {context.labels.insertAsText}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export const ComposerQueue = ({
  className,
}: {
  readonly className?: string;
}) => {
  const context = useComposer("ComposerQueue");
  if (context.queue.length === 0) {
    return null;
  }

  return (
    <ol
      aria-label={context.labels.queuedMessagesAriaLabel}
      className={cn(
        "divide-border/60 motion-safe:animate-in motion-safe:fade-in-0 flex max-h-32 min-w-0 flex-col divide-y overflow-y-auto overscroll-contain px-2 pt-0.5 pb-1.5 duration-150",
        className
      )}
      data-slot="composer-queue"
    >
      <AnimatePresence initial={false}>
        {context.queue.map((item, index) => (
          <m.li
            animate={{ opacity: 1, y: 0 }}
            className="flex min-h-8 min-w-0 shrink-0 items-center gap-2 py-0.5 text-xs"
            exit={{ opacity: 0, y: -4 }}
            initial={{ opacity: 0, y: 4 }}
            key={item.id}
            transition={{
              duration: MOTION_DURATIONS.fast,
              ease: MOTION_EASE_OUT,
            }}
          >
            <span className="bg-foreground/[0.06] text-muted-foreground flex size-5 shrink-0 items-center justify-center rounded-full text-xs font-medium tabular-nums">
              {index + 1}
            </span>
            <span
              className="text-foreground/90 min-w-0 flex-1 truncate"
              title={item.text || context.labels.fileCount(item.files.length)}
            >
              {item.text || context.labels.fileCount(item.files.length)}
            </span>
            <div className="flex shrink-0 items-center gap-0.5">
              <Button
                aria-label={context.labels.editQueued}
                onClick={() => {
                  context.editQueued(item.id);
                }}
                shape="pill"
                size="icon-xs"
                type="button"
                variant="ghost"
              >
                <HugeiconsIcon
                  aria-hidden="true"
                  icon={PencilEdit01Icon}
                  strokeWidth={1.8}
                />
              </Button>
              <Button
                onClick={() => {
                  context.sendQueuedNow(item.id);
                }}
                shape="pill"
                size="xs"
                type="button"
                variant="ghost"
              >
                {context.labels.sendNow}
              </Button>
              <Button
                aria-label={context.labels.removeFromQueue}
                onClick={() => {
                  context.removeQueued(item.id);
                }}
                shape="pill"
                size="icon-xs"
                type="button"
                variant="ghost"
              >
                <HugeiconsIcon
                  aria-hidden="true"
                  icon={Cancel01Icon}
                  strokeWidth={2}
                />
              </Button>
            </div>
          </m.li>
        ))}
      </AnimatePresence>
    </ol>
  );
};

// Re-export the full public composer surface from this entry module so apps import
// cleanly from `@maltor/ui/blocks/composer/composer`.
export {
  ComposerAddMenu,
  ComposerContextUsage,
  ComposerDictation,
  ComposerEffort,
  ComposerEffortSlider,
  ComposerFooter,
  ComposerInset,
  ComposerMeta,
  ComposerMeter,
  ComposerModel,
  ComposerModelSelect,
  ComposerSelect,
  ComposerTool,
  formatCost,
  formatTokens,
  getTokenBreakdown,
  HotkeyKbd,
  type ComposerContextUsageLabels,
  type ComposerEffortLevel,
  type ComposerModelOption,
  type ComposerOption,
  type ComposerOptionTone,
  type ComposerRateLimit,
  type ComposerTokenPricing,
  type ComposerTokenUsage,
  type ComposerToolTone,
} from "./composer-controls";
export {
  ComposerMenu,
  filterItems,
  type ComposerMenuItem,
  type ComposerMenuProps,
} from "./composer-menu";
export { EffortFill, type EffortFillProps } from "./effort-fill";
export {
  haptic,
  setHapticHandler,
  type HapticHandler,
  type HapticKind,
} from "./haptics";
export {
  DEFAULT_COMPOSER_LABELS,
  releaseComposerFiles,
  UploadError,
  useComposer,
  useComposerFiles,
  type ComposerContextValue,
  type ComposerFile,
  type ComposerFileLabels,
  type ComposerFileOptions,
  type ComposerFileState,
  type ComposerLabels,
  type ComposerMention,
  type ComposerMenuHandle,
  type ComposerMessage,
  type ComposerQueuedMessage,
  type ComposerStatus,
  type ComposerUpload,
  type ComposerUploadOptions,
} from "./use-composer-files";
