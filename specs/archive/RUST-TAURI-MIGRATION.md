# Maltor Rust + Tauri v2 分阶段迁移蓝图

> [!NOTE]
> **已归档（Superseded）**：桌面壳已按 [ADR 006](../../docs/adrs/006-electron-thin-shell-and-rust-sidecar.md) 与 [ELECTRON-SIDECAR-MIGRATION.md](../ELECTRON-SIDECAR-MIGRATION.md) 切换为 Electron 薄壳 + Rust `maltord` Sidecar。本文件保留为历史架构脉络与 WAVE-5/WAVE-6 背景参考。

> **文档定位**：本文件是 Maltor 从当前 Node.js/TypeScript 运行时底座迁往 **Rust (`crates/*`) + Tauri v2** 的总纲领、架构目标图与可并行执行切片清单。面向 0 基础人类创始人与多 Agent 并行编排协作设计——**每一步都有明确边界、零破坏性并跑原则与自动化验收命令**。
>
> **状态与关联**：总进度索引见 [LEDGER.md](../LEDGER.md)；现有 Agent 底座路线图见 [`crates/agents/docs/roadmap.md`](../../crates/agents/docs/roadmap.md)；外部 CLI 与 46 款 ACP 实测依据见 [`docs/research/2026-12-cli-protocol-probes.md`](../../docs/research/2026-12-cli-protocol-probes.md)。

---

## 1. 迁移总纲与保护红线（Strangler 并跑原则）

### 1.1 资产盘点：保留什么 vs 替换什么

基于当前分支 `arch/rust-tauri-foundation` 的实测源码规模（非测试源码行数，括号内为任务基线估算）：

| 类别 | 路径 | 当前规模 | 迁移策略 | 目标归宿 |
| --- | --- | --- | --- | --- |
| **100% 保留** | `packages/ui` | ~`25.3k` 行（估算 `23.6k`） | **无损保留**，零重写 | 继续作为 `@maltor/ui` 纯展示设计系统 |
| **100% 保留** | `apps/web` | ~`7.5k` 行 | **无损保留**，仅 Wave 3 切换客户端 SDK 并补触控热区 | 继续作为桌面/Web/平板统一 React 19 工作台 |
| **100% 保留** | `apps/design-system` | ~`9.2k` 行 | **无损保留**，仅依赖 `@maltor/ui` | 内部 UI 展示与组件验证台 |
| **升级演进** | `packages/contract` | ~`1.0k` 行 | 升级为「生成 SDK + 跨端 `HostConnectionPool`」 | TS/Expo 共用客户端层（源头迁至 `crates/contract`） |
| **替换迁出** | `packages/process` | ~`0.3k` 行 | 并跑期保留作参考；Wave 4 退役 | `crates/process` |
| **替换迁出** | `packages/agents` | ~`0.6k` 行 | 并跑期保留作参考；Wave 4 退役 | `crates/agents` |
| **替换迁出** | `apps/daemon` | ~`6.6k` 行 | 并跑期保留作金标准；Wave 4 退役 | `crates/daemon-core` + `apps/daemon` (`maltord`) |
| **替换迁出** | `apps/desktop` | ~`4.6k` 行 | 并跑期保留作参考；Wave 4 退役 | Tauri v2 薄壳 `apps/desktop`（去除 Electron） |

### 1.2 Strangler（绞杀者）并跑铁律

1. **Wave 0 – Wave 3 严禁修改或删除旧 TS 底座**：`packages/{process,agents}`、`apps/{daemon,desktop}` 以及现有手写 `packages/contract` 导出保持原样，确保每一天 `main` 分支的 `pnpm check` 都是绿灯。
2. **用现有测试作为 Rust 新底座的对账金标准（Parity Oracle）**：
   - 协议与契约对账：复用 `packages/agents/test/conformance/fake-acp-agent.mjs` 与 `acp-v1.test.ts` 的场景用例，要求 Rust `crates/agents` 跑出一致的归一化事件语义。
   - 后端集成对账：以 `apps/daemon/test/integration/{agent-loop,http-auth,lifecycle,pty,sqlite,ws}.test.ts` 为黑盒规格，覆盖 HTTP/WS 帧、`Origin`/`Host` 校验、`daemonInstanceId`、`lastSeq`/`afterSeq` 回放、SQLite 持久化、PTY 与审批状态机。
   - 进程树对账：对齐 `packages/process/test/integration/` 中的真实 OS 子进程/孙进程回收行为。
   - 端到端对账：Wave 3–Wave 4 使用 `e2e/{web-multi-host,mobile-shell,design-system-audit}.spec.ts` 及替换 `electron-smoke.spec.ts` 的 Tauri 冒烟测试完成验收。
