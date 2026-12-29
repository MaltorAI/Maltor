"use client";

import type { ReactNode, RefObject } from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { countLines, formatBytes, matchesAccept } from "./text";

export type ComposerFileState = "uploading" | "done" | "error";

export interface ComposerFile {
  readonly id: string;
  readonly file: File;
  readonly name: string;
  readonly size: number;
  readonly type: string;
  readonly state: ComposerFileState;
  readonly preview?: string | undefined;
  readonly progress?: number | undefined;
  readonly error?: string | undefined;
  readonly retryable?: boolean | undefined;
  readonly source?: "pasted" | "uploaded" | undefined;
  readonly pasted?:
    | { readonly text: string; readonly lines: number }
    | undefined;
  readonly result?: unknown;
}

export interface ComposerUploadResult {
  readonly uri?: string | undefined;
  readonly previewUrl?: string | undefined;
  readonly name?: string | undefined;
  readonly mimeType?: string | undefined;
  readonly data?: string | undefined;
  readonly width?: number | undefined;
  readonly height?: number | undefined;
}

const readNonEmptyString = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim().length > 0 ? value : undefined;

const readFiniteNonNegativeNumber = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : undefined;

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

/**
 * Safely extracts structured upload metadata from an opaque `ComposerUpload` return value.
 * Returns `undefined` when `result` is not a plain object or contains no valid recognized fields.
 */
export const parseComposerUploadResult = (
  result: unknown
): ComposerUploadResult | undefined => {
  if (!isPlainObject(result)) {
    return undefined;
  }
  const uri = readNonEmptyString(result.uri);
  const previewUrl = readNonEmptyString(result.previewUrl);
  const name = readNonEmptyString(result.name);
  const mimeType = readNonEmptyString(result.mimeType);
  const data = readNonEmptyString(result.data);
  const width = readFiniteNonNegativeNumber(result.width);
  const height = readFiniteNonNegativeNumber(result.height);

  if (
    uri === undefined &&
    previewUrl === undefined &&
    name === undefined &&
    mimeType === undefined &&
    data === undefined &&
    width === undefined &&
    height === undefined
  ) {
    return undefined;
  }

  return {
    ...(uri === undefined ? {} : { uri }),
    ...(previewUrl === undefined ? {} : { previewUrl }),
    ...(name === undefined ? {} : { name }),
    ...(mimeType === undefined ? {} : { mimeType }),
    ...(data === undefined ? {} : { data }),
    ...(width === undefined ? {} : { width }),
    ...(height === undefined ? {} : { height }),
  };
};

const GENERIC_PASTED_IMAGE_NAME_RE = /^image(?:\.[a-z0-9]+)?$/iu;

/** Resolves the human-readable display name for an attached or pasted composer file. */
export const resolveComposerFileDisplayName = (file: ComposerFile): string => {
  const uploadedName = parseComposerUploadResult(file.result)?.name;
  if (uploadedName !== undefined && uploadedName.trim().length > 0) {
    return uploadedName;
  }
  if (file.pasted !== undefined) {
    return file.name;
  }
  const trimmedName = file.name.trim();
  if (
    file.source === "pasted" &&
    file.type.startsWith("image/") &&
    (trimmedName.length === 0 || GENERIC_PASTED_IMAGE_NAME_RE.test(trimmedName))
  ) {
    return "Image";
  }
  return file.name;
};

export interface ComposerUploadOptions {
  readonly signal: AbortSignal;
  readonly onProgress: (progress: number) => void;
}

export type ComposerUpload = (
  file: File,
  options: ComposerUploadOptions
) => Promise<unknown>;

export interface ComposerFileLabels {
  readonly untitledFile?: string | undefined;
  readonly unsupportedType?: string | undefined;
  readonly imagesUnsupported?: string | undefined;
  readonly audioUnsupported?: string | undefined;
  readonly maxFileSizeExceeded?: ((formattedMax: string) => string) | undefined;
  readonly maxFilesExceeded?: ((maxFiles: number) => string) | undefined;
  readonly uploadFailed?: string | undefined;
}

