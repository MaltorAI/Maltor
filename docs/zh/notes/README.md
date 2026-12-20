# 工程笔记

Maltor 的已知维护关注清单与依赖升级触发条件——记录随着上游依赖演进、我们已明确知道后续需要复核与升级的限制与注意事项。

## 目录

- [node-pty-and-packaging.md](./node-pty-and-packaging.md) — `node-pty@1.1.0` 预编译产物限制、Linux 安装脚本要求、Windows ConPTY 与 `1.2.0-beta` 的差异、N-API 与 Electron 打包，以及 `pnpm deploy` + `electron-builder` 规则。
- [dependencies-and-caveats.md](./dependencies-and-caveats.md) — Drizzle `1.0.0-rc.6` 锁定、oRPC `1.17.x` 与 `@orpc/msw`、`shadcn/ui` Base UI（`render` prop，当前预设见 `apps/web/components.json`）、多主机 Web Push 的 VAPID 约束、媒体 `blobs/<sha256>.webp` URL、开发 `runtime.json`，以及 Electron CI 一致性门禁。
