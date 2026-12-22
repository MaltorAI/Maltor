import { ScrollArea as ScrollAreaPrimitive } from "@base-ui/react/scroll-area";
import { cn } from "cn";
import * as React from "react";

// @maltor-extension edge-fade-and-viewport-ref: Support Base UI native overflow edge-fade mask and viewportRef forwarding for reusable scrollable shells and streams.
// @maltor-extension inset-focus-ring: Render inset unified focus-ring inside the overflow-hidden ScrollArea root so keyboard focus is never clipped.
interface ScrollAreaProps extends ScrollAreaPrimitive.Root.Props {
  edgeFade?: "none" | "vertical";
  viewportClassName?: string;
  viewportRef?: React.Ref<HTMLDivElement>;
}

function ScrollArea({
  className,
  children,
  edgeFade = "none",
  viewportClassName,
  viewportRef,
  ...props
}: ScrollAreaProps) {
  return (
    <ScrollAreaPrimitive.Root
      data-slot="scroll-area"
      className={cn("relative overflow-hidden", className)}
      {...props}
    >
      <ScrollAreaPrimitive.Viewport
        ref={viewportRef}
        data-edge-fade={edgeFade === "vertical" ? "vertical" : undefined}
        data-focus-ring="inset"
        data-slot="scroll-area-viewport"
        className={cn(
          "focus-ring size-full overscroll-contain rounded-[inherit] transition-[color,box-shadow] outline-none",
          edgeFade === "vertical" ? "scroll-area-edge-fade-y" : undefined,
          viewportClassName
        )}
      >
        {children}
      </ScrollAreaPrimitive.Viewport>
      <ScrollBar />
      <ScrollAreaPrimitive.Corner />
    </ScrollAreaPrimitive.Root>
  );
}

function ScrollBar({
  className,
  orientation = "vertical",
  ...props
}: ScrollAreaPrimitive.Scrollbar.Props) {
  return (
    <ScrollAreaPrimitive.Scrollbar
      data-slot="scroll-area-scrollbar"
      data-orientation={orientation}
      orientation={orientation}
      className={cn(
        "pointer-events-none flex touch-none bg-transparent p-0.5 opacity-0 transition-opacity duration-150 select-none data-horizontal:h-2 data-horizontal:flex-col data-vertical:h-full data-vertical:w-2 data-[hovering]:pointer-events-auto data-[hovering]:opacity-100 data-[scrolling]:pointer-events-auto data-[scrolling]:opacity-100",
        className
      )}
      {...props}
    >
      <ScrollAreaPrimitive.Thumb
        data-slot="scroll-area-thumb"
        className="bg-hairline-strong relative flex-1 rounded-full"
      />
    </ScrollAreaPrimitive.Scrollbar>
  );
}

export { ScrollArea, ScrollBar };
export type { ScrollAreaProps };
