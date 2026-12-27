"use client";

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  Cancel01Icon,
  Delete02Icon,
  MinusSignIcon,
  PlusSignIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@maltor/ui/components/ui/button";
import {
  Dialog,
  DialogPortal,
  DialogTitle,
} from "@maltor/ui/components/ui/dialog";
import { Kbd } from "@maltor/ui/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@maltor/ui/components/ui/tooltip";
import { cn } from "cn";
import type {
  MouseEvent,
  PointerEvent,
  RefObject,
  SyntheticEvent,
} from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { formatBytes } from "./text";

/** Minimum allowed lightbox scale (Fit-to-viewport baseline). */
export const MIN_LIGHTBOX_SCALE = 1;

/** Maximum allowed lightbox scale (400%). */
export const MAX_LIGHTBOX_SCALE = 4;

const SCALE_EPSILON = 0.001;
const DOUBLE_CLICK_RESET_THRESHOLD = 1.05;
const DOUBLE_CLICK_TARGET_SCALE = 2;
const FALLBACK_ACTUAL_SCALE = 2;
const ACTUAL_SCALE_TOLERANCE = 0.02;
const ZOOM_STEP_FACTOR = 1.25;
const DRAG_THRESHOLD_PX = 4;
const WHEEL_IDLE_MS = 140;
const PINCH_SENSITIVITY = 0.01;
const WHEEL_SENSITIVITY = 0.0025;

/** Image attachment metadata rendered inside {@link ComposerImageLightbox}. */
export interface ComposerLightboxImage {
  id: string;
  src: string;
  filename: string;
  sizeBytes?: number;
  width?: number;
  height?: number;
}

/** Legacy discrete zoom mode alias preserved for composer barrel re-export compatibility. */
export type ComposerLightboxZoom = "fit" | "100" | "200";

/** Localized UI strings supplied to {@link ComposerImageLightbox}. */
export interface ComposerImageLightboxLabels {
  close: string;
  previous: string;
  next: string;
  zoomFit: string;
  zoomActual: string;
  zoomIn: string;
  zoomOut: string;
  remove: string;
  imageCounter: (current: number, total: number) => string;
  dialogLabel: string;
}

/** Default English labels for {@link ComposerImageLightbox}. */
export const DEFAULT_IMAGE_LIGHTBOX_LABELS: ComposerImageLightboxLabels = {
  close: "Close",
  previous: "Previous image",
  next: "Next image",
  zoomFit: "Fit",
  zoomActual: "1:1",
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
  remove: "Remove image",
  imageCounter: (current, total) => `${String(current)} / ${String(total)}`,
  dialogLabel: "Image preview",
};

/** Controlled props for {@link ComposerImageLightbox}. */
export interface ComposerImageLightboxProps {
  images: readonly ComposerLightboxImage[];
  index: number | null;
  onIndexChange: (index: number | null) => void;
  onRemove?: (id: string) => void;
  onCloseRestoreFocus?: () => void;
  labels?: Partial<ComposerImageLightboxLabels>;
}

/** Input geometry for clamping a lightbox pan offset within viewport bounds. */
export interface ClampLightboxPanInput {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
  readonly baseWidth: number;
  readonly baseHeight: number;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
}

/** 2D translation offset in CSS pixels relative to the stage center. */
export interface LightboxPan {
  readonly x: number;
  readonly y: number;
}

/** Input parameters for cursor-anchored zooming around a stage center. */
export interface ZoomAtCursorInput {
  readonly currentScale: number;
  readonly nextScale: number;
  readonly currentX: number;
  readonly currentY: number;
  readonly cursorX: number;
  readonly cursorY: number;
  readonly centerX: number;
  readonly centerY: number;
}

/** Resulting GPU transform state (`scale` + `translate3d` x/y offsets). */
export interface LightboxTransform {
  readonly scale: number;
  readonly x: number;
  readonly y: number;
}

/** Input dimensions for computing a true 1:1 natural pixel scale relative to Fit size. */
export interface ActualPixelScaleInput {
  readonly naturalWidth: number | undefined;
  readonly naturalHeight: number | undefined;
  readonly baseWidth: number;
  readonly baseHeight: number;
}

interface MeasuredDimensions {
  readonly id: string;
  readonly width: number;
  readonly height: number;
}

interface StageGeometry {
  readonly baseWidth: number;
  readonly baseHeight: number;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly centerX: number;
  readonly centerY: number;
}

interface DragSession {
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  readonly startPanX: number;
  readonly startPanY: number;
  moved: boolean;
}

interface ShortcutActions {
  readonly canStep: boolean;
  readonly onClose: () => void;
  readonly onPrevious: () => void;
  readonly onNext: () => void;
  readonly onZoomIn: () => void;
  readonly onZoomOut: () => void;
  readonly onZoomFit: () => void;
  readonly onZoomActual: () => void;
}

const FIT_TRANSFORM: LightboxTransform = {
  scale: MIN_LIGHTBOX_SCALE,
  x: 0,
  y: 0,
};

const noop = (): void => {
  // No cleanup needed when an effect branch is inactive.
};

const SCRIM_BUTTON_CLASS =
  "bg-scrim-surface text-scrim-foreground/85 border-scrim-border hover:bg-scrim-surface-hover hover:border-scrim-border-hover hover:text-scrim-foreground active:bg-scrim-foreground/25 border backdrop-blur-md";