export interface ComposerFileOptions {
  readonly accept?: string | undefined;
  readonly maxFiles?: number | undefined;
  readonly maxFileSize?: number | undefined;
  readonly allowImages?: boolean | undefined;
  readonly allowAudio?: boolean | undefined;
  readonly upload?: ComposerUpload | undefined;
  readonly defaultFiles?: readonly ComposerFile[] | undefined;
  readonly onReject?: ((file: File, reason: string) => void) | undefined;
  readonly fileLabels?: ComposerFileLabels | undefined;
}

export type ComposerStatus = "ready" | "submitted" | "streaming" | "error";

export interface ComposerCapabilities {
  readonly steer?: boolean | undefined;
  readonly image?: boolean | undefined;
  readonly audio?: boolean | undefined;
}

export type ComposerFollowUpMode = "queue" | "steer";

export type ComposerDeliveryMode = "send" | "queue" | "steer" | "interrupt";

export interface ComposerSubmitMeta {
  readonly mode: ComposerDeliveryMode;
}

export type ComposerMentionKind =
  | "agent"
  | "file"
  | "folder"
  | "symbol"
  | "thread"
  | "image"
  | "attachment"
  | "custom";

/** Returns whether a mention kind represents an inline file or image attachment chip. */
export const isAttachmentMentionKind = (kind: ComposerMentionKind): boolean =>
  kind === "image" || kind === "attachment";

export interface ComposerLineRange {
  readonly start: number;
  readonly end?: number | undefined;
}

/** Structured outbound content block aligned 1:1 with ACP v1 `text` / `image` / `resource_link`. */
export type ComposerContentBlock =
  | {
      readonly type: "text";
      readonly text: string;
    }
  | {
      readonly type: "image";
      readonly fileId: string;
      readonly name: string;
      readonly mimeType: string;
      readonly uri?: string | undefined;
      readonly data?: string | undefined;
    }
  | {
      readonly type: "resource_link";
      readonly name: string;
      readonly uri: string;
      readonly mimeType?: string | undefined;
      readonly title?: string | undefined;
      readonly size?: number | undefined;
      readonly description?: string | undefined;
      readonly lineRange?: ComposerLineRange | undefined;
      readonly fileId?: string | undefined;
      readonly mentionKind?: ComposerMentionKind | undefined;
    };

export interface ComposerMention {
  readonly id: string;
  readonly label: string;
  readonly path?: string | undefined;
  readonly kind?: ComposerMentionKind | undefined;
  readonly lineRange?: ComposerLineRange | undefined;
  readonly icon?: ReactNode;
}

/** Formats a mention line range as `:start` or `:start-end`, or `""` when absent. */
export const formatLineRange = (range?: ComposerLineRange): string => {
  if (range === undefined) {
    return "";
  }
  if (range.end === undefined || range.end === range.start) {
    return `:${range.start}`;
  }
  return `:${range.start}-${range.end}`;
};

export interface ComposerMessage {
  readonly text: string;
  readonly files: ComposerFile[];
  readonly mentions: ComposerMention[];
  readonly blocks: readonly ComposerContentBlock[];
  /** Optional Tiptap JSON document snapshot for lossless queue-edit and failure restore of inline @mention chips. */
  readonly doc?: Record<string, unknown> | undefined;
}

export interface ComposerQueuedMessage extends ComposerMessage {
  readonly id: string;
}

export interface ComposerTriggerSnapshot {
  /** Text before caret inside the current textblock (inline atoms encoded as `\uFFFC`). */
  readonly textBeforeCaret: string;
  /** Caret offset inside the current textblock. */
  readonly caretOffset: number;
  /** ProseMirror absolute document offset where the current textblock starts. */
  readonly blockStart: number;
  /** Compute viewport DOMRect at a block-relative offset (e.g. trigger start). */
  readonly getRectAtOffset: (offset: number) => DOMRect | null;
}

