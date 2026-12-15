# Base UI (`base-rhea`) `render` Prop

## When to use

- Adding or editing primitives under `apps/web/src/components/ui/`.
- Composing an icon, link, or trigger onto a Base UI primitive.
- Auditing a third-party `shadcn` snippet before copying it into `apps/web`.

## Verified pattern

`apps/web/components.json` pins the Base UI flavor and SPA output:

```json
{
  "style": "base-rhea",
  "rsc": false,
  "tsx": true,
  "iconLibrary": "lucide"
}
```

`"rsc": false` matches the Vite SPA build; generated primitives assume a client-only bundle. Base UI replaces Radix `asChild` with a `render` prop that accepts an element or render function:

```tsx
<BaseDialog.Root>
  <BaseDialog.Trigger render={<Button variant="destructive" />}>
    Delete run
  </BaseDialog.Trigger>
  <BaseDialog.Portal>
    <BaseDialog.Backdrop className="bg-foreground/40 fixed inset-0 z-40 backdrop-blur-xs" />
    <BaseDialog.Popup className="border-border bg-popover text-popover-foreground fixed top-1/2 left-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-lg border p-5 shadow-lg">
      <BaseDialog.Title>Delete run?</BaseDialog.Title>
    </BaseDialog.Popup>
  </BaseDialog.Portal>
</BaseDialog.Root>
```

`apps/web/src/components/ui/dialog.tsx` re-exports `BaseDialog.Root`, `.Trigger`, and `.Close` directly, and wraps `Portal` + `Backdrop` + `Popup` in `DialogContent`. Variant tables stay closed and typed with explicit unions:

```tsx
export const buttonVariants = cva(
  "focus-visible:outline-ring inline-flex focus-visible:outline-2 focus-visible:outline-offset-2 ...",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/90",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        outline:
          "border-border bg-card text-foreground hover:bg-accent hover:text-accent-foreground border",
        ghost: "text-foreground hover:bg-accent hover:text-accent-foreground",
        destructive:
          "bg-destructive text-destructive-foreground hover:bg-destructive/90",
      },
      size: {
        default: "h-9 px-3.5 py-2",
        sm: "h-8 px-2.5 text-xs",
        lg: "h-10 px-5",
        icon: "size-9 p-0",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  }
);
export type ButtonVariant =
  | "default"
  | "secondary"
  | "outline"
  | "ghost"
  | "destructive";
export type ButtonSize = "default" | "sm" | "lg" | "icon";
```

Inputs keep `text-base` on mobile and switch to `md:text-sm`, with `focus-visible:outline-2 focus-visible:outline-offset-2` rings.

## Pitfalls to avoid

- Do not pass `asChild`; it is a Radix API that Base UI does not read.
- Do not pass open `Record<string, string>` variant maps or undefined keys; `outtrue/closed-variants` rejects them.
- Do not import `@base-ui/react/*` outside `src/components/ui/**`; `outtrue/wrapped-libraries` enforces wrapper ownership.
- Do not drop `focus-visible:outline-*` rings (`outtrue/visible-focus`) or keep `text-base` on inputs (`outtrue/input-16px-on-mobile`).
- Keep `className` passed to primitives layout-only; visual styling belongs in the primitive variant (`outtrue/layout-only-classname`).
- Never install `cmdk` or mix Radix portals with Base UI Dialog/Menu/Command.
