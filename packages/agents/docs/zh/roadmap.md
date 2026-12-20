# `@maltor/agents` 与 `@maltor/process` 算力底座路线图

> [!NOTE]
> **范围说明**：本路线图**仅**追踪无状态 Agent 算力底座（`packages/agents`）、进程生命周期底座（`packages/process`），以及 `apps/daemon` 中直接支撑它们的最小宿主接缝，**不是** Maltor 全产品路线图。
>
> **文档同步**：每当里程碑落地或本机实测消除了未决项，须在同一 PR 中同步更新本文档（及其英文主文档）的勾选状态与验证追踪表。

```mermaid
flowchart LR
    P0["Phase 0: 分包提取与边界锁定 (DONE)"]
    P1["Phase 1: ACP v1 加固、运行底座与原生 Pi (TODO)"]
    P2["Phase 2: 原生 Claude/Codex、Fork 与子 Agent 底座钩子 (TODO)"]
    P3["Phase 3: 混沌套件、Windows CI 与漂移探针 (TODO)"]

    P0 --> P1 --> P2 --> P3
```

---

## Phase 0 — 分包提取与边界锁定（`DONE`）

目标：完成干净的平行解耦分包（零空壳目录），并打通全仓构建、静态检查、测试与 Desktop 打包链路。

- [x] **提取 `@maltor/process`（`packages/process`）**：纯 Node.js 内置模块（零三方依赖），实现 `ProcessRegistry`、`killProcessTree`（POSIX 进程组 `SIGTERM` → `SIGKILL` 升级与 Windows `taskkill` 路径）、`spawnManagedProcess` 与 `createProcessSpawner`，全部 4 项真实 OS 进程树回收测试通过。
- [x] **提取 `@maltor/agents`（`packages/agents`）**：单一 `.` 公共入口、协议无关标准接缝（`AgentDriver`、`AgentConnection`、`AgentSession`、`CanonicalAgentEvent`）、初始 ACP v1 驱动（`createAcpV1Driver`，`clientCapabilities: {}` 禁用 `fs` 与 `terminal`），以及第 2 层 Fake Agent 一致性测试。
- [x] **通过 `oxlint.config.ts` 强制平行解耦**：全部 24 条边界 lint 路径均已通过负向探针验证：
  - `@maltor/agents` 与 `@maltor/contract` 彻底平行（互不依赖）。
  - `@maltor/agents` 禁止引入 `node-pty`、Drizzle/SQLite、直接导入 `@maltor/process`，以及在 ACP 驱动边界之外导入原始 `@agentclientprotocol/sdk`。
  - `@maltor/process` 禁止引入任何外部包或内部 `@maltor/*` 包。
  - `apps/web` 与 `apps/desktop` 仅允许依赖 `@maltor/contract`。
- [x] **强制显式注入 `ProcessSpawner`**：`@maltor/agents` 通过注入的 `ProcessSpawner` 端口拉起子进程，无任何隐式 `node:child_process` 回退。
- [x] **验证打包与质量门禁**：`apps/daemon` 打包契约已通过 `alwaysBundle: [/^@maltor\//u]` 锁定；`pnpm check` 与 Desktop `stage:prod` 冒烟端到端通过。

> [!NOTE]
> **Phase-0 可选开发体验跟进项**：待多包并发开发频率上升时，为 `packages/agents/package.json` 与 `packages/process/package.json` 补齐 `@maltor/source` 自定义导出条件以实现免构建类型解析。

---

## Phase 1 — ACP v1 加固、运行底座与首个原生驱动（`TODO`）

目标：将 `acp-v1` 加固至可胜任过夜与交互运行，补齐核心运行时护栏，并用首个非 ACP 原生驱动（`native-pi`）真实检验多驱动 `AgentDriver` 抽象。

