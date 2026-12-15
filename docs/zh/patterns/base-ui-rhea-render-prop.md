# Base UI（`base-rhea`）的 `render` Prop

## 何时使用

- 在 `apps/web/src/components/ui/` 下新增或修改基础组件。
- 在 Base UI 基础组件上组合图标、链接或触发器。
- 把第三方 `shadcn` 代码片段复制到 `apps/web` 之前做审查。

## 经核实的模式

`apps/web/components.json` 固定了 Base UI 风格与 SPA 输出：

```json
{
  "style": "base-rhea",
  "rsc": false,
  "tsx": true,
  "iconLibrary": "lucide"
}
```

`"rsc": false` 对应 Vite SPA 构建；生成的组件假定运行在纯客户端产物中。Base UI 用 `render` prop 取代 Radix 的 `asChild`，它接受一个元素或渲染函数：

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

`apps/web/src/components/ui/dialog.tsx` 直接重新导出 `BaseDialog.Root`、`.Trigger` 和 `.Close`，并在 `DialogContent` 中包装 `Portal` + `Backdrop` + `Popup`。变体表保持封闭，并用显式联合类型约束：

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

输入框在移动端使用 `text-base`，在 `md:` 及以上切换为 `md:text-sm`，并保留 `focus-visible:outline-2 focus-visible:outline-offset-2` 焦点环。

## 要避免的坑

- 不要传 `asChild`；这是 Radix 的 API，Base UI 不会读取。
- 不要传开放的 `Record<string, string>` 变体表或未定义的键；`outtrue/closed-variants` 会拒绝。
- 不要在 `src/components/ui/**` 之外导入 `@base-ui/react/*`；`outtrue/wrapped-libraries` 强制由封装组件持有依赖。
- 不要去掉 `focus-visible:outline-*` 焦点环（`outtrue/visible-focus`），也不要在输入框上保留 `text-base` 以外的字号（`outtrue/input-16px-on-mobile`）。
- 传给基础组件的 `className` 只保留布局类；视觉样式属于组件变体（`outtrue/layout-only-classname`）。
- 绝不要安装 `cmdk`，也不要把 Radix portal 与 Base UI Dialog/Menu/Command 混用。