3. **原子退役**：只有当 Wave 0 – Wave 3 全部对账通过后，才在 **Wave 4** 一次性原子移除旧 TS `apps/daemon`、Electron `apps/desktop`、`packages/{process,agents}` 及 `node-pty`/`drizzle`/`electron-builder` 等依赖，避免仓库长期卡在「半新半旧、两边都坏」的状态。
4. **给 0 基础创始人的 6 条 Agent 质量闭环铁律（解决「点、线、面」与测试膨胀）**：
   - **切片与显式 Push 技能注入**：一次只派发一个「拥有明确文件边界 + 自带验证命令」的切片；主会话派单必须在 `Read first:` 栏**显式填入必读技能路径**（新建模块必带 `semantic-paths` + `codebase-design`；状态机/协议/契约必带 `tdd` + `rust-async`；桌面壳必带 `tauri-shell` + `webview-quirks`；修 Bug 必带 `diagnosing-bugs`），绝不指望子代理自觉翻列表。
   - **契约代码先行 + 5 类失败边界必填**：所有跨 crate / 跨端类型必须先在 **Wave 0**（`crates/contract`）写成代码锁死再并行派单；每个派单 Brief 的 `Contract` 栏必须显式列出适用的 **5 类异常边界**（① 畸形/超长输入；② 超时/崩溃 Fail-closed；③ 并发重入；④ 重启/断线恢复；⑤ 进程/句柄零泄漏），逼子代理从第一轮测试开始覆盖非 Happy Path。
   - **真实证据回执验收**：验收只看**真实退出码、测试日志与 3 行 `[TDD Receipt]`（含改代码前观察到的 Red 报错名）**，高危状态机可采用「先只授权改测试看红灯、再授权改源码」的两步拆单。
   - **异构只读对抗审计（卡点 1 — 吹哨人）**：核心切片完成后必须另开全新空白上下文运行 [verifier-checklist.md](../../.agents/skills/feat-ledger/references/verifier-checklist.md) 只读审查，专门抓测试假绿、漏掉的失败分支、**同一接缝下复制粘贴的雷同测试（打回要求归并为表驱动用例）**，以及**性能、门禁耗时与体积膨胀回归（拦截热路径 `O(N^2)` / 无界缓冲、单测内重复拉起完整编译拖慢 `pnpm check`、冗余重型依赖与包/二进制体积膨胀）**。
   - **波次收官专项重构与测试修剪（卡点 2 — Simplify & Prune Pass）**：把“写功能”和“重构修剪”彻底解耦——在 **Wave 1、Wave 2、Wave 3 每个波次全部切片合入绿灯后**，固定追加一次 20–30 分钟的**纯减法收口切片**（严禁改外部行为：① 按 [`codebase-design/DEEPENING.md`](../../.agents/skills/codebase-design/DEEPENING.md) 删除测试法合并浅模块、抽公共 `TestHarness`；② 按 Kill-Switch 原则修剪已被同层表驱动或上层契约覆盖的冗余测试，每删一处跑绿测试）。
   - **止损熔断**：任意切片卡住超过 2 轮自修立即停下汇报，优先拆分或回滚，绝不硬打补丁破坏主干。

---

## 2. 目标目录拓扑、Cargo Crate 依赖 DAG 与分层开源协议映射

### 2.1 目标仓库拓扑与依赖 DAG

```mermaid
flowchart TB
    subgraph Rust["Rust Workspace (crates/* + apps/daemon + apps/desktop)"]
        C_CONTRACT["crates/contract (AGPL-3.0)\nDTO / OpenAPI / WS Schema"]
        C_PROCESS["crates/process (AGPL-3.0)\nJob Object / PGID / Incarnation"]
        C_AGENTS["crates/agents (AGPL-3.0)\nACP / Native Drivers / Framer"]
        C_CORE["crates/daemon-core (AGPL-3.0)\nSQLite / PTY / Git / Keyring / Domain"]
        A_DAEMON["apps/daemon / maltord (AGPL-3.0)\naxum / rmcp / rust-embed / CLI"]
        A_DESKTOP["apps/desktop / Tauri v2 (AGPL-3.0)\nThin Shell / Tray / WebView Fixes"]
    end

    subgraph TS["TypeScript / Frontend Workspace (packages/* + apps/*)"]
        P_CONTRACT["packages/contract (Apache-2.0)\nGenerated SDK + Zod v4 + HostConnectionPool"]
        P_UI["packages/ui (Apache-2.0)\nPure Presentational Design System"]
        A_WEB["apps/web (AGPL-3.0)\nReact 19 Workbench (Desktop/Web/Tablet)"]
        A_DS["apps/design-system (Apache-2.0)\nUI Showcase"]
        A_MOBILE["apps/mobile / Expo (Apache-2.0)\nNative Companion App"]
    end

    CLOUD["独立私有仓: maltor-cloud\n托管中继 / 团队同步 / 计费控制台"]

    C_CORE --> C_CONTRACT
    C_CORE --> C_PROCESS
    C_CORE --> C_AGENTS
    A_DAEMON --> C_CORE
    A_DESKTOP --> C_CORE
    A_DESKTOP --> A_WEB

    C_CONTRACT -. "utoipa (OpenAPI 3.1)\n→ @hey-api/openapi-ts" .-> P_CONTRACT
    A_WEB --> P_CONTRACT
    A_WEB --> P_UI
    A_DS --> P_UI
    A_MOBILE --> P_CONTRACT
    A_DAEMON -. "公开 E2EE / HTTP / WS 协议" .- CLOUD
    A_MOBILE -. "公开 E2EE / Push 协议" .- CLOUD
```

### 2.2 精确包边界规则

