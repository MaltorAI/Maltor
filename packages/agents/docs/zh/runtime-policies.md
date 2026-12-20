# 运行时策略

> [!IMPORTANT]
> **文档与代码同步要求**：本文档是 Maltor 跨 `@maltor/agents`、`@maltor/process` 与 `apps/daemon` 运行时策略的唯一规范真源。任何修改策略、状态迁移、安全不变量或数值阈值的代码变更，必须在同一 PR 中同步更新英文主文档与 `zh/runtime-policies.md`。

交付顺序见[交付路线图](./roadmap.md)。

## 1. 进程生命周期、多路复用与三档空闲回收

`@maltor/process` 负责分离进程组拉起与树级回收；`apps/daemon` 负责热进程池、多路复用模式（默认 `isolated_per_session` **1 会话 = 1 OS 进程**；仅对经验证驱动显式开启 `shared_per_profile`——见[协议与驱动规范](./protocol-and-drivers.md)）与三档空闲回收：

| 档位 / 场景 | 空闲回收阈值 | 行为说明 |
| --- | --- | --- |
| **无人值守 / 后台步骤** | **立即回收（`0 ms`）** | 轮次稳定收敛且无挂起后台任务时立即销毁进程 |
| **A 档：可恢复交互会话**（`resumeSession: true` / 原生恢复） | **2–3 分钟**（默认 `150 s`） | 优雅关闭（`session/close` 或 stdin EOF）；下条消息通过 `session/resume` 无感复活 |
| **B 档：不可恢复交互会话**（`resumeSession: false`） | **15–30 分钟**（默认 `20 min`） | 延长驻留以保留内存上下文；回收后由 Daemon 通过 Context Handoff 续接 |
| **C 档：绝对硬封顶** | **4 小时（`4 h`）** | 无论是否支持恢复均强制回收，防止内存膨胀与陈旧认证态 |
| **全局热池 LRU 上限** | **最多 6–8 个热空闲进程**（默认 `8`） | 超限时优先按 LRU 淘汰 A 档，再淘汰 B 档；绝不淘汰活跃轮次进程 |

```mermaid
stateDiagram-v2
    [*] --> Cold
    Cold --> ActiveTurn: "建立连接 + 创建/恢复会话 + startTurn"
    ActiveTurn --> WaitingApproval: "触发 permission_request 或 elicitation"
    WaitingApproval --> ActiveTurn: "已批准 / 已答复"
    WaitingApproval --> Evicting: "approvalLeaseMs 租约到期 (Fail-Closed)"
    ActiveTurn --> Evicting: "无人值守步骤完成 (0ms 立即销毁)"
    ActiveTurn --> WarmIdle: "交互轮次完成"
    WarmIdle --> ActiveTurn: "收到新消息 (热命中)"
    WarmIdle --> Evicting: "A档(2-3m) / B档(15-30m) / C档(4h) / LRU(6-8)"
    ActiveTurn --> Evicting: "取消 / 致命错误 / 崩溃"
    Evicting --> Terminated: "优雅关闭 -> SIGTERM -> SIGKILL 进程组"
    Terminated --> Cold: "下轮通过 resume 或 handoff 无感复活"
```

> **文档与代码同步要求**：任何修改本策略或其阈值的代码变更，必须在同一 PR 中同步更新英文主文档与本 `zh/` 镜像。

## 2. 二进制发现 vs Profile 能力探针

Maltor 严格区分轻量二进制发现与协议级能力探测，确保 Daemon 启动与界面切换绝不拉起沉重运行时：

| 层级 | 执行机制 | 延迟与开销 | 产出结果 |
| --- | --- | --- | --- |
| **Layer 1：二进制发现** | 解析登录态 `PATH`（`shell-env`）、vendor 目录与 `systemCommandAliases`（如 `["agy", "antigravity"]`）；Maltor 托管目录追加在末尾。**反 Shim 守卫**：实跑 `<binary> --version` 并要求**退出码为 `0`** | ~0 ms 至数十 ms；零协议启动、零网络、零 Token | 可执行路径、版本号、可用性状态 |
| **Layer 2：能力探针** | 零 Token 协议握手（`initialize`/`session/new`、`get_state`、`model/list`），监听全部 3 处元数据来源（`initialize._meta`、`session/new.configOptions`、异步 `available_commands_update`） | 100 ms–2.5 s；零 Token；缓存于 SQLite（`Probe + LiveConfiguration`） | 能力集、模型、思考档位、模式、CLI 原生斜杠命令 |

