import type {
  CSSProperties,
  KeyboardEventHandler,
  PointerEventHandler,
} from "react";
import { useEffect, useRef, useState } from "react";

import { cn } from "../lib/utils";

const SIDEBAR_STEP_PX = 8;
const PANE_STEP_PX = 16;

export interface PaneResizerProps {
  readonly axis: "vertical" | "horizontal";
  readonly size: number;
  readonly minSize: number;
  readonly maxSize?: number;
  readonly getMaxSize?: () => number;
  readonly defaultSize: number;
  readonly direction?: 1 | -1;
  readonly label: string;
  readonly slot: string;
  readonly visible?: boolean;
  readonly variant?: "sidebar" | "pane";
  readonly style?: CSSProperties;
  readonly onSizeChange: (nextSize: number) => void;
}

const setGlobalResizing = (active: boolean): void => {
  if (typeof document === "undefined") {
    return;
  }
  if (active) {
    document.documentElement.dataset.resizing = "true";
  } else {
    delete document.documentElement.dataset.resizing;
  }
};

/**
 * Shared accessible pointer/keyboard splitter for sidebar and workspace pane seams.
 * Locks `document.documentElement.dataset.resizing` while dragging and always clears it on exit.
 */
export const PaneResizer = ({
  axis,
  size,
  minSize,
  maxSize,
  getMaxSize,
  defaultSize,
  direction = 1,
  label,
  slot,
  visible = true,
  variant = "pane",
  style,
  onSizeChange,
}: PaneResizerProps) => {
  const [dragging, setDragging] = useState(false);
  const cleanupRef = useRef<(() => void) | null>(null);
  const stepPx = variant === "sidebar" ? SIDEBAR_STEP_PX : PANE_STEP_PX;

  const resolveMaxSize = (): number => {
    if (getMaxSize !== undefined) {
      return getMaxSize();
    }
    return maxSize ?? Math.max(minSize, defaultSize);
  };

  useEffect(
    () => () => {
      cleanupRef.current?.();
    },
    []
  );

  const handlePointerDown: PointerEventHandler<HTMLDivElement> = (event) => {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    const startCoord = axis === "vertical" ? event.clientX : event.clientY;
    const startSize = size;
    setDragging(true);
    setGlobalResizing(true);
    const handleMove = (moveEvent: PointerEvent): void => {
      const coord = axis === "vertical" ? moveEvent.clientX : moveEvent.clientY;
      onSizeChange(startSize + (coord - startCoord) * direction);
    };
    const cleanup = (): void => {
      setDragging(false);
      setGlobalResizing(false);
      globalThis.window.removeEventListener("pointermove", handleMove);
      globalThis.window.removeEventListener("pointerup", cleanup);
      globalThis.window.removeEventListener("pointercancel", cleanup);
      cleanupRef.current = null;
    };
    cleanupRef.current = cleanup;
    globalThis.window.addEventListener("pointermove", handleMove);
    globalThis.window.addEventListener("pointerup", cleanup);
    globalThis.window.addEventListener("pointercancel", cleanup);
  };

  const handleKeyDown: KeyboardEventHandler<HTMLDivElement> = (event) => {
    const decKey = axis === "vertical" ? "ArrowLeft" : "ArrowUp";
    const incKey = axis === "vertical" ? "ArrowRight" : "ArrowDown";
    const keyMap: Record<string, number> = {
      "0": defaultSize,
      [decKey]: size - stepPx * direction,
      [incKey]: size + stepPx * direction,
      End: resolveMaxSize(),
      Enter: defaultSize,
      Home: minSize,
    };
    const next = keyMap[event.key];
    if (next !== undefined) {
      event.preventDefault();
      onSizeChange(next);
    }
  };

  return (
    <div
      aria-hidden={visible ? undefined : "true"}
      aria-label={`${label} (${size}px)`}
      aria-orientation={axis}
      aria-valuemax={maxSize ?? resolveMaxSize()}
      aria-valuemin={minSize}
      aria-valuenow={size}
      className={cn(
        variant === "sidebar"
          ? "group absolute inset-y-0 -right-1 z-20 flex w-2 cursor-col-resize justify-center border-0 bg-transparent p-0 select-none"
          : cn(
              "group bg-border hover:bg-primary relative z-10 flex items-center justify-center border-0 p-0 transition-colors select-none",
              axis === "vertical"
                ? "cursor-col-resize after:absolute after:inset-y-0 after:left-1/2 after:w-2.5 after:-translate-x-1/2"
                : "cursor-row-resize after:absolute after:inset-x-0 after:top-1/2 after:h-2.5 after:-translate-y-1/2",
              dragging ? "bg-primary" : undefined
            ),
        visible ? undefined : "hidden"
      )}
      data-dragging={String(dragging)}
      data-orientation={axis}
      data-slot={slot}
      data-tauri-drag-region="false"
      data-value={size}
      onDoubleClick={() => {
        onSizeChange(defaultSize);
      }}
      onKeyDown={handleKeyDown}
      onPointerDown={handlePointerDown}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Splitter renders a centered hairline indicator, which <hr> void elements cannot host.
      role="separator"
      style={visible ? style : undefined}
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- WAI-ARIA Window Splitter pattern requires keyboard focus on the separator.
      tabIndex={visible ? 0 : -1}
    >
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none shrink-0 transition-[width,height,background-color]",
          axis === "vertical"
            ? cn(
                "h-full",
                dragging
                  ? "bg-primary w-[1.5px]"
                  : "group-hover:bg-primary w-[var(--hairline)] bg-transparent group-hover:w-[1.5px]"
              )
            : cn(
                "w-full",
                dragging
                  ? "bg-primary h-[1.5px]"
                  : "group-hover:bg-primary h-[var(--hairline)] bg-transparent group-hover:h-[1.5px]"
              )
        )}
      />
    </div>
  );
};