export interface ComposerEditorHandle {
  readonly focus: (position?: "start" | "end") => void;
  readonly isFocused: () => boolean;
  readonly insertText: (
    text: string,
    range?: { readonly from: number; readonly to: number }
  ) => void;
  readonly insertMention: (
    mention: ComposerMention,
    range?: { readonly from: number; readonly to: number }
  ) => void;
  readonly insertAttachments: (files: readonly ComposerFile[]) => void;
  readonly removeMentionById: (id: string) => void;
  readonly replaceMentionWithText: (id: string, text: string) => void;
  readonly setContentFromMessage: (message: {
    readonly text: string;
    readonly mentions?: readonly ComposerMention[] | undefined;
    readonly files?: readonly ComposerFile[] | undefined;
    readonly doc?: Record<string, unknown> | undefined;
  }) => void;
  readonly clear: () => void;
  readonly getDocSnapshot: () => Record<string, unknown> | undefined;
  readonly getTriggerSnapshot: () => ComposerTriggerSnapshot | null;
  readonly getLiveAttachmentIds: () => ReadonlySet<string>;
  readonly extractContentBlocks: (options: {
    readonly files: readonly ComposerFile[];
    readonly allowImages: boolean;
    readonly maxInlineImageBytes?: number | undefined;
  }) => readonly ComposerContentBlock[];
}

export interface ComposerMenuHandle {
  readonly listId: string;
  readonly activeId?: string | undefined;
  readonly handleKey: (
    event: KeyboardEvent | React.KeyboardEvent<HTMLElement>
  ) => boolean;
}

/** Localized strings injected via `<Composer labels={...}>` so `@maltor/ui` remains i18n-free. */
export interface ComposerLabels {
  readonly messageAriaLabel: string;
  readonly placeholder: string;
  readonly enterHint: string;
  readonly macModEnterHint: string;
  readonly otherModEnterHint: string;
  readonly dropFiles: string;
  readonly send: string;
  readonly sendMessage: string;
  readonly queue: string;
  readonly queueMessage: string;
  readonly steer: string;
  readonly steerTurn: string;
  readonly interruptAndSend: string;
  readonly steerShortcutHint: string;
  readonly queueShortcutHint: string;
  readonly interruptShortcutHint: string;
  readonly queuePaused: (count: number) => string;
  readonly resumeQueue: string;
  readonly clearQueue: string;
  readonly imagesUnsupported: string;
  readonly imageDowngradedHint: string;
  readonly audioUnsupported: string;
  readonly previewImage: (name: string) => string;
  readonly stop: string;
  readonly stoppedAnnouncement: string;
  readonly sentAnnouncement: string;
  readonly queuedAnnouncement: string;
  readonly sendFailedAnnouncement: string;
  readonly pastedAttachmentAnnouncement: string;
  readonly filesAttachedAnnouncement: (count: number) => string;
  readonly fileNotAddedAnnouncement: (name: string, reason: string) => string;
  readonly overMaxLength: (limit: number) => string;
  readonly waitingUploads: string;
  readonly failedUploads: string;
  readonly pastedTextFileName: string;
  readonly pastedTextTitle: string;
  readonly pastedTextDescription: string;
  readonly close: string;
  readonly insertAsText: string;
  readonly previewLabel: (name: string) => string;
  readonly retryLabel: (name: string) => string;
  readonly removeLabel: (name: string) => string;
  readonly uploadErrorFallback: string;
  readonly uploading: string;
  readonly uploadingPercent: (percent: number) => string;
  readonly lineCount: (lines: number) => string;
  readonly queuedMessagesAriaLabel: string;
  readonly sendNow: string;
  readonly editQueued: string;
  readonly removeFromQueue: string;
  readonly fileCount: (count: number) => string;
}

