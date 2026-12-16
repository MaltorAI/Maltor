import { spawn } from "node:child_process";
import fs from "node:fs";
import readline from "node:readline";

// Emit stderr output on startup to verify stderr never corrupts NDJSON stdout framing.
process.stderr.write("fake-acp-agent starting\n");

const grandchildFile = process.env.FAKE_ACP_SPAWN_GRANDCHILD_FILE;
if (grandchildFile) {
  const ignoreSigterm = process.env.FAKE_ACP_IGNORE_SIGTERM === "1";
  const grandchildCode = ignoreSigterm
    ? "const fs = require('node:fs'); process.on('SIGTERM', () => {}); fs.writeFileSync(process.env.FAKE_ACP_SPAWN_GRANDCHILD_FILE, String(process.pid) + '\\n', 'utf8'); setInterval(() => {}, 10000);"
    : "setInterval(() => {}, 10000);";
  const grandchild = spawn(process.execPath, ["-e", grandchildCode], {
    stdio: "ignore",
    env: process.env,
  });
  if (!ignoreSigterm && grandchild.pid !== undefined) {
    fs.writeFileSync(grandchildFile, `${grandchild.pid}\n`, "utf8");
  }
}

let nextOutgoingId = 1000;
let sessionCounter = 0;
const pendingClientResponses = new Map();
const activePrompts = new Map();

const writeMessage = (message) => {
  process.stdout.write(`${JSON.stringify(message)}\n`);
};

const sendRequestToClient = async (method, params) =>
  await new Promise((resolve, reject) => {
    const id = nextOutgoingId;
    nextOutgoingId += 1;
    pendingClientResponses.set(id, { resolve, reject });
    writeMessage({
      jsonrpc: "2.0",
      id,
      method,
      params,
    });
  });

const sendSessionUpdate = (sessionId, update) => {
  writeMessage({
    jsonrpc: "2.0",
    method: "session/update",
    params: {
      sessionId,
      update,
    },
  });
};

const extractPromptText = (promptBlocks) => {
  if (!Array.isArray(promptBlocks)) {
    return "";
  }
  return promptBlocks
    .filter(
      (block) =>
        block && block.type === "text" && typeof block.text === "string"
    )
    .map((block) => block.text)
    .join("");
};

const handlePrompt = async (id, params) => {
  const { sessionId } = params;
  const text = extractPromptText(params.prompt);

  if (text.includes("CANCEL_ME")) {
    sendSessionUpdate(sessionId, {
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: "starting long turn..." },
    });

    const stopReason = await new Promise((resolve) => {
      const timer = setTimeout(() => {
        activePrompts.delete(sessionId);
        resolve("end_turn");
      }, 5000);
      activePrompts.set(sessionId, {
        cancel: () => {
          clearTimeout(timer);
          activePrompts.delete(sessionId);
          resolve("cancelled");
        },
      });
    });

    writeMessage({
      jsonrpc: "2.0",
      id,
      result: { stopReason },
    });
    return;
  }

  if (text.includes("NEED_PERMISSION")) {
    const decision = await sendRequestToClient("session/request_permission", {
      sessionId,
      toolCall: {
        toolCallId: "tc-perm-1",
        title: "Run diagnostic command",
        status: "pending",
      },
      options: [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "reject_once", name: "Reject once", kind: "reject_once" },
      ],
    });

    const outcomeText =
      decision?.outcome?.outcome === "selected"
        ? `selected:${decision.outcome.optionId}`
        : "cancelled";

    sendSessionUpdate(sessionId, {
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: `permission:${outcomeText}` },
    });

    writeMessage({
      jsonrpc: "2.0",
      id,
      result: { stopReason: "end_turn" },
    });
    return;
  }

  sendSessionUpdate(sessionId, {
    sessionUpdate: "agent_thought_chunk",
    content: { type: "text", text: "thinking..." },
  });

  sendSessionUpdate(sessionId, {
    sessionUpdate: "tool_call",
    toolCallId: "tc-1",
    title: "Inspect workspace",
    status: "in_progress",
    rawInput: { path: "." },
  });

  sendSessionUpdate(sessionId, {
    sessionUpdate: "agent_message_chunk",
    content: { type: "text", text: "Hello " },
  });

  sendSessionUpdate(sessionId, {
    sessionUpdate: "agent_message_chunk",
    content: { type: "text", text: `echo:${text}` },
  });

  sendSessionUpdate(sessionId, {
    sessionUpdate: "usage_update",
    used: 42,
    size: 8192,
    cost: { amount: 0.001, currency: "USD" },
  });

  writeMessage({
    jsonrpc: "2.0",
    id,
    result: { stopReason: "end_turn" },
  });
};

const handleMessage = (msg) => {
  // Handle responses to agent-initiated requests (e.g. session/request_permission).
  if (
    msg.id !== undefined &&
    msg.method === undefined &&
    pendingClientResponses.has(msg.id)
  ) {
    const pending = pendingClientResponses.get(msg.id);
    pendingClientResponses.delete(msg.id);
    if (msg.error) {
      pending.reject(new Error(msg.error.message ?? "RPC error"));
    } else {
      pending.resolve(msg.result);
    }
    return;
  }

  if (msg.method === "initialize") {
    writeMessage({
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        protocolVersion: 1,
        agentInfo: {
          name: "fake-acp-agent",
          version: "1.0.0",
        },
        agentCapabilities: {
          loadSession: true,
          promptCapabilities: {
            image: true,
            audio: false,
            embeddedContext: true,
          },
          mcpCapabilities: {
            http: true,
            sse: false,
          },
          sessionCapabilities: {
            list: {},
            resume: {},
            systemPrompt: {},
          },
        },
      },
    });
    return;
  }

  if (msg.method === "session/new") {
    sessionCounter += 1;
    writeMessage({
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        sessionId: `fake-session-${sessionCounter}`,
      },
    });
    return;
  }

  if (msg.method === "session/prompt") {
    void handlePrompt(msg.id, msg.params);
    return;
  }

  if (msg.method === "session/cancel") {
    const active = activePrompts.get(msg.params?.sessionId);
    if (active) {
      active.cancel();
    }
    return;
  }

  if (msg.id !== undefined) {
    writeMessage({
      jsonrpc: "2.0",
      id: msg.id,
      error: {
        code: -32_601,
        message: `Method not found: ${String(msg.method)}`,
      },
    });
  }
};

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Number.POSITIVE_INFINITY,
});

rl.on("line", (line) => {
  const trimmed = line.trim();
  if (trimmed.length === 0) {
    return;
  }
  try {
    const msg = JSON.parse(trimmed);
    handleMessage(msg);
  } catch (error) {
    process.stderr.write(`invalid json: ${String(error)}\n`);
  }
});