- **三条 Layer 2 探针守卫**：（1）**严格按需触发**（新建 Profile、手动刷新、登录后——严禁在启动循环、定时器或 UI 切页触发）；（2）**`auth_required` 登录后自动复探**；（3）**防止 OAuth 令牌轮换竞态**（支持时必传 `--offline`/`--no-approve`，并通过优雅 stdin EOF 退出而非粗暴 `SIGKILL`）。
- **三层 `/` 斜杠命令路由**：（1）**Maltor 内置命令**（`/handoff`、`/rewind`、`/spec`、`/compact`）由 `apps/daemon` 拦截；（2）**本地 Skills**（`.agents/skills/*/SKILL.md`，约 ~10 ms 扫描）；（3）**CLI 原生命令**来自 Layer 2 缓存并原样透传。

> **文档与代码同步要求**：任何修改本策略或其阈值的代码变更，必须在同一 PR 中同步更新英文主文档与本 `zh/` 镜像。

## 3. 会话续跑、重启恢复与会话分叉

### Daemon 重启恢复（`RestartContinuation`）

运行中轮次无法跨 Daemon 崩溃热迁移。重启时，`@maltor/process` **仅**在校验 OS 进程身份（`{ pid, pgid, executable, startedAt, spawnToken }`）后才回收残留孤儿进程组。`apps/daemon` 对账孤儿 `running`/`waiting` Run，并仅在全部 **5 道安全闸门**通过时自动续跑：

1. 所属线程与 Run 未归档、未删除。
2. 该 Run 并非用户手动 Stop 停止。
3. 该 Run **未卡在**人工 `permission_request` 或密钥/URL 交互请求上。
4. **5 分钟窗口内**连续重启续跑次数 **<= 3 次**（防崩溃死循环熔断）。
5. 目标工作区/Worktree 路径仍存在且可正常解析。

通过全部 5 道闸门后经原生 `session/resume` 或 Context Handoff 注入防副作用重做 `CONTINUE_PROMPT` 续跑；任一不通过则收敛为 `interrupted_unknown`。

### 双路径会话分叉与上下文回滚

Maltor 严格区分同引擎无损分支与跨引擎有界交接，**绝不将跨引擎回放伪装为无损分叉**：

| 路径 | 触发条件 | 强制不变量 |
| --- | --- | --- |
| **原生精确分叉** | 同驱动/同 Profile 且驱动支持原生分叉 | **仅拷贝已稳定历史**（排除运行中轮次/挂起工具）；**剥离后台子任务归属**；保持 **Prompt Cache 前缀顺序**；Git Worktree 分叉作为显式正交选择 |
| **跨引擎交接分叉** | 切换驱动或当前 CLI 不支持原生分叉 | 硬备忘录预算 **`<= 30%` 目标上下文窗口 且 `<= 64K`（`64,000`）tokens**（扣除当前 Prompt；第 1 级锚点恒完整）；保护**最近 5 组工具交换**并脱敏更早输出（保留可回查 ID）；工具请求与响应**原子成对**；附带**显式省略标记**；**首轮认领 + 失败/取消回滚**；UI 明确标注并支持预览/编辑及**"空白上下文 + 仅 Worktree"**选项 |

- **上下文回滚回退**：当 `nativeContextRewind` 不可用（所有 ACP v1 驱动）时，回退 Git 检查点（`git write-tree` / `commitSha`）、终止旧进程并走有界 Context Handoff 重建会话。

> **文档与代码同步要求**：任何修改本策略或其阈值的代码变更，必须在同一 PR 中同步更新英文主文档与本 `zh/` 镜像。

## 4. 审批租约、权限天花板与全链路背压