export const DEFAULT_COMPOSER_LABELS: ComposerLabels = {
  messageAriaLabel: "Message",
  placeholder: "Ask @agent, reference #file, or type / for commands…",
  enterHint: "Press Enter to send and Shift Enter for a new line.",
  macModEnterHint: "Press Command Enter to send.",
  otherModEnterHint: "Press Control Enter to send.",
  dropFiles: "Drop files to attach",
  send: "Send",
  sendMessage: "Send message",
  queue: "Queue",
  queueMessage: "Queue message",
  steer: "Steer",
  steerTurn: "Steer turn",
  interruptAndSend: "Interrupt & send",
  steerShortcutHint: "to steer",
  queueShortcutHint: "to queue",
  interruptShortcutHint: "to interrupt & send",
  queuePaused: (n) => `Paused · ${n} queued`,
  resumeQueue: "Resume",
  clearQueue: "Clear",
  imagesUnsupported: "Current model does not support image attachments",
  imageDowngradedHint: "Will be sent as a path link for this text-only model",
  audioUnsupported: "Current model does not support audio attachments",
  previewImage: (name) => `Preview ${name}`,
  stop: "Stop",
  stoppedAnnouncement: "Stopped",
  sentAnnouncement: "Message sent",
  queuedAnnouncement: "Message queued. It sends when the reply finishes.",
  sendFailedAnnouncement: "Couldn’t send. Your message is back in the box.",
  pastedAttachmentAnnouncement: "Long paste added as an attachment",
  filesAttachedAnnouncement: (count) =>
    `${count} ${count === 1 ? "file" : "files"} attached`,
  fileNotAddedAnnouncement: (name, reason) => `${name} not added. ${reason}.`,
  overMaxLength: (limit) =>
    `Your message is over ${limit.toLocaleString()} characters`,
  waitingUploads: "Waiting for files to finish uploading",
  failedUploads: "Retry or remove the files that didn’t upload",
  pastedTextFileName: "Pasted text.txt",
  pastedTextTitle: "Pasted text",
  pastedTextDescription:
    "Long pastes are sent as a file so the message stays readable.",
  close: "Close",
  insertAsText: "Insert as text",
  previewLabel: (name) => `Preview ${name}`,
  retryLabel: (name) => `Retry ${name}`,
  removeLabel: (name) => `Remove ${name}`,
  uploadErrorFallback: "Couldn’t upload",
  uploading: "Uploading",
  uploadingPercent: (percent) => `Uploading ${percent}%`,
  lineCount: (lines) =>
    `${lines.toLocaleString()} ${lines === 1 ? "line" : "lines"}`,
  queuedMessagesAriaLabel: "Queued messages",
  sendNow: "Send now",
  editQueued: "Edit queued message",
  removeFromQueue: "Remove from queue",
  fileCount: (count) => `${count} ${count === 1 ? "file" : "files"}`,
};

export interface ComposerContextValue {
  readonly text: string;
  readonly setText: (value: string) => void;
  readonly caret: number;
  readonly setCaret: (value: number) => void;
  readonly focused: boolean;
  readonly setFocused: (value: boolean) => void;
  readonly dictating: boolean;
  readonly setDictating: (value: boolean) => void;
  readonly expanded: boolean;
  readonly setExpanded: (value: boolean) => void;
  readonly layout: "auto" | "compact" | "expanded";
  readonly textareaRef: RefObject<HTMLElement | null>;
  readonly editorRef: RefObject<ComposerEditorHandle | null>;
  readonly groupRef: RefObject<HTMLDivElement | null>;
  readonly status: ComposerStatus;
  readonly capabilities: Required<ComposerCapabilities>;
  readonly followUpMode: ComposerFollowUpMode;
  readonly modHeld: boolean;
  readonly setModHeld: (held: boolean) => void;
  readonly busy: boolean;
  readonly disabled: boolean;
  readonly submitOn: "enter" | "mod+enter";
  readonly maxLength?: number | undefined;
  readonly maxInlineImageBytes?: number | undefined;
  readonly pasteLimit: number | false;
  readonly files: ComposerFile[];
  readonly addFiles: (
    files: readonly File[],
    extra?: {
      readonly pasted?: string | undefined;
      readonly source?: "pasted" | "uploaded" | undefined;
      readonly insertIntoEditor?: boolean | undefined;
    }
  ) => readonly ComposerFile[];
  readonly removeFile: (id: string) => void;
  readonly softDeleteFile: (id: string) => void;
  readonly syncLiveFileIds: (liveIds: ReadonlySet<string>) => void;
  readonly retryFile: (id: string) => void;
  readonly openFileDialog: () => void;
  readonly mentions: ComposerMention[];
  readonly addMention: (mention: ComposerMention) => void;
  readonly removeMention: (id: string) => void;
  readonly tools: number;
  readonly registerTool: () => () => void;
  readonly queue: ComposerQueuedMessage[];
  readonly queuePaused: boolean;
  readonly resumeQueue: () => void;
  readonly clearQueue: () => void;
  readonly steerQueued: (id: string) => void;
  readonly editQueued: (id: string) => void;
  readonly removeQueued: (id: string) => void;
  readonly sendQueuedNow: (id: string) => void;
  readonly submit: (modeOverride?: ComposerDeliveryMode) => void;
  readonly stop?: (() => void) | undefined;
  readonly onEditLast?: (() => string | undefined) | undefined;
  readonly menu: ComposerMenuHandle | null;
  readonly setMenu: (menu: ComposerMenuHandle | null) => void;
  readonly triggerVersion: number;
  readonly notifyEditorChange: () => void;
  readonly openImageLightbox: (fileId: string) => void;
  readonly openPastedTextPreview: (fileId: string) => void;
  readonly dragging: boolean;
  readonly globalDrop: boolean;
  readonly announce: (message: string) => void;
  readonly hintId: string;
  readonly canSubmit: boolean;
  readonly blockedReason: string | null;
  readonly labels: ComposerLabels;
}

