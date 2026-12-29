"use client";

import { Button } from "@maltor/ui/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@maltor/ui/components/ui/tooltip";
import { prefersReducedMotion } from "@maltor/ui/hooks/use-size-morph";
import {
  IconArrowUp,
  IconMicrophone,
  IconPlayerStopFilled,
  IconX,
} from "@tabler/icons-react";
import type { RefObject } from "react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { haptic } from "./haptics";
import { HotkeyKbd, isEditableTarget, noop } from "./hotkey";
import { matchesHotkey } from "./text";
import { useComposer } from "./use-composer-files";

interface SpeechRecognitionAlternative {
  readonly transcript: string;
}

interface SpeechRecognitionResult {
  readonly isFinal: boolean;
  readonly 0: SpeechRecognitionAlternative;
}

interface SpeechRecognitionEventLike extends Event {
  readonly resultIndex: number;
  readonly results: ArrayLike<SpeechRecognitionResult>;
}

interface SpeechRecognitionErrorEventLike extends Event {
  readonly error: string;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  addEventListener: {
    (
      type: "result",
      listener: (event: SpeechRecognitionEventLike) => void
    ): void;
    (
      type: "error",
      listener: (event: SpeechRecognitionErrorEventLike) => void
    ): void;
    (type: "end", listener: () => void): void;
  };
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

const isSpeechRecognitionConstructor = (
  value: unknown
): value is SpeechRecognitionConstructor => typeof value === "function";

const getRecognition = (): SpeechRecognitionConstructor | null => {
  if (typeof window === "undefined") {
    return null;
  }
  const standard: unknown = Reflect.get(window, "SpeechRecognition");
  if (isSpeechRecognitionConstructor(standard)) {
    return standard;
  }
  const prefixed: unknown = Reflect.get(window, "webkitSpeechRecognition");
  if (isSpeechRecognitionConstructor(prefixed)) {
    return prefixed;
  }
  return null;
};

const subscribeNothing = (): (() => void) => () => {
  // Feature support does not change during a runtime session.
};

const canRecord = (): boolean =>
  typeof navigator !== "undefined" &&
  typeof navigator.mediaDevices?.getUserMedia === "function";

const SAMPLE_EVERY_MS = 50;

const Waveform = ({
  levelsRef,
  sampledRef,
}: {
  readonly levelsRef: RefObject<number[]>;
  readonly sampledRef: RefObject<number>;
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d") ?? null;
    if (canvas === null || context === null) {
      return noop;
    }
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const styles = getComputedStyle(canvas);
    const bar = styles.color;
    const dot = styles.borderTopColor || bar;
    const still = prefersReducedMotion();
    let frame = 0;

    const draw = () => {
      const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
      const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      context.clearRect(0, 0, width, height);
      const step = 5 * ratio;
      const thickness = 2.5 * ratio;
      const slots = Math.floor(width / step) + 1;
      const levels = levelsRef.current;
      const start = Math.max(0, levels.length - slots);
      const filled = levels.length - start;
      const middle = height / 2;
      const progress = still
        ? 0
        : Math.min(
            1,
            (performance.now() - sampledRef.current) / SAMPLE_EVERY_MS
          );
      const shift = levels.length > 0 ? progress * step : 0;
      for (let slot = 0; slot < slots; slot += 1) {
        const x =
          width - (slots - slot) * step + (step - thickness) / 2 - shift + step;
        const index = slot - (slots - filled);
        if (index < 0) {
          context.fillStyle = dot;
          context.globalAlpha = 0.5;
          context.beginPath();
          context.arc(x + thickness / 2, middle, ratio, 0, Math.PI * 2);
          context.fill();
          continue;
        }
        const level = levels[start + index] ?? 0;
        const size = Math.max(thickness, level * height * 0.9);
        context.globalAlpha = 0.85;
        context.fillStyle = bar;
        context.beginPath();
        context.roundRect(x, middle - size / 2, thickness, size, thickness / 2);
        context.fill();
      }
      context.globalAlpha = 1;
      if (!still) {
        frame = requestAnimationFrame(draw);
      }
    };

    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [levelsRef, sampledRef]);

  return (
    <canvas
      aria-hidden="true"
      className="border-muted-foreground text-foreground/70 h-8 min-w-0 flex-1 rtl:-scale-x-100"
      ref={canvasRef}
    />
  );
};

type DictationStatus = "idle" | "recording" | "transcribing";

interface DictationSession {
  stream: MediaStream | null;
  audio: AudioContext | null;
  timer: ReturnType<typeof setInterval> | undefined;
  recorder: MediaRecorder | null;
  chunks: Blob[];
  recognition: SpeechRecognitionInstance | null;
  customAbort: AbortController | null;
  customPromise: Promise<string> | null;
  heard: string;
  pending: string;
  ended: Promise<void>;
  stopped: boolean;
  failed: boolean;
}

const releaseDictationSession = (session: DictationSession): void => {
  if (session.timer !== undefined) {
    clearInterval(session.timer);
  }
  for (const track of session.stream?.getTracks() ?? []) {
    track.stop();
  }
  if (session.audio !== null) {
    void session.audio.close().catch(() => {
      // Ignore already-closed AudioContext handles.
    });
  }
};

const createBaseDictationSession = (
  ended: Promise<void>
): DictationSession => ({
  stream: null,
  audio: null,
  timer: undefined,
  recorder: null,
  chunks: [],
  recognition: null,
  customAbort: null,
  customPromise: null,
  heard: "",
  pending: "",
  ended,
  stopped: false,
  failed: false,
});

const startSyntheticWaveform = (
  levelsRef: RefObject<number[]>,
  sampledRef: RefObject<number>
): ReturnType<typeof setInterval> => {
  let step = 0;
  return setInterval(() => {
    step += 1;
    const wave =
      0.32 +
      0.24 * Math.sin(step * 0.45) +
      0.16 * Math.sin(step * 1.15 + 0.7) +
      0.1 * Math.cos(step * 0.22);
    levelsRef.current.push(Math.min(0.92, Math.max(0.12, wave)));
    if (levelsRef.current.length > 400) {
      levelsRef.current.shift();
    }
    sampledRef.current = performance.now();
  }, SAMPLE_EVERY_MS);
};

const attachSpeechRecognition = (
  session: DictationSession,
  announce: (message: string) => void,
  finish: () => void
): void => {
  const Recognition = getRecognition();
  if (Recognition === null) {
    finish();
    return;
  }
  const recognition = new Recognition();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = document.documentElement.lang || navigator.language;
  recognition.addEventListener("result", (event) => {
    let pending = "";
    for (
      let index = event.resultIndex;
      index < event.results.length;
      index += 1
    ) {
      const result = event.results[index];
      if (result !== undefined) {
        if (result.isFinal) {
          session.heard += ` ${result[0].transcript}`;
        } else {
          pending += result[0].transcript;
        }
      }
    }
    session.pending = pending;
  });
  recognition.addEventListener("error", (event) => {
    if (event.error === "no-speech" || event.error === "aborted") {
      return;
    }
    session.failed = true;
    announce(
      event.error === "not-allowed" || event.error === "service-not-allowed"
        ? "Speech recognition is blocked"
        : "Speech recognition stopped"
    );
  });
  recognition.addEventListener("end", () => {
    if (!session.stopped && !session.failed) {
      try {
        recognition.start();
        return;
      } catch {
        // Fall through to finish when restart is rejected.
      }
    }
    finish();
  });
  recognition.start();
  session.recognition = recognition;
};

const resolveStoppedTranscript = async ({
  session,
  transcribe,
  announce,
  setStatus,
}: {
  readonly session: DictationSession;
  readonly transcribe?: ((audio: Blob) => Promise<string>) | undefined;
  readonly announce: (message: string) => void;
  readonly setStatus: (status: DictationStatus) => void;
}): Promise<string> => {
  if (session.customPromise !== null) {
    setStatus("transcribing");
    try {
      return await session.customPromise;
    } catch {
      announce("Couldn’t transcribe that. Try again.");
      return "";
    }
  }
  if (session.recorder !== null && transcribe !== undefined) {
    session.recorder.stop();
    setStatus("transcribing");
    await session.ended;
    try {
      return await transcribe(
        new Blob(session.chunks, { type: session.recorder.mimeType })
      );
    } catch {
      announce("Couldn’t transcribe that. Try again.");
      return "";
    }
  }
  if (session.recognition !== null) {
    setStatus("transcribing");
    session.recognition.stop();
    await Promise.race([
      session.ended,
      // oxlint-disable-next-line promise/avoid-new -- Caps stalled Web Speech API finalization before inserting heard text.
      new Promise<void>((resolve) => {
        setTimeout(resolve, 1500);
      }),
    ]);
    return `${session.heard} ${session.pending}`;
  }
  return "";
};

const DictationActiveBar = ({
  status,
  shortcut,
  levelsRef,
  sampledRef,
  onStop,
}: {
  readonly status: DictationStatus;
  readonly shortcut: string | false;
  readonly levelsRef: RefObject<number[]>;
  readonly sampledRef: RefObject<number>;
  readonly onStop: (action: "insert" | "send" | "cancel") => void;
}) => (
  <fieldset
    aria-label="Dictation"
    className="bg-background absolute inset-px z-20 m-0 flex items-center gap-2 rounded-(--composer-radius-inner) border-0 p-1.5"
  >
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            aria-label="Cancel dictation"
            disabled={status !== "recording"}
            onClick={() => {
              onStop("cancel");
            }}
            shape="pill"
            size="icon"
            type="button"
            variant="outline"
          />
        }
      >
        <IconX aria-hidden="true" stroke={2} />
      </TooltipTrigger>
      <TooltipContent>
        Cancel <HotkeyKbd keys="escape" />
      </TooltipContent>
    </Tooltip>
    <div className="relative flex min-w-0 flex-1 items-center px-2">
      {status === "transcribing" ? (
        <span className="text-shimmer motion-safe:animate-in motion-safe:fade-in-0 flex h-8 flex-1 items-center justify-center text-sm duration-200">
          Transcribing…
        </span>
      ) : (
        <Waveform levelsRef={levelsRef} sampledRef={sampledRef} />
      )}
    </div>
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            aria-label="Stop and insert text"
            className="relative"
            disabled={status !== "recording"}
            onClick={() => {
              onStop("insert");
            }}
            shape="pill"
            size="icon"
            type="button"
            variant="secondary"
          />
        }
      >
        {status === "recording" ? (
          <span
            aria-hidden="true"
            className="border-foreground/15 absolute -inset-1 rounded-full border motion-safe:animate-pulse"
          />
        ) : null}
        <IconPlayerStopFilled aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent>
        Stop <HotkeyKbd keys={shortcut === false ? "alt+d" : shortcut} />
      </TooltipContent>
    </Tooltip>
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            aria-label="Send now"
            disabled={status !== "recording"}
            onClick={() => {
              onStop("send");
            }}
            shape="pill"
            size="icon"
            type="button"
          />
        }
      >
        <IconArrowUp aria-hidden="true" stroke={2} />
      </TooltipTrigger>
      <TooltipContent>Send</TooltipContent>
    </Tooltip>
  </fieldset>
);

