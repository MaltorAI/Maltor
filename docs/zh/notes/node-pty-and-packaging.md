# `node-pty` 与打包笔记

## 1. 当前锁定版本与预编译矩阵（`node-pty@1.1.0`）

`node-pty@1.1.0` 的 `/prebuilds/` **仅**提供：

- `darwin-arm64`
- `darwin-x64`
- `win32-arm64`
- `win32-x64`

`1.1.0` 中**没有 Linux 预编译产物**。在 Linux 上，`scripts/prebuild.js` 会以退出码 `1` 结束，并回退到 `node-gyp rebuild`，这需要 `python3`、`make` 和 C++ 编译器（`g++` 或 `clang`）。

**待升级触发条件**：预编译的 Linux 二进制（`linux-x64`、`linux-arm64`）目前只存在于 `node-pty@1.2.0-beta.19`。在 `node-pty@1.2.0` GA 且 Maltor 升级之前，**不要**承诺免编译器的 Linux 安装。

---

## 2. Linux 远程安装策略（在 `1.2.0` GA 之前）

- 在远程安装说明中使用 `npm install -g @maltor/daemon`（不要用 `pnpm add -g`，因为 pnpm v10+ 默认阻止依赖的安装脚本）。
- 远程 `install.sh` 在运行 `npm i -g` 之前必须检查 `node >= 24.15`、`python3`、`make` 以及 `g++` / `clang`。
- 没有 root 权限或显式 `--install-deps` 标志时，绝不静默运行 `apt` 或 `dnf`。如果缺少构建工具，打印对应发行版的安装包命令并快速失败。

---

## 3. Windows ConPTY 注意事项（`1.1.0` 与 `1.2.0-beta`）

- `node-pty@1.1.0` 使用 Windows 系统内置的 ConPTY（Windows 10 1809+ / Windows 11），并以 `deps/winpty` 作为回退。
- `conpty.dll` 和 `OpenConsole.exe` 在 `node-pty@1.1.0` 中**并不存在**（它们是在 `1.2.0-beta` 中加入的）。在锁定 `1.1.0` 期间，不要在 `electron-builder` 配置中引用这些路径。

---

## 4. N-API 与 Electron `utilityProcess`

`node-pty@1.1.0` 使用 `node-addon-api`（N-API / `#include <napi.h>`），而非遗留的 V8/NAN。因此不会出现 Node 24 与 Electron 41–45 之间典型的 `NODE_MODULE_VERSION` V8 ABI 不匹配。

Electron 打包规则：

- 不要对共享开发工作区的 `node_modules` 盲目运行 `@electron/rebuild -f -w node-pty`。
- 在打包器中保持 `node-pty` 为外部依赖（`external: ['node-pty', /^node:/]`）。
- 配置 `asarUnpack: ["**/node_modules/node-pty/**"]`，使 `spawn-helper`（macOS）和 `.node` 二进制能在 ASAR 归档之外执行。
- 在 macOS 上，若 `utilityProcess` 启用了 Hardened Runtime / Library Validation，使用应用的 Team ID 对 `pty.node` 和 `spawn-helper` 签名，并保留可执行位（对 `spawn-helper` 执行 `chmod +x`）。

---

## 5. `pnpm` + `electron-builder` 打包规则

- 不要通过设置根目录 `node-linker=hoisted` 来削弱工作区隔离。
- 在调用 `electron-builder` 之前，通过 `pnpm --filter @maltor/desktop --prod deploy <staging-dir>` 暂存桌面端生产产物，让 `electron-builder` 拿到扁平、无符号链接的 `node_modules`。

---

## 6. Daemon 打包规则（`tsdown` + `pino`）

在 `tsdown` 中保持 `pino` / `pino-roll`（依赖 `thread-stream` 工作线程）及第三方运行时依赖为 `external`，不要把所有 JS 依赖打进单个文件。