const CAPSULE_BUTTON_CLASS =
  "text-scrim-foreground/85 hover:bg-scrim-foreground/18 hover:text-scrim-foreground active:bg-scrim-foreground/25";

const normalizeZero = (value: number): number =>
  Object.is(value, -0) ? 0 : value;

const clampScale = (value: number): number => {
  if (!Number.isFinite(value)) {
    return MIN_LIGHTBOX_SCALE;
  }
  return Math.max(MIN_LIGHTBOX_SCALE, Math.min(MAX_LIGHTBOX_SCALE, value));
};

const clampAxis = (
  offset: number,
  scaledSize: number,
  viewportSize: number
): number => {
  if (
    !Number.isFinite(offset) ||
    !Number.isFinite(scaledSize) ||
    !Number.isFinite(viewportSize) ||
    scaledSize <= viewportSize
  ) {
    return 0;
  }
  const maxOffset = (scaledSize - viewportSize) / 2;
  return normalizeZero(Math.max(-maxOffset, Math.min(maxOffset, offset)));
};

/**
 * Clamps pan offsets so the scaled image never drifts past the viewport edges.
 * Centers the axis at `0` whenever the scaled image fits within the viewport.
 */
export const clampLightboxPan = ({
  x,
  y,
  scale,
  baseWidth,
  baseHeight,
  viewportWidth,
  viewportHeight,
}: ClampLightboxPanInput): LightboxPan => {
  const safeScale = clampScale(scale);
  return {
    x: clampAxis(x, baseWidth * safeScale, viewportWidth),
    y: clampAxis(y, baseHeight * safeScale, viewportHeight),
  };
};

/**
 * Computes the next scale and pan offset while keeping the image coordinate
 * directly beneath `(cursorX, cursorY)` stationary relative to `(centerX, centerY)`.
 */
export const zoomAtCursor = ({
  currentScale,
  nextScale,
  currentX,
  currentY,
  cursorX,
  cursorY,
  centerX,
  centerY,
}: ZoomAtCursorInput): LightboxTransform => {
  const clampedScale = clampScale(nextScale);
  if (clampedScale <= MIN_LIGHTBOX_SCALE + SCALE_EPSILON) {
    return FIT_TRANSFORM;
  }
  const safeCurrentScale =
    Number.isFinite(currentScale) && currentScale > 0
      ? currentScale
      : MIN_LIGHTBOX_SCALE;
  const ratio = clampedScale / safeCurrentScale;
  const dx = cursorX - centerX;
  const dy = cursorY - centerY;
  return {
    scale: clampedScale,
    x: normalizeZero(dx - (dx - currentX) * ratio),
    y: normalizeZero(dy - (dy - currentY) * ratio),
  };
};

const isPositiveFinite = (value: number | undefined): value is number =>
  value !== undefined && Number.isFinite(value) && value > 0;

/**
 * Computes the multiplier required to render an image at true 1:1 natural CSS pixels
 * from its Fit-mode rendered size, clamped to `[MIN_LIGHTBOX_SCALE, MAX_LIGHTBOX_SCALE]`.
 */
export const computeActualPixelScale = ({
  naturalWidth,
  naturalHeight,
  baseWidth,
  baseHeight,
}: ActualPixelScaleInput): number => {
  if (
    !isPositiveFinite(naturalWidth) ||
    !isPositiveFinite(naturalHeight) ||
    !isPositiveFinite(baseWidth) ||
    !isPositiveFinite(baseHeight)
  ) {
    return FALLBACK_ACTUAL_SCALE;
  }
  return clampScale(
    Math.max(naturalWidth / baseWidth, naturalHeight / baseHeight)
  );
};

const formatDimensions = (
  width: number | undefined,
  height: number | undefined
): string | null => {
  if (!isPositiveFinite(width) || !isPositiveFinite(height)) {
    return null;
  }
  return `${String(Math.round(width))} × ${String(Math.round(height))}`;
};

const resolveMetadata = (
  image: ComposerLightboxImage,
  width: number | undefined,
  height: number | undefined
): string | null => {
  const parts: string[] = [];
  const dimensions = formatDimensions(width, height);
  if (dimensions !== null) {
    parts.push(dimensions);
  }
  if (
    image.sizeBytes !== undefined &&
    Number.isFinite(image.sizeBytes) &&
    image.sizeBytes >= 0
  ) {
    parts.push(formatBytes(image.sizeBytes));
  }
  return parts.length > 0 ? parts.join(" · ") : null;
};

const measureViewport = (stageEl: HTMLDivElement | null) => {
  const rect = stageEl?.getBoundingClientRect();
  if (rect !== undefined && rect.width > 0 && rect.height > 0) {
    return {
      viewportWidth: rect.width,
      viewportHeight: rect.height,
      centerX: rect.left + rect.width / 2,
      centerY: rect.top + rect.height / 2,
    };
  }
  const fallbackWidth = typeof window === "undefined" ? 0 : window.innerWidth;
  const fallbackHeight = typeof window === "undefined" ? 0 : window.innerHeight;
  const viewportWidth =
    stageEl !== null && stageEl.clientWidth > 0
      ? stageEl.clientWidth
      : fallbackWidth;
  const viewportHeight =
    stageEl !== null && stageEl.clientHeight > 0
      ? stageEl.clientHeight
      : fallbackHeight;
  return {
    viewportWidth,
    viewportHeight,
    centerX: viewportWidth / 2,
    centerY: viewportHeight / 2,
  };
};

