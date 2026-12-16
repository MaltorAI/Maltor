# ACP v1 Handshake and Process Reaping

## When to use

- Adding or changing an ACP agent driver under `apps/daemon/src/infrastructure/acp/`.
- Spawning an agent CLI, handshaking `initialize`, or closing a session cleanly.
- Reviewing process-tree cleanup on macOS, Linux, and Windows.

## Verified pattern

Keep `@agentclientprotocol/sdk` imports inside `apps/daemon/src/infrastructure/acp/**`. The root export `.` is stable ACP v1 (`PROTOCOL_VERSION = 1`); `./experimental/v2` is unfrozen.

Spawn with `shell: false` in a detached POSIX process group through the registry:

```ts
const child = spawnManagedProcess(processRegistry, spec.command, spec.args, {
  stdio: ["pipe", "pipe", "pipe"],
  ...(spec.cwd === undefined ? {} : { cwd: spec.cwd }),
  ...(spec.env === undefined ? {} : { env: spec.env }),
});
```

`ProcessRegistry.spawn` sets `shell: false`, `detached: process.platform !== "win32"`, and `windowsHide` on Windows, then tracks the child PID as a POSIX PGID.

Route `stderr` only to the logger, line-buffered, never into the NDJSON stream:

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

Build the client, wire notifications and permission requests, then connect over NDJSON:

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

`clientCapabilities: {}` is intentional: the daemon exposes no deprecated v1 `fs/*` or `terminal/*` client methods. Normalize `init.agentCapabilities` into pure booleans (`loadSession`, `imageInput`, `mcpHttp`, and `isPresentObject` checks for object-typed capabilities) instead of leaking SDK shapes.

`startTurn` returns `{ runId, done }` and emits canonical events with a live run sequence:

```ts
startTurn: (prompt, explicitRunId) => {
  const runId = explicitRunId ?? RunIdSchema.parse(`run-${crypto.randomUUID()}`);
  router.setActiveRun(runId);
  return { runId, done: runPrompt() };
},
```

`session/prompt` resolves with `stopReason`; emit `turn_finished` on success and `error` before rethrowing on failure. `close()` closes the SDK connection, then reaps the whole tree:

- POSIX: `process.kill(-pgid, "SIGTERM")`, poll until the group is gone, then `SIGKILL`; treat `ESRCH` as dead and `EPERM` as alive. Windows: `spawn("taskkill", ["/PID", String(pid), "/T", "/F"], { shell: false, windowsHide: true })`.

## Pitfalls to avoid

- Do not import `@agentclientprotocol/sdk` outside `infrastructure/acp/**`; the lint rule rejects raw SDK types elsewhere.
- Do not spawn with a shell or leave `detached` unset on POSIX; shell wrappers break NDJSON framing and orphan grandchildren.
- Do not feed `stderr` into the stream parser; one banner line corrupts the JSON-RPC decoder.
- Do not advertise `fs`/`terminal` client capabilities; they are deprecated in v1 and unsupported here.
- Do not kill only the direct child; agent CLIs spawn grandchildren that survive without `-pgid` / `/T` reaping. Normalize SDK capabilities rather than leaking them through `AgentConnection`.
