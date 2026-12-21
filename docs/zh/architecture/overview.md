# 架构概览

## 1. 物理拓扑（三层解耦模型）

Maltor 将轻量 UI 客户端与 `maltord` 宿主机运行时分离。一个客户端可以同时连接一个本地宿主机和一个或多个远程宿主机。

```mermaid
flowchart LR
    subgraph Clients["客户端（无状态 UI 壳）"]
        Desktop["桌面应用（Electron 轻量壳<br/>打包 apps/web）"]
        Web["Web / 移动端壳（静态 apps/web）"]
    end

    subgraph LocalHost["本地宿主机（macOS / Windows / Linux）"]
        LocalDaemon["maltord（Node 24 API + WS）"]
        LocalStore[("node:sqlite + 本地文件系统")]
        LocalProcs["操作系统子进程（stdio + PTY）"]
        LocalDaemon --> LocalStore
        LocalDaemon --> LocalProcs
    end

    subgraph RemoteHost["远程宿主机（macOS / Windows / Linux<br/>经 Tailscale HTTPS）"]
        RemoteDaemon["maltord（Node 24 API + WS）"]
        RemoteStore[("node:sqlite + 本地文件系统")]
        RemoteProcs["操作系统子进程（stdio + PTY）"]
        RemoteDaemon --> RemoteStore
        RemoteDaemon --> RemoteProcs
    end

    Desktop <-->|"HTTP + WS (127.0.0.1)"| LocalDaemon
    Desktop <-->|"HTTPS + WSS (*.ts.net)"| RemoteDaemon
    Web <-->|"HTTP + WS (127.0.0.1)"| LocalDaemon
    Web <-->|"HTTPS + WSS (*.ts.net)"| RemoteDaemon
```

`apps/daemon`（`maltord`）是纯 API 与 WebSocket 运行时。构建和发布时它都**不**打包 `apps/web`。默认情况下，`maltord start` 只提供纯 API/WS（不提供静态 Web 资源）。静态资源服务由单一可选参数 `--web [path]`（或 `config.json` 中的 `"web": true | "<path>"`，也可用于 `maltord service install --web`）控制：

- `maltord start --web`：首次运行时惰性下载匹配的独立 `maltor-web` 静态归档包并缓存到 `~/.maltor/web/<version>/`，随后提供该静态资源。
- `maltord start --web <path>`：直接提供本地/离线自定义目录，不进行下载。

对于不想自托管 Web 资源的用户，可选的零部署便利方案是在 GitHub Pages 或 Cloudflare Pages 上托管静态 PWA 壳（零后端、零中继）：浏览器通过 Tailscale HTTPS 直接连接用户自己的 `maltord`。`maltord pair` 二维码只携带短期有效的一次性配对码，绝不携带长期有效的 bearer token。

---

## 2. 并发多宿主机连接模型

将活动 UI 视口从宿主机 A 切换到宿主机 B **不会**停止宿主机 A 的 daemon 任务，也**不会**断开宿主机 A 的客户端连接。

- **`HostConnectionPool`**：`@maltor/web` 的宿主机连接模块维护 `Map<HostId, HostConnection>`。每个宿主机各自持有 WebSocket、`daemonInstanceId`、`lastSeq`、认证状态，以及按 `hostId` 作用域隔离的状态桶：
  - TanStack Query 键：`["host", hostId, ...]`
  - Zustand 实时 store：`storesByHost.get(hostId)`
- **聚焦视口与通道分级**：`activeHostId` 决定哪个宿主机渲染在主视口中，以及哪些 WebSocket 通道处于活动状态：
  - **后台已连接宿主机**：保持订阅轻量通道（daemon 健康状态、活动运行计数、待审批徽标）。
  - **聚焦宿主机（`activeHostId`）**：仅在聚焦时订阅重量级流（PTY 输出分块、大 diff、实时工具日志）。
- **显式的每宿主机连接状态**： `connecting | connected | degraded | reconnecting | offline | auth-expired | host-unavailable | replay-too-old`
- **服务端持有的身份与重放**：
  - 每个 `maltord` 实例在启动时生成 `daemonInstanceId`，并提供能力文档。
  - 事件序列号（`lastSeq`）的作用域为 `(daemonInstanceId, stream)`。如果 `maltord` 重启（产生新的 `daemonInstanceId`），或客户端游标落后于内存环形缓冲区（`replay-too-old`），客户端会重置游标并获取完整快照。
  - 变更类 RPC 包含客户端生成的 `idempotencyKey`，因此跨重连重试不会重复产生副作用。

---

## 3. 有界 Monorepo 依赖 DAG