const measureImageBaseSize = (
  imageEl: HTMLImageElement | null,
  currentScale: number
): { readonly baseWidth: number; readonly baseHeight: number } => {
  if (imageEl === null) {
    return { baseWidth: 0, baseHeight: 0 };
  }
  // offsetWidth/offsetHeight stay untransformed under CSS scale(), giving exact Fit bounds.
  if (imageEl.offsetWidth > 0 && imageEl.offsetHeight > 0) {
    return { baseWidth: imageEl.offsetWidth, baseHeight: imageEl.offsetHeight };
  }
  const rect = imageEl.getBoundingClientRect();
  const safeScale = currentScale > 0 ? currentScale : MIN_LIGHTBOX_SCALE;
  if (rect.width > 0 && rect.height > 0) {
    return {
      baseWidth: rect.width / safeScale,
      baseHeight: rect.height / safeScale,
    };
  }
  return { baseWidth: 0, baseHeight: 0 };
};

const measureGeometry = (
  stageEl: HTMLDivElement | null,
  imageEl: HTMLImageElement | null,
  currentScale: number
): StageGeometry => ({
  ...measureViewport(stageEl),
  ...measureImageBaseSize(imageEl, currentScale),
});

const resolveWheelFactor = (event: WheelEvent): number => {
  let normalizedDelta = event.deltaY;
  if (event.deltaMode === 1) {
    normalizedDelta *= 16;
  } else if (event.deltaMode === 2) {
    normalizedDelta *= 240;
  }
  const limit = event.ctrlKey ? 300 : 500;
  const clampedDelta = Math.max(-limit, Math.min(limit, normalizedDelta));
  const sensitivity = event.ctrlKey ? PINCH_SENSITIVITY : WHEEL_SENSITIVITY;
  return Math.exp(-clampedDelta * sensitivity);
};

const resolveStageCursor = (isDragging: boolean, isZoomed: boolean): string => {
  if (isDragging) {
    return "cursor-grabbing";
  }
  if (isZoomed) {
    return "cursor-grab";
  }
  return "cursor-default";
};

const handleLightboxShortcut = (
  event: KeyboardEvent,
  actions: ShortcutActions
): void => {
  if (event.metaKey || event.ctrlKey || event.altKey) {
    return;
  }
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    actions.onClose();
    return;
  }
  if (event.key === "ArrowLeft" && actions.canStep) {
    event.preventDefault();
    actions.onPrevious();
    return;
  }
  if (event.key === "ArrowRight" && actions.canStep) {
    event.preventDefault();
    actions.onNext();
    return;
  }
  if (event.key === "+" || event.key === "=") {
    event.preventDefault();
    actions.onZoomIn();
    return;
  }
  if (event.key === "-" || event.key === "_") {
    event.preventDefault();
    actions.onZoomOut();
    return;
  }
  if (event.key === "0") {
    event.preventDefault();
    actions.onZoomFit();
    return;
  }
  if (event.key === "1") {
    event.preventDefault();
    actions.onZoomActual();
  }
};

const useStagePointerPan = ({
  stageRef,
  imageRef,
  transformRef,
  dragRef,
  dragMovedRef,
  applyTransform,
  onClose,
}: {
  readonly stageRef: RefObject<HTMLDivElement | null>;
  readonly imageRef: RefObject<HTMLImageElement | null>;
  readonly transformRef: RefObject<LightboxTransform>;
  readonly dragRef: RefObject<DragSession | null>;
  readonly dragMovedRef: RefObject<boolean>;
  readonly applyTransform: (next: LightboxTransform) => void;
  readonly onClose: () => void;
}) => {
  const [isDragging, setIsDragging] = useState(false);

  const handlePointerDown = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      dragMovedRef.current = false;
      const { current } = transformRef;
      if (
        event.button !== 0 ||
        current.scale <= MIN_LIGHTBOX_SCALE + SCALE_EPSILON
      ) {
        return;
      }
      dragRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        startPanX: current.x,
        startPanY: current.y,
        moved: false,
      };
    },
    [dragMovedRef, dragRef, transformRef]
  );

  const handlePointerMove = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      const { current: drag } = dragRef;
      if (drag === null || drag.pointerId !== event.pointerId) {
        return;
      }
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (!drag.moved) {
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) {
          return;
        }
        drag.moved = true;
        dragMovedRef.current = true;
        setIsDragging(true);
        try {
          stageRef.current?.setPointerCapture?.(event.pointerId);
        } catch {
          // Synthetic pointer events in tests may not have an active pointer id to capture.
        }
      }
      const { current } = transformRef;
      const geometry = measureGeometry(
        stageRef.current,
        imageRef.current,
        current.scale
      );
      const clamped = clampLightboxPan({
        x: drag.startPanX + dx,
        y: drag.startPanY + dy,
        scale: current.scale,
        baseWidth: geometry.baseWidth,
        baseHeight: geometry.baseHeight,
        viewportWidth: geometry.viewportWidth,
        viewportHeight: geometry.viewportHeight,
      });
      applyTransform({ scale: current.scale, x: clamped.x, y: clamped.y });
    },
    [applyTransform, dragMovedRef, dragRef, imageRef, stageRef, transformRef]
  );

  const handlePointerEnd = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      const { current: drag } = dragRef;
      if (drag === null || drag.pointerId !== event.pointerId) {
        return;
      }
      if (drag.moved) {
        try {
          if (stageRef.current?.hasPointerCapture?.(event.pointerId) === true) {
            stageRef.current.releasePointerCapture(event.pointerId);
          }
        } catch {
          // Ignore pointer capture release errors on detached or synthetic events.
        }
      }
      dragRef.current = null;
      setIsDragging(false);
    },
    [dragRef, stageRef]
  );

  const handleStageClick = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      if (dragMovedRef.current) {
        dragMovedRef.current = false;
        return;
      }
      if (event.target === stageRef.current) {
        onClose();
      }
    },
    [dragMovedRef, onClose, stageRef]
  );

  return {
    isDragging,
    setIsDragging,
    handlePointerDown,
    handlePointerMove,
    handlePointerEnd,
    handleStageClick,
  };
};

