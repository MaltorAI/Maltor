# ADR 003：多宿主机壳、并发连接与认证边界

- **状态**：已接受

## 背景

用户在本地工作站运行 Maltor，同时还会连接一个或多个远程 Linux/macOS/Windows `maltord` 宿主机（例如经 Tailscale）。在 UI 中切换宿主机不能中断后台工作，也不能丢失实时状态徽标；同时本地回环监听必须防范 DNS 重绑定和跨站请求。

## 决策

1. **三层解耦交付**：
   - `apps/web` 构建为静态资源，既可作为独立的 Web/PWA 壳使用，也可打包进 `apps/desktop`。
   - `apps/daemon`（`maltord`）是纯 API/WS 运行时，构建和发布时都**不**打包 `apps/web`。默认 `maltord start` 只提供纯 API/WS。静态资源服务由单一可选参数 `--web [path]`（或 `config.json` 中的 `"web": true | "<path>"`，也可用于 `maltord service install --web`）控制：`--web` 首次运行时惰性下载匹配的独立 `maltor-web` 静态归档包并缓存到 `~/.maltor/web/<version>/` 后提供；`--web <path>` 直接提供本地/离线自定义目录，不进行下载。
   - 不想自托管 Web 资源的用户，可选的零部署便利方案是在 GitHub Pages 或 Cloudflare Pages 上托管静态 PWA 壳（零后端、零中继）：浏览器通过 Tailscale HTTPS 直接连接用户自己的 `maltord`。`maltord pair` 二维码只携带短期有效的一次性配对码，绝不携带长期有效的 bearer token。
2. **并发 `HostConnectionPool` + `activeHostId`**：
   - `apps/web` 维护 `Map<HostId, HostConnection>`，使多个宿主机保持并发连接。
   - 切换 `activeHostId` 只改变聚焦视口和订阅层级：后台宿主机保留轻量的健康/运行/审批订阅，重量级流（PTY、大 diff）只为聚焦宿主机订阅。
3. **按 `hostId` 划分作用域的状态与服务端持有身份**：
   - 将所有 TanStack Query 键（`["host", hostId, ...]`）和 Zustand store（`storesByHost.get(hostId)`）按 `hostId` 划分作用域。
   - 每次 `maltord` 启动都生成 `daemonInstanceId`；WS `lastSeq` 的作用域为 `(daemonInstanceId, stream)`，因此重启或 `replay-too-old` 游标都能干净地回退到完整快照。
   - 变更类 RPC 包含客户端生成的 `idempotencyKey`。
4. **默认回环绑定与严格请求校验**：
   - 默认绑定 `127.0.0.1`（`dev: 14310`、`prod: 4310`、`test: 0`）。
   - 在 HTTP 和 WS 上用显式允许列表同时校验 `Origin` 和 `Host` 头。
   - 远程宿主机使用 HTTPS（Tailscale `*.ts.net`）和显式配对，签发可吊销、可轮换的 SHA-256 哈希存储 bearer token。

## 影响

- 用户可以在聚焦操作单个宿主机的过程中，同时监控多个宿主机的审批和活动运行。
- 回环 daemon 无需只依赖 CORS 头即可抵御 DNS 重绑定和 CSRF。

## 重新评估的触发条件

- 实现跨多主机的移动端后台通知时，重新评估 Web Push 架构（见 [dependencies-and-caveats.md](../notes/dependencies-and-caveats.md#4-多主机-web-pushvapid)）。