export const ComposerContext = createContext<ComposerContextValue | null>(null);

/** Reads the surrounding `<Composer>` context or throws a clear composition error. */
export const useComposer = (part = "useComposer"): ComposerContextValue => {
  const context = useContext(ComposerContext);
  if (context === null) {
    throw new Error(`${part} must be used within <Composer>.`);
  }
  return context;
};

/** Error thrown by a `ComposerUpload` handler to control whether retry is offered. */
export class UploadError extends Error {
  readonly retryable: boolean;

  constructor(
    message: string,
    { retryable = true }: { readonly retryable?: boolean } = {}
  ) {
    super(message);
    this.name = "UploadError";
    this.retryable = retryable;
  }
}

let counter = 0;

const nextId = (): string => {
  counter += 1;
  return `file-${Date.now().toString(36)}-${counter}`;
};

const createPreview = (file: File): string | undefined => {
  if (!file.type.startsWith("image/")) {
    return undefined;
  }
  try {
    return URL.createObjectURL(file);
  } catch {
    return undefined;
  }
};

/** Revokes a `blob:` preview URL created for a `ComposerFile`, ignoring data/remote URLs. */
export const revokeComposerFilePreview = (entry: ComposerFile): void => {
  if (entry.preview === undefined || !entry.preview.startsWith("blob:")) {
    return;
  }
  try {
    URL.revokeObjectURL(entry.preview);
  } catch {
    // Ignore already revoked blob handles.
  }
};

const revoke = revokeComposerFilePreview;

/**
 * Revokes preview object URLs attached to submitted `ComposerFile` entries.
 *
 * Ownership contract: `useComposerFiles` automatically revokes preview URLs on
 * `remove()`, non-`done` entries discarded by `take()`, and hook unmount for
 * files still staged in the composer. Once `onSubmit(message)` receives
 * `message.files`, ownership transfers to the consumer, which should call
 * `releaseComposerFiles(message.files)` once those previews are no longer needed
 * (for example after upload persistence, message removal, or view unmount).
 */
export const releaseComposerFiles = (
  entries: readonly ComposerFile[]
): void => {
  for (const entry of entries) {
    revoke(entry);
  }
};

const IMAGE_EXTENSION_RE = /\.(?:png|jpe?g|gif|webp|avif|svg)$/iu;

const isImageFile = (file: File): boolean =>
  file.type.startsWith("image/") || IMAGE_EXTENSION_RE.test(file.name);

const isAudioFile = (file: File): boolean => file.type.startsWith("audio/");

