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
  readonly pasted?:
    | { readonly text: string; readonly lines: number }
    | undefined;
  readonly result?: unknown;
}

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
  readonly maxFileSizeExceeded?: ((formattedMax: string) => string) | undefined;
  readonly maxFilesExceeded?: ((maxFiles: number) => string) | undefined;
  readonly uploadFailed?: string | undefined;
}

export interface ComposerFileOptions {
  readonly accept?: string | undefined;
  readonly maxFiles?: number | undefined;
  readonly maxFileSize?: number | undefined;
  readonly upload?: ComposerUpload | undefined;
  readonly defaultFiles?: readonly ComposerFile[] | undefined;
  readonly onReject?: ((file: File, reason: string) => void) | undefined;
  readonly fileLabels?: ComposerFileLabels | undefined;
}

export type ComposerStatus = "ready" | "submitted" | "streaming" | "error";

export interface ComposerMention {
  readonly id: string;
  readonly label: string;
  readonly icon?: ReactNode;
}

export interface ComposerMessage {
  readonly text: string;
  readonly files: ComposerFile[];
  readonly mentions: ComposerMention[];
}

export interface ComposerQueuedMessage extends ComposerMessage {
  readonly id: string;
}

export interface ComposerMenuHandle {
  readonly listId: string;
  readonly activeId?: string | undefined;
  readonly handleKey: (
    event: React.KeyboardEvent<HTMLTextAreaElement>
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
  placeholder: "Describe a change, @mention a file, or type / for commands…",
  enterHint: "Press Enter to send and Shift Enter for a new line.",
  macModEnterHint: "Press Command Enter to send.",
  otherModEnterHint: "Press Control Enter to send.",
  dropFiles: "Drop files to attach",
  send: "Send",
  sendMessage: "Send message",
  queue: "Queue",
  queueMessage: "Queue message",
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
  readonly textareaRef: RefObject<HTMLTextAreaElement | null>;
  readonly groupRef: RefObject<HTMLDivElement | null>;
  readonly status: ComposerStatus;
  readonly busy: boolean;
  readonly disabled: boolean;
  readonly submitOn: "enter" | "mod+enter";
  readonly maxLength?: number | undefined;
  readonly pasteLimit: number | false;
  readonly files: ComposerFile[];
  readonly addFiles: (
    files: readonly File[],
    extra?: { readonly pasted?: string }
  ) => void;
  readonly removeFile: (id: string) => void;
  readonly retryFile: (id: string) => void;
  readonly openFileDialog: () => void;
  readonly mentions: ComposerMention[];
  readonly addMention: (mention: ComposerMention) => void;
  readonly removeMention: (id: string) => void;
  readonly tools: number;
  readonly registerTool: () => () => void;
  readonly queue: ComposerQueuedMessage[];
  readonly editQueued: (id: string) => void;
  readonly removeQueued: (id: string) => void;
  readonly sendQueuedNow: (id: string) => void;
  readonly submit: () => void;
  readonly stop?: (() => void) | undefined;
  readonly onEditLast?: (() => string | undefined) | undefined;
  readonly menu: ComposerMenuHandle | null;
  readonly setMenu: (menu: ComposerMenuHandle | null) => void;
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

const revoke = (entry: ComposerFile): void => {
  if (entry.preview === undefined) {
    return;
  }
  try {
    URL.revokeObjectURL(entry.preview);
  } catch {
    // Ignore non-object URLs or already revoked blob handles.
  }
};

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

const validateIncomingFile = (
  file: File,
  room: number,
  config: {
    readonly accept?: string | undefined;
    readonly maxFiles: number;
    readonly maxFileSize?: number | undefined;
    readonly labels?: ComposerFileLabels | undefined;
  }
): string | null => {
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

const runUploadTask = async (
  send: ComposerUpload,
  entry: ComposerFile,
  controller: AbortController,
  controllers: Map<string, AbortController>,
  patch: (id: string, change: Partial<ComposerFile>) => void,
  uploadFailedLabel: string
): Promise<void> => {
  try {
    const result = await send(entry.file, {
      signal: controller.signal,
      onProgress: (progress) => {
        if (!controller.signal.aborted) {
          patch(entry.id, { progress: Math.round(progress) });
        }
      },
    });
    if (controller.signal.aborted) {
      return;
    }
    controllers.delete(entry.id);
    patch(entry.id, { state: "done", progress: undefined, result });
  } catch (error: unknown) {
    if (controller.signal.aborted) {
      return;
    }
    controllers.delete(entry.id);
    patch(entry.id, {
      state: "error",
      progress: undefined,
      error: error instanceof Error ? error.message : uploadFailedLabel,
      retryable: !(error instanceof UploadError) || error.retryable,
    });
  }
};

/**
 * Manages composer file attachments: accept/size/count validation, image preview URLs,
 * cancellable async uploads with progress, retry, and rollback restoration on send failure.
 */
export const useComposerFiles = ({
  accept,
  maxFiles = 10,
  maxFileSize,
  upload,
  defaultFiles = [],
  onReject,
  fileLabels,
}: ComposerFileOptions) => {
  const [files, setFiles] = useState<ComposerFile[]>(() => [...defaultFiles]);
  const filesRef = useRef(files);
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
    return () => {
      for (const controller of pending.values()) {
        controller.abort();
      }
      for (const entry of filesRef.current) {
        revoke(entry);
      }
    };
  }, []);

  const patch = useCallback((id: string, change: Partial<ComposerFile>) => {
    setFiles((current) =>
      current.map((entry) =>
        entry.id === id ? { ...entry, ...change } : entry
      )
    );
  }, []);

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
        patch,
        fallbackError
      );
    },
    [patch]
  );

  const add = useCallback(
    (incoming: readonly File[], extra: { readonly pasted?: string } = {}) => {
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
        const reason = validateIncomingFile(file, room, {
          accept,
          maxFiles,
          maxFileSize,
          labels,
        });
        if (reason !== null) {
          rejected.push({
            ...base,
            state: "error",
            error: reason,
            retryable: false,
          });
          options.current.onReject?.(file, reason);
          continue;
        }
        room -= 1;
        const hasUpload = options.current.upload !== undefined;
        accepted.push({
          ...base,
          state: hasUpload ? "uploading" : "done",
          progress: hasUpload ? 0 : undefined,
          preview: createPreview(file),
          pasted:
            extra.pasted === undefined
              ? undefined
              : { text: extra.pasted, lines: countLines(extra.pasted) },
        });
      }

      const next = [...filesRef.current, ...accepted, ...rejected];
      filesRef.current = next;
      setFiles(next);
      for (const entry of accepted) {
        start(entry);
      }
      return { accepted, rejected };
    },
    [accept, maxFiles, maxFileSize, start]
  );

  const remove = useCallback((id: string) => {
    controllers.current.get(id)?.abort();
    controllers.current.delete(id);
    const entry = filesRef.current.find((f) => f.id === id);
    if (entry !== undefined) {
      revoke(entry);
    }
    const next = filesRef.current.filter((f) => f.id !== id);
    filesRef.current = next;
    setFiles(next);
  }, []);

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
      const reset: ComposerFile = {
        ...entry,
        state: "uploading",
        progress: 0,
        error: undefined,
      };
      patch(id, reset);
      start(reset);
    },
    [patch, start]
  );

  const take = useCallback((): ComposerFile[] => {
    const sent = filesRef.current.filter((f) => f.state === "done");
    for (const entry of filesRef.current) {
      if (entry.state !== "done") {
        controllers.current.get(entry.id)?.abort();
        revoke(entry);
      }
    }
    controllers.current.clear();
    filesRef.current = [];
    setFiles([]);
    return sent;
  }, []);

  const restore = useCallback((entries: readonly ComposerFile[]) => {
    const next = [...entries, ...filesRef.current];
    filesRef.current = next;
    setFiles(next);
  }, []);

  return useMemo(
    () => ({ files, add, remove, retry, take, restore }),
    [files, add, remove, retry, take, restore]
  );
};