```mermaid
flowchart TD
    Process["packages/process (@maltor/process)<br/>纯 Node.js 进程组与树回收"]
    Agents["packages/agents (@maltor/agents)<br/>无状态 Agent 算力底座（ACP v1 / 原生）"]
    Contract["packages/contract (@maltor/contract)<br/>Zod v4 + @orpc/contract + WS 信封"]
    UI["packages/ui (@maltor/ui)<br/>纯展示 L0-L4 令牌、原语与业务无关块"]
    Daemon["apps/daemon (@maltor/daemon)<br/>有状态宿主 + 组合装配根"]
    Web["apps/web (@maltor/web)"]
    Desktop["apps/desktop (@maltor/desktop)"]
    DesignSystem["apps/design-system (@maltor/design-system)<br/>内部 UI 画廊与工作台"]

    Daemon --> Process
    Daemon --> Agents
    Daemon --> Contract
    Web --> Contract
    Web --> UI
    Desktop --> Contract
    DesignSystem --> UI
```

拓扑角色不变量（精确的逐包依赖白名单由 `oxlint.config.ts` 机械化强制执行，权威定义见 [ADR 001：Monorepo 包边界](../adrs/001-monorepo-package-boundaries.md)）：

- `apps/*` 是可运行/可部署应用壳，**禁止跨应用导入**。客户端/UI 应用仅可依赖客户端安全的共享 `packages/*`，绝不依赖 Node/原生运行时包。
- `packages/*` 是有界、无状态、领域无关的能力包，**能力包之间保持平行解耦、零依赖边**——仅由消费侧 `apps/*` 装配接线。业务域作为垂直切片留在 `apps/*` 内，绝不拆成 npm 包。

深入了解各能力包请参阅：

- [Agent 算力底座（`packages/agents/docs/zh/README.md`）](../../../packages/agents/docs/zh/README.md) — 协议超集、驱动矩阵、运行策略与路线图。
- [`@maltor/process` 规范（`packages/process/AGENTS.md`）](../../../packages/process/AGENTS.md) — 分离进程组启动与跨平台进程树回收不变量。
- [`@maltor/ui` 规范（`packages/ui/AGENTS.zh-CN.md`）](../../../packages/ui/AGENTS.zh-CN.md) — 纯展示 `L0–L4` 设计令牌、`ThemePack` 引擎、原语、块与布局壳。

### Daemon 逻辑分层（`@maltor/daemon`）

| 层级 | 职责 |
| --- | --- |
| `compose/` | 按领域拆分的组合装配模块，装配 `@maltor/process`、`@maltor/agents` 与 daemon 适配器（不设单一巨石装配根） |
| `features/` | 仅依赖端口/接口的业务模块；不跨 feature 导入私有实现；纯领域/状态逻辑与运行时/持久化绑定保持清晰分离 |
| `infrastructure/` | daemon 拥有的具体适配器：SQLite（`node:sqlite` + Drizzle）、PTY 进程池（`node-pty@1.1.0`，唯一允许原生插件的边界）、Git worktree/快照、认证（`Origin`/`Host` 校验、token 哈希、配对）与 `pino` 遥测；精确路径白名单由 `oxlint.config.ts` 强制执行 |
| `transport/` | Hono HTTP/oRPC 传输、多路复用 `ws` 服务器、可选静态 `--web [path]` 挂载 |
| `runtime/` | 启动、写入 `runtime.json`、启动崩溃恢复、电源管理 |

---

## 4. 网络、认证、存储与操作系统边界

- **默认绑定与端口**：
  - 默认绑定 `127.0.0.1`（`dev: 14310`、`prod: 4310`、`test: 0`）。
  - 开发预览端口保留在 `43xx` 之外（例如 `15000–15999`）。
  - 绝不默认使用 `--host 0.0.0.0`。远程访问使用 Tailscale HTTPS（`*.ts.net`）或显式指定网卡绑定。
- **Origin、Host 与认证安全**：
  - 在每个 HTTP 和 WebSocket 请求上，用显式允许列表同时校验 `Origin` 和 `Host` 头（防止针对 `127.0.0.1` 的 DNS 重绑定和跨站请求）。不要只依赖 CORS。
  - **本地开发 Electron**：`maltord` 将端口和随机会话 token 写入 `~/.maltor-dev/runtime.json`（`0600` 权限），供 `apps/desktop` 读取。
  - **本地生产桌面端**：`apps/desktop` 通过 `utilityProcess.fork()` 启动 `maltord`，并在进程建立阶段传入临时凭据。
  - **远程宿主机**：显式配对流程，签发可吊销、可轮换的 bearer token（在 daemon 侧以 SHA-256 哈希存储）。
  - **PWA Service Worker**：绝不能缓存已认证的 API 响应或 blob 响应。
- **媒体存储**：
  - 将压缩后的图片存放在 `blobs/<sha256>.webp`，并通过按宿主机划分作用域的 HTTP 端点（`/api/blobs/<sha256>`）提供访问。绝不要把 `blob://` 用作持久化 URI scheme。
- **电源与凭据归属**：
  - `apps/daemon` 负责无头宿主机的跨平台电源保活与密钥存储：
    - macOS：`caffeinate -i`（仅阻止空闲睡眠；不阻止合盖睡眠）。
    - Linux：`systemd-inhibit`。
    - Windows：运行 Electron 时使用桌面托盘 `powerSaveBlocker`；无头 Windows 使用轻量辅助脚本。绝不添加 Win32 FFI 原生模块。
