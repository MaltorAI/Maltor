# Base UI (`base-rhea`) `render` Prop

## When to use

- Adding or updating primitives under `apps/web/src/components/ui/`.
- Composing an icon, link, or trigger onto a Base UI primitive.
- Auditing a third-party `shadcn` snippet before copying it into `apps/web`.

## Verified pattern

`apps/web/components.json` pins the official `shadcn` (`4.24.1`) Base UI `base-rhea` preset and Vite SPA output:

```json
{
  "$schema": "https://ui.shadcn.com/schema.json",
  "style": "base-rhea",
  "rsc": false,
  "tsx": true,
  "tailwind": {
    "config": "",
    "css": "src/index.css",
    "baseColor": "neutral",
    "cssVariables": true,
    "prefix": ""
  },
  "iconLibrary": "lucide",
  "aliases": {
    "components": "@/components",
    "utils": "@/lib/utils",
    "ui": "@/components/ui",
    "lib": "@/lib",
    "hooks": "@/hooks"
  }
}
```

Never hand-write primitives under `apps/web/src/components/ui/`. Always install or update them with the local `shadcn` CLI:

```bash
pnpm --filter @maltor/web exec shadcn add <component>
```

`"rsc": false` matches the Vite SPA build; generated primitives assume a client-only bundle and merge classes via `cn` (`"cn"` package, re-exported by `@/lib/utils`). Base UI replaces Radix `asChild` with a `render` prop that accepts an element or render function:

```tsx
<Dialog>
  <DialogTrigger render={<Button variant="destructive" />}>
    Delete run
  </DialogTrigger>
  <DialogContent>
    <DialogHeader>
      <DialogTitle>Delete run?</DialogTitle>
      <DialogDescription>This action cannot be undone.</DialogDescription>
    </DialogHeader>
  </DialogContent>
</Dialog>
```

Generated `apps/web/src/components/ui/dialog.tsx` wraps `@base-ui/react/dialog` (`Dialog`, `DialogTrigger`, `DialogClose`, `DialogContent`, `DialogHeader`, `DialogFooter`, `DialogTitle`, `DialogDescription`). Notifications use Base UI `toast` (`apps/web/src/components/ui/toast.tsx`), never `sonner`:

```tsx
// Mount once in apps/web/src/app.tsx
<Toaster>{children}</Toaster>;

// Trigger anywhere in pages or features
toast.add({
  title: "Echo completed",
  type: "success",
});
```

Form controls compose with `FieldGroup`, `Field`, `FieldLabel`, and `FieldDescription`, and button icons declare `data-icon="inline-start"` or `data-icon="inline-end"` for consistent spacing. Inputs keep `text-base` on mobile and switch to `md:text-sm`.

Color tokens in `apps/web/src/index.css` use pure `oklch(...)` values and semantic CSS variables (no hex, `rgb()`, `rgba()`, `hsl()`, `hsla()`, `hwb()`, `lab()`, or `lch()`), verified by `pnpm css:check`.

## Pitfalls to avoid

- Never hand-write files in `apps/web/src/components/ui/`; always use `pnpm --filter @maltor/web exec shadcn add <component>`.
- Do not pass `asChild`; it is a Radix API that Base UI does not read.
- Do not import `@base-ui/react/*` outside `src/components/ui/**` (`outtrue/wrapped-libraries`), and keep `src/components/ui/**` domain-agnostic (zero imports of `@maltor/contract`, `@/features/**`, `@/pages/**`, `@/components/layout/**`, `@/i18n/**`, `@/mocks/**`, `@/hooks/**`, or app-level `@/lib/*` stores).
- Do not use raw Tailwind palette utilities (`bg-red-500`, `text-slate-400`; `outtrue/semantic-tokens-only`) or `dark:*` color overrides (`outtrue/no-theme-overrides`) outside `src/components/ui/**`.
- Do not pass open `Record<string, string>` variant maps or undefined keys (`outtrue/closed-variants`).
- Do not drop `focus-visible` focus rings (`outtrue/visible-focus`) or mobile `text-base` sizing on inputs (`outtrue/input-16px-on-mobile`).
- Keep `className` passed to primitives layout-only; visual styling belongs in the primitive variant (`outtrue/layout-only-classname`).
- Never install `sonner`, `clsx`, `tailwind-merge`, or `cmdk`, and never mix Radix portals with Base UI Dialog/Menu/Command.
