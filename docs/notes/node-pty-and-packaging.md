# `node-pty` and Packaging Notes

## 1. Current Pinned Version and Prebuild Matrix (`node-pty@1.1.0`)

`node-pty@1.1.0` ships `/prebuilds/` **only** for:

- `darwin-arm64`
- `darwin-x64`
- `win32-arm64`
- `win32-x64`

There are **no Linux prebuilds** in `1.1.0`. On Linux, `scripts/prebuild.js` exits with code `1` and falls back to `node-gyp rebuild`, which requires `python3`, `make`, and a C++ compiler (`g++` or `clang`).

**Pending upgrade trigger**: Prebuilt Linux binaries (`linux-x64`, `linux-arm64`) currently exist only in `node-pty@1.2.0-beta.19`. Do **not** promise compiler-free Linux installations until `node-pty@1.2.0` reaches GA and Maltor upgrades to it.

---

## 2. Linux Remote Installation Policy (Until `1.2.0` GA)

- Document `npm install -g @maltor/daemon` as the remote install command (do not use `pnpm add -g`, because pnpm v10+ blocks dependency install scripts by default).
- Remote `install.sh` must verify `node >= 24.15`, `python3`, `make`, and `g++` / `clang` before running `npm i -g`.
- Never silently run `apt` or `dnf` without root privileges or an explicit `--install-deps` flag. If build tools are missing, print the exact distro package command and fail fast.

---

## 3. Windows ConPTY Caveat (`1.1.0` vs `1.2.0-beta`)

- `node-pty@1.1.0` uses Windows OS built-in ConPTY (Windows 10 1809+ / Windows 11) with `deps/winpty` fallback.
- `conpty.dll` and `OpenConsole.exe` are **not** present in `node-pty@1.1.0` (they were added in `1.2.0-beta`). Do not reference those paths in `electron-builder` configs while pinned to `1.1.0`.

---

## 4. N-API and Electron `utilityProcess`

`node-pty@1.1.0` uses `node-addon-api` (N-API / `#include <napi.h>`), not legacy V8/NAN. It does not hit classic `NODE_MODULE_VERSION` V8 ABI mismatches between Node 24 and Electron 41–45.

Rules for Electron packaging:

- Do **not** blindly run `@electron/rebuild -f -w node-pty` against the shared dev workspace `node_modules`.
- Keep `node-pty` external in the bundler (`external: ['node-pty', /^node:/]`).
- Configure `asarUnpack: ["**/node_modules/node-pty/**"]` so `spawn-helper` (macOS) and `.node` binaries can execute outside the ASAR archive.
- On macOS with Hardened Runtime / Library Validation in `utilityProcess`, code-sign `pty.node` and `spawn-helper` with the app's Team ID and preserve the execute bit (`chmod +x` on `spawn-helper`).

---

## 5. `pnpm` + `electron-builder` Packaging Rule

- Do not weaken workspace isolation by setting root `node-linker=hoisted`.
- Stage desktop production artifacts via `pnpm --filter @maltor/desktop --prod deploy <staging-dir>` before invoking `electron-builder`, so `electron-builder` receives a flat, symlink-free `node_modules`.

---

## 6. Daemon Bundling Rule (`tsdown` + `pino`)

Keep `pino` / `pino-roll` (which rely on `thread-stream` worker threads) and third-party runtime dependencies as `external` in `tsdown` instead of bundling all JS dependencies into a single file.