- **审批租约与交互安全**：挂起的 `permission_request` / `elicitation_requested` 在显式 `approvalLeaseMs` 上限（无人值守任务 **30–120 分钟**）下暂停静默看门狗；到期严格 **Fail-Closed**（拒绝/取消、中止轮次、标为 `BLOCKED`，绝不超时放行）。`mode: "url"` 跳转需用户显式点击确认，且 **10 分钟**后过期。
- **权限天花板与三层诚实边界**：子任务权限天花板不得高于父任务（试图提权返回 `runtime_mode_escalation_denied`）。绝不将第 1 层包装为 OS 沙箱：（1）**运行期 `clientPolicy`**（`realpathSync.native` Fail-Closed = 审批体验与防误操作）；（2）**阶段后 Git 门禁**（`git diff --name-only` = 禁改文件约束）；（3）**OS 沙箱**（Seatbelt / Bubblewrap / 容器 = 真正的非受信代码边界）。

| 机制 | 阈值 / 不变量 |
| --- | --- |
| **单会话单飞守卫** | 对活跃 `AgentSession` 并发调用 `startTurn` / `sendPrompt` 必须抛出 `SESSION_BUSY` |
| **工具输出硬截断** | 单条 `tool_update.rawOutput` / stdout 载荷超过 **256 KB** 截断并标记 `truncated: true` |
| **事件队列与 WS 背压** | 单会话队列有界；WS 按 `bufferedAmount` 断开慢消费者走快照/游标补发；区分必落库 `control` 与可截断 `trace` 流 |
| **Stderr 环形缓冲** | 每进程有界 **4 KB** `sanitizedStderrTail`，EOF 保证刷出 |
| **统一敏感信息脱敏** | 统一 `redactSecrets(text)` 管线必须**同时**覆盖 `onWireTrace` / `acp-trace/*.ndjson` **与** `stderr` / `sanitizedStderrTail` |

> **文档与代码同步要求**：任何修改本策略或其阈值的代码变更，必须在同一 PR 中同步更新英文主文档与本 `zh/` 镜像。

## 5. 多模态 Token 优化与提示词装帧

由 `apps/daemon` 在向 `@maltor/agents` 派发 Prompt 前统一执行：

- **懒物化附件**：压缩图片存内容寻址 `blobs/<sha256>.webp`（经 `/api/blobs/<sha256>` 访问，绝不持久化 `blob://`）；超大文本/日志/PDF 落盘至工作区临时目录，仅注入**文件路径 + 总行数 + 头部 30 行 / 尾部 50 行预览**（通常节省 >90% Token）。
- **图片缩放与多轮衰减**：发送前默认按长边 **1568 px**（约 ~1,600 tokens）缩放并保留原图；多轮续聊与 Handoff 仅保留最近 **1–2 轮**完整图片，更早图片降级为紧凑墓碑（`[Archived image: attachmentId + brief description]`）。
- **提示词分段预算**：所有注入的编排、指令与装帧分段严格控制在 **`<= 4,000` UTF-8 字节**以内，避免受 ~4 KB 截断限制的 CLI 静默丢失规则。

> **文档与代码同步要求**：任何修改本策略或其阈值的代码变更，必须在同一 PR 中同步更新英文主文档与本 `zh/` 镜像。

## 6. 跨驱动安全与 Profile 隔离

