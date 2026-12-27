"use client";

import {
  ArrowTurnForwardIcon,
  ArrowUp02Icon,
  Attachment01Icon,
  Cancel01Icon,
  FlashIcon,
  PencilEdit01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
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
  useMemo,
  useRef,
  useState,
} from "react";

import { HotkeyKbd } from "./composer-controls";
import { haptic } from "./haptics";
import type { ComposerLightboxImage } from "./image-lightbox";
import { ComposerImageLightbox } from "./image-lightbox";
import { isPlatformMod, useIsMacPlatform } from "./text";
import type {
  ComposerCapabilities,
  ComposerContextValue,
  ComposerDeliveryMode,
  ComposerEditorHandle,
  ComposerFile,
  ComposerFileLabels,
  ComposerFileOptions,
  ComposerFollowUpMode,
  ComposerLabels,
  ComposerMention,
  ComposerMenuHandle,
  ComposerMessage,
  ComposerQueuedMessage,
  ComposerStatus,
  ComposerSubmitMeta,
} from "./use-composer-files";
import {
  ComposerContext,
  DEFAULT_COMPOSER_LABELS,
  isAttachmentMentionKind,
  parseComposerUploadResult,
  releaseComposerFiles,
  resolveComposerFileDisplayName,
  revokeComposerFilePreview,
  useComposer,
  useComposerFiles,
} from "./use-composer-files";

const noop = (): void => {
  // No cleanup needed for inactive effect branches.
};

const EMPTY_MENTIONS: readonly ComposerMention[] = [];
const EMPTY_QUEUE: readonly ComposerQueuedMessage[] = [];
const STOP_GUARD_MS = 500;
const DEFAULT_MAX_INLINE_IMAGE_BYTES = 5 * 1024 * 1024;
const IMAGE_ACCEPT_TOKEN_RE =
  /^(?:image\/.*|\.(?:png|jpe?g|gif|webp|avif|svg))$/iu;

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

const resolveLightboxImage = (
  entry: ComposerFile
): ComposerLightboxImage | null => {
  if (!entry.type.startsWith("image/")) {
    return null;
  }
  const parsed = parseComposerUploadResult(entry.result);
  const src = entry.preview ?? parsed?.previewUrl;
  if (src === undefined) {
    return null;
  }
  return {
    id: entry.id,
    src,
    filename: resolveComposerFileDisplayName(entry),
    sizeBytes: entry.size,
    ...(parsed?.width === undefined ? {} : { width: parsed.width }),
    ...(parsed?.height === undefined ? {} : { height: parsed.height }),
  };
};

const resolveFileInputAccept = (
  accept: string | undefined,
  allowImages: boolean
): string | undefined => {
  if (allowImages || accept === undefined) {
    return accept;
  }
  const filtered = accept
    .split(",")
    .map((token) => token.trim())
    .filter((token) => token.length > 0 && !IMAGE_ACCEPT_TOKEN_RE.test(token));
  return filtered.length > 0 ? filtered.join(",") : undefined;
};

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

/**
 * Resolves the effective submission delivery mode from busy state, steering capability,
 * preferred follow-up mode, and whether the platform modifier (`⌘`/`Ctrl`) is held.
 */
export const resolveDeliveryMode = ({
  busy,
  steerSupported,
  followUpMode,
  modHeld,
}: {
  readonly busy: boolean;
  readonly steerSupported: boolean;
  readonly followUpMode: ComposerFollowUpMode;
  readonly modHeld: boolean;
}): ComposerDeliveryMode => {
  if (!busy) {
    return "send";
  }
  if (steerSupported) {
    if (modHeld) {
      return followUpMode === "queue" ? "steer" : "queue";
    }
    return followUpMode;
  }
  return modHeld ? "interrupt" : "queue";
};

const useWindowDropFiles = ({
  enabled,
  onFiles,
  setDragging,
  editorRef,
}: {
  readonly enabled: boolean;
  readonly onFiles: (files: readonly File[]) => readonly ComposerFile[];
  readonly setDragging: (value: boolean) => void;
  readonly editorRef: React.RefObject<ComposerEditorHandle | null>;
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
      editorRef.current?.focus();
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
  }, [enabled, onFiles, setDragging, editorRef]);
};

const useFocusOnType = (
  enabled: boolean,
  editorRef: React.RefObject<ComposerEditorHandle | null>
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
      editorRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [enabled, editorRef]);
};