| 包 / Crate | 职责边界 | 允许依赖 | 禁止依赖（门禁强制） |
| --- | --- | --- | --- |
| `crates/contract` | 纯数据结构、领域错误、OpenAPI 3.1 (`utoipa`，含 HTTP、WS 帧与桌面 DTO) | `serde`, `utoipa` 等纯 schema 库 | 禁止依赖 `tokio` 运行时、`rusqlite`、`axum`、`process`、`agents` |
| `crates/process` | 跨平台进程组/Job Object 管理、PID incarnation 防误杀 | `tokio` / OS 原生系统调用 | 禁止依赖 `contract`、`agents`、`rusqlite`、`axum` |
| `crates/agents` | 无状态多协议 Agent 计算底座（ACP + 原生驱动 + `JsonLineFramer` + 脱敏） | 抽象 `ProcessSpawner` trait、`agent-client-protocol` | 禁止直依赖 `crates/process`、`rusqlite`、`portable-pty`、`axum` |
| `crates/daemon-core` | SQLite WAL 存储、PTY 池、Git Worktree、Keyring、代理、4 大业务领域编排 | `crates/{contract,process,agents}` | 禁止包含 Tauri API、GUI 逻辑 |
| `apps/daemon` (`maltord`) | `axum` HTTP/WS、`rmcp` HTTP MCP、`rust-embed` `--web` 单二进制入口 | `crates/daemon-core`, `axum`, `rmcp`, `rust-embed` | 禁止反向被 `crates/*` 依赖 |
| `apps/desktop` (Tauri v2) | 薄壳窗口、托盘、同进程 `tokio::spawn` 内嵌 `daemon-core`、`window.__MALTOR_DESKTOP__` | `crates/daemon-core`, `tauri`（无业务 IPC） | 禁止承载任何业务逻辑、SQLite 直写或 Agent 状态机 |
| `packages/contract` | 生成式 TS SDK + Zod v4 校验器 + 跨端 `HostConnectionPool` | `zod` 等纯 JS/TS | 禁止依赖 `@maltor/ui` 或任何 Node 原生模块 |
| `packages/ui` | 纯 Props 展示组件与 OKLCH 主题引擎 | 无内部工作区依赖 | 禁止依赖 `@maltor/contract` 或业务状态 |
| `apps/web` / `apps/mobile` | Web/平板工作台与 Expo 手机伴侣 | `@maltor/contract`（Web 另依赖 `@maltor/ui`） | 禁止直接导入 Rust crate 或跨 app 引用 |

> [!NOTE]
> `crates/process`、`crates/agents`、`crates/contract` 之间保持**完全并行解耦**（零相互依赖），由 `crates/daemon-core` 统一装配，延续现行 [ADR 001](../../docs/adrs/001-monorepo-package-boundaries.md) 的核心边界哲学。

### 2.3 分层开源协议映射与商业边界

| 位置 | 协议 | 说明与布局文件 |
| --- | --- | --- |
| 仓库根目录 | **分层双协议声明** | 根目录放置 `LICENSE`（路径级协议矩阵索引）、`LICENSE-APACHE`、`LICENSE-AGPL-3.0`、`CONTRIBUTING.md`（PR 贡献条款） |
| `packages/contract`、`packages/ui`、`apps/mobile`、`apps/design-system` | **`Apache-2.0`** | 在根 `LICENSE` 路径矩阵索引并在各自 `package.json` 声明 `"license": "Apache-2.0"`（内部私有工作区包免除重复子目录 `LICENSE` 指针文件），保障 iOS App Store 100% 合规上架并允许自由复用 UI 原语与契约 SDK |
| `crates/*`、`apps/daemon`、`apps/desktop`、`apps/web` | **`AGPL-3.0`** | 在根 `LICENSE` 路径矩阵索引并在 `Cargo.toml` / `package.json` 声明 `"AGPL-3.0-only"`；配套 **PR CLA Bot**（如 CLA Assistant / DCO+CLA），保留创始人对核心运行时与工作台进行商业双授权的权利，防止闭源 SaaS 套壳白嫖 |
| 独立私有仓 `maltor-cloud` | **专有闭源（Proprietary）** | 托管零知识 E2EE 中继集群、跨团队工作区同步、企业 SSO/审计与计费控制台；**绝不反向耦合进开源主仓**，主仓仅定义开放中继与推送协议 |

---

## 3. 分阶段实施波次（Wave 0 → Wave 6）

> 总览路径：`Wave 0` → 并行 `Wave 1 (1A || 1B || 1C)` → `Wave 2` → `Wave 3` → `Wave 4 (原子切换)` → `Wave 5 (满血原生驱动)` → `Wave 6 (移动端与 E2EE 中继)`。

### Wave 0：Rust 工作区基建、磁盘瘦身、工程清理与 `crates/contract` 代码生成闭环