const useStageWheelZoom = ({
  stageEl,
  transformRef,
  zoomToScaleAtPoint,
}: {
  readonly stageEl: HTMLDivElement | null;
  readonly transformRef: RefObject<LightboxTransform>;
  readonly zoomToScaleAtPoint: (
    nextScale: number,
    cursorX?: number,
    cursorY?: number
  ) => void;
}) => {
  const [isWheelZooming, setIsWheelZooming] = useState(false);
  const wheelTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (stageEl === null) {
      return noop;
    }
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      setIsWheelZooming(true);
      if (wheelTimerRef.current !== null) {
        clearTimeout(wheelTimerRef.current);
      }
      wheelTimerRef.current = setTimeout(() => {
        wheelTimerRef.current = null;
        setIsWheelZooming(false);
      }, WHEEL_IDLE_MS);

      const factor = resolveWheelFactor(event);
      const cursorX = Number.isFinite(event.clientX)
        ? event.clientX
        : undefined;
      const cursorY = Number.isFinite(event.clientY)
        ? event.clientY
        : undefined;
      zoomToScaleAtPoint(transformRef.current.scale * factor, cursorX, cursorY);
    };
    // Native non-passive listener is required to call preventDefault() on wheel/pinch zoom.
    stageEl.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      stageEl.removeEventListener("wheel", onWheel);
      if (wheelTimerRef.current !== null) {
        clearTimeout(wheelTimerRef.current);
        wheelTimerRef.current = null;
      }
    };
  }, [stageEl, transformRef, zoomToScaleAtPoint]);

  return { isWheelZooming, setIsWheelZooming };
};

const useLightboxShortcuts = (
  isOpen: boolean,
  actions: ShortcutActions
): void => {
  const {
    canStep,
    onClose,
    onPrevious,
    onNext,
    onZoomIn,
    onZoomOut,
    onZoomFit,
    onZoomActual,
  } = actions;

  useEffect(() => {
    if (!isOpen) {
      return noop;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      handleLightboxShortcut(event, {
        canStep,
        onClose,
        onPrevious,
        onNext,
        onZoomIn,
        onZoomOut,
        onZoomFit,
        onZoomActual,
      });
    };
    // Capture phase is required because Base UI Dialog stops keydown propagation
    // at the modal portal boundary before bubble listeners on `window` run.
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => {
      window.removeEventListener("keydown", onKeyDown, { capture: true });
    };
  }, [
    canStep,
    isOpen,
    onClose,
    onNext,
    onPrevious,
    onZoomActual,
    onZoomFit,
    onZoomIn,
    onZoomOut,
  ]);
};

const resolveMeasuredDimension = (
  active: ComposerLightboxImage | undefined,
  measured: MeasuredDimensions | null
): {
  readonly width: number | undefined;
  readonly height: number | undefined;
} => {
  if (active === undefined) {
    return { width: undefined, height: undefined };
  }
  if (measured?.id === active.id) {
    return { width: measured.width, height: measured.height };
  }
  return { width: active.width, height: active.height };
};

const computeIsActualPressed = ({
  scale,
  displayWidth,
  displayHeight,
  active,
  baseSize,
}: {
  readonly scale: number;
  readonly displayWidth: number | undefined;
  readonly displayHeight: number | undefined;
  readonly active: ComposerLightboxImage | undefined;
  readonly baseSize: MeasuredDimensions | null;
}): boolean => {
  const activeBase =
    active !== undefined && baseSize?.id === active.id ? baseSize : null;
  const actualScale = computeActualPixelScale({
    naturalWidth: displayWidth,
    naturalHeight: displayHeight,
    baseWidth: activeBase?.width ?? 0,
    baseHeight: activeBase?.height ?? 0,
  });
  return (
    actualScale > MIN_LIGHTBOX_SCALE + SCALE_EPSILON &&
    Math.abs(scale - actualScale) <= ACTUAL_SCALE_TOLERANCE
  );
};

interface LightboxTopHudProps {
  readonly filename: string;
  readonly metadata: string | null;
  readonly labels: ComposerImageLightboxLabels;
  readonly hasRemove: boolean;
  readonly onRemove: () => void;
  readonly onClose: () => void;
}