export const ComposerDictation = ({
  onDictate,
  transcribe,
  shortcut = "alt+d",
  autoSend = false,
  unavailableMode = "hide",
  label = "Voice input",
  unavailableLabel = "Voice dictation is unavailable in this environment",
}: {
  readonly onDictate?: (signal: AbortSignal) => Promise<string>;
  readonly transcribe?: (audio: Blob) => Promise<string>;
  readonly shortcut?: string | false;
  readonly autoSend?: boolean;
  readonly unavailableMode?: "hide" | "disable";
  readonly label?: string;
  readonly unavailableLabel?: string;
}) => {
  const context = useComposer("ComposerDictation");
  const browserSupported = useSyncExternalStore(
    subscribeNothing,
    () =>
      canRecord() && (transcribe !== undefined || getRecognition() !== null),
    () => false
  );
  const supported = onDictate !== undefined || browserSupported;
  const [status, setStatus] = useState<DictationStatus>("idle");
  const pendingInsertRef = useRef<{
    readonly text: string;
    readonly sendNow: boolean;
  } | null>(null);
  const sessionRef = useRef<DictationSession | null>(null);
  const autoSendTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);
  const levelsRef = useRef<number[]>([]);
  const sampledRef = useRef(0);
  const latest = useRef(context);
  const {
    announce,
    editorRef,
    setDictating,
    text: contextText,
    textareaRef,
  } = context;

  const clearAutoSendTimer = useCallback(() => {
    if (autoSendTimerRef.current !== null) {
      clearTimeout(autoSendTimerRef.current);
      autoSendTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    latest.current = context;
  }, [context]);

  const restoreFocus = useCallback(() => {
    const editor = editorRef.current;
    if (editor === null) {
      textareaRef.current?.focus();
    } else {
      editor.focus();
    }
  }, [editorRef, textareaRef]);

  const scheduleFocus = useCallback(() => {
    requestAnimationFrame(() => {
      if (editorRef.current === null) {
        textareaRef.current?.focus();
      } else {
        editorRef.current.focus();
      }
    });
  }, [editorRef, textareaRef]);

  const insert = useCallback(
    (text: string): boolean => {
      const editor = editorRef.current;
      const clean = text.replaceAll(/\s+/gu, " ").trim();
      if (editor === null || clean.length === 0) {
        return false;
      }
      const formattedText =
        contextText.length > 0 && !/\s$/u.test(contextText)
          ? ` ${clean}`
          : clean;
      editor.insertText(formattedText);
      return true;
    },
    [contextText, editorRef]
  );

  // Flush transcript insertion after `data-dictating` is removed from the DOM so
  // the editor is visible again when `.focus()` and `insertText()` execute.
  useLayoutEffect(() => {
    const pending = pendingInsertRef.current;
    if (pending === null || status !== "idle") {
      return;
    }
    pendingInsertRef.current = null;
    const added = insert(pending.text);
    if (!added) {
      announce("Didn’t catch anything");
      restoreFocus();
      return;
    }
    if (pending.sendNow || autoSend) {
      clearAutoSendTimer();
      autoSendTimerRef.current = setTimeout(() => {
        autoSendTimerRef.current = null;
        if (mountedRef.current) {
          latest.current.submit();
        }
      }, 350);
    }
  }, [announce, autoSend, clearAutoSendTimer, insert, restoreFocus, status]);

  const startCustomDictation = useCallback(
    (handler: (signal: AbortSignal) => Promise<string>) => {
      clearAutoSendTimer();
      const controller = new AbortController();
      const session = createBaseDictationSession(Promise.resolve());
      session.customAbort = controller;
      sessionRef.current = session;
      levelsRef.current = [];
      sampledRef.current = performance.now();

      // Invoke handler before starting the synthetic waveform interval so a
      // synchronous throw never leaks timers or surfaces an unhandled rejection.
      let promise: Promise<string>;
      try {
        promise = Promise.resolve(handler(controller.signal));
      } catch {
        if (sessionRef.current === session) {
          sessionRef.current = null;
        }
        session.stopped = true;
        releaseDictationSession(session);
        setDictating(false);
        setStatus("idle");
        announce("Couldn’t transcribe that. Try again.");
        scheduleFocus();
        return;
      }

      session.customPromise = promise;
      session.timer = startSyntheticWaveform(levelsRef, sampledRef);
      setDictating(true);
      setStatus("recording");
      haptic("tap");
      announce("Recording. Press Escape to cancel.");

      const settle = async () => {
        try {
          const transcript = await promise;
          if (session.stopped || sessionRef.current !== session) {
            return;
          }
          sessionRef.current = null;
          session.stopped = true;
          releaseDictationSession(session);
          pendingInsertRef.current = { text: transcript, sendNow: false };
          setDictating(false);
          setStatus("idle");
        } catch {
          if (session.stopped || sessionRef.current !== session) {
            return;
          }
          sessionRef.current = null;
          session.stopped = true;
          releaseDictationSession(session);
          setDictating(false);
          setStatus("idle");
          announce("Couldn’t transcribe that. Try again.");
          scheduleFocus();
        }
      };
      void settle();
    },
    [announce, clearAutoSendTimer, scheduleFocus, setDictating]
  );

  const start = useCallback(async () => {
    if (sessionRef.current !== null) {
      return;
    }
    if (onDictate !== undefined) {
      startCustomDictation(onDictate);
      return;
    }
    if (!canRecord()) {
      return;
    }
    clearAutoSendTimer();
    let finish: () => void = () => {
      // Overwritten synchronously inside the Promise executor.
    };
    // oxlint-disable-next-line promise/avoid-new -- Bridges MediaRecorder/SpeechRecognition event completion to an awaitable stop lifecycle.
    const ended = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const session = createBaseDictationSession(ended);
    sessionRef.current = session;
    levelsRef.current = [];
    sampledRef.current = performance.now();
    setDictating(true);
    setStatus("recording");
    haptic("tap");

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      // Guard against stale rejections after cancel + restart clobbering a new session.
      if (session.stopped || sessionRef.current !== session) {
        return;
      }
      sessionRef.current = null;
      session.stopped = true;
      releaseDictationSession(session);
      setDictating(false);
      setStatus("idle");
      announce("Microphone access is blocked");
      scheduleFocus();
      return;
    }
    if (session.stopped || sessionRef.current !== session) {
      for (const track of stream.getTracks()) {
        track.stop();
      }
      return;
    }
    session.stream = stream;
    try {
      const audio = new AudioContext();
      session.audio = audio;
      const analyser = audio.createAnalyser();
      analyser.fftSize = 1024;
      audio.createMediaStreamSource(stream).connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      let smooth = 0;
      session.timer = setInterval(() => {
        analyser.getFloatTimeDomainData(samples);
        let sum = 0;
        for (const sample of samples) {
          sum += sample * sample;
        }
        const level = Math.min(1, Math.sqrt(sum / samples.length) * 6);
        smooth += (level - smooth) * (level > smooth ? 0.65 : 0.3);
        levelsRef.current.push(smooth);
        if (levelsRef.current.length > 400) {
          levelsRef.current.shift();
        }
        sampledRef.current = performance.now();
      }, SAMPLE_EVERY_MS);

      if (transcribe === undefined) {
        attachSpeechRecognition(session, announce, finish);
      } else {
        const recorder = new MediaRecorder(stream);
        recorder.addEventListener("dataavailable", (event) => {
          if (event.data.size > 0) {
            session.chunks.push(event.data);
          }
        });
        recorder.addEventListener("stop", () => {
          finish();
        });
        recorder.start();
        session.recorder = recorder;
      }
      announce("Recording. Press Escape to cancel.");
    } catch {
      if (sessionRef.current === session) {
        sessionRef.current = null;
      }
      session.stopped = true;
      releaseDictationSession(session);
      setDictating(false);
      setStatus("idle");
      announce("Couldn’t start recording. Try again.");
      scheduleFocus();
    }
  }, [
    announce,
    clearAutoSendTimer,
    onDictate,
    scheduleFocus,
    setDictating,
    startCustomDictation,
    transcribe,
  ]);

  const stop = useCallback(
    async (action: "insert" | "send" | "cancel") => {
      const session = sessionRef.current;
      if (session === null) {
        return;
      }
      sessionRef.current = null;
      session.stopped = true;
      releaseDictationSession(session);
      haptic("tick");
      if (action === "cancel") {
        clearAutoSendTimer();
        session.customAbort?.abort();
        session.recorder?.stop();
        session.recognition?.abort();
        setDictating(false);
        setStatus("idle");
        announce("Recording discarded");
        scheduleFocus();
        return;
      }
      const text = await resolveStoppedTranscript({
        session,
        transcribe,
        announce,
        setStatus,
      });
      if (!mountedRef.current) {
        return;
      }
      pendingInsertRef.current = { text, sendNow: action === "send" };
      setDictating(false);
      setStatus("idle");
    },
    [announce, clearAutoSendTimer, scheduleFocus, setDictating, transcribe]
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearAutoSendTimer();
      const session = sessionRef.current;
      if (session === null) {
        return;
      }
      sessionRef.current = null;
      session.stopped = true;
      session.customAbort?.abort();
      releaseDictationSession(session);
      session.recorder?.stop();
      session.recognition?.abort();
    };
  }, [clearAutoSendTimer]);

  useEffect(() => {
    if (!supported) {
      return noop;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && sessionRef.current !== null) {
        event.preventDefault();
        void stop("cancel");
        return;
      }
      if (isEditableTarget(event.target)) {
        return;
      }
      if (shortcut !== false && matchesHotkey(event, shortcut)) {
        event.preventDefault();
        if (sessionRef.current !== null) {
          void stop("insert");
        } else if (status === "idle") {
          void start();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [shortcut, start, stop, status, supported]);

  useEffect(() => {
    setDictating(status !== "idle");
    return () => {
      setDictating(false);
    };
  }, [setDictating, status]);

  if (!supported) {
    if (unavailableMode === "disable") {
      return (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                aria-label={unavailableLabel}
                disabled
                shape="pill"
                size="icon"
                type="button"
                variant="ghost"
              />
            }
          >
            <IconMicrophone aria-hidden="true" stroke={1.8} />
          </TooltipTrigger>
          <TooltipContent>{unavailableLabel}</TooltipContent>
        </Tooltip>
      );
    }
    return null;
  }

  return (
    <>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              aria-label={label}
              disabled={context.disabled || status !== "idle"}
              onClick={() => {
                void start();
              }}
              shape="pill"
              size="icon"
              type="button"
              variant="ghost"
            />
          }
        >
          <IconMicrophone aria-hidden="true" stroke={1.8} />
        </TooltipTrigger>
        <TooltipContent>
          {label} {shortcut === false ? null : <HotkeyKbd keys={shortcut} />}
        </TooltipContent>
      </Tooltip>
      {status === "idle" ? null : (
        <DictationActiveBar
          levelsRef={levelsRef}
          onStop={(action) => {
            void stop(action);
          }}
          sampledRef={sampledRef}
          shortcut={shortcut}
          status={status}
        />
      )}
    </>
  );
};