- **前置依赖**：无（立即可启动）。
- **核心目标**：在不触碰旧 TS 运行时业务代码的前提下，搭起带磁盘瘦身与编译器防呆护栏的 Cargo workspace、「Rust 纯净单一事实源 → TS SDK + Zod v4」代码生成闭环，并顺手清理历史冗余配置。
- **并行子代理切片**：
  - **Slice 0A — Cargo 基建、磁盘瘦身、分层协议头与开发机缓存**（Owned：`Cargo.toml`、`rust-toolchain.toml`、`clippy.toml`、`.cargo/config.toml`、`LICENSE*`、各目录协议头模板、`CONTRIBUTING.md`、`apps/web/components.json` 删除）：
    - **根治多 Worktree 编译几十 GB 磁盘膨胀（根 `Cargo.toml` 必配）**：
      ```toml
      [profile.dev]
      debug = "line-tables-only" # 保留精确文件名:行号崩溃堆栈，砍掉巨型调试符号表（单 target/ 从 ~14GB 压至 ~3GB）

      [profile.dev.package."*"]
      debug = false # 第三方依赖库 0 调试符号
      opt-level = 1 # 提速开发态 SQLite / 加密库运行与链接
      ```
      同时在本机与开发文档配置 **`sccache`（`RUSTC_WRAPPER=sccache`，跨 Worktree 共享编译缓存且默认 `10 GB` 硬封顶；严禁多 Worktree 共享同一 `CARGO_TARGET_DIR` 以防并发锁死）** + `cargo-sweep`（定期 `cargo sweep --time 7` 清理过期哈希产物）。
    - **编译器级机器防呆门禁（`[workspace.lints]`）**：统一开启 `clippy::unwrap_used = "deny"` 与 `clippy::expect_used = "deny"`（生产代码严禁裸 `.unwrap()`/`.expect()` 防线上 panic，仅 `#[cfg(test)]` 放行），以及 `unsafe_code = "forbid"`（仅 `crates/process` 调用底层 OS 进程组 / Win32 Job Object 时局部显式豁免并强制写 `// SAFETY:` 注释）。
    - **分层协议头、遗留空壳与 Prompt Token 预算治理**：落地根目录双协议声明与 `Apache-2.0` / `AGPL-3.0` 分层 LICENSE 文件；顺手删除遗留的空壳 `apps/web/components.json`（组件唯一真相早已在 `packages/ui/components.json`）；核查 T3 Code 环境级 `context7` MCP 就绪（确保非 `AGY` 子代理也能实时检索最新 Rust/Tauri 文档）；精简 `.agents/skills/` 中重叠的泛 UI 技能与过长的 frontmatter `description`（减少每轮系统提示词注入体积），并为新建 `crates/*/AGENTS.md` 严守 **Token 预算（根 `AGENTS.md <= 4.5 KB`、子包/Crate `AGENTS.md <= 1.5 KB`）**。
  - **Slice 0B — `crates/contract` 纯净协议与零胶水代码生成管道**（Owned：`crates/contract/**`、`openapi-ts.config.ts`、`packages/contract/src/generated/**`）：
    - **趁未公开发版砍掉历史过渡双字段与冗余生成器（零包袱起步）**：在 `crates/contract` 统一用 `utoipa` 定义 OpenAPI 3.1 契约（同时覆盖 HTTP RPC、WS 控制/事件帧与桌面桥接 DTO，移除重复的 `specta` 生成器，并将 64 位无符号序号规范化为 JS 安全整数 `number` 以消除 `BigInt` 断裂）；只保留唯一标准命名（只保留 `lastSeq` 砍掉 `afterSeq`；桌面桥接采用 `"macos" | "windows" | "linux"` 并去除 Electron 硬编码底色）；
    - 使用声明式 `openapi-ts.config.ts` + `@hey-api/openapi-ts` 生成 TS 类型、Fetch SDK + Zod v4 校验器输出到 `packages/contract/src/generated/`（**暂不破坏**旧 TS `daemon` 并跑期引用的现有 `packages/contract/src/*.ts` 导出）；
    - 将生成一致性校验（`pnpm contract:check`）与基于 `npm-run-all2` (`run-p`) 的并行化 `pnpm check` 接入根门禁。
- **交付物**：带磁盘瘦身与 `clippy` 硬门禁的 Cargo workspace、分层 License 文件、纯净 `crates/contract`、`packages/contract/src/generated/` 生成产物与漂移检测脚本。
- **自动化验收命令**：
  ```bash
  cargo check --workspace && cargo clippy --workspace --all-targets -- -D warnings
  pnpm contract:gen && git diff --exit-code packages/contract/src/generated
  pnpm check && pnpm spec:check
  ```

---

### Wave 1：并行构建三大底层无耦合能力 Crate（3 个子代理完全并行）

- **前置依赖**：Wave 0 完成（`Cargo.toml` 与 `crates/contract` 锁定）。
- **并跑策略**：三个切片文件完全不重叠，可由 **3 个子代理在同一轮并行启动**（各自验证自身 crate）。

#### Slice 1A：`crates/process`（跨平台进程树生命周期与防误杀）

- **Owned files**：`crates/process/**`
- **关键实现**：
  - POSIX：`setpgid` 创建独立进程组，`SIGTERM` → 优雅宽限期 → `killpg(..., SIGKILL)` 级联回收；仅凭 `ESRCH` 判亡（规避僵尸进程假活陷阱）。
  - Windows：Job Object 绑定 `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` 保证宿主崩溃/退出时孙进程树同步回收，并提供白名单化的 `.cmd` 启动封装。
  - **PID incarnation 防误杀**：持久化 `{ pid, pgid, executable, started_at, spawn_token }`，重启清扫孤儿进程前先核对 OS 进程身份（可执行文件路径 + 启动时间戳），杜绝 PID 复用误杀无辜进程。
  - 非交互默认环境辅助函数（`GIT_TERMINAL_PROMPT=0`、清空 `GIT_ASKPASS`/`SSH_ASKPASS`、`GCM_INTERACTIVE=never`、`PAGER=cat`、`EDITOR=true`）。
- **交付物**：`ProcessRegistry`、`ProcessSpawner` trait 实现、跨平台真实进程树回收集成测试。
- **自动化验收命令**：
  ```bash
  cargo test -p maltor-process -- --nocapture && cargo clippy -p maltor-process --all-targets -- -D warnings
  ```

#### Slice 1B：`crates/agents`（ACP Client、防腐分帧与脱敏底座）

