# 依赖与注意事项

Maltor 锁定基线依赖的事实性工程注意事项与升级触发条件。

---

## 1. Drizzle ORM `1.0.0-rc.6`

- **必须精确锁定版本**：`drizzle-orm` 和 `drizzle-kit` 都锁定为 `1.0.0-rc.6`，不带 `^`。
- **为什么不用 `0.45.4`**：`drizzle-orm@0.45.4` 缺少 `drizzle-orm/node-sqlite` 导出。
- **TypeScript 设置**：在 RC 期间保持 `tsconfig.json` 中的 `skipLibCheck: true`，并避免在 Drizzle schema 文件中使用 tsconfig 的 `paths` 别名。
- **升级观察**：一旦 Drizzle `1.0.0` 达到 GA，就重新评估并升级。

---

## 2. oRPC `1.17.x` 与 `@orpc/msw`

- `@orpc/msw` 只存在于 `2.0.0-beta.*`，并会引入 `@orpc/*@2.0.0-beta.*`。
- 将 `@orpc/contract`、`@orpc/server`、`@orpc/client` 和 `@orpc/tanstack-query` 锁定在稳定的 `1.17.x`。
- 在 `apps/web` 的开发 Mock（`import.meta.env.DEV && import.meta.env.VITE_MSW === "true"`）中，使用普通 MSW HTTP 和 `ws.link` 处理器，并用 `@maltor/contract` Zod schema 校验。
- **升级观察**：在 oRPC `2.0` 达到 GA 后重新评估 `@orpc/msw`。

---

## 3. `shadcn/ui`（Base UI，预设配置见 `apps/web/components.json`）

- 通过 `pnpm --filter @maltor/web exec shadcn add <component>`（`shadcn@4.24.1`）添加或更新基础组件；绝不要手写 `apps/web/src/components/ui/*`。
- Base UI 使用 `render` prop（而不是 Radix 的 `asChild`），并使用 Base UI `toast`（`@/components/ui/toast`）而不是 `sonner`。
- 类名合并使用 `cn` 包（经 `@/lib/utils` 重导出），而不是 `clsx` + `tailwind-merge`。
- 为 Vite SPA 构建在 `components.json` 中设置 `"rsc": false`，并保持 `apps/web/src/index.css` 为纯 `oklch(...)`（`pnpm css:check`）。
- 在把任何第三方 `shadcn` registry 代码片段复制到 `apps/web` 之前，先审查一遍。
- 不要把 `cmdk` 或 Radix portal 与 Base UI 的对话框/菜单混用；使用原生 Base UI Command/Combobox/Dialog 基础组件。

---

## 4. 多主机 Web Push（VAPID）

- 单一 PWA 源的 `ServiceWorkerRegistration` 只能绑定**一个** `applicationServerKey`。
- 由于 Maltor 支持同时连接多个 `maltord` 宿主机，多主机 Web Push 需要以下方案之一：
  1. 各 daemon 共享同一组用户 VAPID 密钥。
  2. 外部 webhook 中继（Bark、ntfy、Telegram）。
  3. 指定单一推送宿主机。

---

## 5. 媒体存储与 URL

- 将压缩后的图片存放在 `blobs/<sha256>.webp`。
- 通过按宿主机划分作用域的 HTTP 端点（`/api/blobs/<sha256>`）提供并引用图片。
- 绝不要把 `blob://` 用作持久化 URI scheme。

---

## 6. 本地开发 Daemon 认证（`runtime.json`）

- 在开发模式下，`maltord` 将其绑定的端口和随机会话 token 写入 `~/.maltor-dev/runtime.json`，权限为 `0600`。
- `apps/desktop` 在开发模式下读取 `~/.maltor-dev/runtime.json`，这样它的认证方式与生产环境一致，无需硬编码密钥。

---

## 7. Electron `utilityProcess` CI 门禁

- Electron `45.x` 内置 Node `24.23`（支持 `node:sqlite`），且 `node-pty@1.1.0` 使用 N-API。
- 即使 ABI 稳定，CI 仍必须在 macOS、Windows 和 Linux 上使用真实 Electron 二进制执行 Playwright `_electron.launch()`，以验证运行时一致性。
