# Base UI（`base-rhea`）的 `render` Prop

## 何时使用

- 在 `apps/web/src/components/ui/` 下新增或更新基础组件。
- 在 Base UI 基础组件上组合图标、链接或触发器。
- 把第三方 `shadcn` 代码片段复制到 `apps/web` 之前做审查。

## 经核实的模式

`apps/web/components.json` 固定了官方 `shadcn`（`4.24.1`）的 Base UI `base-rhea` 预设与 Vite SPA 输出：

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

绝不要手写 `apps/web/src/components/ui/` 下的基础组件。始终通过本地 `shadcn` CLI 安装或更新：

```bash
pnpm --filter @maltor/web exec shadcn add <component>
```

`"rsc": false` 对应 Vite SPA 构建；生成的组件假定运行在纯客户端产物中，并通过 `cn`（`"cn"` 包，经 `@/lib/utils` 重导出）合并类名。Base UI 用 `render` prop 取代 Radix 的 `asChild`，它接受一个元素或渲染函数：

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

生成的 `apps/web/src/components/ui/dialog.tsx` 封装了 `@base-ui/react/dialog`（`Dialog`、`DialogTrigger`、`DialogClose`、`DialogContent`、`DialogHeader`、`DialogFooter`、`DialogTitle`、`DialogDescription`）。通知提示使用 Base UI `toast`（`apps/web/src/components/ui/toast.tsx`），不使用 `sonner`：

```tsx
// 在 apps/web/src/app.tsx 中挂载一次
<Toaster>{children}</Toaster>;

// 在 pages 或 features 中任意位置触发
toast.add({
  title: "Echo completed",
  type: "success",
});
```

表单控件使用 `FieldGroup`、`Field`、`FieldLabel` 与 `FieldDescription` 组合，按钮内图标声明 `data-icon="inline-start"` 或 `data-icon="inline-end"` 以保持一致间距。输入框在移动端保持 `text-base`，在 `md:` 及以上切换为 `md:text-sm`。

`apps/web/src/index.css` 中的颜色 token 使用纯 `oklch(...)` 值和语义化 CSS 变量（禁止十六进制、`rgb()`、`rgba()`、`hsl()`、`hsla()`、`hwb()`、`lab()`、`lch()`），由 `pnpm css:check` 强制校验。

## 要避免的坑

- 绝不要手写 `apps/web/src/components/ui/` 下的文件；始终使用 `pnpm --filter @maltor/web exec shadcn add <component>`。
- 不要传 `asChild`；这是 Radix 的 API，Base UI 不会读取。
- 不要在 `src/components/ui/**` 之外导入 `@base-ui/react/*`（`outtrue/wrapped-libraries`），并保持 `src/components/ui/**` 与业务领域解耦（禁止导入 `@maltor/contract`、`@/features/**`、`@/pages/**`、`@/components/layout/**`、`@/i18n/**`、`@/mocks/**`、`@/hooks/**` 或应用级 `@/lib/*` store）。
- 不要在 `src/components/ui/**` 之外使用原始 Tailwind 调色板类（如 `bg-red-500`、`text-slate-400`；`outtrue/semantic-tokens-only`）或 `dark:*` 颜色覆盖（`outtrue/no-theme-overrides`）。
- 不要传开放的 `Record<string, string>` 变体表或未定义的键（`outtrue/closed-variants`）。
- 不要去掉 `focus-visible` 焦点环（`outtrue/visible-focus`），也不要去掉输入框在移动端的 `text-base` 字号（`outtrue/input-16px-on-mobile`）。
- 传给基础组件的 `className` 只保留布局类；视觉样式属于组件变体（`outtrue/layout-only-classname`）。
- 绝不要安装 `sonner`、`clsx`、`tailwind-merge` 或 `cmdk`，也不要把 Radix portal 与 Base UI Dialog/Menu/Command 混用。