底层跨驱动传输、`JsonLineFramer`、`~`/Keychain 字面路径、回环 HTTP MCP 与统一 Token 计费归一化不变量以[协议与驱动规范](./protocol-and-drivers.md#4-五条跨驱动底座硬不变量)为唯一真源。在策略层，Maltor 按三档诚实标识 Profile 隔离强度：

| 隔离档位 | 说明 | 硬策略约束 |
| --- | --- | --- |
| **`L0 shared_user_env`** | 复用宿主机用户默认 CLI 配置目录 | **禁止**提供一键删除配置目录功能 |
| **`L1 isolated_config_dir`** | 同 OS 用户独立配置目录 + `.maltor-profile-marker` 防误删标记 | 绝不拷贝或解析私有 OAuth 凭据；绝不篡改 `HOME`（破坏 macOS Keychain）；无头纯 API Key Claude 任务优先使用 `--bare` |
| **`L2 os_sandbox`** | OS 级强隔离（Seatbelt / Bubblewrap / 容器） | 真正防御恶意提示词注入与越权访问 |

> **文档与代码同步要求**：任何修改本策略或其阈值的代码变更，必须在同一 PR 中同步更新英文主文档与本 `zh/` 镜像。

## 7. 跨 Agent 子代理编排策略基线

`@maltor/daemon` 持有共享的有状态编排核心（调用无状态 `@maltor/agents` 提供 MCP 注入、提示词装帧与原生子 Agent 事件钩子），并通过三个薄壳对外暴露：**UI（`oRPC`/WS）**、**进程内工作流/看板调度器（零 MCP）**，以及面向外部运行中 Agent 的 **Orchestrator MCP Server**（保持 MCP 面最小化）。

### 核心 5 工具 MCP 面、延迟发现（`<= 8 KB`）与三层传输路由

| 工具名 | 暴露层级 | 职责 |
| --- | --- | --- |
| `orchestrator_capabilities` | 核心直出 | 探测驱动、Profile、模型、参数选项与运行模式（`canRunChildTask`、`canRunCrossProviderChildTask`、`constraints[]`） |
| `delegate_task` | 核心直出 | 派生子任务（`task`，可选 `target`、`isolation: "shared" \| "worktree"`、`mode`、`role`、`runtimeMode`） |
| `task_status` | 核心直出 | 读取子任务状态与结果（`readOnly: false`，读取同时确认终态交付） |
| `task_send` | 核心直出 | 向子任务投递指令，显式携带 `delivery: "steer" \| "follow_up"` 语义 |
| `task_cancel` | 核心直出 | 取消子任务并级联取消后代与活跃监听 |
| `tool_search`（+ 可选 `tool_call`） | 延迟发现 | 按需检索非核心工具，强制内联 MCP Schema 载荷 **`<= 8 KB`（`8,000` 字节）**硬上限 |

- **三层 MCP 传输路由**：
  1. **直连本机回环 Streamable HTTP**（`127.0.0.1`，可用时启用驱动急加载提示如 `_meta.antigravity.eagerMcpServers`）；
  2. **自动注入内置薄 `stdio → HTTP` 桥接器**（`maltord mcp-bridge`，通过**环境变量而非 CLI argv** 传递会话级 Bearer Token 以防进程列表泄露），覆盖未声明 `mcpCapabilities.http: true` 的 CLI；
  3. **终端回退通道**严格仅限白名单中“接受 MCP 配置却静默丢弃 MCP 工具暴露”的特定 CLI。

### 身份鉴权、人工接管、并发上限与五类重试/配额策略

- **身份与深度围栏**：每会话生成 `randomBytes(32)` Bearer 令牌，**仅存 SHA-256 哈希**映射 `{ threadId, providerSessionId, profileId, isSubagent, depth }`；工具入参绝不接受 `callerThreadId` 或 `depth`。强制墙钟 + 单调时钟双重 **24 小时**活性窗口，拒绝浏览器 `Origin`（`403`），强制父级权限天花板（`runtime_mode_escalation_denied`）及数据库推导硬深度围栏 **`maxDepth = 4`**（异常配置回退 `4`，叶子子 Agent 隐藏委派工具）。
- **被动唤醒、反轮询与父线程公平三泳道**：异步返回附带明确反轮询 `next` 指引；异步委派用 `completionWake: "always"`，短时同步等待（`<= 45 s`）用 `"settled_only"`（超时或取消升级为 `"always"`）。并发完成的兄弟任务在父线程键控锁下合并为单条唤醒（`taskIds[]` + 单调 `generation`）并撤回陈旧排队唤醒；内联摘要受轻量字节预算约束，超限降级为 `"Use task_status with taskId <id>"`。父线程输入队列采用**三条公平泳道**（`human_message`、`child_completion_wake`、`system_notification`），确保并发子任务回报绝不饿死用户输入。
- **分级升级、人工介入与显式接管**：需求澄清/设计提问（`user_input`/`question`）路由给**父 Agent**；`permission_request` 与 URL 交互严格路由给**人类用户**（父 Agent 绝不可静默代批）。编排器托管（`app_owned`）子 Agent 为可交互线程（人类轮次中发消息即 `steer`；人类代答挂起子问题会自动取消排队中的父级唤醒），而 `provider_native` 子 Agent 保持 **`readOnly: true`**。提供显式 `controlOwner: "parent" | "human"` 接管开关（默认 `"parent"`）：切换为 `"human"` 期间暂停父侧看门狗超时、拒绝父级 `task_cancel`/`task_send`（并通知父级当前由用户接管），退出时提供**将结果交还父级**或**分离为独立线程**两个显式动作。
- **三层可配置并发上限**：默认每父会话 **4** 个活跃子 Agent、每提供商账号/实例 **4** 个（跨父会话公平轮询）、全局 **8** 个。
- **五类失败重试/配额策略与熔断**（**绝不**静默切换至不同或更贵的模型；**连续 3 次非瞬态失败**触发 `circuit_broken`）：

| 失败类别 | 处理策略 |
| --- | --- |
| **瞬态网络 / 5xx / 流超时** | 有界指数退避 + 抖动（**3–5** 次重试；超时重试封顶 **3** 次） |
| **短 `429`**（`Retry-After <=` 可配阈值，默认 **15 分钟**） | 原地等待并重试 |
| **长 `429`**（`Retry-After >` 阈值）或**订阅额度耗尽**（带 `resetAt` 的 `usage_limit`） | 立即释放并发槽位，标为 `paused_usage_limit`，等待额度重置或用户/父级显式切换模型 |
| **确定性硬错误**（`401`/`403`、`400`、`context_length_exceeded`、`404`、`budget_exceeded`） | 零重试立即停止 |
| **轮次中进程崩溃** | 绝不盲目重放带副作用轮次；标为中断态等待显式恢复 |

### Worktree 交接闭环、重启对账与统一投影

- **Worktree 隔离与交接闭环**：`isolation: "worktree"` 必须从父检出精确 `commitSha` 分叉（`startFromOrigin: false`），记录谱系、上报基线偏离，且**严禁隐式自动合并**。隔离工作树子 Agent 完成时若存在未提交修改，`@maltor/daemon` 在子专属分支上封存一个可识别的 **handoff commit**（绝不触碰父分支或执行 push），并在 `task_status` 中回报 `branch`、`changedFiles`、`diffStat` 与 `baseCommit -> headCommit`。延迟 MCP 工具与 UI 提供只读零脏树冲突预检（`worktree_diff`，基于 `git merge-tree --write-tree`）及显式受控集成（`worktree_integrate`，支持 squash/cherry-pick，遇冲突干净中止且绝不弄脏父工作区）或直接创建 PR。清理与线程删除/存储修剪绑定；仅在 `result_available` 且 `pendingBackgroundTasks` 为空时释放子进程。
- **Daemon 重启对账**：Daemon 启动时经 `@maltor/process` 身份校验对账持久化在途子 Agent 运行记录（回收存活孤儿），将中断子 Agent 标为 `interrupted_by_restart` 并保留历史与子分支（**重启绝不静默自动续跑**），向父线程发出合并状态通知，并提供显式 **Resume / Discard** 控件。
- **统一投影与路由**：同一张 `subagents` 表承载 `origin: "provider_native" | "app_owned"`（状态 `working | waiting_for_children | result_available`，配 `endOrphanedNativeSubagent` 孤儿清理）；`provider_native` 标为 **`readOnly: true`**。同提供商、同模型、共享检出优先走原生子 Agent；跨提供商、自定义设置、`isolation: "worktree"` 或后台异步统一走 `delegate_task`。

> **文档与代码同步要求**：任何修改本策略或其阈值的代码变更，必须在同一 PR 中同步更新英文主文档与本 `zh/` 镜像。

## 8. 防挂死看门狗、有界执行与死循环保护

### Layer 1 —— 非交互默认环境、命令超时与有界管道排空

| 护栏项 | 策略 / 阈值 | 设计理由 |
| --- | --- | --- |
| **非交互环境变量** | 注入 `GIT_TERMINAL_PROMPT=0`、空 `GIT_ASKPASS=""`/`SSH_ASKPASS=""`、`GCM_INTERACTIVE=never`、`PAGER=cat`、`EDITOR=true`、`stdin: "ignore"`/`null` | 消除常见凭据/分页器/编辑器交互阻塞（直开 `/dev/tty` 仍需外层超时兜底） |
| **单工具命令超时** | Maltor 掌控执行边界的全部路径默认 **`300 s`**（可配置）——显式包含注入的 Pi `--extension` 桥接 | 防止 Shell 无限挂起（Pi 内置 `bash` 与 RPC `prompt` 无默认截止时间） |
| **退出后管道排空** | 子进程退出后排空上限 **`100–500 ms`**；强行关闭继承管道并标 `output_truncated: true` | 防止守护化后代持有继承管道导致完成事件永久挂死 |

### Layer 2 —— 双计时活性看门狗（独立于 `busy`）

`busy` 标志绝不可掩盖静默假死轮次：

1. **活性追踪**：每次收到流式 Token、协议事件或工具输出字节刷新 `lastActivityAt`；**仅**在 `waiting_for_user`（受策略 4 `approvalLeaseMs` 封顶，或策略 7 `controlOwner: "human"` 暂停父侧超时）期间暂停静默计时。
2. **静默看门狗（`working` 默认 `10–15 分钟`）**：触发活性探针（`get_state` / 子 PID 树），在 UI 弹出**中断 / 强杀 / 延期**控件；无人值守子 Agent 追加 **`+5 分钟`**后自动中止并返回 `timed_out_stalled`、**4 KB** 脱敏 `stderr` 尾部及活跃子 PID 树。
3. **硬墙钟上限（无人值守子 Agent 默认 `60–90 分钟`，可延期）**：防止滴流输出或低频轮询导致后台无限挂跑。
4. **有界 HTTP 流空闲与重试**：绝不将 `0`/禁用映射为 `2147483647 ms` 哨兵值；强制流空闲上限（`300 s`）、`Retry-After <= 15 min`、总重试最多 `10` 次、超时重试最多 `2–3` 次。
5. **系统休眠 / 时钟跳变守卫**：在周期性心跳 Tick 中通过墙钟跳变检测 OS 休眠/挂起（如单次 Tick 跳变 `> 60 s`），唤醒时扣除休眠时长并重置静默宽限，确保合盖休眠绝不触发大面积假死误杀。

### Layer 3 —— 滑动窗口 `StuckDetector` 与递归停止树

监控自上次用户消息或恢复以来的**最近 20 条事件**：

| 死循环模式 | 阈值 | 检测规则 |
| --- | --- | --- |
| **重复动作 + 观察** | **`4×`** | 归一化后的相同工具调用 + 等价观察结果连续重复 |
| **重复动作 + 连续报错** | **`3×`** | 相同失败动作/错误连续出现（按批次 ID 去重并行工具调用） |
| **连续无进展独白** | **`3×`** | 连续助手轮次无工具调用、无产物变更或有效用户交接 |
| **交替震荡循环** | **`6×`** | 动作/观察呈 `A -> B -> A -> B` 交替震荡 |

- **进入 `STUCK` 前仅给一次纠偏**：首次触发注入**一条**可执行纠偏提示；若循环持续，转入 `STUCK` 并通知用户或父 Agent。
- **递归停止树与停止标记覆盖**：取消父 Run 递归停止全部后代、取消排队唤醒与后台任务、抑制迟到回报、打下停止标记即时终止异步抵达子任务，并在协作中止超时后升级 `@maltor/process` `killProcessTree`。

> **文档与代码同步要求**：任何修改本策略或其阈值的代码变更，必须在同一 PR 中同步更新英文主文档与本 `zh/` 镜像。

## 关联文档

- [文档索引](./README.md)
- [算力底座架构](./architecture.md)
- [协议与驱动规范](./protocol-and-drivers.md)
- [交付路线图](./roadmap.md)
- [Maltor 架构总览](../../../../docs/zh/architecture/overview.md)
