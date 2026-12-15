import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

export const Dialog = BaseDialog.Root;
export const DialogTrigger = BaseDialog.Trigger;
export const DialogClose = BaseDialog.Close;

export interface DialogContentProps extends Omit<
  ComponentProps<typeof BaseDialog.Popup>,
  "className"
> {
  className?: string;
}

export const DialogContent = ({
  className,
  children,
  ...props
}: DialogContentProps) => (
  <BaseDialog.Portal>
    <BaseDialog.Backdrop className="bg-foreground/40 fixed inset-0 z-40 backdrop-blur-xs" />
    <BaseDialog.Popup
      className={cn(
        "border-border bg-popover text-popover-foreground focus-visible:outline-ring fixed top-1/2 left-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-lg border p-5 shadow-lg focus-visible:outline-2 focus-visible:outline-solid",
        className
      )}
      {...props}
    >
      {children}
    </BaseDialog.Popup>
  </BaseDialog.Portal>
);

export type DialogHeaderProps = ComponentProps<"div">;

export const DialogHeader = ({ className, ...props }: DialogHeaderProps) => (
  <div className={cn("flex flex-col gap-1.5 pb-3", className)} {...props} />
);

export type DialogFooterProps = ComponentProps<"div">;

export const DialogFooter = ({ className, ...props }: DialogFooterProps) => (
  <div
    className={cn(
      "flex flex-wrap items-center justify-end gap-2 pt-4",
      className
    )}
    {...props}
  />
);

export interface DialogTitleProps extends Omit<
  ComponentProps<typeof BaseDialog.Title>,
  "className"
> {
  className?: string;
}

export const DialogTitle = ({ className, ...props }: DialogTitleProps) => (
  <BaseDialog.Title
    className={cn("text-popover-foreground text-base font-semibold", className)}
    {...props}
  />
);

export interface DialogDescriptionProps extends Omit<
  ComponentProps<typeof BaseDialog.Description>,
  "className"
> {
  className?: string;
}

export const DialogDescription = ({
  className,
  ...props
}: DialogDescriptionProps) => (
  <BaseDialog.Description
    className={cn("text-muted-foreground text-xs", className)}
    {...props}
  />
);
