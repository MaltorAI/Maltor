# ACP v1 握手与进程树回收

## 何时使用

- 在 `apps/daemon/src/infrastructure/acp/` 下新增或修改 ACP agent 驱动。
- 启动 agent CLI、执行 `initialize` 握手，或干净地关闭会话。
- 审查 macOS、Linux、Windows 上的进程树清理逻辑。

## 经核实的模式

把 `@agentclientprotocol/sdk` 的导入限制在 `apps/daemon/src/infrastructure/acp/**` 内。根导出 `.` 是稳定的 ACP v1（`PROTOCOL_VERSION = 1`）；`./experimental/v2` 尚未冻结。

通过进程注册表以 `shell: false` 在独立的 POSIX 进程组中启动：

```ts
const child = spawnManagedProcess(processRegistry, spec.command, spec.args, {
  stdio: ["pipe", "pipe", "pipe"],
  ...(spec.cwd === undefined ? {} : { cwd: spec.cwd }),
  ...(spec.env === undefined ? {} : { env: spec.env }),
});
```

`ProcessRegistry.spawn` 设置 `shell: false`、`detached: process.platform !== "win32"`，Windows 上另设 `windowsHide`，并把子进程 PID 记录为 POSIX PGID。

`stderr` 只按行缓冲写入日志，绝不送入 NDJSON 流：

```ts
let stderrBuffer = "";
child.stderr.setEncoding("utf-8");
child.stderr.on("data", (chunk: string) => {
  const lines = (stderrBuffer + chunk).split(/\r?\n/u);
  stderrBuffer = lines.pop() ?? "";
  for (const line of lines) {
    if (line.length > 0)
      options.logger.debug({ pid: child.pid, stderr: line }, "acp stderr");
  }
});
```

构建客户端、挂接通告与权限请求，再通过 NDJSON 连接：

```ts
const acpClient = createAcpClient()
  .onNotification("session/update", ({ params }) => {
    /* map to CanonicalAgentEvent */
  })
  .onRequest("session/request_permission", async ({ params }) => {
    /* ... */
  });

const stream = ndJsonStream(
  Writable.toWeb(child.stdin),
  toUint8ArrayReadableStream(child.stdout)
);
const connection = acpClient.connect(stream);

const init = await connection.agent.request("initialize", {
  protocolVersion: PROTOCOL_VERSION,
  clientInfo: {
    name: "maltord",
    version: spec.clientVersion ?? options.defaultClientVersion ?? "0.0.0",
  },
  clientCapabilities: {},
});
```

`clientCapabilities: {}` 是有意为之：daemon 不暴露 v1 中已废弃的 `fs/*` 或 `terminal/*` 客户端方法。把 `init.agentCapabilities` 归一化为纯布尔值（`loadSession`、`imageInput`、`mcpHttp`，对象型能力用 `isPresentObject` 判断），不要泄漏 SDK 类型结构。

`startTurn` 返回 `{ runId, done }`，并用实时的 run 序号发出规范事件：

```ts
startTurn: (prompt, explicitRunId) => {
  const runId = explicitRunId ?? RunIdSchema.parse(`run-${crypto.randomUUID()}`);
  router.setActiveRun(runId);
  return { runId, done: runPrompt() };
},
```

`session/prompt` 以 `stopReason` 结束；成功时发出 `turn_finished`，失败时先发出 `error` 再重新抛出。`close()` 先关闭 SDK 连接，再回收整棵进程树：

- POSIX：`process.kill(-pgid, "SIGTERM")`，轮询直到进程组消失，再 `SIGKILL`；把 `ESRCH` 视为已退出，把 `EPERM` 视为仍存活。Windows：`spawn("taskkill", ["/PID", String(pid), "/T", "/F"], { shell: false, windowsHide: true })`。

## 要避免的坑

- 不要在 `infrastructure/acp/**` 之外导入 `@agentclientprotocol/sdk`；lint 规则会在其他位置拒绝原始 SDK 类型。
- 不要通过 shell 启动，也不要在 POSIX 上不设置 `detached`；shell 包装会破坏 NDJSON 分帧并留下孤儿孙进程。
- 不要把 `stderr` 送入流解析器；一行 banner 文本就会破坏 JSON-RPC 解码器。
- 不要声明 `fs`/`terminal` 客户端能力；它们在 v1 中已废弃且此处不支持。
- 不要只终止直接子进程；agent CLI 会派生孙进程，缺少 `-pgid` / `/T` 回收就会残留。把 SDK 能力归一化，而不是通过 `AgentConnection` 泄漏。