- [ ] **纯 UTF-8 `JsonLineFramer`（禁用 `readline`）**：实现公共字节级 NDJSON/JSONL 分帧器，严格仅按 `\n` 切分（去可选 `\r`）并配单行硬字节上限，杜绝 JSON 字符串内 `U+2028`/`U+2029` 破坏帧边界。
- [ ] **统一线级与 `stderr` 脱敏 + 背压**：将同一套 `redactSecrets(text)` 同时接入 `onWireTrace` 钩子与 4 KB `sanitizedStderrTail`（EOF 保证刷出）；实施 256 KB `tool_update.rawOutput` 截断（`truncated: true`）、单会话有界队列、控制流与追踪流分级及 6 类退出诊断。
- [ ] **Electron 环境清洗与路径归一化**：启动前剥离 `ELECTRON_RUN_AS_NODE` 与继承自父进程的会话变量；注入 `NO_PROXY=127.0.0.1,localhost,::1`；对注入路径执行 `expandHomePath` + `path.resolve`，同时为 macOS Keychain 敏感 CLI 保留展开后的字面路径。
- [ ] **ACP v1 垂直加固**：补齐 `auth_required` / `authenticate` 与轮次中 `auth_expired` 收敛、单飞 `SESSION_BUSY` 拒绝、显式 `turn_started` 事件与 `{ sessionId, turnId?, seq, timestampMs, providerEventId? }` 信封演进、拆分 `context_usage_updated` + `turn_usage_reported`（`scope: "turn" | "session_cumulative"`）、`systemPrompt` 注入（缺省首轮前置回退）、`clientPolicy` Fail-Closed `realpathSync.native` 检查、`approvalLeaseMs` 超时 Fail-Closed 与静默看门狗。
- [ ] **二进制发现与 SQLite 缓存能力探针**：
  - 结合 `shell-env` 登录态 `PATH`、常见 vendor 目录与 `systemCommandAliases`（如 `["agy", "antigravity"]`），并对包管理器（`npm`/`pnpm`/`uv`）实跑 `--version` 验退出码为 `0`。
  - 从全部三类来源（`initialize._meta`、`session/new.configOptions`、异步 `session/update`）提取模型、思考强度与斜杠命令元数据，写入 Daemon SQLite 的 `Probe + LiveConfiguration` 缓存。
  - 落实 3 道探针安全护栏：硬超时 + 进程树回收、非交互 / `--no-approve` 参数，以及支持时的 `--offline` 防止 OAuth Refresh Token 竞态。
- [ ] **三档空闲回收与全局热进程 LRU 上限**：
  - 无人值守后台阶段：完成后立即销毁子进程（`0 ms`）。
  - 交互式会话：支持 `resume` 的 CLI 空闲 2–3 分钟回收、不支持的 15–30 分钟回收、4 小时硬封顶，并受全局热进程 LRU 上限（6–8）约束。
- [ ] **`RestartContinuation` 与进程身份校验**：
  - 在 `@maltor/process` 持久化 `{ pid, pgid, executable, startedAt, spawnToken }`，重启清扫孤儿前校验 OS 进程身份，防止 PID 复用误杀。
  - 实现 Daemon 5 道安全闸门自动续跑（活跃/未归档/非人工 Stop、**绝不**越过挂起的人工审批或密钥输入、5 分钟内熔断上限 `<= 3` 次），经 `session/resume` 或 Context Handoff + 防副作用重做 `CONTINUE_PROMPT` 续跑。
- [ ] **ACP Registry 元数据与薄方言层**：内嵌官方 ACP `registry.json` 快照 + 在线刷新、`systemCommandAliases` 与纯函数方言插槽（首批覆盖 `agy` 的 `_meta.antigravity.{systemPrompt.append, eagerMcpServers, forceAllToolsEager, turnUsage}`、绝对路径 `--gemini-dir` / 相对路径 `--app-data-dir` 以及 `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1` / `AGY_CLI_DISABLE_AUTO_UPDATE=1`）。
- [ ] **防挂死活性看门狗、非交互默认环境与有界管道排空（策略 8 第 1–2 层）**：
  - 注入非交互子进程默认环境变量（`GIT_TERMINAL_PROMPT=0`、空 `GIT_ASKPASS`/`SSH_ASKPASS`、`GCM_INTERACTIVE=never`、`PAGER=cat`、`EDITOR=true`、`stdin: "ignore"`/`null`），在 Maltor 掌控执行边界的全部路径强制默认 `300 s` 单命令超时，并将退出后 stdout/stderr 排空限制在 `100–500 ms`（标记 `output_truncated: true`）。
  - 实现独立于空闲回收的双计时轮次活性看门狗（`10–15 分钟`静默阈值 + 无人值守子 Agent 追加 `+5 分钟`自动中止并返回 `timed_out_stalled` + 4 KB stderr 尾部 + 子 PID 树；`60–90 分钟`可延期硬墙钟上限；有界 HTTP 流空闲与重试预算）。