const validateCapability = (
  file: File,
  config: {
    readonly allowImages: boolean;
    readonly allowAudio: boolean;
    readonly labels?: ComposerFileLabels | undefined;
  }
): string | null => {
  if (!config.allowImages && isImageFile(file)) {
    return (
      config.labels?.imagesUnsupported ??
      DEFAULT_COMPOSER_LABELS.imagesUnsupported
    );
  }
  if (!config.allowAudio && isAudioFile(file)) {
    return (
      config.labels?.audioUnsupported ??
      DEFAULT_COMPOSER_LABELS.audioUnsupported
    );
  }
  return null;
};

const validateIncomingFile = (
  file: File,
  room: number,
  config: {
    readonly accept?: string | undefined;
    readonly maxFiles: number;
    readonly maxFileSize?: number | undefined;
    readonly allowImages: boolean;
    readonly allowAudio: boolean;
    readonly labels?: ComposerFileLabels | undefined;
  }
): string | null => {
  const capabilityReason = validateCapability(file, config);
  if (capabilityReason !== null) {
    return capabilityReason;
  }
  if (!matchesAccept(file, config.accept)) {
    return config.labels?.unsupportedType ?? "This file type isn’t supported";
  }
  if (config.maxFileSize !== undefined && file.size > config.maxFileSize) {
    const formatted = formatBytes(config.maxFileSize);
    return (
      config.labels?.maxFileSizeExceeded?.(formatted) ??
      `Larger than ${formatted}`
    );
  }
  if (room <= 0) {
    return (
      config.labels?.maxFilesExceeded?.(config.maxFiles) ??
      `You can attach up to ${config.maxFiles} files`
    );
  }
  return null;
};

type ComposerFileUpdater = (current: ComposerFile) => ComposerFile;

const runUploadTask = async (
  send: ComposerUpload,
  entry: ComposerFile,
  controller: AbortController,
  controllers: Map<string, AbortController>,
  updateFile: (id: string, updater: ComposerFileUpdater) => void,
  uploadFailedLabel: string
): Promise<void> => {
  try {
    const result = await send(entry.file, {
      signal: controller.signal,
      onProgress: (progress) => {
        if (controller.signal.aborted) {
          return;
        }
        const rounded = Math.round(progress);
        updateFile(entry.id, (current) =>
          current.progress === rounded
            ? current
            : { ...current, progress: rounded }
        );
      },
    });
    if (controller.signal.aborted) {
      return;
    }
    controllers.delete(entry.id);
    const parsed = parseComposerUploadResult(result);
    updateFile(entry.id, (current) => ({
      ...current,
      state: "done",
      progress: undefined,
      result,
      preview: current.preview ?? parsed?.previewUrl,
    }));
  } catch (error: unknown) {
    if (controller.signal.aborted) {
      return;
    }
    controllers.delete(entry.id);
    const message = error instanceof Error ? error.message : uploadFailedLabel;
    const retryable = !(error instanceof UploadError) || error.retryable;
    updateFile(entry.id, (current) => ({
      ...current,
      state: "error",
      progress: undefined,
      error: message,
      retryable,
    }));
  }
};

/**
 * Manages composer file attachments: synchronous validation, image preview URLs,
 * cancellable async uploads with progress, a draft-scoped soft-delete pool for lossless
 * native undo resurrection, retry, and rollback restoration on send failure.
 */
