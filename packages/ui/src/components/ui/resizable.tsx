"use client";

import { cn } from "cn";
import * as ResizablePrimitive from "react-resizable-panels";

function ResizablePanelGroup({
  className,
  ...props
}: ResizablePrimitive.GroupProps) {
  return (
    <ResizablePrimitive.Group
      data-slot="resizable-panel-group"
      className={cn(
        "flex size-full aria-[orientation=vertical]:flex-col",
        className
      )}
      {...props}
    />
  );
}

function ResizablePanel({ ...props }: ResizablePrimitive.PanelProps) {
  return <ResizablePrimitive.Panel data-slot="resizable-panel" {...props} />;
}

// @maltor-extension expanded-hit-target: Expand the 1px separator hairline hit target from 4px to 10px (centered on both axes) with hover/active token feedback.
// @maltor-extension seamless-handle-appearance: Support transparent inset hover-only handle for Γ-frame rounded workspace edges.
function ResizableHandle({
  appearance = "hairline",
  withHandle,
  className,
  ...props
}: ResizableHandleProps) {
  const isSeamless = appearance === "seamless";

  return (
    <ResizablePrimitive.Separator
      data-appearance={appearance}
      data-slot="resizable-handle"
      className={cn(
        isSeamless
          ? "focus-visible:before:bg-ring data-[separator=hover]:before:bg-hairline-strong data-[separator=active]:before:bg-ring relative flex w-px items-center justify-center bg-transparent before:pointer-events-none before:absolute before:top-3 before:bottom-4.5 before:left-1/2 before:w-px before:-translate-x-1/2 before:rounded-full before:bg-transparent before:transition-colors after:absolute after:top-3 after:bottom-4.5 after:left-1/2 after:w-2.5 after:-translate-x-1/2 focus-visible:outline-hidden"
          : "bg-border ring-offset-background focus-visible:ring-ring data-[separator=hover]:bg-hairline-strong data-[separator=active]:bg-ring relative flex w-px items-center justify-center transition-colors after:absolute after:inset-y-0 after:left-1/2 after:w-2.5 after:-translate-x-1/2 focus-visible:ring-1 focus-visible:outline-hidden aria-[orientation=horizontal]:h-px aria-[orientation=horizontal]:w-full aria-[orientation=horizontal]:after:inset-x-0 aria-[orientation=horizontal]:after:top-1/2 aria-[orientation=horizontal]:after:bottom-auto aria-[orientation=horizontal]:after:left-0 aria-[orientation=horizontal]:after:h-2.5 aria-[orientation=horizontal]:after:w-full aria-[orientation=horizontal]:after:translate-x-0 aria-[orientation=horizontal]:after:-translate-y-1/2 [&[aria-orientation=horizontal]>div]:rotate-90",
        className
      )}
      {...props}
    >
      {withHandle && (
        <div className="bg-border z-10 flex h-6 w-1 shrink-0 rounded-lg" />
      )}
    </ResizablePrimitive.Separator>
  );
}

// @maltor-extension imperative-ref-exports: Re-export usePanelRef, useGroupRef, and imperative handle/size types so L4 layouts never import react-resizable-panels directly.
const { useGroupRef, usePanelRef } = ResizablePrimitive;

type GroupImperativeHandle = ResizablePrimitive.GroupImperativeHandle;
type PanelImperativeHandle = ResizablePrimitive.PanelImperativeHandle;
type PanelSize = ResizablePrimitive.PanelSize;
type ResizableGroupProps = ResizablePrimitive.GroupProps;
type ResizableHandleProps = ResizablePrimitive.SeparatorProps & {
  appearance?: "hairline" | "seamless";
  withHandle?: boolean;
};
type ResizableLayout = ResizablePrimitive.Layout;
type ResizablePanelProps = ResizablePrimitive.PanelProps;

export {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  useGroupRef,
  usePanelRef,
};
export type {
  GroupImperativeHandle,
  PanelImperativeHandle,
  PanelSize,
  ResizableGroupProps,
  ResizableHandleProps,
  ResizableLayout,
  ResizablePanelProps,
};