- [ ] **首个原生驱动 — `native-pi`（`pi --mode rpc`）**：
  - 替代损坏的社区 `pi-acp`，并在真实场景检验多驱动扩展（`steer`、`follow_up`、`compact`、`agent_settled` 收口、`clear_queue` → `abort`、精确单轮用量、`--offline`/`--no-approve` 探针护栏、独立 argv 参数拆分）。
  - 随包提供轻量注入式 `--extension` 桥接，统一实现 `tool_call` 审批（`extension_ui_request`/`response`）、`pi.registerMcpServer` 动态 HTTP MCP 注册、`before_agent_start` 系统提示词注入，以及**默认 `300 s` bash 命令超时**。

---

## Phase 2 — 旗舰原生驱动、会话 Fork 与子 Agent 底座钩子（`TODO`）

目标：交付旗舰订阅制 CLI 的高杠杆原生驱动，统一会话分叉与回滚能力，并为跨提供商子 Agent 编排补齐驱动层原语。

- [ ] **`native-claude`（`claude --output-format stream-json`）**：
  - 双向 `control_request`/`control_response`、运行中 `steer`（`priority: "now|next|later"`）、`rate_limit_event`（5h/7d 额度条）、`--bare` 无头 API Key 模式、`CLAUDE_CONFIG_DIR` 隔离（绝不改 `HOME`）、`can_use_tool` 回调、热切 `set_model`/`set_permission_mode`/`set_max_thinking_tokens`、`mcp_set_servers`、忽略未知 `system/*` 前向容忍，以及分段/差分 Token 归一化。
- [ ] **`native-codex`（`codex app-server`）**：
  - 通过 `codex app-server generate-ts --experimental` 从目标二进制生成类型，消费精选的 **22 条核心通知 + 10 个服务端请求**，启用 1 进程 N 线程复用、`turn/steer`（`expectedTurnId` + `clientUserMessageId`）、`thread/revert`（翻页 `thread/turns/list` + 状态重水合）与 `thread/fork`、`account/rateLimits/read`、`chatgptDeviceCode` SSH 登录、`read-only` `thread/resume` 沙箱护栏、保留 `mcp_elicitations: true` 的 `granular` 审批策略、`cli_auth_credentials_store="file"` 与 `[analytics] enabled = false`。
- [ ] **`forkSession` 驱动能力与有界跨引擎交接分叉（策略 3）**：
  - 打通 ACP（能力宣称时）、Pi、Claude 与 Codex 的**原生精确分叉**（仅拷贝已稳定历史、剥离后台子任务归属、保持 Prompt Cache 前缀顺序、显式正交 Git Worktree 选择）。
  - 实现**跨引擎交接分叉**（及上下文回滚回退路径），构造有界交接备忘录（`<= 30%` 目标上下文窗口且 `<= 64K` tokens），完整保护最近 5 组工具交换、工具请求与响应原子成对、显式省略标记、首轮认领 + 回滚，以及 UI 预览/编辑或**"空白上下文 + 仅 Worktree"**选项。
- [ ] **`StuckDetector` 滑动窗口死循环守卫、休眠时钟跳变守卫与递归停止树（策略 8 第 2–3 层）**：
  - 在第 2 层活性看门狗补齐**系统休眠 / 时钟跳变守卫**（检测心跳 Tick 墙钟跳变 `> 60 s`，唤醒时扣除休眠时长并重置静默宽限）。
  - 实现 20 事件滑动窗口 `StuckDetector`（`4×`、`3×`、`3×`、`6×`），进入 `STUCK` 前仅注入一次可执行纠偏提示。
  - 实现带停止标记覆盖的递归停止树、排队唤醒/任务取消、迟到回报抑制，以及升级 `@maltor/process` `killProcessTree`。