const useModHeld = (
  active: boolean,
  isMac: boolean,
  setModHeld: (held: boolean) => void
): void => {
  useEffect(() => {
    if (!active) {
      return noop;
    }
    const isModKey = (event: KeyboardEvent): boolean =>
      isMac ? event.key === "Meta" : event.key === "Control";
    const onKeyDown = (event: KeyboardEvent) => {
      const otherHeld = isMac ? event.ctrlKey : event.metaKey;
      if (isPlatformMod(event) || (isModKey(event) && !otherHeld)) {
        setModHeld(true);
      } else if (otherHeld) {
        setModHeld(false);
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (isModKey(event) || !isPlatformMod(event)) {
        setModHeld(false);
      }
    };
    const reset = () => {
      setModHeld(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", reset);
    document.addEventListener("visibilitychange", reset);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", reset);
      document.removeEventListener("visibilitychange", reset);
    };
  }, [active, isMac, setModHeld]);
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
  queuePaused,
  queue,
  setQueue,
  deliver,
}: {
  readonly busy: boolean;
  readonly queuePaused: boolean;
  readonly queue: readonly ComposerQueuedMessage[];
  readonly setQueue: (next: ComposerQueuedMessage[]) => void;
  readonly deliver: (
    message: ComposerMessage,
    meta: ComposerSubmitMeta
  ) => void;
}): void => {
  // Drain the next queued message asynchronously once streaming finishes so the
  // completed turn commits cleanly before dispatching the queued follow-up.
  // Never drain while paused (e.g. after an emergency Stop).
  useEffect(() => {
    if (busy || queuePaused || queue.length === 0) {
      return noop;
    }
    const [first, ...rest] = queue;
    if (first === undefined) {
      return noop;
    }
    const timer = setTimeout(() => {
      setQueue(rest);
      deliver(first, { mode: "send" });
    }, 0);
    return () => {
      clearTimeout(timer);
    };
  }, [busy, queuePaused, queue, setQueue, deliver]);
};

const mergeMentions = (
  incoming: readonly ComposerMention[],
  existing: readonly ComposerMention[]
): ComposerMention[] => [
  ...incoming,
  ...existing.filter((item) => !incoming.some((entry) => entry.id === item.id)),
];

const useComposerQueue = ({
  defaultQueue,
  busy,
  queuePaused,
  setQueuePaused,
  steerSupported,
  deliver,
  deliverSteer,
  onStop,
  restoreFiles,
  textRef,
  mentionsRef,
  setMentions,
  setText,
  editorRef,
}: {
  readonly defaultQueue: readonly ComposerQueuedMessage[];
  readonly busy: boolean;
  readonly queuePaused: boolean;
  readonly setQueuePaused: (paused: boolean) => void;
  readonly steerSupported: boolean;
  readonly deliver: (
    message: ComposerMessage,
    meta: ComposerSubmitMeta
  ) => void;
  readonly deliverSteer: (message: ComposerMessage) => void;
  readonly onStop?: (() => void) | undefined;
  readonly restoreFiles: (entries: readonly ComposerFile[]) => void;
  readonly textRef: React.RefObject<string>;
  readonly mentionsRef: React.RefObject<readonly ComposerMention[]>;
  readonly setMentions: React.Dispatch<React.SetStateAction<ComposerMention[]>>;
  readonly setText: (next: string) => void;
  readonly editorRef: React.RefObject<ComposerEditorHandle | null>;
}) => {
  const [queue, setQueue] = useState<ComposerQueuedMessage[]>(() => [
    ...defaultQueue,
  ]);
  const queueRef = useRef(queue);
  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

  useDrainQueue({ busy, queuePaused, queue, setQueue, deliver });

  const enqueue = useCallback((message: ComposerMessage) => {
    queuedCounter += 1;
    setQueue((list) => [
      ...list,
      { ...message, id: `queued-${queuedCounter}` },
    ]);
  }, []);

  const editQueued = useCallback(
    (id: string) => {
      const target = queueRef.current.find((entry) => entry.id === id);
      if (target === undefined) {
        return;
      }
      setQueue((list) => list.filter((entry) => entry.id !== id));
      const { current } = textRef;
      const mergedText =
        current.length > 0 && target.text.length > 0
          ? `${target.text}\n${current}`
          : target.text || current;
      const mergedMentions = mergeMentions(
        target.mentions,
        mentionsRef.current
      );
      if (target.files.length > 0) {
        restoreFiles(target.files);
      }
      setText(mergedText);
      if (mergedMentions.length > 0) {
        setMentions(mergedMentions);
      }
      editorRef.current?.setContentFromMessage({
        text: mergedText,
        mentions: mergedMentions,
        files: target.files,
        doc: current.length === 0 ? target.doc : undefined,
      });
      requestAnimationFrame(() => {
        editorRef.current?.focus("end");
      });
    },
    [editorRef, mentionsRef, restoreFiles, setMentions, setText, textRef]
  );

  const removeQueued = useCallback((id: string) => {
    const target = queueRef.current.find((item) => item.id === id);
    if (target !== undefined) {
      releaseComposerFiles(target.files);
    }
    setQueue((list) => list.filter((item) => item.id !== id));
  }, []);

  const clearQueue = useCallback(() => {
    for (const item of queueRef.current) {
      for (const file of item.files) {
        revokeComposerFilePreview(file);
      }
    }
    setQueue([]);
    setQueuePaused(false);
  }, [setQueuePaused]);

  useEffect(
    () => () => {
      for (const item of queueRef.current) {
        for (const file of item.files) {
          revokeComposerFilePreview(file);
        }
      }
    },
    []
  );

  const resumeQueue = useCallback(() => {
    setQueuePaused(false);
  }, [setQueuePaused]);

  const steerQueued = useCallback(
    (id: string) => {
      const target = queueRef.current.find((entry) => entry.id === id);
      if (target === undefined) {
        return;
      }
      setQueue((list) => list.filter((entry) => entry.id !== id));
      if (steerSupported) {
        deliverSteer(target);
      } else {
        onStop?.();
        setQueuePaused(false);
        deliver(target, { mode: "interrupt" });
      }
    },
    [deliver, deliverSteer, onStop, setQueuePaused, steerSupported]
  );

  const sendQueuedNow = useCallback(
    (id: string) => {
      setQueue((list) => {
        const item = list.find((entry) => entry.id === id);
        return item === undefined
          ? list
          : [item, ...list.filter((entry) => entry.id !== id)];
      });
      setQueuePaused(false);
      onStop?.();
    },
    [onStop, setQueuePaused]
  );

  return {
    queue,
    queueRef,
    enqueue,
    editQueued,
    removeQueued,
    clearQueue,
    resumeQueue,
    steerQueued,
    sendQueuedNow,
  };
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
  mentions,
  disabled,
  maxLength,
  labels,
}: {
  readonly text: string;
  readonly files: readonly ComposerFile[];
  readonly mentions: readonly ComposerMention[];
  readonly disabled: boolean;
  readonly maxLength?: number | undefined;
  readonly labels: ComposerLabels;
}) => {
  const uploading = files.some((file) => file.state === "uploading");
  const failed = files.some((file) => file.state === "error");
  const readyCount = files.filter((file) => file.state === "done").length;
  const nonAttachmentMentionsCount = mentions.filter(
    (mention) =>
      mention.kind === undefined || !isAttachmentMentionKind(mention.kind)
  ).length;
  const empty =
    text.trim().length === 0 &&
    readyCount === 0 &&
    nonAttachmentMentionsCount === 0;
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

const normalizeCapabilities = (
  overrides?: ComposerCapabilities
): Required<ComposerCapabilities> => ({
  steer: overrides?.steer ?? false,
  image: overrides?.image ?? true,
  audio: overrides?.audio ?? false,
});

const useComposerLightbox = (
  files: readonly ComposerFile[],
  removeFile: (id: string) => void
) => {
  const [lightboxFileId, setLightboxFileId] = useState<string | null>(null);
  // Tracks ids synchronously removed via lightbox so `setLightboxIndex(nextIndex)` called
  // in the same event tick indexes against the post-removal list rather than the stale one.
  const pendingRemovedIdsRef = useRef<Set<string>>(new Set());

  const openImageLightbox = useCallback((fileId: string) => {
    setLightboxFileId(fileId);
  }, []);
  const lightboxImages = useMemo<ComposerLightboxImage[]>(() => {
    const items: ComposerLightboxImage[] = [];
    for (const entry of files) {
      const image = resolveLightboxImage(entry);
      if (image !== null) {
        items.push(image);
      }
    }
    return items;
  }, [files]);

  useEffect(() => {
    const activeIds = new Set(lightboxImages.map((img) => img.id));
    for (const id of pendingRemovedIdsRef.current) {
      if (!activeIds.has(id)) {
        pendingRemovedIdsRef.current.delete(id);
      }
    }
  }, [lightboxImages]);
  const lightboxIndex = useMemo(() => {
    if (lightboxFileId === null) {
      return null;
    }
    const found = lightboxImages.findIndex((img) => img.id === lightboxFileId);
    return found === -1 ? null : found;
  }, [lightboxFileId, lightboxImages]);

  const removeLightboxImage = useCallback(
    (id: string) => {
      pendingRemovedIdsRef.current.add(id);
      removeFile(id);
    },
    [removeFile]
  );

  const setLightboxIndex = useCallback(
    (nextIndex: number | null) => {
      if (nextIndex === null) {
        setLightboxFileId(null);
        return;
      }
      const remaining = lightboxImages.filter(
        (img) => !pendingRemovedIdsRef.current.has(img.id)
      );
      setLightboxFileId(remaining[nextIndex]?.id ?? null);
    },
    [lightboxImages]
  );

  return {
    lightboxImages,
    lightboxIndex,
    openImageLightbox,
    removeLightboxImage,
    setLightboxIndex,
  };
};

const dispatchDelivery = ({
  mode,
  message,
  enqueue,
  deliverSteer,
  deliver,
  onStop,
  queuePaused,
  setQueuePaused,
  announce,
  labels,
}: {
  readonly mode: ComposerDeliveryMode;
  readonly message: ComposerMessage;
  readonly enqueue: (message: ComposerMessage) => void;
  readonly deliverSteer: (message: ComposerMessage) => void;
  readonly deliver: (
    message: ComposerMessage,
    meta: ComposerSubmitMeta
  ) => void;
  readonly onStop?: (() => void) | undefined;
  readonly queuePaused: boolean;
  readonly setQueuePaused: (paused: boolean) => void;
  readonly announce: (text: string) => void;
  readonly labels: ComposerLabels;
}): void => {
  if (mode === "queue") {
    enqueue(message);
    announce(labels.queuedAnnouncement);
    return;
  }
  if (mode === "steer") {
    deliverSteer(message);
    announce(labels.sentAnnouncement);
    return;
  }
  if (mode === "interrupt") {
    onStop?.();
    if (queuePaused) {
      setQueuePaused(false);
    }
    deliver(message, { mode: "interrupt" });
    announce(labels.sentAnnouncement);
    return;
  }
  deliver(message, { mode: "send" });
  announce(labels.sentAnnouncement);
};

const useFormDragHandlers = ({
  globalDrop,
  disabled,
  setDragging,
  addFiles,
  editorRef,
  onDragEnter,
  onDragOver,
  onDragLeave,
  onDrop,
}: {
  readonly globalDrop: boolean;
  readonly disabled: boolean;
  readonly setDragging: (value: boolean) => void;
  readonly addFiles: (files: readonly File[]) => readonly ComposerFile[];
  readonly editorRef: React.RefObject<ComposerEditorHandle | null>;
  readonly onDragEnter?: ComponentProps<"form">["onDragEnter"];
  readonly onDragOver?: ComponentProps<"form">["onDragOver"];
  readonly onDragLeave?: ComponentProps<"form">["onDragLeave"];
  readonly onDrop?: ComponentProps<"form">["onDrop"];
}) => {
  const dragDepth = useRef(0);
  return {
    handleDragEnter: (event: React.DragEvent<HTMLFormElement>) => {
      onDragEnter?.(event);
      if (globalDrop || disabled || !hasFiles(event)) {
        return;
      }
      dragDepth.current += 1;
      setDragging(true);
    },
    handleDragLeave: (event: React.DragEvent<HTMLFormElement>) => {
      onDragLeave?.(event);
      if (globalDrop || !hasFiles(event)) {
        return;
      }
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) {
        setDragging(false);
      }
    },
    handleDragOver: (event: React.DragEvent<HTMLFormElement>) => {
      onDragOver?.(event);
      if (!globalDrop && hasFiles(event)) {
        event.preventDefault();
      }
    },
    handleDrop: (event: React.DragEvent<HTMLFormElement>) => {
      onDrop?.(event);
      if (globalDrop || disabled || !hasFiles(event)) {
        return;
      }
      event.preventDefault();
      dragDepth.current = 0;
      setDragging(false);
      addFiles([...event.dataTransfer.files]);
      editorRef.current?.focus();
    },
  };
};