const LightboxTopHud = ({
  filename,
  metadata,
  labels,
  hasRemove,
  onRemove,
  onClose,
}: LightboxTopHudProps) => (
  <div
    className="pointer-events-none absolute inset-x-0 top-4 z-10 flex items-center justify-between gap-3 px-4"
    data-slot="image-lightbox-hud-top"
  >
    <div className="bg-scrim-surface text-scrim-foreground border-scrim-border pointer-events-auto flex h-7 max-w-[min(30rem,calc(100vw-8.5rem))] min-w-0 items-center rounded-full border px-3 backdrop-blur-md">
      <div className="flex min-w-0 items-baseline gap-2">
        <DialogTitle
          className="text-scrim-foreground min-w-0 overflow-clip text-xs leading-none font-medium text-ellipsis whitespace-nowrap"
          title={filename}
        >
          {filename}
        </DialogTitle>
        {metadata !== null && (
          <span
            className="text-scrim-foreground/75 hidden shrink-0 font-mono text-[11px] leading-none tabular-nums sm:inline"
            data-slot="image-lightbox-meta"
          >
            {metadata}
          </span>
        )}
      </div>
    </div>

    <div className="pointer-events-auto flex shrink-0 items-center gap-1.5">
      {hasRemove && (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                aria-label={labels.remove}
                className={cn(
                  SCRIM_BUTTON_CLASS,
                  "hover:bg-destructive-solid hover:text-destructive-solid-foreground hover:border-destructive-solid"
                )}
                data-slot="image-lightbox-remove"
                onClick={onRemove}
                shape="pill"
                size="icon-sm"
                type="button"
                variant="ghost"
              />
            }
          >
            <HugeiconsIcon
              aria-hidden="true"
              icon={Delete02Icon}
              strokeWidth={1.75}
            />
          </TooltipTrigger>
          <TooltipContent side="bottom">{labels.remove}</TooltipContent>
        </Tooltip>
      )}

      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              aria-label={labels.close}
              className={SCRIM_BUTTON_CLASS}
              data-slot="image-lightbox-close"
              onClick={onClose}
              shape="pill"
              size="icon-sm"
              type="button"
              variant="ghost"
            />
          }
        >
          <HugeiconsIcon
            aria-hidden="true"
            icon={Cancel01Icon}
            strokeWidth={2}
          />
        </TooltipTrigger>
        <TooltipContent side="bottom">
          <span>{labels.close}</span>
          <Kbd>Esc</Kbd>
        </TooltipContent>
      </Tooltip>
    </div>
  </div>
);

interface LightboxNavArrowsProps {
  readonly labels: ComposerImageLightboxLabels;
  readonly onPrevious: () => void;
  readonly onNext: () => void;
}

const LightboxNavArrows = ({
  labels,
  onPrevious,
  onNext,
}: LightboxNavArrowsProps) => (
  <>
    <div className="pointer-events-none absolute inset-y-0 left-4 z-10 flex items-center">
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              aria-label={labels.previous}
              className={cn(SCRIM_BUTTON_CLASS, "pointer-events-auto")}
              data-slot="image-lightbox-prev"
              onClick={onPrevious}
              shape="pill"
              size="icon"
              type="button"
              variant="ghost"
            />
          }
        >
          <HugeiconsIcon
            aria-hidden="true"
            icon={ArrowLeft01Icon}
            strokeWidth={2}
          />
        </TooltipTrigger>
        <TooltipContent side="right">
          <span>{labels.previous}</span>
          <Kbd>←</Kbd>
        </TooltipContent>
      </Tooltip>
    </div>

    <div className="pointer-events-none absolute inset-y-0 right-4 z-10 flex items-center">
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              aria-label={labels.next}
              className={cn(SCRIM_BUTTON_CLASS, "pointer-events-auto")}
              data-slot="image-lightbox-next"
              onClick={onNext}
              shape="pill"
              size="icon"
              type="button"
              variant="ghost"
            />
          }
        >
          <HugeiconsIcon
            aria-hidden="true"
            icon={ArrowRight01Icon}
            strokeWidth={2}
          />
        </TooltipTrigger>
        <TooltipContent side="left">
          <span>{labels.next}</span>
          <Kbd>→</Kbd>
        </TooltipContent>
      </Tooltip>
    </div>
  </>
);

interface LightboxBottomHudProps {
  readonly scale: number;
  readonly isActualPressed: boolean;
  readonly activeIndex: number;
  readonly totalCount: number;
  readonly labels: ComposerImageLightboxLabels;
  readonly onZoomOut: () => void;
  readonly onZoomIn: () => void;
  readonly onZoomFit: () => void;
  readonly onZoomActual: () => void;
}

