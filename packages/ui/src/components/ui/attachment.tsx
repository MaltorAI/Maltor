import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { Button } from "@maltor/ui/components/ui/button";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import * as React from "react";

const attachmentVariants = cva(
  "group/attachment bg-card text-card-foreground has-[>[data-slot=attachment-trigger]]:hover:bg-foreground/[0.04] data-[state=error]:border-destructive/35 relative flex w-fit max-w-full min-w-0 shrink-0 rounded-(--attachment-radius-resolved) border transition-colors [--attachment-inset:1px] [--attachment-radius-resolved:var(--attachment-radius,var(--radius-xl))] data-[state=idle]:border-dashed",
  {
    variants: {
      size: {
        default:
          "max-w-80 gap-2 text-sm has-data-[slot=attachment-content]:px-2.5 has-data-[slot=attachment-content]:py-2 has-data-[slot=attachment-media]:p-2 has-data-[slot=attachment-media]:[--attachment-inset:calc(var(--spacing)*2+1px)]",
        sm: "h-11 max-w-72 gap-2 px-2.5 text-xs has-data-[slot=attachment-media]:py-1 has-data-[slot=attachment-media]:ps-1.5 has-data-[slot=attachment-media]:pe-2 has-data-[slot=attachment-media]:[--attachment-inset:calc(var(--spacing)*1.5+1px)]",
        xs: "max-w-48 gap-1.5 text-xs [--attachment-radius-resolved:var(--attachment-xs-radius,var(--radius-lg))] has-data-[slot=attachment-content]:px-1.5 has-data-[slot=attachment-content]:py-1 has-data-[slot=attachment-media]:p-1 has-data-[slot=attachment-media]:[--attachment-inset:calc(var(--spacing)+1px)]",
      },
      orientation: {
        horizontal: "flex-nowrap items-center",
        vertical: "w-24 flex-col has-data-[slot=attachment-content]:w-30",
      },
    },
    defaultVariants: {
      size: "default",
      orientation: "horizontal",
    },
  }
);

const clampProgress = (progress: number): number =>
  Number.isFinite(progress) ? Math.min(100, Math.max(0, progress)) : 0;

function Attachment({
  className,
  state = "done",
  size = "default",
  orientation = "horizontal",
  progress,
  children,
  ...props
}: React.ComponentProps<"div"> &
  VariantProps<typeof attachmentVariants> & {
    state?: "idle" | "uploading" | "processing" | "error" | "done";
    progress?: number | undefined;
  }) {
  const uploadProgress =
    state === "uploading" && progress !== undefined
      ? clampProgress(progress)
      : null;

  return (
    <div
      data-slot="attachment"
      data-state={state}
      data-size={size}
      data-orientation={orientation}
      className={cn(attachmentVariants({ size, orientation }), className)}
      {...props}
    >
      {children}
      {uploadProgress === null ? null : (
        <span
          aria-label="Upload progress"
          aria-valuemax={100}
          aria-valuemin={0}
          aria-valuenow={Math.round(uploadProgress)}
          className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]"
          data-slot="attachment-progress"
          role="progressbar"
        >
          {/* Inset horizontally so the flat bar stays clear of rounded bottom corner arcs. */}
          <span
            className="bg-primary absolute inset-x-[min(0.75rem,var(--attachment-radius-resolved))] bottom-0 h-0.5 origin-left rounded-full transition-transform duration-150 ease-out"
            style={{ transform: `scaleX(${uploadProgress / 100})` }}
          />
        </span>
      )}
    </div>
  );
}