- **Owned files**：`crates/agents/**`
- **关键实现**：
  - 接入官方 **`agent-client-protocol` `5.10+` Client 侧**（禁止在驱动边界外暴露原始协议类型，延续仓库 ACP 边界约束）。
  - **纯 UTF-8 `\n` `JsonLineFramer`**：严格按字节 `0x0A`（剔除可选尾 `\r`）切分 NDJSON/JSONL，硬设单行字节上限，彻底杜绝 `U+2028`/`U+2029` 切碎合法 JSON 帧。
  - **环境变量净化与代理白名单合并**：拉起任何 CLI 子进程前剔除 `ELECTRON_RUN_AS_NODE` 与父级会话变量（如 `CLAUDE_*`）；安全合并（而非粗暴覆盖）`NO_PROXY` / `no_proxy`，确保注入字面量 `127.0.0.1,localhost,::1,.ts.net`。
  - **多 Profile env / BaseURL 注入与 Keychain 避坑**：支持按 Profile 注入独立 env/BaseURL；严禁对 `CLAUDE_CONFIG_DIR` 做 `realpath` 改写以免断掉 macOS Keychain 索引；内置 `agy` 方言挂钩（绝对 `--gemini-dir` / 相对 `--app-data-dir`、`AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1`、`AGY_CLI_DISABLE_AUTO_UPDATE=1`）。
  - 统一 `redactSecrets` 脱敏管线 + 有界 4 KB `sanitized_stderr_tail`（EOF 必刷）+ `256 KB` `tool_update.rawOutput` 截断。
  - **Fake-ACP 契约测试**：直接拉起仓库现有的 `packages/agents/test/conformance/fake-acp-agent.mjs` 跑通握手、流式事件、审批与异常退出对账测试。
- **交付物**：`AgentDriver` / `AgentConnection` / `AgentSession` trait、`JsonLineFramer`、ACP v1 驱动、脱敏管线、Fake-ACP 契约测试集。
- **自动化验收命令**：
  ```bash
  cargo test -p maltor-agents -- --nocapture && cargo clippy -p maltor-agents --all-targets -- -D warnings
  ```

#### Slice 1C：`crates/daemon-core` 存储与基础适配器

- **Owned files**：`crates/daemon-core/src/{storage,pty,git,secrets,proxy}/**`（暂不含业务编排与 HTTP）
- **关键实现**：
  - **SQLite 存储层**：`rusqlite`（开启 `bundled` feature，零系统依赖）+ WAL 模式 + 外键约束 + `rusqlite_migration`；完整迁移现有 6 张 Drizzle 表及索引（`system_meta`、`projects`、`threads`、`turns`、`events`、`approvals`，对齐 [`crates/daemon-core/src/storage/migrations.rs`](../../crates/daemon-core/src/storage/migrations.rs)）。
  - **PTY 终端池**：基于 `portable-pty` 封装多会话终端创建、尺寸调整、流式读写与退出回收，替代旧 `node-pty`。
  - **Git Worktree 适配器**：受控 `git` CLI 子进程（禁用交互提示，走注入的 `ProcessSpawner` 兜底进程组回收），覆盖 worktree 创建、状态查询、清理与延迟合流（`git merge-tree --write-tree`）。
  - **凭据安全存储**：系统 Keyring（macOS Keychain / Windows Credential Manager / Linux Secret Service）为主；无头 Linux 或设置 **`MALTOR_FORCE_FILE_SECRETS=1`** 时自动回退至 `0600` 权限加密文件存储。
  - **宿主级 HTTP/SOCKS5 代理注入**：统一构造出站代理配置（兼顾 `NO_PROXY` 环回豁免）。
- **交付物**：可独立运行单元测试与真实 SQLite/PTY/Git 集成测试的基础设施模块。
- **自动化验收命令**：
  ```bash
  cargo test -p maltor-daemon-core --lib && cargo test -p maltor-daemon-core --test storage_pty_git_secrets
  cargo clippy -p maltor-daemon-core --all-targets -- -D warnings
  ```

---

### Wave 2：`crates/daemon-core` 业务编排与 `apps/daemon` (`maltord`) 单二进制交付

- **前置依赖**：Wave 1 全部切片（1A / 1B / 1C）验收通过。
- **并行子代理切片**：
  - **Slice 2A — `crates/daemon-core` 四大领域编排**（Owned：`crates/daemon-core/src/domains/{projects,threads,runs,approvals}/**`、`crates/daemon-core/src/runtime/**`）：迁移 `projects / threads / runs / approvals` 完整状态机、幂等键（`turns_thread_idempotency_uidx`）、运行中审批租约超时（fail-closed）与 3 级暖进程闲置回收/全局 LRU 上限预留钩子。
  - **Slice 2B — `apps/daemon` (`maltord`) 传输层、MCP 与单二进制打包**（Owned：`apps/daemon/**`）：
    - `axum` HTTP 路由（默认绑定 `127.0.0.1`，dev `14310` / prod `4310` / test `0`）与严格 `Origin` / `Host` 头校验；
    - 多路复用 WebSocket：实现 `host.status` / `pty.output` 通道、`auth` / `subscribe` / `unsubscribe` / `ping` 控制帧、`daemonInstanceId` 实例校验、纯净 `lastSeq` 环形缓冲增量回放（不再保留旧 `afterSeq` 过渡别名）、`replay_too_old` 与 `instance_mismatch` 处理；
    - **官方 `rmcp` (`3.17+`) Streamable HTTP MCP 服务端**：强制绑定数字 IP **`http://127.0.0.1:<port>/mcp`**（配合 Per-Session Bearer Token 鉴权；为后续覆盖 46 款 ACP Registry 中未声明 `http: true` 的 `10/44` 长尾 CLI 预留 `maltord mcp-bridge` stdio→HTTP 入口）；
    - **`rust-embed` (`embed-web` feature)**：支持 `maltord start --web` 单文件内嵌前端静态产物（目标体积 **`~15 MB`**）。
- **交付物**：可启动的 `maltord` 单二进制文件、跨语言黑盒对账测试（对齐现有 `apps/daemon/test/integration/{agent-loop,http-auth,lifecycle,pty,sqlite,ws}.test.ts` 核心断言）。
- **自动化验收命令**：
  ```bash
  cargo test -p maltor-daemon-core -p maltord
  cargo build --release -p maltord --features embed-web && ls -lh target/release/maltord
  # 对账测试：运行针对 maltord 端口的黑盒 HTTP/WS/SQLite/Auth 契约套件
  ```