const LightboxBottomHud = ({
  scale,
  isActualPressed,
  activeIndex,
  totalCount,
  labels,
  onZoomOut,
  onZoomIn,
  onZoomFit,
  onZoomActual,
}: LightboxBottomHudProps) => {
  const isFit = scale <= MIN_LIGHTBOX_SCALE + SCALE_EPSILON;
  const isMax = scale >= MAX_LIGHTBOX_SCALE - SCALE_EPSILON;
  const readoutText = isFit
    ? labels.zoomFit
    : `${String(Math.round(scale * 100))}%`;

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-5 z-10 flex justify-center px-4">
      <div
        className="bg-scrim-surface text-scrim-foreground border-scrim-border pointer-events-auto flex items-center gap-0.5 rounded-full border p-1 shadow-lg backdrop-blur-md"
        data-slot="image-lightbox-hud-bottom"
      >
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                aria-label={labels.zoomOut}
                className={CAPSULE_BUTTON_CLASS}
                data-slot="image-lightbox-zoom-out"
                disabled={isFit}
                onClick={onZoomOut}
                shape="pill"
                size="icon-xs"
                type="button"
                variant="ghost"
              />
            }
          >
            <HugeiconsIcon
              aria-hidden="true"
              icon={MinusSignIcon}
              strokeWidth={2}
            />
          </TooltipTrigger>
          <TooltipContent side="top">
            <span>{labels.zoomOut}</span>
            <Kbd>-</Kbd>
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                aria-label={labels.zoomFit}
                className={cn(
                  CAPSULE_BUTTON_CLASS,
                  "min-w-12 px-2 font-mono text-xs tabular-nums"
                )}
                data-slot="image-lightbox-zoom-readout"
                onClick={onZoomFit}
                shape="pill"
                size="xs"
                type="button"
                variant="ghost"
              />
            }
          >
            {readoutText}
          </TooltipTrigger>
          <TooltipContent side="top">
            <span>{labels.zoomFit}</span>
            <Kbd>0</Kbd>
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                aria-label={labels.zoomIn}
                className={CAPSULE_BUTTON_CLASS}
                data-slot="image-lightbox-zoom-in"
                disabled={isMax}
                onClick={onZoomIn}
                shape="pill"
                size="icon-xs"
                type="button"
                variant="ghost"
              />
            }
          >
            <HugeiconsIcon
              aria-hidden="true"
              icon={PlusSignIcon}
              strokeWidth={2}
            />
          </TooltipTrigger>
          <TooltipContent side="top">
            <span>{labels.zoomIn}</span>
            <Kbd>+</Kbd>
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                aria-pressed={isActualPressed}
                className={cn(
                  CAPSULE_BUTTON_CLASS,
                  "px-2 font-mono text-xs tabular-nums",
                  isActualPressed && "bg-scrim-foreground/15"
                )}
                data-slot="image-lightbox-zoom-actual"
                onClick={onZoomActual}
                shape="pill"
                size="xs"
                type="button"
                variant="ghost"
              />
            }
          >
            {labels.zoomActual}
          </TooltipTrigger>
          <TooltipContent side="top">
            <span>{labels.zoomActual}</span>
            <Kbd>1</Kbd>
          </TooltipContent>
        </Tooltip>

        {totalCount > 1 && (
          <>
            <span
              aria-hidden="true"
              className="bg-scrim-border mx-1 h-3.5 w-px shrink-0"
            />
            <span
              className="text-scrim-foreground/80 px-2 font-mono text-xs tabular-nums select-none"
              data-slot="image-lightbox-counter"
            >
              {labels.imageCounter(activeIndex + 1, totalCount)}
            </span>
          </>
        )}
      </div>
    </div>
  );
};

/**
 * Full-screen, theme-invariant dark-scrim GPU lightbox for inspecting Composer
 * image attachments with cursor-anchored wheel/pinch zoom, bounded drag pan,
 * 1:1 natural pixel scale, wrapping gallery navigation, and deferred focus restore.
 */