const attachmentMediaVariants = cva(
  "bg-muted text-foreground group-data-[state=error]/attachment:bg-destructive/10 group-data-[state=error]/attachment:text-destructive relative flex aspect-square w-10 shrink-0 items-center justify-center overflow-hidden rounded-[max(0.25rem,calc(var(--attachment-radius-resolved)-var(--attachment-inset)))] group-data-[orientation=vertical]/attachment:w-full group-data-[size=sm]/attachment:w-8 group-data-[size=xs]/attachment:w-6 group-data-[orientation=vertical]/attachment:*:data-[slot=spinner]:size-6! [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 group-data-[orientation=vertical]/attachment:[&_svg:not([class*='size-'])]:size-6 group-data-[size=xs]/attachment:[&_svg:not([class*='size-'])]:size-3.5",
  {
    variants: {
      variant: {
        icon: "",
        image:
          "opacity-60 group-data-[state=done]/attachment:opacity-100 group-data-[state=idle]/attachment:opacity-100 *:[img]:aspect-square *:[img]:w-full *:[img]:object-cover",
      },
    },
    defaultVariants: {
      variant: "icon",
    },
  }
);

function AttachmentMedia({
  className,
  variant = "icon",
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof attachmentMediaVariants>) {
  return (
    <div
      data-slot="attachment-media"
      data-variant={variant}
      className={cn(attachmentMediaVariants({ variant }), className)}
      {...props}
    />
  );
}

function AttachmentContent({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="attachment-content"
      className={cn(
        "max-w-full min-w-0 flex-1 leading-tight group-data-[orientation=vertical]/attachment:px-1",
        className
      )}
      {...props}
    />
  );
}

function AttachmentTitle({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="attachment-title"
      className={cn(
        "group-data-[state=processing]/attachment:shimmer group-data-[state=uploading]/attachment:shimmer block max-w-full min-w-0 truncate leading-tight font-medium",
        className
      )}
      {...props}
    />
  );
}

function AttachmentDescription({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="attachment-description"
      className={cn(
        "text-muted-foreground group-data-[state=error]/attachment:text-destructive/80 mt-0.5 block max-w-full min-w-0 truncate text-xs leading-tight",
        className
      )}
      {...props}
    />
  );
}

function AttachmentActions({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="attachment-actions"
      className={cn(
        "relative z-20 flex shrink-0 items-center pe-0.5 group-data-[orientation=vertical]/attachment:absolute group-data-[orientation=vertical]/attachment:top-3 group-data-[orientation=vertical]/attachment:right-3 group-data-[orientation=vertical]/attachment:gap-1 group-data-[orientation=vertical]/attachment:pe-0",
        className
      )}
      {...props}
    />
  );
}

function AttachmentAction({
  className,
  variant,
  size = "icon-xs",
  ...props
}: React.ComponentProps<typeof Button>) {
  return (
    <Button
      data-slot="attachment-action"
      variant={variant ?? "ghost"}
      size={size}
      className={cn(
        "text-muted-foreground hover:bg-foreground/[0.08] hover:text-foreground cursor-default rounded-full",
        className
      )}
      {...props}
    />
  );
}

function AttachmentTrigger({
  className,
  render,
  type,
  ...props
}: useRender.ComponentProps<"button">) {
  return useRender({
    defaultTagName: "button",
    props: mergeProps<"button">(
      {
        type: render ? type : (type ?? "button"),
        className: cn(
          "absolute inset-0 z-10 cursor-default rounded-[inherit] outline-none",
          className
        ),
      },
      props
    ),
    render,
    state: {
      slot: "attachment-trigger",
    },
  });
}

function AttachmentGroup({
  className,
  layout = "wrap",
  ...props
}: React.ComponentProps<"div"> & {
  layout?: "wrap" | "scroll";
}) {
  return (
    <div
      data-layout={layout}
      data-slot="attachment-group"
      className={cn(
        layout === "wrap"
          ? "flex max-h-28 min-w-0 flex-wrap items-center gap-1.5 overflow-y-auto overscroll-contain py-0.5"
          : "flex min-w-0 snap-x snap-mandatory scroll-px-1 items-center gap-2 overflow-x-auto overscroll-x-contain py-0.5 *:data-[slot=attachment]:flex-none *:data-[slot=attachment]:snap-start",
        className
      )}
      {...props}
    />
  );
}

export {
  Attachment,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentContent,
  AttachmentTitle,
  AttachmentDescription,
  AttachmentActions,
  AttachmentAction,
  AttachmentTrigger,
};