- [ ] **子 Agent 与编排底座钩子（策略 7）**：
  - **三层 MCP 注入与 `maltord mcp-bridge`**：宿主无关的本机回环 Streamable HTTP MCP（结合 `_meta.antigravity.eagerMcpServers` 等急加载提示）、面向未声明 `mcpCapabilities.http: true` CLI 的内置 `maltord mcp-bridge`（`stdio → HTTP`，经**环境变量**而非 CLI argv 传递会话级 Bearer Token）、`<= 8 KB` 延迟代理预算与提示词注入钩子（`<= 4,000` 字节）。
  - **核心+薄壳、`controlOwner` 接管与父线程三泳道**：共享 Daemon 编排核心（UI `oRPC`/WS、零 MCP 进程内工作流/看板调度器与最小 5 工具 Orchestrator MCP）、归一化 `origin: "provider_native"` 生命周期事件（`readOnly: true` + 孤儿保护）、显式 `controlOwner: "parent" | "human"` 接管开关与三条公平父输入泳道（`human_message`、`child_completion_wake`、`system_notification`）。
  - **三层并发与五类重试/配额熔断**：可配置并发上限（每父会话 `4` / 每提供商账号轮询 `4` / 全局 `8`）、五类重试与配额策略（短 `429` 原地等待 vs 长 `429`/`usage_limit` 释放槽位并标 `paused_usage_limit`，绝不静默切换模型）及连续 3 次非瞬态失败 `circuit_broken` 熔断。
  - **Worktree 交接与重启对账**：隔离工作树完成时在子分支自动封存 **handoff commit**、延迟工具 `worktree_diff`（`git merge-tree --write-tree`）/ `worktree_integrate`（squash/cherry-pick），以及 Daemon 重启对账将在途子 Agent 标为 `interrupted_by_restart`（绝不静默自动续跑）、合并通知父线程并提供显式 Resume/Discard 控件。
- [ ] **供应链安全的受控托管安装**：
  - 落地 `npm --ignore-scripts`、`uv tool install`、系统 `tar`/`unzip`（500 MB 上限 + Zip Slip/`realpath` 校验）、SHA-256 / GitHub Release digest / Receipt TOFU，以及 `@maltor/process` 白名单 Windows `.cmd` 启动器。

---

## Phase 3 — 生态抗压加固与漂移防护（`TODO`）

目标：在对抗性故障与跨平台环境下加固底座可靠性，并自动化监测 Tier-1 CLI 协议漂移。

- [ ] **混沌测试套件（`packages/agents/test/chaos/`）**：将全部 5 类故障注入场景（流中崩溃 / 忽略 `SIGTERM` 的僵尸树、畸形 JSONL 与 `U+2028`/`U+2029`、20 MB 输出与含密 `stderr` 洪峰、握手挂死与审批租约到期、OAuth 探针竞态与轮次中 `auth_expired`）纳入自动化 CI。
- [ ] **Windows `.cmd` 与 ConPTY 真机 CI 验证**：在真实 Windows runner 上验证 `@maltor/process` 进程树回收、白名单 `ComSpec /d /s /c` `.cmd` 转义、路径引号处理与包管理器 shim 回退（`nub`、`corepack`、`volta`）。
- [ ] **自动化 CLI 版本漂移探针**：建立定时/发版前漂移检测，对比实时 Tier-1 CLI 契约（`codex app-server generate-ts`、`claude` `system/init` 能力、`pi` RPC 命令、`agy` `_meta.antigravity`、官方 ACP `.protocol-matrix/latest.json`）与驱动假设，提前预警破坏性变更。

---

## 诚实验证与未决项追踪表

> 带日期的详细探针证据见 [CLI 协议探针实证档案（2026-12）](../../../../docs/research/2026-12-cli-protocol-probes.md)；常青协议契约见[协议与驱动规范](./protocol-and-drivers.md)。