const useControlledBoolean = (
  controlled: boolean | undefined,
  defaultValue: boolean,
  onChange?: (next: boolean) => void
): readonly [boolean, (next: boolean) => void] => {
  const [own, setOwn] = useState(defaultValue);
  const value = controlled ?? own;
  const setValue = useCallback(
    (next: boolean) => {
      if (controlled === undefined) {
        setOwn(next);
      }
      onChange?.(next);
    },
    [controlled, onChange]
  );
  return [value, setValue] as const;
};

const useControlledDraftText = ({
  value,
  defaultValue,
  draftKey,
  onValueChange,
}: {
  readonly value?: string | undefined;
  readonly defaultValue: string;
  readonly draftKey?: string | undefined;
  readonly onValueChange?: ((value: string) => void) | undefined;
}) => {
  const [ownText, setOwnText] = useState(() =>
    draftKey === undefined ? defaultValue : readDraft(draftKey) || defaultValue
  );
  const text = value ?? ownText;
  const textRef = useRef(text);
  useEffect(() => {
    textRef.current = text;
  }, [text]);
  useEffect(() => {
    if (draftKey !== undefined) {
      writeDraft(draftKey, text);
    }
  }, [draftKey, text]);
  const setText = useCallback(
    (next: string) => {
      if (value === undefined) {
        setOwnText(next);
      }
      onValueChange?.(next);
    },
    [value, onValueChange]
  );
  return { text, textRef, setText };
};

