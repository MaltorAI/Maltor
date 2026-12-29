"use client";

import type { Editor, JSONContent } from "@tiptap/core";
import { Document } from "@tiptap/extension-document";
import { HardBreak } from "@tiptap/extension-hard-break";
import { Paragraph } from "@tiptap/extension-paragraph";
import { Text } from "@tiptap/extension-text";
import { Placeholder, UndoRedo } from "@tiptap/extensions";
import { EditorState } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { EditorContent, useEditor } from "@tiptap/react";
import { cn } from "cn";
import type { RefObject } from "react";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";

import {
  buildAttachmentNodes,
  buildDocFromMessage,
  collectLiveAttachmentIds,
  extractContentBlocksFromDoc,
  extractEditorMessage,
  makeMentionJsonNode,
  needsLeadingSpaceAt,
  plainTextToInlineNodes,
  readStringAttr,
} from "./doc-codec";
import { ComposerMentionNode } from "./mention-pill";
import { isImeComposing, isPlatformMod } from "./text";
import type {
  ComposerContextValue,
  ComposerDeliveryMode,
  ComposerEditorHandle,
  ComposerMention,
  ComposerTriggerSnapshot,
} from "./use-composer-files";
import { useComposer } from "./use-composer-files";

export {
  buildDocFromMessage,
  extractContentBlocksFromDoc,
  extractEditorMessage,
  type ExtractedEditorMessage,
} from "./doc-codec";
export { splitFilenameForDisplay } from "./mention-pill";

const noop = (): void => {
  // No cleanup needed for inactive effect branches.
};

const placeholderByEditor = new WeakMap<Editor, string>();
const triggerSnapshotByHintId = new Map<
  string,
  ComposerTriggerSnapshot | null
>();

/** Reads the latest synchronous ProseMirror trigger snapshot for a composer instance. */
export const getComposerTriggerSnapshot = (
  hintId: string
): ComposerTriggerSnapshot | null =>
  triggerSnapshotByHintId.get(hintId) ?? null;

const setMutableRef = <T,>(ref: RefObject<T>, next: T): void => {
  ref.current = next;
};

const parsePx = (value: string): number => Number(value.replace(/px$/u, ""));