---

### Wave 3：`apps/desktop` Tauri v2 薄壳 + 三大 WebView 引擎兼容打磨 + `apps/web` 平板触控适配

- **前置依赖**：Wave 2 `maltord` 与 `crates/daemon-core` 对账全绿。
- **并行子代理切片**：
  - **Slice 3A — Tauri v2 桌面薄壳**（Owned：`apps/desktop-tauri/**`，Wave 4 再原子更名为 `apps/desktop`）：
    - 同进程 `tokio::spawn` 内嵌 `daemon-core`（零跨进程子进程孤儿风险），同时支持启动时检测并复用已在运行的系统级 `maltord`；
    - 关闭主窗口驻留系统托盘（按平台惯例保留真实退出入口）；
    - **零业务 IPC 铁律**：仅暴露与 [`packages/contract/src/desktop-bridge.ts`](../../packages/contract/src/desktop-bridge.ts) 等价的 `window.__MALTOR_DESKTOP__` 薄壳能力（凭据读取、目录选择器、外部链接、主题同步、原生通知、角标、进度条、确认弹窗、登录启动项、缩放系数等）。
  - **Slice 3B — 三大 WebView 引擎兼容打磨**（Owned：`apps/desktop-tauri/src/platform/**`、`packages/ui/src/styles/**`、`apps/web/src/lib/platform/**`）：
    - **macOS `WKWebView`**：后台窗口定时器节流 → 所有心跳、轮次监控、重连计时与状态推进 **100% 下沉至 Rust `daemon-core`**，前端切回前台通过 `lastSeq` 增量补齐事件；
    - **Linux `WebKitGTK`**：注入 `data-platform="linux"`，禁用昂贵的 `backdrop-filter` 模糊（退化为纯色/半透明实底）；提供 `WEBKIT_DISABLE_DMABUF_RENDERER=1` 环境变量降级开关规避黑屏/崩溃；显式同步 `color-scheme` 跟随桌面亮暗主题；
    - **Windows `WebView2`**：配置 **`dragDropEnabled: false`** 并加装拖拽守卫，防止 Tauri 文件拖放拦截破坏网页内 HTML5 Drag-and-Drop；验证原生窗口主题与最小尺寸记忆。
  - **Slice 3C — `HostConnectionPool` 下沉至 `packages/contract`、`apps/web` 切换新客户端与平板触控适配**（Owned：`packages/contract/src/host-pool/**`、`apps/web/src/features/hosts/**`、`apps/web/src/styles/**`）：
    - **顺手架构下沉**：把原先位于 `apps/web/src/features/hosts/` 的纯无 UI 多主机连接状态机（`HostConnectionPool`、断线重连退避、`daemonInstanceId + lastSeq` 游标回放、幂等键注入）抽取下沉到 `packages/contract`（`Apache-2.0`），接入 `packages/contract/src/generated/` 新 SDK + Zod v4 校验器，使 `apps/web` 与后续 Wave 6 的 `apps/mobile (Expo)` 100% 共享同一套连接池实现；
    - 补齐 iPad / 平板 **`@media (pointer: coarse)`** 触控热区放大（最小可点击目标不小于触控安全尺寸），不破坏桌面端紧凑密度。
- **交付物**：三端可启动的 Tauri v2 桌面包、三大 WebView 回归清单、接入新 SDK 的 `apps/web`。
- **自动化验收命令**：
  ```bash
  cargo check -p maltor-desktop && pnpm --filter @maltor/web build
  pnpm test:e2e:web && pnpm test:e2e:design
  # macOS 真机/CI 冒烟：验证托盘驻留、WKWebView 切后台恢复 lastSeq、__MALTOR_DESKTOP__ 契约
  ```

---

### Wave 4：原子切换、旧 TS/Electron 遗产清理与 `$0` 发布流水线（预留双源/镜像扩展口）