const PastedTextPreviewDialog = ({
  file,
  labels,
  onClose,
  onInsertAsText,
}: {
  readonly file: ComposerFile | null;
  readonly labels: ComposerLabels;
  readonly onClose: () => void;
  readonly onInsertAsText: (id: string, text: string) => void;
}) => (
  <Dialog
    onOpenChange={(open) => {
      if (!open) {
        onClose();
      }
    }}
    open={file !== null}
  >
    <DialogContent>
      <DialogHeader>
        <DialogTitle className="min-w-0 break-all">
          {labels.pastedTextTitle}
        </DialogTitle>
        <DialogDescription>
          {file?.pasted === undefined
            ? null
            : `${labels.lineCount(file.pasted.lines)}. `}
          {labels.pastedTextDescription}
        </DialogDescription>
      </DialogHeader>
      <pre className="bg-muted max-h-80 overflow-auto rounded-lg p-3 font-mono text-xs/5 wrap-break-word whitespace-pre-wrap">
        {file?.pasted?.text}
      </pre>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>
          {labels.close}
        </DialogClose>
        <Button
          onClick={() => {
            if (file?.pasted === undefined) {
              return;
            }
            onInsertAsText(file.id, file.pasted.text);
          }}
          type="button"
        >
          {labels.insertAsText}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
);

let queuedCounter = 0;

export type ComposerProps = Omit<
  ComponentProps<"form">,
  "onSubmit" | "defaultValue"
> &
  ComposerFileOptions & {
    readonly onSubmit: (
      message: ComposerMessage,
      meta: ComposerSubmitMeta
    ) => unknown;
    readonly onSteer?: (message: ComposerMessage) => unknown;
    readonly status?: ComposerStatus;
    readonly capabilities?: ComposerCapabilities;
    readonly followUpMode?: ComposerFollowUpMode;
    readonly onStop?: () => void;
    readonly onEditLast?: () => string | undefined;
    readonly value?: string;
    readonly defaultValue?: string;
    readonly onValueChange?: (value: string) => void;
    readonly defaultMentions?: readonly ComposerMention[];
    readonly defaultQueue?: readonly ComposerQueuedMessage[];
    readonly queuePaused?: boolean;
    readonly defaultQueuePaused?: boolean;
    readonly onQueuePausedChange?: (paused: boolean) => void;
    readonly submitOn?: "enter" | "mod+enter";
    readonly pasteLimit?: number | false;
    readonly maxLength?: number;
    readonly maxInlineImageBytes?: number | undefined;
    readonly draftKey?: string;
    readonly globalDrop?: boolean;
    readonly focusOnType?: boolean;
    readonly disabled?: boolean;
    readonly layout?: "expanded" | "auto" | "compact";
    readonly labels?: Partial<ComposerLabels>;
  };

/**
 * Compound ADE prompt composer featuring a unified recessed tray (`ComposerInset`),
 * Tiptap/ProseMirror rich editor with inline atomic mention and attachment pills,
 * image hover previews & lightbox, pasted-text reading dialog, inside-tray pausable
 * follow-up queue, single morphing primary action button, and ambient Tier-1 focus.
 */