const subscribeCoarse = (onStoreChange: () => void): (() => void) => {
  if (typeof window.matchMedia !== "function") {
    return noop;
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

const toDomRect = (
  left: number,
  top: number,
  width: number,
  height: number
): DOMRect => {
  if (typeof DOMRect === "function") {
    return new DOMRect(left, top, width, height);
  }
  return {
    x: left,
    y: top,
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    toJSON: () => ({ x: left, y: top, left, top, width, height }),
  };
};

const getEditorView = (editor: Editor | null): EditorView | null => {
  if (editor === null || editor.isDestroyed) {
    return null;
  }
  try {
    return editor.view;
  } catch {
    return null;
  }
};

const resolveEnterDeliveryMode = (
  context: ComposerContextValue,
  isMod: boolean
): ComposerDeliveryMode => {
  if (!context.busy) {
    return "send";
  }
  const steerSupported = context.capabilities.steer === true;
  if (isMod) {
    if (steerSupported) {
      return context.followUpMode === "queue" ? "steer" : "queue";
    }
    return "interrupt";
  }
  return steerSupported ? context.followUpMode : "queue";
};

const syncMentionsWithContext = (
  nextMentions: readonly ComposerMention[],
  context: ComposerContextValue
): void => {
  const currentIds = new Set(context.mentions.map((item) => item.id));
  const nextIds = new Set(nextMentions.map((item) => item.id));
  for (const mention of nextMentions) {
    if (!currentIds.has(mention.id)) {
      context.addMention(mention);
    }
  }
  for (const existing of context.mentions) {
    if (!nextIds.has(existing.id)) {
      context.removeMention(existing.id);
    }
  }
};

const handleEnterKey = (
  event: KeyboardEvent,
  context: ComposerContextValue,
  coarse: boolean
): boolean => {
  if (event.shiftKey || event.altKey) {
    return false;
  }
  const mod = isPlatformMod(event);
  const hasAnyMod = event.metaKey || event.ctrlKey;
  if (mod || (context.submitOn === "enter" && !coarse && !hasAnyMod)) {
    event.preventDefault();
    context.submit(resolveEnterDeliveryMode(context, mod));
    return true;
  }
  return false;
};

const handleArrowUpKey = ({
  view,
  event,
  context,
  editorRef,
  lastEmittedTextRef,
}: {
  readonly view: EditorView;
  readonly event: KeyboardEvent;
  readonly context: ComposerContextValue;
  readonly editorRef: RefObject<Editor | null>;
  readonly lastEmittedTextRef: RefObject<string>;
}): boolean => {
  const hasModifier =
    event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
  const extracted = extractEditorMessage(view.state.doc);
  if (
    hasModifier ||
    extracted.text.length > 0 ||
    extracted.mentions.length > 0 ||
    context.onEditLast === undefined
  ) {
    return false;
  }
  const previous = context.onEditLast();
  if (typeof previous !== "string") {
    return false;
  }
  event.preventDefault();
  const editor = editorRef.current;
  if (editor !== null && !editor.isDestroyed) {
    setMutableRef(lastEmittedTextRef, previous);
    editor.commands.setContent(buildDocFromMessage({ text: previous }), {
      emitUpdate: false,
    });
    editor.commands.focus("end");
    triggerSnapshotByHintId.set(context.hintId, createTriggerSnapshot(editor));
  }
  context.setText(previous);
  context.notifyEditorChange();
  return true;
};

const handleEditorKeyDown = ({
  view,
  event,
  context,
  coarse,
  editorRef,
  lastEmittedTextRef,
}: {
  readonly view: EditorView;
  readonly event: KeyboardEvent;
  readonly context: ComposerContextValue;
  readonly coarse: boolean;
  readonly editorRef: RefObject<Editor | null>;
  readonly lastEmittedTextRef: RefObject<string>;
}): boolean => {
  if (view.composing || isImeComposing(event)) {
    return false;
  }
  if (context.menu !== null && context.menu.handleKey(event)) {
    return true;
  }
  if (event.key === "Enter") {
    return handleEnterKey(event, context, coarse);
  }
  if (event.key === "Escape" && context.busy && context.stop !== undefined) {
    event.preventDefault();
    context.stop();
    return true;
  }
  if (event.key === "ArrowUp") {
    return handleArrowUpKey({
      view,
      event,
      context,
      editorRef,
      lastEmittedTextRef,
    });
  }
  return false;
};

const handleEditorPaste = ({
  event,
  context,
  editorRef,
}: {
  readonly event: ClipboardEvent;
  readonly context: ComposerContextValue;
  readonly editorRef: RefObject<Editor | null>;
}): boolean => {
  const data = event.clipboardData;
  if (data === null) {
    return false;
  }
  const pastedFiles = [...data.files];
  const plain = data.getData("text/plain");

  if (pastedFiles.length > 0 && plain.length === 0) {
    event.preventDefault();
    context.addFiles(pastedFiles, { source: "pasted" });
    return true;
  }

  if (context.pasteLimit !== false && plain.length > context.pasteLimit) {
    event.preventDefault();
    if (pastedFiles.length > 0) {
      context.addFiles(pastedFiles, { source: "pasted" });
    }
    context.addFiles(
      [
        new File([plain], context.labels.pastedTextFileName, {
          type: "text/plain",
        }),
      ],
      { pasted: plain, source: "pasted" }
    );
    return true;
  }

  if (plain.length > 0) {
    event.preventDefault();
    const editor = editorRef.current;
    const accepted =
      pastedFiles.length > 0
        ? context.addFiles(pastedFiles, {
            source: "pasted",
            insertIntoEditor: false,
          })
        : [];
    if (editor !== null && !editor.isDestroyed) {
      const leadingSpace =
        accepted.length > 0 &&
        needsLeadingSpaceAt(editor.state.doc, editor.state.selection.from);
      const nodes = [
        ...buildAttachmentNodes(accepted, { leadingSpace }),
        ...plainTextToInlineNodes(plain),
      ];
      if (nodes.length > 0) {
        editor.chain().focus().insertContent(nodes).run();
      }
    }
    return true;
  }
  return false;
};

const createTriggerSnapshot = (
  editor: Editor
): ComposerTriggerSnapshot | null => {
  if (editor.isDestroyed) {
    return null;
  }
  const { $from, empty } = editor.state.selection;
  if (!empty) {
    return null;
  }
  // Encode inline atom leaves as single UTF-16 `\uFFFC` characters so trigger offsets
  // map 1-to-1 to ProseMirror positions (`blockStart + offset`).
  const textBeforeCaret = $from.parent.textBetween(
    0,
    $from.parentOffset,
    "\uFFFC",
    "\uFFFC"
  );
  const blockStart = $from.start();
  return {
    textBeforeCaret,
    caretOffset: textBeforeCaret.length,
    blockStart,
    getRectAtOffset: (offset) => {
      const view = getEditorView(editor);
      if (view === null) {
        return null;
      }
      try {
        const pos = Math.max(
          blockStart,
          Math.min(editor.state.doc.content.size, blockStart + offset)
        );
        const coords = view.coordsAtPos(pos);
        return toDomRect(
          coords.left,
          coords.top,
          Math.max(1, coords.right - coords.left),
          Math.max(16, coords.bottom - coords.top)
        );
      } catch {
        const box = view.dom.getBoundingClientRect();
        if (box.width === 0 && box.height === 0) {
          return null;
        }
        return toDomRect(box.left, box.top, 1, 20);
      }
    },
  };
};

const buildEditorHandle = ({
  editor,
  contextRef,
  lastEmittedTextRef,
}: {
  readonly editor: Editor;
  readonly contextRef: RefObject<ComposerContextValue>;
  readonly lastEmittedTextRef: RefObject<string>;
}): ComposerEditorHandle => ({
  focus: (position) => {
    if (editor.isDestroyed) {
      return;
    }
    if (position === undefined) {
      editor.commands.focus();
    } else {
      editor.commands.focus(position);
    }
  },
  isFocused: () => !editor.isDestroyed && editor.isFocused,
  insertText: (value, range) => {
    if (editor.isDestroyed) {
      return;
    }
    const nodes = plainTextToInlineNodes(value);
    if (nodes.length === 0) {
      return;
    }
    if (range === undefined) {
      editor.chain().focus().insertContent(nodes).run();
    } else {
      editor
        .chain()
        .focus()
        .insertContentAt({ from: range.from, to: range.to }, nodes)
        .run();
    }
  },
  insertMention: (mention, range) => {
    if (editor.isDestroyed) {
      return;
    }
    contextRef.current.addMention(mention);
    const nodes: JSONContent[] = [
      makeMentionJsonNode(mention),
      { type: "text", text: " " },
    ];
    if (range === undefined) {
      editor.chain().focus().insertContent(nodes).run();
    } else {
      editor
        .chain()
        .focus()
        .insertContentAt({ from: range.from, to: range.to }, nodes)
        .run();
    }
  },
  insertAttachments: (files) => {
    if (editor.isDestroyed || files.length === 0) {
      return;
    }
    const focused = editor.isFocused;
    const insertPos = focused
      ? editor.state.selection.from
      : Math.max(0, editor.state.doc.content.size - 1);
    const leadingSpace = needsLeadingSpaceAt(editor.state.doc, insertPos);
    const nodes = buildAttachmentNodes(files, { leadingSpace });
    if (nodes.length === 0) {
      return;
    }
    if (focused) {
      editor.chain().focus().insertContent(nodes).run();
    } else {
      editor.chain().focus("end").insertContent(nodes).run();
    }
  },
  removeMentionById: (id) => {
    const view = getEditorView(editor);
    if (view === null || id.length === 0) {
      return;
    }
    const ranges: { readonly from: number; readonly to: number }[] = [];
    view.state.doc.descendants((node, pos) => {
      if (
        node.type.name === "composerMention" &&
        readStringAttr(node.attrs, "id") === id
      ) {
        ranges.push({ from: pos, to: pos + node.nodeSize });
      }
      return true;
    });
    if (ranges.length === 0) {
      return;
    }
    const { tr } = view.state;
    for (let index = ranges.length - 1; index >= 0; index -= 1) {
      const range = ranges[index];
      if (range !== undefined) {
        tr.delete(range.from, range.to);
      }
    }
    view.dispatch(tr);
  },
  replaceMentionWithText: (id, value) => {
    if (editor.isDestroyed || id.length === 0) {
      return;
    }
    let targetRange: { readonly from: number; readonly to: number } | null =
      null;
    editor.state.doc.descendants((node, pos) => {
      if (
        targetRange === null &&
        node.type.name === "composerMention" &&
        readStringAttr(node.attrs, "id") === id
      ) {
        targetRange = { from: pos, to: pos + node.nodeSize };
        return false;
      }
      return targetRange === null;
    });
    if (targetRange === null) {
      return;
    }
    const nodes = plainTextToInlineNodes(value);
    editor.chain().focus().insertContentAt(targetRange, nodes).run();
  },
  setContentFromMessage: ({ text, mentions, files, doc }) => {
    if (editor.isDestroyed) {
      return;
    }
    const nextDoc = buildDocFromMessage({ text, mentions, files, doc });
    setMutableRef(lastEmittedTextRef, text);
    editor.commands.setContent(nextDoc, { emitUpdate: false });
    const view = getEditorView(editor);
    if (view !== null) {
      // Start a clean undo boundary for restored or edited-from-queue drafts.
      view.updateState(
        EditorState.create({
          doc: view.state.doc,
          schema: view.state.schema,
          plugins: view.state.plugins,
        })
      );
    }
    const extracted = extractEditorMessage(editor.state.doc);
    setMutableRef(lastEmittedTextRef, extracted.text);
    triggerSnapshotByHintId.set(
      contextRef.current.hintId,
      createTriggerSnapshot(editor)
    );
    contextRef.current.notifyEditorChange();
  },
  clear: () => {
    if (editor.isDestroyed) {
      return;
    }
    setMutableRef(lastEmittedTextRef, "");
    const view = getEditorView(editor);
    const emptyDoc = view?.state.schema.topNodeType.createAndFill() ?? null;
    if (view !== null && emptyDoc !== null) {
      // Reset EditorState with fresh plugins so post-submit Mod+Z cannot resurrect
      // already-sent attachment pills after submit() disposes the soft-delete pool.
      view.updateState(
        EditorState.create({
          doc: emptyDoc,
          schema: view.state.schema,
          plugins: view.state.plugins,
        })
      );
    } else {
      editor.commands.clearContent(false);
    }
    triggerSnapshotByHintId.set(
      contextRef.current.hintId,
      createTriggerSnapshot(editor)
    );
    contextRef.current.notifyEditorChange();
  },
  getDocSnapshot: () =>
    editor.isDestroyed
      ? undefined
      : (editor.getJSON() as Record<string, unknown>),
  getTriggerSnapshot: () => createTriggerSnapshot(editor),
  getLiveAttachmentIds: () =>
    editor.isDestroyed
      ? new Set<string>()
      : collectLiveAttachmentIds(editor.state.doc),
  extractContentBlocks: (options) =>
    editor.isDestroyed
      ? []
      : extractContentBlocksFromDoc(editor.state.doc, options),
});

const useAutoLayoutMorph = ({
  wrapperRef,
  context,
}: {
  readonly wrapperRef: RefObject<HTMLDivElement | null>;
  readonly context: ComposerContextValue;
}): void => {
  const { text, files, mentions, tools, expanded, setExpanded, layout } =
    context;
  const empty =
    text.length === 0 &&
    files.length === 0 &&
    mentions.length === 0 &&
    tools === 0;
  const forced =
    text.includes("\n") || files.length > 0 || mentions.length > 0 || tools > 0;

  useLayoutEffect(() => {
    const container = wrapperRef.current;
    if (container === null || layout !== "auto") {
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
      const style = getComputedStyle(container);
      const parsedLine = parsePx(style.lineHeight);
      const line = Number.isFinite(parsedLine) ? parsedLine : 24;
      const paddingTop = parsePx(style.paddingTop);
      const paddingBottom = parsePx(style.paddingBottom);
      const padding =
        (Number.isFinite(paddingTop) ? paddingTop : 0) +
        (Number.isFinite(paddingBottom) ? paddingBottom : 0);
      if (forced || container.scrollHeight - padding > line * 1.5) {
        setExpanded(true);
      }
    };
    check();
    if (typeof ResizeObserver === "undefined") {
      return noop;
    }
    const observer = new ResizeObserver(check);
    observer.observe(container);
    return () => {
      observer.disconnect();
    };
  }, [wrapperRef, empty, forced, expanded, setExpanded, layout]);
};

export interface ComposerEditorProps {
  readonly className?: string;
  readonly autoFocus?: boolean;
  readonly placeholder?: string;
  readonly "aria-label"?: string;
  readonly onFocus?: () => void;
  readonly onBlur?: () => void;
}

/**
 * Tiptap/ProseMirror rich prompt editor supporting inline atomic `@mention` chips,
 * plain-text paste hygiene, IME-safe keyboard submission, and caret trigger snapshots.
 */
export const ComposerEditor = ({
  className,
  autoFocus,
  placeholder,
  "aria-label": ariaLabel,
  onFocus,
  onBlur,
}: ComposerEditorProps) => {
  const context = useComposer("ComposerEditor");
  const { textareaRef, editorRef, hintId } = context;
  const coarse = useCoarsePointer();
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const contextRef = useRef(context);
  const coarseRef = useRef(coarse);
  const callbacksRef = useRef({ onFocus, onBlur });
  const editorInstanceRef = useRef<Editor | null>(null);
  const lastEmittedTextRef = useRef(context.text);
  const resolvedPlaceholder = placeholder ?? context.labels.placeholder;

  useLayoutEffect(() => {
    contextRef.current = context;
    coarseRef.current = coarse;
    callbacksRef.current = { onFocus, onBlur };
  }, [context, coarse, onFocus, onBlur]);

  const extensions = useMemo(
    () => [
      Document,
      Paragraph,
      Text,
      HardBreak,
      UndoRedo,
      ComposerMentionNode,
      Placeholder.configure({
        placeholder: ({ editor: activeEditor }) =>
          placeholderByEditor.get(activeEditor) ?? "",
      }),
    ],
    []
  );

  const editor = useEditor({
    immediatelyRender: true,
    editable: !context.disabled,
    content: buildDocFromMessage({
      text: context.text,
      mentions: context.mentions,
      files: context.files,
    }),
    extensions,
    editorProps: {
      attributes: {
        "data-slot": "composer-textarea",
        "data-focus-tier": "ambient",
        role: "textbox",
        "aria-multiline": "true",
        "aria-autocomplete": "list",
        dir: "auto",
        spellcheck: "true",
        class: "min-h-full text-sm leading-6 outline-none",
      },
      handleDOMEvents: {
        // Guard WebKit/WKWebView post-compositionend Enter (`keyCode === 229` / `"Process"` with
        // `view.composing === false`) before ProseMirror's base keymap splits the paragraph.
        keydown: (view, event) => !view.composing && isImeComposing(event),
      },
      handleKeyDown: (view, event) =>
        handleEditorKeyDown({
          view,
          event,
          context: contextRef.current,
          coarse: coarseRef.current,
          editorRef: editorInstanceRef,
          lastEmittedTextRef,
        }),
      handlePaste: (_view, event) =>
        handleEditorPaste({
          event,
          context: contextRef.current,
          editorRef: editorInstanceRef,
        }),
    },
    onCreate: ({ editor: activeEditor }) => {
      placeholderByEditor.set(activeEditor, resolvedPlaceholder);
      triggerSnapshotByHintId.set(
        contextRef.current.hintId,
        createTriggerSnapshot(activeEditor)
      );
    },
    onUpdate: ({ editor: activeEditor }) => {
      const ctx = contextRef.current;
      const extracted = extractEditorMessage(activeEditor.state.doc);
      const liveAttachmentIds = collectLiveAttachmentIds(
        activeEditor.state.doc
      );
      lastEmittedTextRef.current = extracted.text;
      if (extracted.text !== ctx.text) {
        ctx.setText(extracted.text);
      }
      syncMentionsWithContext(extracted.mentions, ctx);
      ctx.syncLiveFileIds(liveAttachmentIds);
      const snapshot = createTriggerSnapshot(activeEditor);
      triggerSnapshotByHintId.set(ctx.hintId, snapshot);
      if (snapshot !== null) {
        ctx.setCaret(snapshot.caretOffset);
      }
      ctx.notifyEditorChange();
    },
    onSelectionUpdate: ({ editor: activeEditor }) => {
      const ctx = contextRef.current;
      const snapshot = createTriggerSnapshot(activeEditor);
      triggerSnapshotByHintId.set(ctx.hintId, snapshot);
      if (snapshot !== null) {
        ctx.setCaret(snapshot.caretOffset);
      }
      ctx.notifyEditorChange();
    },
    onFocus: ({ editor: activeEditor }) => {
      const ctx = contextRef.current;
      ctx.setFocused(true);
      const snapshot = createTriggerSnapshot(activeEditor);
      triggerSnapshotByHintId.set(ctx.hintId, snapshot);
      if (snapshot !== null) {
        ctx.setCaret(snapshot.caretOffset);
      }
      ctx.notifyEditorChange();
      callbacksRef.current.onFocus?.();
    },
    onBlur: () => {
      const ctx = contextRef.current;
      triggerSnapshotByHintId.set(ctx.hintId, null);
      ctx.setFocused(false);
      callbacksRef.current.onBlur?.();
    },
  });

  // Expose ProseMirror DOM & imperative handle on shared composer refs.
  useLayoutEffect(() => {
    editorInstanceRef.current = editor;
    const view = getEditorView(editor);
    setMutableRef(textareaRef, view?.dom ?? null);
    setMutableRef(
      editorRef,
      editor === null
        ? null
        : buildEditorHandle({ editor, contextRef, lastEmittedTextRef })
    );
    return () => {
      editorInstanceRef.current = null;
      setMutableRef(textareaRef, null);
      setMutableRef(editorRef, null);
      triggerSnapshotByHintId.delete(hintId);
    };
  }, [editor, textareaRef, editorRef, hintId]);

  // Keep dynamic placeholder text reactive when mode changes without recreating the editor.
  useEffect(() => {
    if (editor === null || editor.isDestroyed) {
      return;
    }
    placeholderByEditor.set(editor, resolvedPlaceholder);
    const view = getEditorView(editor);
    if (view !== null) {
      view.dispatch(
        view.state.tr.setMeta("composerPlaceholder", resolvedPlaceholder)
      );
    }
  }, [editor, resolvedPlaceholder]);

  // Keep dynamic editable state synced with context.disabled.
  useEffect(() => {
    if (editor !== null && !editor.isDestroyed) {
      editor.setEditable(!context.disabled);
    }
  }, [editor, context.disabled]);

  // Sync controlled/external `value` mutations without resetting caret during normal typing.
  useEffect(() => {
    if (editor === null || editor.isDestroyed) {
      return;
    }
    if (context.text === lastEmittedTextRef.current) {
      return;
    }
    lastEmittedTextRef.current = context.text;
    const nextDoc = buildDocFromMessage({
      text: context.text,
      mentions: context.mentions,
      files: contextRef.current.files,
    });
    editor.commands.setContent(nextDoc, { emitUpdate: false });
    triggerSnapshotByHintId.set(
      contextRef.current.hintId,
      createTriggerSnapshot(editor)
    );
    contextRef.current.notifyEditorChange();
  }, [editor, context.text, context.mentions]);

  // Keep dynamic ARIA attributes synced directly onto the ProseMirror root element.
  const effectiveAriaLabel = ariaLabel ?? context.labels.messageAriaLabel;
  const isOverMaxLength =
    context.maxLength !== undefined && context.text.length > context.maxLength;
  const enterKeyHint =
    coarse || context.submitOn !== "enter" ? "enter" : "send";

  useLayoutEffect(() => {
    const view = getEditorView(editor);
    if (view === null) {
      return;
    }
    const root = view.dom;
    root.setAttribute("aria-label", effectiveAriaLabel);
    root.setAttribute("aria-describedby", hintId);
    root.setAttribute("enterkeyhint", enterKeyHint);
    if (isOverMaxLength) {
      root.setAttribute("aria-invalid", "true");
    } else {
      root.removeAttribute("aria-invalid");
    }
    if (context.disabled) {
      root.setAttribute("aria-disabled", "true");
    } else {
      root.removeAttribute("aria-disabled");
    }
    if (context.menu?.listId === undefined) {
      root.removeAttribute("aria-controls");
    } else {
      root.setAttribute("aria-controls", context.menu.listId);
    }
    if (context.menu?.activeId === undefined) {
      root.removeAttribute("aria-activedescendant");
    } else {
      root.setAttribute("aria-activedescendant", context.menu.activeId);
    }
  }, [
    editor,
    effectiveAriaLabel,
    hintId,
    context.disabled,
    context.menu?.listId,
    context.menu?.activeId,
    isOverMaxLength,
    enterKeyHint,
  ]);

  useEffect(() => {
    if (
      autoFocus === true &&
      !readCoarse() &&
      editor !== null &&
      !editor.isDestroyed
    ) {
      editor.commands.focus("end");
    }
  }, [autoFocus, editor]);

  useAutoLayoutMorph({ wrapperRef, context });

  return (
    <div
      className={cn(
        "text-foreground order-2 max-h-52 min-h-8 min-w-0 flex-1 basis-0 cursor-text overflow-y-auto px-2.5 pt-1.5 pb-1 text-sm leading-6 outline-none group-data-dictating/composer:invisible group-data-[layout=expanded]/composer:order-1 group-data-[layout=expanded]/composer:min-h-14 group-data-[layout=expanded]/composer:basis-full data-disabled:cursor-not-allowed",
        className
      )}
      data-disabled={context.disabled ? "" : undefined}
      data-focus-tier="ambient"
      data-slot="composer-editor"
      ref={wrapperRef}
    >
      <EditorContent className="min-h-full" editor={editor} />
    </div>
  );
};