export const ComposerImageLightbox = ({
  images,
  index,
  onIndexChange,
  onRemove,
  onCloseRestoreFocus,
  labels,
}: ComposerImageLightboxProps) => {
  const mergedLabels = useMemo<ComposerImageLightboxLabels>(
    () => ({ ...DEFAULT_IMAGE_LIGHTBOX_LABELS, ...labels }),
    [labels]
  );

  const isOpen = index !== null && index >= 0 && index < images.length;
  const activeIndex = isOpen ? index : -1;
  const active = isOpen ? images[activeIndex] : undefined;
  const activeKey =
    active === undefined ? "" : `${String(activeIndex)}:${active.id}`;

  // Tie transform state to the active slot so switching images resets to Fit without flash.
  const [viewState, setViewState] = useState<{
    readonly key: string;
    readonly transform: LightboxTransform;
  }>({ key: activeKey, transform: FIT_TRANSFORM });
  const transform =
    viewState.key === activeKey ? viewState.transform : FIT_TRANSFORM;

  const [measured, setMeasured] = useState<MeasuredDimensions | null>(null);
  const [baseSize, setBaseSize] = useState<MeasuredDimensions | null>(null);
  const [stageEl, setStageEl] = useState<HTMLDivElement | null>(null);

  // Focus the stage rather than a TooltipTrigger button so opening never flashes a tooltip
  // that could swallow the first Escape keypress.
  const stageRef = useRef<HTMLDivElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const transformRef = useRef<LightboxTransform>(FIT_TRANSFORM);
  const dragRef = useRef<DragSession | null>(null);
  const dragMovedRef = useRef(false);
  const lastActiveKeyRef = useRef(activeKey);
  const closingTickRef = useRef(false);

  useEffect(() => {
    if (lastActiveKeyRef.current === activeKey) {
      return;
    }
    lastActiveKeyRef.current = activeKey;
    transformRef.current = FIT_TRANSFORM;
    dragRef.current = null;
    dragMovedRef.current = false;
  }, [activeKey]);

  const setStageRefs = useCallback((node: HTMLDivElement | null) => {
    stageRef.current = node;
    setStageEl(node);
  }, []);

  const applyTransform = useCallback(
    (next: LightboxTransform) => {
      transformRef.current = next;
      setViewState({ key: activeKey, transform: next });
    },
    [activeKey]
  );

  const resetToFit = useCallback(() => {
    transformRef.current = FIT_TRANSFORM;
    setViewState({ key: activeKey, transform: FIT_TRANSFORM });
  }, [activeKey]);

  const { width: displayWidth, height: displayHeight } =
    resolveMeasuredDimension(active, measured);

  const zoomToScaleAtPoint = useCallback(
    (nextScale: number, cursorX?: number, cursorY?: number) => {
      const { current } = transformRef;
      const geometry = measureGeometry(
        stageRef.current,
        imageRef.current,
        current.scale
      );
      const zoomed = zoomAtCursor({
        currentScale: current.scale,
        nextScale,
        currentX: current.x,
        currentY: current.y,
        cursorX: cursorX ?? geometry.centerX,
        cursorY: cursorY ?? geometry.centerY,
        centerX: geometry.centerX,
        centerY: geometry.centerY,
      });
      const clamped = clampLightboxPan({
        x: zoomed.x,
        y: zoomed.y,
        scale: zoomed.scale,
        baseWidth: geometry.baseWidth,
        baseHeight: geometry.baseHeight,
        viewportWidth: geometry.viewportWidth,
        viewportHeight: geometry.viewportHeight,
      });
      applyTransform({ scale: zoomed.scale, x: clamped.x, y: clamped.y });
    },
    [applyTransform]
  );

  const { isWheelZooming, setIsWheelZooming } = useStageWheelZoom({
    stageEl,
    transformRef,
    zoomToScaleAtPoint,
  });

  const handleClose = useCallback(() => {
    if (closingTickRef.current) {
      return;
    }
    closingTickRef.current = true;
    transformRef.current = FIT_TRANSFORM;
    dragRef.current = null;
    dragMovedRef.current = false;
    setIsWheelZooming(false);
    setViewState({ key: "", transform: FIT_TRANSFORM });
    onIndexChange(null);
    // Defer focus restoration until after Base UI finishes closing/unmounting the dialog.
    queueMicrotask(() => {
      closingTickRef.current = false;
      onCloseRestoreFocus?.();
    });
  }, [onCloseRestoreFocus, onIndexChange, setIsWheelZooming]);

  const {
    isDragging,
    handlePointerDown,
    handlePointerMove,
    handlePointerEnd,
    handleStageClick,
  } = useStagePointerPan({
    stageRef,
    imageRef,
    transformRef,
    dragRef,
    dragMovedRef,
    applyTransform,
    onClose: handleClose,
  });

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen) {
        handleClose();
      }
    },
    [handleClose]
  );

  const handlePrevious = useCallback(() => {
    if (images.length <= 1 || activeIndex < 0) {
      return;
    }
    transformRef.current = FIT_TRANSFORM;
    setViewState({ key: "", transform: FIT_TRANSFORM });
    onIndexChange((activeIndex - 1 + images.length) % images.length);
  }, [activeIndex, images.length, onIndexChange]);

  const handleNext = useCallback(() => {
    if (images.length <= 1 || activeIndex < 0) {
      return;
    }
    transformRef.current = FIT_TRANSFORM;
    setViewState({ key: "", transform: FIT_TRANSFORM });
    onIndexChange((activeIndex + 1) % images.length);
  }, [activeIndex, images.length, onIndexChange]);

  const handleRemove = useCallback(() => {
    if (active === undefined || onRemove === undefined) {
      return;
    }
    onRemove(active.id);
    if (images.length <= 1) {
      handleClose();
      return;
    }
    transformRef.current = FIT_TRANSFORM;
    setViewState({ key: "", transform: FIT_TRANSFORM });
    onIndexChange(Math.min(activeIndex, images.length - 2));
  }, [
    active,
    activeIndex,
    handleClose,
    images.length,
    onIndexChange,
    onRemove,
  ]);

  const handleZoomIn = useCallback(() => {
    zoomToScaleAtPoint(transformRef.current.scale * ZOOM_STEP_FACTOR);
  }, [zoomToScaleAtPoint]);

  const handleZoomOut = useCallback(() => {
    zoomToScaleAtPoint(transformRef.current.scale / ZOOM_STEP_FACTOR);
  }, [zoomToScaleAtPoint]);

  const handleZoomActual = useCallback(() => {
    const { current } = transformRef;
    const geometry = measureGeometry(
      stageRef.current,
      imageRef.current,
      current.scale
    );
    if (
      active !== undefined &&
      geometry.baseWidth > 0 &&
      geometry.baseHeight > 0
    ) {
      setBaseSize({
        id: active.id,
        width: geometry.baseWidth,
        height: geometry.baseHeight,
      });
    }
    const actualScale = computeActualPixelScale({
      naturalWidth: displayWidth,
      naturalHeight: displayHeight,
      baseWidth: geometry.baseWidth,
      baseHeight: geometry.baseHeight,
    });
    if (
      actualScale <= MIN_LIGHTBOX_SCALE + SCALE_EPSILON ||
      Math.abs(current.scale - actualScale) <= ACTUAL_SCALE_TOLERANCE
    ) {
      resetToFit();
      return;
    }
    applyTransform({ scale: actualScale, x: 0, y: 0 });
  }, [active, applyTransform, displayHeight, displayWidth, resetToFit]);

  const handleDoubleClick = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      event.stopPropagation();
      if (transformRef.current.scale > DOUBLE_CLICK_RESET_THRESHOLD) {
        resetToFit();
        return;
      }
      zoomToScaleAtPoint(
        DOUBLE_CLICK_TARGET_SCALE,
        event.clientX,
        event.clientY
      );
    },
    [resetToFit, zoomToScaleAtPoint]
  );

  const handleImageLoad = useCallback(
    (event: SyntheticEvent<HTMLImageElement>) => {
      if (active === undefined) {
        return;
      }
      const { naturalWidth, naturalHeight, offsetWidth, offsetHeight } =
        event.currentTarget;
      if (naturalWidth > 0 && naturalHeight > 0) {
        setMeasured({
          id: active.id,
          width: naturalWidth,
          height: naturalHeight,
        });
      }
      if (offsetWidth > 0 && offsetHeight > 0) {
        setBaseSize({
          id: active.id,
          width: offsetWidth,
          height: offsetHeight,
        });
      }
    },
    [active]
  );

  useLightboxShortcuts(isOpen, {
    canStep: images.length > 1,
    onClose: handleClose,
    onPrevious: handlePrevious,
    onNext: handleNext,
    onZoomIn: handleZoomIn,
    onZoomOut: handleZoomOut,
    onZoomFit: resetToFit,
    onZoomActual: handleZoomActual,
  });

  const metadata =
    active === undefined
      ? null
      : resolveMetadata(active, displayWidth, displayHeight);
  const isZoomed = transform.scale > MIN_LIGHTBOX_SCALE + SCALE_EPSILON;
  const isInteracting = isDragging || isWheelZooming;
  const isActualPressed = computeIsActualPressed({
    scale: transform.scale,
    displayWidth,
    displayHeight,
    active,
    baseSize,
  });

  return (
    <Dialog onOpenChange={handleOpenChange} open={isOpen}>
      {active !== undefined && (
        <DialogPortal>
          <DialogPrimitive.Backdrop
            className="fixed inset-0 isolate z-50"
            data-slot="image-lightbox-overlay"
          />
          <DialogPrimitive.Popup
            aria-label={mergedLabels.dialogLabel}
            className="bg-scrim text-scrim-foreground data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0 fixed inset-0 z-50 flex flex-col overflow-hidden duration-120 outline-none"
            data-slot="image-lightbox"
            finalFocus={onCloseRestoreFocus === undefined}
            initialFocus={stageRef}
          >
            <TooltipProvider delay={300}>
              <div
                className={cn(
                  "relative flex size-full touch-none items-center justify-center overflow-hidden outline-none select-none",
                  resolveStageCursor(isDragging, isZoomed)
                )}
                data-scale={transform.scale.toFixed(2)}
                data-slot="image-lightbox-stage"
                data-zoomed={isZoomed ? "true" : "false"}
                onClick={handleStageClick}
                onPointerCancel={handlePointerEnd}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerEnd}
                ref={setStageRefs}
                role="presentation"
                tabIndex={-1}
              >
                <div
                  className={cn(
                    "relative inline-flex origin-center items-center justify-center overflow-hidden rounded-sm shadow-2xl will-change-transform",
                    !isInteracting &&
                      "transition-transform duration-150 ease-out"
                  )}
                  data-slot="image-lightbox-canvas"
                  onDoubleClick={handleDoubleClick}
                  style={{
                    transform: `translate3d(${String(transform.x)}px, ${String(transform.y)}px, 0) scale(${String(transform.scale)})`,
                  }}
                >
                  <img
                    alt={active.filename}
                    className="block max-h-[calc(100dvh-8rem)] max-w-[calc(100vw-6rem)] object-contain select-none"
                    data-slot="image-lightbox-image"
                    draggable={false}
                    onLoad={handleImageLoad}
                    ref={imageRef}
                    src={active.src}
                  />
                </div>
              </div>

              <LightboxTopHud
                filename={active.filename}
                hasRemove={onRemove !== undefined}
                labels={mergedLabels}
                metadata={metadata}
                onClose={handleClose}
                onRemove={handleRemove}
              />

              {images.length > 1 && (
                <LightboxNavArrows
                  labels={mergedLabels}
                  onNext={handleNext}
                  onPrevious={handlePrevious}
                />
              )}

              <LightboxBottomHud
                activeIndex={activeIndex}
                isActualPressed={isActualPressed}
                labels={mergedLabels}
                onZoomActual={handleZoomActual}
                onZoomFit={resetToFit}
                onZoomIn={handleZoomIn}
                onZoomOut={handleZoomOut}
                scale={transform.scale}
                totalCount={images.length}
              />
            </TooltipProvider>
          </DialogPrimitive.Popup>
        </DialogPortal>
      )}
    </Dialog>
  );
};