| 已实证项 | 已定设计、待实施 | 仍须真机验证的未决项 |
| --- | --- | --- |
| `@agentclientprotocol/sdk@2.15.0` 源码核查（根入口即 v1、无 `env_var`）、官方 46-Agent ACP `registry.json` 与 `.protocol-matrix/latest.json`（42/43 协商 v1；`pi-acp@0.0.36` 在 `session/new` 报错），以及 **2026-12-18 全量 46-Agent Registry HTTP MCP 实测**（`44/46` 初始化成功、`2` 个上游 `uvx` 包装启动报错；`34/44` 声明 `http: true`，`claude-acp` 与 `codex-acp` 额外声明 `mcpCapabilities.acp: true`，含 `kiro` 与 `cline` 在内的 `10/44` 需走 `stdio → HTTP` 桥接） | `JsonLineFramer`（纯 UTF-8、禁 `readline`、单行字节上限）与覆盖线级 trace + 4 KB `sanitizedStderrTail` 的统一 `redactSecrets` | **`agy 1.5.32` 真实 LLM 对话轮次项**：非空 `session/list`（零步会话返回 `[]`）、非零 `turnUsage`，以及真实工具调用轮次中的 ACP `elicitation/create` 触发 |
| **Antigravity（`agy 1.5.32`）零 Token 本机实测（2026-12-17）**：`loadSession`（含跨进程重启持久化 ~21 ms）、`session/resume`（~6–11 ms）、`session/fork`（返回新 `sessionId`；`unstable_forkSession` 返回 `-32601`）、默认与 `--process-per-session` 双模式下的实连 Streamable HTTP 与 `stdio` MCP 握手（透传 `Authorization` 与自定义头；`type: "sse"` 走 Streamable HTTP POST）、默认多路复用 `agy acp`（~16 ms 热开）vs `--process-per-session`（~3.4–3.9 s）、`_meta.antigravity.{systemPrompt.append, eagerMcpServers, forceAllToolsEager, turnUsage}`（及 `authMethods`：`oauth-personal`/`gemini-api-key`/`agent-platform`，CLI 参数 `agy login --no-browser` 与 `agy acp --login`，无 `terminal-login` id），以及 `--gemini-dir`（绝对路径）/ `--app-data-dir`（相对路径）+ `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1` / `AGY_CLI_DISABLE_AUTO_UPDATE=1` 隔离怪癖 | `native-pi`（`pi --mode rpc` + 注入式 `--extension` 桥接）、`native-claude`（`stream-json`）与 `native-codex`（`app-server`，22 条核心通知 + 10 个服务端请求） | **Windows 原生进程树回收与 ConPTY / `.cmd` 路径**：在真机 Windows CI 下验证 `taskkill` / Job Objects、`ComSpec` 转义、ConPTY 及包管理器 shim 回退（`nub`、`corepack`、`volta`） |
| 本机只读 CLI 探针（2026-12-16）：`cursor-agent`（2,105 ms、`initialize._meta`）、`pi 1.10.0`、`claude 2.1.322`、`codex 0.177.4`、`nub` shim 拦截 `npm --version` | 三档热进程空闲回收 + 全局 LRU 上限 + 5 闸门 `RestartContinuation` + 持久化 PID/PGID 身份校验 | **非 Codex CLI 在严格沙箱下连本机 HTTP MCP**（Claude Code、`agy`、OpenCode） |
| Codex `workspace-write` 沙箱经 macOS Seatbelt 拦截 Shell `curl 127.0.0.1`，但 Codex 宿主 Rust HTTP MCP 直连本机畅通（20 ms `ready`） | 防挂死活性看门狗（含休眠时钟跳变守卫）+ 有界管道排空 + Pi 默认 bash 超时、`forkSession` + 有界跨引擎交接分叉（`<= 30%` / `64K` tokens）、`StuckDetector` + 递归停止树、Orchestrator MCP 钩子 + `maltord mcp-bridge` + `controlOwner`/三泳道/三层并发/五类重试 + `worktree_diff`/`worktree_integrate` + `interrupted_by_restart` 对账、受控托管安装器与 4 层混沌测试套件 | **高负载下的 Pi 扩展 MCP 注册实测**（`pi.registerMcpServer` 并发、重连与 `extension_ui_request` 延迟） |
| Phase-0 `@maltor/process` 与 `@maltor/agents` 提取、全部 24 条边界 lint 路径（负向探针验证）、全部 4 项真实 OS 进程树回收测试、`ProcessSpawner` 注入、锁定的 Daemon 打包、`pnpm check` 与 Desktop `stage:prod` | 面向实时契约与 Registry 快照的自动化 Tier-1 CLI 版本漂移探针 | **多 Profile 下 macOS Keychain 与 OAuth 自动续期真机行为**（跨 Claude Code、Codex 与 `agy` 升级）+ **真实 Codex `thread/revert` 多页翻页**与状态重水合竞态 |

## 关联文档

- [文档索引](./README.md)
- [算力底座架构](./architecture.md)
- [运行时策略](./runtime-policies.md)
- [协议与驱动规范](./protocol-and-drivers.md)
- [CLI 协议探针实证档案（2026-12）](../../../../docs/research/2026-12-cli-protocol-probes.md)
