# WAVE-2B: `apps/daemon` (`maltord`) 传输层、Streamable HTTP MCP 与单二进制交付

- Status: In Progress <!-- Spec Ready | In Progress | In Audit | Verified -->
- Tier: T3
- Packages: `apps/daemon` (`maltord`), `Cargo.toml`
- Out of Scope: 修改或删除并跑期存量 TypeScript `apps/daemon/src/*.ts` 与 `apps/daemon/test/*.ts`（归属 `WAVE-4`）、Tauri v2 桌面壳集成（归属 `WAVE-3`）、原生 `codex`/`claude`/`pi` 驱动（归属 `WAVE-5`）

## Acceptance Criteria

- [ ] **AC-1（Strangler 无冲突并跑包结构与零违禁 FFI）**：在 `apps/daemon/Cargo.toml` 定义 `maltord` 包与二进制入口（仅依赖 `maltor-contract`、`maltor-daemon-core`、`axum`、`rmcp` `3.17+`、可选 `rust-embed`/`mime_guess`、`clap`、`tokio`、`tracing`），全依赖树零引入 `openssl-sys` / `ring` / `aws-lc-sys` / `libgit2` / `rustls`；遵守 `unsafe_code = "forbid"` 且生产代码零 `.unwrap()` / `.expect()`；与同目录存量 TS `@maltor/daemon` 100% 无冲突并跑（`pnpm check` 全绿）。
- [ ] **AC-2（`axum` OpenAPI v1 HTTP 路由、`Origin`/`Host`/CORS 防护与错误信封映射）**：完整挂载 `crates/contract` OpenAPI 3.1 声明的全部 `/api/v1/*` 路由（`system/{health,info,echo}`、`projects` CRUD `201/200`、`threads` `list/create(201)/get/messages/interrupt/events`、`approvals/{pending,resolve}`）及 `/healthz`、`/readyz`（停机排空期返回 `503`）；对所有 HTTP 请求强制执行 `Host` 与 `Origin` 白名单校验（违例返回 `403 FORBIDDEN_ORIGIN`，`OPTIONS` 预检返回精确 CORS 头与 `204`，全程响应附带 `x-request-id`）；除 `/api/v1/system/health`、`/healthz`、`/readyz` 与静态资源外均强制 `Authorization: Bearer <token>` 鉴权（缺失或无效返回 `401 UNAUTHORIZED`，绝不接受 URL Query Token），并将 `ErrorCode` 确定性映射为标准 HTTP 状态码与 `DomainErrorEnvelope`（含对遗留 `afterSeq` 查询参数的 `400 INVALID_INPUT` Fail-Closed 拒绝）。
- [ ] **AC-3（多路复用 `/ws` 握手、`lastSeq` 512 环形缓冲回放与 32ms PTY 输出合并）**：`GET /ws` 升级前校验 `Host` / `Origin`（违例 `403`）；支持升级头 `Authorization: Bearer` 直通或首帧 `5000ms` 内 `{ "type": "auth", "token": "..." }` 握手（超时、畸形 JSON、未鉴权发业务帧或坏令牌均返回 `auth_error` 并以 `4001` 关闭连接，成功返回 `auth_ok { daemonInstanceId }`）；在 `host.status`（承载 `ThreadEvent`、`approval.updated` 与 `host.status` 心跳负载）与 `pty.output`（按 `ptyId` 做 `32ms` 有界合并推送）双通道维护独立 `512` 容量内存环形缓冲，`subscribe` 严格按顺序先验 `daemonInstanceId`（不匹配返回 `instance_mismatch`）再验 `lastSeq`（早于最旧可回放序号返回 `replay_too_old { oldestAvailableSeq, latestSeq }`，否则按序补发 `seq > lastSeq` 事件后发 `replay_complete { latestSeq }`；拒绝遗留 `afterSeq` 字段），并支持 `unsubscribe` 与 `ping -> pong`。
- [ ] **AC-4（官方 `rmcp` `3.17+` 数字 IP `/mcp` 服务端、`mcp-bridge` 与 `embed-web` 单二进制）**：使用 `rmcp` 在 `/mcp` 挂载 Streamable HTTP MCP 服务端，强制绑定并对外通告数字回环地址 `http://127.0.0.1:<port>/mcp`，受主 Bearer Token 或 Per-Session MCP Bearer Token 保护（未授权返回 `401 DomainErrorEnvelope`）并提供标准 `ping` 工具；CLI 支持 `maltord [start] [--host] [--port] [--data-dir] [--env] [--web [path]]` 以及为无 HTTP MCP 能力长尾 CLI 预留的 `maltord mcp-bridge --url <http://127.0.0.1:port/mcp>` stdio→HTTP 转发子命令；`--web` 静态托管严格拦截路径穿越与保留前缀（`/api`、`/ws`、`/mcp`、`/healthz`、`/readyz`），且开启 `--features embed-web` 编译 `cargo build --release -p maltord --features embed-web` 可产出内嵌前端产物的独立单二进制（体积受控在 `~15 MB` 量级，硬上限 `<= 25 MB`）。
- [ ] **AC-5（跨语言黑盒对账测试集）**：在 `apps/daemon/tests/` 下针对真实监听 `127.0.0.1:0` 的 `maltord` 实例运行黑盒 HTTP + WS + `/mcp` + `--web` + SQLite + `fake-acp-agent.mjs` 契约对账套件（对齐存量 `apps/daemon/test/integration/{http-auth,ws,agent-loop,lifecycle}.test.ts` 核心断言：鉴权/`Origin`/`Host`/CORS、WS 握手与 `4001` 断连、`512` 溢出 `replay_too_old`、`instance_mismatch`、端到端发消息流式事件 + 审批决议 + 断线 `lastSeq` 零重复补齐、`/mcp` `ping` 工具调用与优雅停机清理）。

## Verification Evidence

- **AC-1**: TBD
- **AC-2**: TBD
- **AC-3**: TBD
- **AC-4**: TBD
- **AC-5**: TBD
- **TDD Receipt**: TBD
- **Compromises / Uncovered**: None
