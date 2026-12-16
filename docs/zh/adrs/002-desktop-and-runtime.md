# ADR 002：桌面壳与 Node 24 运行时

- **状态**：已接受

## 背景

Maltor 的 `maltord` 运行时在 macOS、Windows 和 Linux 上都需要 `node:sqlite`、ACP 子进程编排、Git worktree 和 `node-pty` 终端。桌面客户端必须打包 Web UI 并管理本地 `maltord` 实例，同时不能重复实现业务逻辑，也不能维护两套 SQLite/进程管理层。

## 决策

1. **选择 Electron 45 而非 Tauri v2**：使用 Electron `45.x`（内置 Node `24.23`）而不是 Tauri v2，让桌面端与无头 daemon 共享同一套 Node 24 + TypeScript 运行时。
2. **生产环境通过 `utilityProcess.fork()` 运行本地 `maltord`**：避免在桌面安装包中再打包一个独立的 Node 二进制。开发环境下，Electron 通过 `~/.maltor-dev/runtime.json` 连接外部 watch 的 Node 24 daemon。
3. **要求真实的 Electron CI 门禁**：CI 在 macOS、Windows 和 Linux 上针对真实 Electron 二进制运行 Playwright `_electron.launch()`，验证 `node:sqlite`、`node-pty` 和 `utilityProcess` 的一致性。
4. **单一 C++ 原生模块规则**：只允许 `node-pty@1.1.0` 作为 C++ 原生插件（N-API）。拒绝其他原生插件（`better-sqlite3`、Win32 FFI 等）。
5. **用 `pnpm deploy` 暂存生产依赖**：在 `electron-builder` 打包之前运行 `pnpm --filter @maltor/desktop --prod deploy`，生成干净的 `node_modules` 目录树。

## 影响

- 同一份代码（`apps/daemon`）在远程 Linux 服务器和本地桌面安装环境中行为一致。
- 桌面安装包比 Tauri 二进制更大，换来的是 Node 24 运行时一致性和零 Rust/IPC 重复实现。

## 重新评估的触发条件

- 当 `node-pty@1.2.0` 达到 GA 并提供 Linux 预编译产物时，重新评估 `node-pty` 的 Linux 安装文档。
- 只有当未来 Electron 主版本的内置 Node ABI 与 `node:sqlite` 或 `node-pty` 的要求不一致时，才重新评估 `utilityProcess.fork()`。