- **前置依赖**：Wave 3 所有 E2E 对账与三端冒烟检查全绿，且经创始人确认切换窗口。
- **执行策略**：单独开一个干净 PR 执行**原子切换**，严禁边迁边删半途合并。
- **并行/顺序切片**：
  - **Slice 4A — 原子退役与门禁更新**（Owned：`apps/{daemon,desktop}`、`packages/{process,agents}`、`oxlint.config.ts`、`package.json`、`pnpm-lock.yaml`、相关 `AGENTS.md`/ADRs）：
    - 删除旧 TS `apps/daemon`、Electron `apps/desktop`、`packages/{process,agents}`，将 `apps/desktop-tauri` 原子更名为 `apps/desktop`；
    - 移除 `@orpc/*` 全家桶（彻底解开历史 `@orpc/msw` 版本锁死限制）、`node-pty`、`drizzle-orm` / `drizzle-kit`、`electron`、`electron-builder` 等旧依赖；
    - **给 `oxlint.config.ts` 大幅瘦身 ~70%**：删除原先一千多行中用于模拟后端分层隔离（禁 `node-pty`/`drizzle`/`child_process`）的冗余 JS 规则，将后端模块物理隔离交还给 Cargo `Cargo.toml` 依赖图，仅保留前端 `packages/{contract,ui}` 与 `apps/{web,mobile,design-system}` 边界规则；
    - 更新 `pnpm check` 统一串联 `cargo fmt --check`、`cargo clippy`、`cargo test`、`pnpm contract:gen && git diff --exit-code`、`pnpm fmt:check`、`pnpm lint`、`pnpm knip`、`pnpm test:unit` 与 `pnpm spec:check`；
    - **代码-文档同步**：删除 `AGENTS.md` / `docs/*` 中的过渡期 Strangler 注释，并清理 `docs/notes/` 下已退役的 `node-pty` / `drizzle` / `@orpc` / `electron` 历史备忘。
  - **Slice 4B — CI 三端安装包打包签名与 `$0` 发布流水线（预留双源/镜像扩展口）**（Owned：`.github/workflows/**`、`apps/desktop/tauri.conf.json`、`scripts/release/**`；注：`crates/*` 三平台 `ubuntu-24.04`/`macos-15`/`windows-2025` Rust Clippy & 测试验证矩阵已前置至 Wave 1 `.github/workflows/ci.yml`）：
    - **GitHub Releases（官方权威发版页）**：GitHub Actions 矩阵编译并签名 macOS (`aarch64`/`x86_64`)、Windows (`x86_64`/`aarch64`)、Linux (`x86_64`/`aarch64` `AppImage`/`deb`) 3 平台 × 2 架构安装包，同步产出自包含 `maltord`（含 `embed-web`）独立单二进制、`SHA256SUMS` 与 Release Notes，接入 Tauri Updater 签名；
    - **Cloudflare Pages（`$0`）**：发布静态 `apps/web` 工作台（仅托管静态前端；外部域名需用户显式加入 `extra_allowed_origins`，并注意浏览器 `https` → 非回环明文 `http` 的 Mixed Content 限制）；
    - **Cloudflare R2（`$0` 出口流量费）**：同步上传安装包与 Tauri Updater 更新 manifest，作为免流量费默认更新源；
    - **为后续镜像/亚太加速预留扩展口（本期不采购付费国内 CDN / 不办备案）**：将 Tauri Updater endpoints 与下载清单中的源地址改为**可配置列表**（支持环境变量/配置覆盖），并在 `scripts/release/` 预留可选的镜像同步钩子，后续有规模化国内需求时再按需接入亚太优化节点或已完成企业备案的国内对象存储 CDN（如 OSS/COS）。
- **交付物**：零 Electron/Node-PTY 残留的纯 Rust+Tauri 仓库、自动化三端打包签名与 `$0` 发布流水线（含可配置更新/镜像源扩展口）。
- **自动化验收命令**：
  ```bash
  pnpm check && pnpm spec:check
  cargo test --workspace && cargo clippy --workspace --all-targets -- -D warnings
  pnpm test:e2e:web && pnpm test:e2e:design
  ```

---

### Wave 5：满血原生 Agent 驱动与自动化协议漂移巡检流水线

- **前置依赖**：Wave 4 切换稳定（基于干净的 `crates/agents` 单一底座推进）。
- **参考实测陷阱**：所有协议细节必须对照 [`docs/research/2026-12-cli-protocol-probes.md`](../../docs/research/2026-12-cli-protocol-probes.md) 执行。
- **并行子代理切片**：
  - **Slice 5A — `native-codex` 驱动**（Owned：`crates/agents/src/drivers/codex/**`）：
    - 用 `codex app-server generate-json-schema` 固化/生成类型；
    - 1 进程多路复用 N 个 Thread；接入核心通知与服务端请求；
    - 实现 **`turn/steer`**（校验 `expectedTurnId` + `clientUserMessageId` 对账）、**`thread/revert`**（分页查 `thread/turns/list` 找 `beforeTurnId` 并重新水合）与 `thread/fork`、`account/rateLimits/read`（5h/周额度）、`chatgptDeviceCode` SSH 无头登录；
    - 落实实测避坑：非 `full-access` 下 `thread/resume` 先用 `sandbox: "read-only"` 加载；`full-access` 使用 `granular` 审批保留 `mcp_elicitations: true`；`cli_auth_credentials_store="file"` 隔离多 Profile；`[analytics] enabled = false`；`turn/interrupt` 后进程组兜底清理。
  - **Slice 5B — `native-claude` 驱动**（Owned：`crates/agents/src/drivers/claude/**`）：
    - 直连 `claude -p --output-format stream-json --input-format stream-json --verbose --include-partial-messages`，实现双向 `control_request`/`control_response`、`can_use_tool`；
    - 支持半途无损插话 **`steer`**（`priority: "now|next|later"`）、**`rate_limit_event`（5h/7d 额度条）**、`--resume-session-at` 单消息回滚与 `--bare` 纯 API Key 模式；
    - 严格使用 `CLAUDE_CONFIG_DIR`（保留字面路径、**禁改 `HOME`**），前向兼容忽略未知 `system/*` 子类型。
  - **Slice 5C — `native-pi` 驱动**（Owned：`crates/agents/src/drivers/pi/**`、`crates/agents/assets/pi-bridge/**`）：
    - 替代残缺的 `pi-acp`，直连 `pi --mode rpc` + 轻量注入 `--extension` 桥接（同时承担 `tool_call` 审批、`pi.registerMcpServer`、`before_agent_start` 与 **默认 `300s` bash 命令超时**，彻底规避上游无默认超时导致的挂死陷阱）；
    - 等 `agent_settled` 而非 `agent_end`；中止顺序 `clear_queue` → `abort`；短命探针必加 `--offline` 与 `--no-approve`。
  - **Slice 5D — 上游协议漂移巡检流水线**（Owned：`scripts/check-upstream-agents.*`、`.github/workflows/upstream-drift.yml`）：
    - 落地 **`pnpm agents:check-upstream`** 定时/手动巡检脚本，自动拉取并 diff：
      1. `@anthropic-ai/claude-agent-sdk/sdk.d.ts`
      2. `codex app-server generate-json-schema`
      3. Pi `rpc-types.ts`（以及 ACP Registry `.protocol-matrix/latest.json`）
    - 一旦检测到破坏性变更，自动生成差异摘要并唤醒 Agent 开立 PR 更新 `crates/agents` 的 `serde` 类型与契约测试。