export const Composer = ({
  onSubmit,
  onSteer,
  status = "ready",
  capabilities: capabilityOverrides,
  followUpMode = "queue",
  onStop,
  onEditLast,
  value,
  defaultValue = "",
  onValueChange,
  defaultFiles,
  defaultMentions = EMPTY_MENTIONS,
  defaultQueue = EMPTY_QUEUE,
  queuePaused: queuePausedProp,
  defaultQueuePaused = false,
  onQueuePausedChange,
  submitOn = "enter",
  pasteLimit = 5000,
  maxLength,
  maxInlineImageBytes = DEFAULT_MAX_INLINE_IMAGE_BYTES,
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
  const capabilities = useMemo<Required<ComposerCapabilities>>(
    () => normalizeCapabilities(capabilityOverrides),
    [capabilityOverrides]
  );

  const { text, textRef, setText } = useControlledDraftText({
    value,
    defaultValue,
    draftKey,
    onValueChange,
  });

  const [caret, setCaret] = useState(0);
  const [focused, setFocused] = useState(false);
  const [dictating, setDictating] = useState(false);
  const [autoExpanded, setAutoExpanded] = useState(false);
  const expanded = layout === "expanded" || (layout === "auto" && autoExpanded);
  const [mentions, setMentions] = useState<ComposerMention[]>(() => [
    ...defaultMentions,
  ]);
  const mentionsRef = useRef<readonly ComposerMention[]>(mentions);
  useEffect(() => {
    mentionsRef.current = mentions;
  }, [mentions]);

  const [menu, setMenu] = useState<ComposerMenuHandle | null>(null);
  const [tools, setTools] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [rawModHeld, setRawModHeld] = useState(false);
  const [triggerVersion, setTriggerVersion] = useState(0);
  const [pastedPreviewFileId, setPastedPreviewFileId] = useState<string | null>(
    null
  );
  const [queuePaused, setQueuePaused] = useControlledBoolean(
    queuePausedProp,
    defaultQueuePaused,
    onQueuePausedChange
  );

  const textareaRef = useRef<HTMLElement | null>(null);
  const editorRef = useRef<ComposerEditorHandle | null>(null);
  const groupRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const stopCooldownUntilRef = useRef(0);
  // Guards accidental double-clicks on the primary button right as Stop morphs back to Send;
  // disarmed immediately whenever the user edits the draft or attaches files.
  const stopClickGuardUntilRef = useRef(0);
  const hintId = useId();
  const busy = status === "submitted" || status === "streaming";
  const modHeld = busy && rawModHeld;

  useModHeld(busy, isMac, setRawModHeld);

  const notifyEditorChange = useCallback(() => {
    setTriggerVersion((version) => version + 1);
  }, []);

  const announce = useCallback((message: string) => {
    setAnnouncement((current) =>
      current === message ? `${message}\u00A0` : message
    );
  }, []);

  const mergedFileLabels = useMemo<ComposerFileLabels>(
    () => ({
      imagesUnsupported: labels.imagesUnsupported,
      audioUnsupported: labels.audioUnsupported,
      ...fileLabels,
    }),
    [fileLabels, labels.audioUnsupported, labels.imagesUnsupported]
  );

  const files = useComposerFiles({
    accept,
    allowAudio: capabilities.audio,
    allowImages: capabilities.image,
    defaultFiles,
    fileLabels: mergedFileLabels,
    maxFiles,
    maxFileSize,
    upload,
    onReject: (file, reason) => {
      announce(labels.fileNotAddedAnnouncement(file.name || "File", reason));
      onReject?.(file, reason);
    },
  });

  const setDraftText = useCallback(
    (next: string) => {
      stopClickGuardUntilRef.current = 0;
      setText(next);
    },
    [setText]
  );

  const addFiles = useCallback(
    (
      incoming: readonly File[],
      extra?: {
        readonly pasted?: string | undefined;
        readonly source?: "pasted" | "uploaded" | undefined;
        readonly insertIntoEditor?: boolean | undefined;
      }
    ): readonly ComposerFile[] => {
      if (incoming.length === 0) {
        return [];
      }
      stopClickGuardUntilRef.current = 0;
      const { accepted } = files.add(incoming, extra);
      if (accepted.length > 0) {
        announce(
          extra?.pasted === undefined
            ? labels.filesAttachedAnnouncement(accepted.length)
            : labels.pastedAttachmentAnnouncement
        );
        if (extra?.insertIntoEditor !== false) {
          editorRef.current?.insertAttachments(accepted);
        }
      }
      return accepted;
    },
    [files, announce, labels]
  );

  const removeFile = useCallback(
    (id: string) => {
      const editor = editorRef.current;
      if (editor !== null && editor.getLiveAttachmentIds().has(id)) {
        // Dispatch a normal undoable ProseMirror deletion so `onUpdate` -> `syncLiveFileIds`
        // moves the file into the soft-delete pool and Cmd+Z can revive both pill and blob preview.
        editor.removeMentionById(id);
        return;
      }
      files.softDelete(id);
    },
    [files]
  );

  const openPastedTextPreview = useCallback((fileId: string) => {
    setPastedPreviewFileId(fileId);
  }, []);

  const pastedPreviewFile = useMemo(
    () =>
      pastedPreviewFileId === null
        ? null
        : (files.files.find(
            (entry) =>
              entry.id === pastedPreviewFileId && entry.pasted !== undefined
          ) ?? null),
    [pastedPreviewFileId, files.files]
  );

  const handleInsertPastedText = useCallback(
    (targetId: string, targetText: string) => {
      setPastedPreviewFileId(null);
      editorRef.current?.replaceMentionWithText(targetId, targetText);
      requestAnimationFrame(() => {
        editorRef.current?.focus();
      });
    },
    []
  );

  const restore = useCallback(
    (message: ComposerMessage) => {
      const { current } = textRef;
      const mergedText =
        current.length > 0 ? `${message.text}\n${current}` : message.text;
      const mergedMentions = mergeMentions(
        message.mentions,
        mentionsRef.current
      );
      files.restore(message.files);
      textRef.current = mergedText;
      mentionsRef.current = mergedMentions;
      setText(mergedText);
      setMentions(mergedMentions);
      editorRef.current?.setContentFromMessage({
        text: mergedText,
        mentions: mergedMentions,
        files: message.files,
        doc: current.length === 0 ? message.doc : undefined,
      });
      announce(labels.sendFailedAnnouncement);
    },
    [files, setText, textRef, announce, labels.sendFailedAnnouncement]
  );

  const deliver = useCallback(
    (message: ComposerMessage, meta: ComposerSubmitMeta) => {
      const runDeliver = async () => {
        try {
          await onSubmit(message, meta);
        } catch {
          restore(message);
        }
      };
      void runDeliver();
    },
    [onSubmit, restore]
  );

  const deliverSteer = useCallback(
    (message: ComposerMessage) => {
      if (onSteer === undefined) {
        deliver(message, { mode: "steer" });
        return;
      }
      const runSteer = async () => {
        try {
          await onSteer(message);
        } catch {
          restore(message);
        }
      };
      void runSteer();
    },
    [deliver, onSteer, restore]
  );

  const {
    queue,
    queueRef,
    enqueue,
    editQueued,
    removeQueued,
    clearQueue,
    resumeQueue,
    steerQueued,
    sendQueuedNow,
  } = useComposerQueue({
    defaultQueue,
    busy,
    queuePaused,
    setQueuePaused,
    steerSupported: capabilities.steer === true,
    deliver,
    deliverSteer,
    onStop,
    restoreFiles: files.restore,
    textRef,
    mentionsRef,
    setMentions,
    setText,
    editorRef,
  });

  const { canSubmit, blockedReason } = computeSubmissionGate({
    text,
    files: files.files,
    mentions,
    disabled,
    maxLength,
    labels,
  });

  const submit = useCallback(
    (modeOverride?: ComposerDeliveryMode) => {
      if (!canSubmit) {
        haptic("success");
        shake(groupRef.current);
        editorRef.current?.focus();
        if (blockedReason !== null) {
          announce(blockedReason);
        }
        return;
      }
      stopClickGuardUntilRef.current = 0;
      haptic("tap");
      const mode =
        modeOverride ??
        resolveDeliveryMode({
          busy,
          steerSupported: capabilities.steer === true,
          followUpMode,
          modHeld,
        });
      const doc = editorRef.current?.getDocSnapshot();
      const liveIds = editorRef.current?.getLiveAttachmentIds();
      const takenFiles = files.take(liveIds);
      const blocks =
        editorRef.current?.extractContentBlocks({
          files: takenFiles,
          allowImages: capabilities.image !== false,
          maxInlineImageBytes,
        }) ?? [];
      const message: ComposerMessage = {
        text: text.trim(),
        files: takenFiles,
        mentions,
        blocks,
        doc,
      };
      editorRef.current?.clear();
      // Sync refs immediately so a synchronous rejection from onSubmit cannot
      // read stale pre-submit text/mentions during rollback restore().
      textRef.current = "";
      mentionsRef.current = [];
      setText("");
      setMentions([]);
      if (draftKey !== undefined) {
        writeDraft(draftKey, "");
      }
      dispatchDelivery({
        mode,
        message,
        enqueue,
        deliverSteer,
        deliver,
        onStop,
        queuePaused,
        setQueuePaused,
        announce,
        labels,
      });
      editorRef.current?.focus();
    },
    [
      canSubmit,
      blockedReason,
      busy,
      capabilities.steer,
      capabilities.image,
      followUpMode,
      modHeld,
      maxInlineImageBytes,
      text,
      textRef,
      files,
      mentions,
      draftKey,
      setText,
      enqueue,
      deliverSteer,
      onStop,
      queuePaused,
      setQueuePaused,
      deliver,
      announce,
      labels,
    ]
  );

  const stop = useMemo(
    () =>
      onStop === undefined
        ? undefined
        : () => {
            const now = Date.now();
            // 500ms guard prevents rapid double-clicks on Stop from re-firing stop or
            // accidentally submitting once the primary button morphs back to Send.
            if (now < stopCooldownUntilRef.current) {
              return;
            }
            stopCooldownUntilRef.current = now + STOP_GUARD_MS;
            stopClickGuardUntilRef.current = now + STOP_GUARD_MS;
            if (queueRef.current.length > 0) {
              setQueuePaused(true);
            }
            haptic("tap");
            onStop();
            announce(labels.stoppedAnnouncement);
            editorRef.current?.focus();
          },
    [onStop, queueRef, setQueuePaused, announce, labels.stoppedAnnouncement]
  );

  const registerTool = useCallback(() => {
    setTools((count) => count + 1);
    return () => {
      setTools((count) => count - 1);
    };
  }, []);

  useFocusOnType(focusOnType, editorRef);
  useWindowDropFiles({
    enabled: globalDrop && !disabled,
    onFiles: addFiles,
    setDragging,
    editorRef,
  });

  const addMention = useCallback((mention: ComposerMention) => {
    stopClickGuardUntilRef.current = 0;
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

  const {
    lightboxImages,
    lightboxIndex,
    openImageLightbox,
    removeLightboxImage,
    setLightboxIndex,
  } = useComposerLightbox(files.files, removeFile);

  const context = useMemo<ComposerContextValue>(
    () => ({
      text,
      setText: setDraftText,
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
      editorRef,
      groupRef,
      status,
      capabilities,
      followUpMode,
      modHeld,
      setModHeld: setRawModHeld,
      busy,
      disabled,
      submitOn,
      maxLength,
      maxInlineImageBytes,
      pasteLimit,
      files: files.files,
      addFiles,
      removeFile,
      softDeleteFile: files.softDelete,
      syncLiveFileIds: files.syncLiveFileIds,
      retryFile: files.retry,
      openFileDialog,
      mentions,
      addMention,
      removeMention,
      tools,
      registerTool,
      queue,
      queuePaused,
      resumeQueue,
      clearQueue,
      steerQueued,
      editQueued,
      removeQueued,
      sendQueuedNow,
      submit,
      stop,
      onEditLast,
      menu,
      setMenu,
      triggerVersion,
      notifyEditorChange,
      openImageLightbox,
      openPastedTextPreview,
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
      setDraftText,
      caret,
      focused,
      dictating,
      expanded,
      layout,
      status,
      capabilities,
      followUpMode,
      modHeld,
      busy,
      disabled,
      submitOn,
      maxLength,
      maxInlineImageBytes,
      pasteLimit,
      files.files,
      addFiles,
      removeFile,
      files.softDelete,
      files.syncLiveFileIds,
      files.retry,
      openFileDialog,
      mentions,
      addMention,
      removeMention,
      tools,
      registerTool,
      queue,
      queuePaused,
      resumeQueue,
      clearQueue,
      steerQueued,
      editQueued,
      removeQueued,
      sendQueuedNow,
      submit,
      stop,
      onEditLast,
      menu,
      triggerVersion,
      notifyEditorChange,
      openImageLightbox,
      openPastedTextPreview,
      dragging,
      globalDrop,
      announce,
      hintId,
      canSubmit,
      blockedReason,
      labels,
    ]
  );

  const dragHandlers = useFormDragHandlers({
    globalDrop,
    disabled,
    setDragging,
    addFiles,
    editorRef,
    onDragEnter,
    onDragOver,
    onDragLeave,
    onDrop,
  });

  const hintText = resolveSubmitHint(submitOn, isMac, labels);
  const effectiveAccept = resolveFileInputAccept(
    accept,
    capabilities.image !== false
  );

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
        onDragEnter={dragHandlers.handleDragEnter}
        onDragLeave={dragHandlers.handleDragLeave}
        onDragOver={dragHandlers.handleDragOver}
        onDrop={dragHandlers.handleDrop}
        onSubmit={(event) => {
          event.preventDefault();
          if (Date.now() < stopClickGuardUntilRef.current) {
            return;
          }
          submit();
        }}
        {...props}
      >
        {children}
        <input
          accept={effectiveAccept}
          aria-hidden="true"
          className="hidden"
          multiple
          onChange={(event) => {
            addFiles([...(event.currentTarget.files ?? [])]);
            event.currentTarget.value = "";
            editorRef.current?.focus();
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
        <ComposerImageLightbox
          images={lightboxImages}
          index={lightboxIndex}
          onCloseRestoreFocus={() => {
            editorRef.current?.focus();
          }}
          onIndexChange={setLightboxIndex}
          onRemove={removeLightboxImage}
        />
        <PastedTextPreviewDialog
          file={pastedPreviewFile}
          labels={labels}
          onClose={() => {
            setPastedPreviewFileId(null);
          }}
          onInsertAsText={handleInsertPastedText}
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
    // Ambient Tier-1 focus shell: delegates clicks on non-control padding directly to the editor.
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
            'button, a, input, textarea, [contenteditable="true"], [role=button], [tabindex]'
          ) !== null
        ) {
          return;
        }
        event.preventDefault();
        context.editorRef.current?.focus();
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

const StopGlyph = ({ className }: { readonly className?: string }) => (
  <span
    aria-hidden="true"
    className={cn("size-2.5 rounded-[3px] bg-current", className)}
  />
);

const DeliveryGlyph = ({ mode }: { readonly mode: ComposerDeliveryMode }) => {
  if (mode === "steer") {
    return (
      <HugeiconsIcon
        aria-hidden="true"
        icon={ArrowTurnForwardIcon}
        strokeWidth={2}
      />
    );
  }
  if (mode === "interrupt") {
    return (
      <HugeiconsIcon aria-hidden="true" icon={FlashIcon} strokeWidth={2} />
    );
  }
  return (
    <HugeiconsIcon aria-hidden="true" icon={ArrowUp02Icon} strokeWidth={2} />
  );
};

const renderBusyTooltip = ({
  deliveryMode,
  context,
}: {
  readonly deliveryMode: ComposerDeliveryMode;
  readonly context: ComposerContextValue;
}): ReactNode => {
  const primaryKey = context.submitOn === "enter" ? "enter" : "mod+enter";
  const steerSupported = context.capabilities.steer === true;
  const defaultIsSteer = steerSupported && context.followUpMode === "steer";

  let title = context.labels.queueMessage;
  let hotkey = defaultIsSteer ? "mod+enter" : primaryKey;
  let secondaryHint: string | null = null;

  if (deliveryMode === "steer") {
    title = context.labels.steerTurn;
    hotkey = defaultIsSteer ? primaryKey : "mod+enter";
    if (!context.modHeld) {
      secondaryHint = context.labels.queueShortcutHint;
    }
  } else if (deliveryMode === "interrupt") {
    title = context.labels.interruptAndSend;
    hotkey = "mod+enter";
  } else if (!context.modHeld) {
    secondaryHint = steerSupported
      ? context.labels.steerShortcutHint
      : context.labels.interruptShortcutHint;
  }

  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex items-center gap-1.5">
        <span>{title}</span>
        <HotkeyKbd keys={hotkey} />
      </div>
      {secondaryHint === null ? null : (
        <div className="text-muted-foreground flex items-center gap-1 text-[11px]">
          <HotkeyKbd keys="mod+enter" />
          <span>{secondaryHint}</span>
        </div>
      )}
    </div>
  );
};

const renderSubmitTooltip = ({
  stopping,
  deliveryMode,
  context,
}: {
  readonly stopping: boolean;
  readonly deliveryMode: ComposerDeliveryMode;
  readonly context: ComposerContextValue;
}): ReactNode => {
  if (stopping) {
    return (
      <>
        {context.labels.stop} <HotkeyKbd keys="escape" />
      </>
    );
  }
  if (context.blockedReason !== null) {
    return context.blockedReason;
  }
  if (context.busy) {
    return renderBusyTooltip({ deliveryMode, context });
  }
  return (
    <>
      {context.labels.send}{" "}
      <HotkeyKbd keys={context.submitOn === "enter" ? "enter" : "mod+enter"} />
    </>
  );
};

const resolveSubmitLabel = (
  stopping: boolean,
  deliveryMode: ComposerDeliveryMode,
  labels: ComposerLabels
): string => {
  if (stopping) {
    return labels.stop;
  }
  if (deliveryMode === "queue") {
    return labels.queueMessage;
  }
  if (deliveryMode === "steer") {
    return labels.steerTurn;
  }
  if (deliveryMode === "interrupt") {
    return labels.interruptAndSend;
  }
  return labels.sendMessage;
};

const resolveSubmitState = (context: ComposerContextValue) => {
  const hasContent =
    context.text.trim().length > 0 ||
    context.files.length > 0 ||
    context.mentions.length > 0;
  const stopping = context.busy && !hasContent && context.stop !== undefined;
  const deliveryMode = resolveDeliveryMode({
    busy: context.busy,
    steerSupported: context.capabilities.steer === true,
    followUpMode: context.followUpMode,
    modHeld: context.modHeld,
  });
  const active = stopping || context.canSubmit;
  const showTooltip = active || context.blockedReason !== null;
  const label = resolveSubmitLabel(stopping, deliveryMode, context.labels);

  let variant: "default" | "destructive-solid" | "ghost" = "ghost";
  if (stopping) {
    variant = "destructive-solid";
  } else if (active) {
    variant = "default";
  }

  return {
    stopping,
    deliveryMode,
    active,
    showTooltip,
    label,
    variant,
  };
};

/**
 * Single morphing primary composer action button:
 * borderless solid red Stop (busy + empty) ↔ theme-blue Send / Queue / Steer / Interrupt & send.
 */
export const ComposerSubmit = ({
  className,
}: {
  readonly className?: string;
}) => {
  const context = useComposer("ComposerSubmit");
  const { stopping, deliveryMode, active, showTooltip, label, variant } =
    resolveSubmitState(context);

  const buttonIcon = stopping ? (
    <StopGlyph />
  ) : (
    <DeliveryGlyph mode={deliveryMode} />
  );

  const buttonProps = {
    "aria-disabled": active ? undefined : true,
    "aria-label": label,
    className: cn(
      "group/submit shrink-0",
      !active &&
        "bg-muted text-muted-foreground/50 hover:bg-muted hover:text-muted-foreground/50",
      className
    ),
    "data-delivery-mode": stopping ? undefined : deliveryMode,
    "data-mode": stopping ? "stop" : "send",
    "data-slot": "composer-submit",
    onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
      if (stopping) {
        event.preventDefault();
        context.stop?.();
        return;
      }
      if (context.busy) {
        event.preventDefault();
        const clickMod = isPlatformMod(event.nativeEvent) || context.modHeld;
        const clickMode = resolveDeliveryMode({
          busy: true,
          steerSupported: context.capabilities.steer === true,
          followUpMode: context.followUpMode,
          modHeld: clickMod,
        });
        context.submit(clickMode);
      }
    },
    shape: "pill" as const,
    size: "icon-sm" as const,
    type: stopping || context.busy ? ("button" as const) : ("submit" as const),
    variant,
  };

  if (!showTooltip) {
    return <Button {...buttonProps}>{buttonIcon}</Button>;
  }

  return (
    <Tooltip>
      <TooltipTrigger render={<Button {...buttonProps} />}>
        {buttonIcon}
      </TooltipTrigger>
      <TooltipContent>
        {renderSubmitTooltip({ stopping, deliveryMode, context })}
      </TooltipContent>
    </Tooltip>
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

  const steerSupported = context.capabilities.steer === true;
  const immediateLabel = steerSupported
    ? context.labels.steer
    : context.labels.sendNow;

  return (
    <div
      className={cn(
        "motion-safe:animate-in motion-safe:fade-in-0 flex min-w-0 flex-col duration-150",
        className
      )}
      data-slot="composer-queue"
    >
      {context.queuePaused ? (
        <div
          className="border-border/60 flex items-center justify-between gap-2 border-b px-2.5 py-1.5 text-xs"
          data-slot="composer-queue-paused"
        >
          <span className="text-muted-foreground font-medium">
            {context.labels.queuePaused(context.queue.length)}
          </span>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              onClick={() => {
                context.resumeQueue();
              }}
              shape="pill"
              size="xs"
              type="button"
              variant="secondary"
            >
              {context.labels.resumeQueue}
            </Button>
            <Button
              onClick={() => {
                context.clearQueue();
              }}
              shape="pill"
              size="xs"
              type="button"
              variant="ghost"
            >
              {context.labels.clearQueue}
            </Button>
          </div>
        </div>
      ) : null}
      <ol
        aria-label={context.labels.queuedMessagesAriaLabel}
        className="divide-border/60 flex max-h-32 min-w-0 flex-col divide-y overflow-y-auto overscroll-contain px-2 pt-0.5 pb-1.5"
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
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        aria-label={immediateLabel}
                        onClick={() => {
                          if (steerSupported) {
                            context.steerQueued(item.id);
                          } else {
                            context.sendQueuedNow(item.id);
                          }
                        }}
                        shape="pill"
                        size="xs"
                        type="button"
                        variant="ghost"
                      />
                    }
                  >
                    {immediateLabel}
                  </TooltipTrigger>
                  <TooltipContent>{immediateLabel}</TooltipContent>
                </Tooltip>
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
    </div>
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
  buildDocFromMessage,
  ComposerEditor,
  extractContentBlocksFromDoc,
  extractEditorMessage,
  type ComposerEditorProps,
  type ExtractedEditorMessage,
} from "./composer-editor";
export {
  ComposerMenu,
  filterItems,
  parseMentionQuery,
  type ComposerMenuItem,
  type ComposerMenuProps,
  type ComposerMenuRoot,
  type ComposerMenuSearchFilters,
  type ParsedMentionQuery,
} from "./composer-menu";
export { EffortFill, type EffortFillProps } from "./effort-fill";
export {
  haptic,
  setHapticHandler,
  type HapticHandler,
  type HapticKind,
} from "./haptics";
export {
  ComposerImageLightbox,
  DEFAULT_IMAGE_LIGHTBOX_LABELS,
  type ComposerImageLightboxLabels,
  type ComposerImageLightboxProps,
  type ComposerLightboxImage,
} from "./image-lightbox";
export {
  DEFAULT_COMPOSER_LABELS,
  formatLineRange,
  isAttachmentMentionKind,
  parseComposerUploadResult,
  releaseComposerFiles,
  resolveComposerFileDisplayName,
  UploadError,
  useComposer,
  useComposerFiles,
  type ComposerCapabilities,
  type ComposerContentBlock,
  type ComposerContextValue,
  type ComposerDeliveryMode,
  type ComposerEditorHandle,
  type ComposerFile,
  type ComposerFileLabels,
  type ComposerFileOptions,
  type ComposerFileState,
  type ComposerFollowUpMode,
  type ComposerLabels,
  type ComposerLineRange,
  type ComposerMention,
  type ComposerMentionKind,
  type ComposerMenuHandle,
  type ComposerMessage,
  type ComposerQueuedMessage,
  type ComposerStatus,
  type ComposerSubmitMeta,
  type ComposerTriggerSnapshot,
  type ComposerUpload,
  type ComposerUploadOptions,
  type ComposerUploadResult,
} from "./use-composer-files";