export const useComposerFiles = ({
  accept,
  maxFiles = 10,
  maxFileSize,
  allowImages = true,
  allowAudio = true,
  upload,
  defaultFiles = [],
  onReject,
  fileLabels,
}: ComposerFileOptions) => {
  const [files, setFiles] = useState<ComposerFile[]>(() => [...defaultFiles]);
  const filesRef = useRef(files);
  // Holds chips deleted from the ProseMirror document so native Cmd+Z can revive them
  // with live blob previews and in-flight upload progress intact until send/clear/unmount.
  const softDeletedRef = useRef(new Map<string, ComposerFile>());
  const controllers = useRef(new Map<string, AbortController>());
  const options = useRef({ upload, onReject, fileLabels });

  useEffect(() => {
    options.current = { upload, onReject, fileLabels };
  }, [upload, onReject, fileLabels]);

  useEffect(() => {
    filesRef.current = files;
  }, [files]);

  useEffect(() => {
    const pending = controllers.current;
    const softDeleted = softDeletedRef.current;
    return () => {
      for (const controller of pending.values()) {
        controller.abort();
      }
      pending.clear();
      for (const entry of filesRef.current) {
        revoke(entry);
      }
      for (const entry of softDeleted.values()) {
        revoke(entry);
      }
      softDeleted.clear();
    };
  }, []);

  const commitFiles = useCallback((next: ComposerFile[]) => {
    filesRef.current = next;
    setFiles(next);
  }, []);

  const updateFileInActiveOrPool = useCallback(
    (id: string, updater: ComposerFileUpdater) => {
      const pooled = softDeletedRef.current.get(id);
      if (pooled !== undefined) {
        softDeletedRef.current.set(id, updater(pooled));
        return;
      }
      const index = filesRef.current.findIndex((entry) => entry.id === id);
      if (index === -1) {
        return;
      }
      const existing = filesRef.current[index];
      if (existing === undefined) {
        return;
      }
      const updated = updater(existing);
      if (updated === existing) {
        return;
      }
      const next = filesRef.current.map((entry) =>
        entry.id === id ? updated : entry
      );
      commitFiles(next);
    },
    [commitFiles]
  );

  const start = useCallback(
    (entry: ComposerFile) => {
      const send = options.current.upload;
      if (send === undefined) {
        return;
      }
      const controller = new AbortController();
      controllers.current.set(entry.id, controller);
      const fallbackError =
        options.current.fileLabels?.uploadFailed ?? "Upload failed";
      void runUploadTask(
        send,
        entry,
        controller,
        controllers.current,
        updateFileInActiveOrPool,
        fallbackError
      );
    },
    [updateFileInActiveOrPool]
  );

  const add = useCallback(
    (
      incoming: readonly File[],
      extra: {
        readonly pasted?: string | undefined;
        readonly source?: "pasted" | "uploaded" | undefined;
      } = {}
    ) => {
      const labels = options.current.fileLabels;
      const accepted: ComposerFile[] = [];
      const rejected: ComposerFile[] = [];
      let room =
        maxFiles - filesRef.current.filter((f) => f.state !== "error").length;

      for (const file of incoming) {
        const base = {
          id: nextId(),
          file,
          name: file.name || (labels?.untitledFile ?? "Untitled"),
          size: file.size,
          type: file.type,
        };
        const rejectionReason = validateIncomingFile(file, room, {
          accept,
          maxFiles,
          maxFileSize,
          allowImages,
          allowAudio,
          labels,
        });
        if (rejectionReason !== null) {
          // Synchronous rejections never enter `files` state so no orphan entries exist outside the editor.
          rejected.push({
            ...base,
            state: "error",
            error: rejectionReason,
            retryable: false,
          });
          options.current.onReject?.(file, rejectionReason);
          continue;
        }
        room -= 1;
        const hasUpload = options.current.upload !== undefined;
        accepted.push({
          ...base,
          state: hasUpload ? "uploading" : "done",
          progress: hasUpload ? 0 : undefined,
          preview: createPreview(file),
          source:
            extra.source ?? (extra.pasted === undefined ? undefined : "pasted"),
          pasted:
            extra.pasted === undefined
              ? undefined
              : { text: extra.pasted, lines: countLines(extra.pasted) },
        });
      }

      if (accepted.length > 0) {
        commitFiles([...filesRef.current, ...accepted]);
      }
      for (const entry of accepted) {
        start(entry);
      }
      return { accepted, rejected };
    },
    [accept, maxFiles, maxFileSize, allowImages, allowAudio, commitFiles, start]
  );

  const softDelete = useCallback(
    (id: string) => {
      const entry = filesRef.current.find((f) => f.id === id);
      if (entry === undefined) {
        return;
      }
      softDeletedRef.current.set(id, entry);
      commitFiles(filesRef.current.filter((f) => f.id !== id));
    },
    [commitFiles]
  );

  const syncLiveFileIds = useCallback(
    (liveIds: ReadonlySet<string>) => {
      const kept: ComposerFile[] = [];
      const keptIds = new Set<string>();
      let removedCount = 0;

      for (const entry of filesRef.current) {
        if (liveIds.has(entry.id)) {
          kept.push(entry);
          keptIds.add(entry.id);
        } else {
          softDeletedRef.current.set(entry.id, entry);
          removedCount += 1;
        }
      }

      const revived: ComposerFile[] = [];
      for (const id of liveIds) {
        if (keptIds.has(id)) {
          continue;
        }
        const pooled = softDeletedRef.current.get(id);
        if (pooled !== undefined) {
          softDeletedRef.current.delete(id);
          revived.push(pooled);
        }
      }

      if (removedCount === 0 && revived.length === 0) {
        return;
      }
      commitFiles([...kept, ...revived]);
    },
    [commitFiles]
  );

  const remove = useCallback(
    (id: string) => {
      controllers.current.get(id)?.abort();
      controllers.current.delete(id);

      const pooled = softDeletedRef.current.get(id);
      if (pooled !== undefined) {
        revoke(pooled);
        softDeletedRef.current.delete(id);
      }

      const entry = filesRef.current.find((f) => f.id === id);
      if (entry !== undefined) {
        revoke(entry);
        commitFiles(filesRef.current.filter((f) => f.id !== id));
      }
    },
    [commitFiles]
  );

  const retry = useCallback(
    (id: string) => {
      const entry = filesRef.current.find((f) => f.id === id);
      if (
        entry === undefined ||
        entry.state !== "error" ||
        entry.retryable !== true
      ) {
        return;
      }
      controllers.current.get(id)?.abort();
      controllers.current.delete(id);
      const reset: ComposerFile = {
        ...entry,
        state: "uploading",
        progress: 0,
        error: undefined,
      };
      updateFileInActiveOrPool(id, () => reset);
      start(reset);
    },
    [start, updateFileInActiveOrPool]
  );

  const take = useCallback(
    (liveIds?: ReadonlySet<string>): ComposerFile[] => {
      const sent: ComposerFile[] = [];
      for (const entry of filesRef.current) {
        const isLive = liveIds === undefined || liveIds.has(entry.id);
        if (isLive && entry.state === "done") {
          // Preview URL ownership transfers to the outbound chat stream; do not revoke here.
          sent.push(entry);
          continue;
        }
        controllers.current.get(entry.id)?.abort();
        controllers.current.delete(entry.id);
        revoke(entry);
      }

      for (const entry of softDeletedRef.current.values()) {
        controllers.current.get(entry.id)?.abort();
        controllers.current.delete(entry.id);
        revoke(entry);
      }
      softDeletedRef.current.clear();

      for (const controller of controllers.current.values()) {
        controller.abort();
      }
      controllers.current.clear();

      commitFiles([]);
      return sent;
    },
    [commitFiles]
  );

  const clearAll = useCallback(() => {
    for (const controller of controllers.current.values()) {
      controller.abort();
    }
    controllers.current.clear();

    for (const entry of filesRef.current) {
      revoke(entry);
    }
    for (const entry of softDeletedRef.current.values()) {
      revoke(entry);
    }
    softDeletedRef.current.clear();

    if (filesRef.current.length > 0) {
      commitFiles([]);
    }
  }, [commitFiles]);

  const restore = useCallback(
    (entries: readonly ComposerFile[]) => {
      if (entries.length === 0) {
        return;
      }
      const existingIds = new Set(filesRef.current.map((entry) => entry.id));
      const unique: ComposerFile[] = [];
      for (const entry of entries) {
        softDeletedRef.current.delete(entry.id);
        if (existingIds.has(entry.id)) {
          continue;
        }
        existingIds.add(entry.id);
        unique.push(entry);
      }
      if (unique.length === 0) {
        return;
      }
      commitFiles([...unique, ...filesRef.current]);
    },
    [commitFiles]
  );

  return useMemo(
    () => ({
      files,
      add,
      remove,
      softDelete,
      syncLiveFileIds,
      retry,
      take,
      restore,
      clearAll,
    }),
    [
      files,
      add,
      remove,
      softDelete,
      syncLiveFileIds,
      retry,
      take,
      restore,
      clearAll,
    ]
  );
};