- **交付物**：3 个满血原生驱动 + 自动化上游协议漂移 PR 流水线。
- **自动化验收命令**：
  ```bash
  cargo test -p maltor-agents -- --nocapture
  pnpm agents:check-upstream --dry-run
  ```

---

### Wave 6：`apps/mobile` (Expo) 手机原生伴侣 + 双区推送 + 零知识 E2EE 中继

- **前置依赖**：Wave 4 稳定且 `packages/contract` 生成式 SDK 成熟。
- **分期实施**：

#### Phase 6A：Expo 手机原生伴侣 + 直连 + 双区免公网推送

- **Owned files**：`apps/mobile/**`、`crates/daemon-core/src/notify/**`
- **关键实现**：
  - 初始化 Expo（React Native）应用（Bundle ID：`com.maltorai.mobile`，深链 Scheme：`maltor://`），直接复用 **`packages/contract`**（`Apache-2.0`）的生成式 SDK 与 `HostConnectionPool`；
  - 相机扫码配对：**`X25519`** 密钥交换二维码，默认直连 **LAN / Tailscale**；
  - **`maltord` 直推 `exp.host`**：向 Expo Push Service 发送**严格脱敏的锁屏审批通知**（不含源码/凭据/提示词正文），iOS 集成灵动岛（Live Activities）显示运行中任务进度与待审批数；
  - **中国大陆双区适配**：国行 Android 提供前台保活通知渠道选项；在 `maltord` 内置可选的 **微信(iLink) / 企业微信 / 飞书** Webhook/API 免公网外呼通知插件，用户无须暴露公网端口即可秒收审批提醒。
- **验收命令**：
  ```bash
  pnpm --filter @maltor/mobile typecheck && pnpm --filter @maltor/mobile test
  cargo test -p maltor-daemon-core notify
  ```

#### Phase 6B：零知识 E2EE WebSocket 中继

- **Owned files**：`apps/relay/**`（开源自建单二进制兼容参考实现）或对接独立私有仓 `maltor-cloud`（需保持协议开放）
- **关键实现**：
  - **Cloudflare Workers + Durable Objects（约 `$5/月` 休眠计费，默认托管子域 `relay.maltorai.com`）** 无状态零知识 E2EE WebSocket 中继：中继仅转发经端侧 `X25519` 派生密钥加密的密文帧，零明文落盘、零会话可读权；
  - 协议保持完全开放，提供开源单二进制自建中继选项，确保零厂商锁定。
- **验收命令**：
  ```bash
  # 端到端密文转发与断线 lastSeq 恢复测试（验证中继层无法读取明文 payload）
  ```

---

## 4. 风险登记簿与仍待实机验证项

| 风险 / 未知项 | 影响波次 | 缓解策略 | 当前状态 |
| --- | --- | --- | --- |
| `utoipa` OpenAPI 3.1 → `@hey-api/openapi-ts` 对 Zod v4 判别联合类型与 64 位序号（`BigInt` vs `number`）映射 | Wave 0 | 统一在 `utoipa` 将 64 位无符号序号收敛至 IEEE-754 安全整数（`number`），并通过 `openapi-ts.config.ts` `$resolvers.object` 映射 `z.strictObject` | 已在 Wave 0 解决 |
| Windows Job Object / `.cmd` 转义 / ConPTY 实机差异 | Wave 1A / 1C / 3 | 在 GitHub Actions Windows Runner (`windows-2025`) 跑真机进程树清理与终端测试，拒绝仅凭 macOS 推断 | 已在 Wave 1 前置接入三平台 CI 矩阵实测 |
| Linux `WebKitGTK` 模糊掉帧与 DMABUF 白屏/崩溃 | Wave 3 | `data-platform="linux"` 默认关模糊 + 内置 `WEBKIT_DISABLE_DMABUF_RENDERER=1` 降级开关 | 待 Linux 真机实测 |
| `agy` 非空 `session/list`、非零 `turnUsage` 与实时 `elicitation/create` | Wave 1B / Wave 5 | 当前实测档案仅覆盖零 Token 探针；接入真实计费/elicitation 前补 1 次受控实发 prompt 验证 | 待实发轮次验证 |
| 严格沙箱下非 Codex CLI（Claude/`agy`/OpenCode）连接 `127.0.0.1:<port>/mcp` | Wave 2 / Wave 5 | 已验证 Codex `workspace-write` 放行宿主 HTTP MCP；其余引擎在 Wave 2–5 补真机验证，并保留 `maltord mcp-bridge` 兜底 | 待实机验证 |
| 多 Profile macOS Keychain 与 OAuth Token 轮换竞态 | Wave 1B / Wave 5 | 探针强加 `--offline`、`agy` 隔离用文件存储、`claude` 保字面路径、`codex` 强制 `file` 存储 | 待长期升级回归 |
| 开源双协议边界被 PR 无意污染 | Wave 0 起全周期 | 根 `LICENSE` 路径矩阵 + `Cargo.toml`/`package.json` `"license"` 字段 + CI SPDX/依赖许可证检查 + PR CLA Bot | 已在 Wave 4B 接入 `pnpm license:check` 与 CI 门禁（待按需启用 PR CLA Bot） |
