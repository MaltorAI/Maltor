import type { ChildProcess } from "node:child_process";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { client } from "../../src/generated/client.gen";
import {
  zApprovalsListPendingQuery,
  zDesktopHexColor,
  zDesktopNotificationPayload,
  zDesktopPlatform,
  zDomainErrorEnvelope,
  zErrorCode,
  zHostId,
  zHostStatusPayload,
  zProject,
  zProjectId,
  zSystemInfoOutput,
  zThread,
  zThreadCreateInput,
  zThreadEvent,
  zThreadId,
  zThreadListEventsQuery,
  zThreadSendMessageInput,
  zThreadsListEventsQuery,
  zThreadsListQuery,
  zThreadStatus,
  zWsClientFrame,
  zWsServerControlFrame,
} from "../../src/generated/zod.gen";
import { HostConnectionPool } from "../../src/hosts";
import { DaemonInstanceIdSchema } from "../../src/ids";
import {
  DesktopThemeSourceSchema,
  HostIdSchema,
  WsClientFrameSchema,
} from "../../src/index";
import * as contractRoot from "../../src/index";

const ParityFixtureCaseSchema = z.object({
  schema: z.string(),
  name: z.string(),
  valid: z.boolean(),
  value: z.unknown(),
});

const ParityFixtureBundleSchema = z.object({
  schemaVersion: z.string(),
  cases: z.array(ParityFixtureCaseSchema),
});

type ParityFixtureBundle = z.infer<typeof ParityFixtureBundleSchema>;

const REPO_ROOT = path.resolve(import.meta.dirname, "../../../..");
const EXPORT_BINARY = path.join(
  REPO_ROOT,
  "target",
  "debug",
  process.platform === "win32" ? "export_contract.exe" : "export_contract"
);
const MALTORD_BINARY = path.join(
  REPO_ROOT,
  "target",
  "debug",
  process.platform === "win32" ? "maltord.exe" : "maltord"
);

let didEnsureRustBinaries = false;

const FRESHNESS_SCRIPT = path.resolve(
  REPO_ROOT,
  "scripts",
  "rust-binary-freshness.mjs"
);

const ensureRustBinaries = (): void => {
  const binariesExist =
    fs.existsSync(EXPORT_BINARY) && fs.existsSync(MALTORD_BINARY);
  if (didEnsureRustBinaries && binariesExist) {
    return;
  }
  if (process.env.MALTOR_SKIP_CARGO_BUILD === "1") {
    // Fail closed if Rust sources are newer than prebuilt binaries (unless CI explicitly sets MALTOR_CI_PREBUILT=1).
    execFileSync(
      process.execPath,
      [
        FRESHNESS_SCRIPT,
        "--repo-root",
        REPO_ROOT,
        EXPORT_BINARY,
        MALTORD_BINARY,
      ],
      { cwd: REPO_ROOT, stdio: "pipe" }
    );
    didEnsureRustBinaries = true;
    return;
  }
  execFileSync(
    "cargo",
    [
      "build",
      "--quiet",
      "-p",
      "maltor-contract",
      "--bin",
      "export_contract",
      "-p",
      "maltord",
      "--bin",
      "maltord",
    ],
    { cwd: REPO_ROOT, stdio: "pipe" }
  );
  if (!fs.existsSync(EXPORT_BINARY) || !fs.existsSync(MALTORD_BINARY)) {
    throw new Error(
      `Expected Rust binaries at ${EXPORT_BINARY} and ${MALTORD_BINARY} after cargo build.`
    );
  }
  didEnsureRustBinaries = true;
};

const GENERATED_SCHEMAS: Record<string, z.ZodType> = {
  HostId: zHostId,
  ProjectId: zProjectId,
  ThreadId: zThreadId,
  ErrorCode: zErrorCode,
  DomainErrorEnvelope: zDomainErrorEnvelope,
  SystemInfoOutput: zSystemInfoOutput,
  Project: zProject,
  Thread: zThread,
  ThreadStatus: zThreadStatus,
  ThreadCreateInput: zThreadCreateInput,
  ThreadSendMessageInput: zThreadSendMessageInput,
  ThreadListEventsQuery: zThreadListEventsQuery,
  ThreadEvent: zThreadEvent,
  WsClientFrame: zWsClientFrame,
  WsServerControlFrame: zWsServerControlFrame,
  DesktopNotificationPayload: zDesktopNotificationPayload,
  DesktopPlatform: zDesktopPlatform,
  DesktopHexColor: zDesktopHexColor,
};

const loadRustParityFixtures = (): ParityFixtureBundle => {
  ensureRustBinaries();
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "maltor-parity-"));
  try {
    execFileSync(EXPORT_BINARY, [workDir], { cwd: REPO_ROOT, stdio: "pipe" });
    const raw = fs.readFileSync(
      path.join(workDir, "parity-fixtures.json"),
      "utf-8"
    );
    return ParityFixtureBundleSchema.parse(JSON.parse(raw));
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
};

const parityBundle = loadRustParityFixtures();

describe("Rust to Zod v4 cross-language contract parity", () => {
  it("maps every schema exported in parity-fixtures.json without skipping any case", () => {
    expect(parityBundle.cases.length).toBeGreaterThan(0);
    const unmappedSchemas = [
      ...new Set(parityBundle.cases.map((fixture) => fixture.schema)),
    ].filter((schemaName) => GENERATED_SCHEMAS[schemaName] === undefined);
    expect(unmappedSchemas).toStrictEqual([]);
  });

  it.each(parityBundle.cases)(
    "matches Rust validation for $schema::$name (valid=$valid)",
    (fixture) => {
      const validator = GENERATED_SCHEMAS[fixture.schema];
      expect(validator).toBeDefined();
      const result = validator?.safeParse(fixture.value);
      expect(result?.success).toBe(fixture.valid);
    }
  );

  it.each([
    {
      name: "WsClientFrame.lastSeq",
      parseAndRead: () => {
        const parsed = zWsClientFrame.parse({
          type: "subscribe",
          channel: "host.status",
          lastSeq: 42,
        });
        return {
          field: parsed.type === "subscribe" ? parsed.lastSeq : null,
          json: JSON.stringify(parsed),
          expectedValue: 42,
          expectedFragment: '"lastSeq":42',
        };
      },
    },
    {
      name: "HostStatusPayload.uptimeMs",
      parseAndRead: () => {
        const parsed = zHostStatusPayload.parse({
          activeRuns: 0,
          pendingApprovals: 0,
          uptimeMs: 12_345,
        });
        return {
          field: parsed.uptimeMs,
          json: JSON.stringify(parsed),
          expectedValue: 12_345,
          expectedFragment: '"uptimeMs":12345',
        };
      },
    },
    {
      name: "WsServerControlFrame.latestSeq",
      parseAndRead: () => {
        const parsed = zWsServerControlFrame.parse({
          type: "replay_too_old",
          channel: "host.status",
          oldestAvailableSeq: 10,
          latestSeq: 99,
        });
        return {
          field: parsed.type === "replay_too_old" ? parsed.latestSeq : null,
          json: JSON.stringify(parsed),
          expectedValue: 99,
          expectedFragment: '"latestSeq":99',
        };
      },
    },
    {
      name: "WsServerControlFrame.oldestAvailableSeq",
      parseAndRead: () => {
        const parsed = zWsServerControlFrame.parse({
          type: "replay_too_old",
          channel: "host.status",
          oldestAvailableSeq: 10,
          latestSeq: 99,
        });
        return {
          field:
            parsed.type === "replay_too_old" ? parsed.oldestAvailableSeq : null,
          json: JSON.stringify(parsed),
          expectedValue: 10,
          expectedFragment: '"oldestAvailableSeq":10',
        };
      },
    },
    {
      name: "ThreadEvent.seq",
      parseAndRead: () => {
        const eventFixture = parityBundle.cases.find(
          (fixture) => fixture.name === "valid_text_delta_event"
        );
        const parsed = zThreadEvent.parse(eventFixture?.value);
        return {
          field: parsed.seq,
          json: JSON.stringify(parsed),
          expectedValue: 1,
          expectedFragment: '"seq":1',
        };
      },
    },
  ])(
    "parses $name as a JSON-safe JS number (never bigint)",
    ({ parseAndRead }) => {
      const { field, json, expectedValue, expectedFragment } = parseAndRead();
      expect(field).toBeTypeOf("number");
      expect(field).toBe(expectedValue);
      expect(json).toContain(expectedFragment);
    }
  );

  it("configures generated SDK client with loopback default baseUrl (never input file path)", () => {
    expect(client.getConfig().baseUrl).toBe("http://127.0.0.1:4310");
  });

  it.each(
    parityBundle.cases.filter(
      (fixture) => fixture.schema === "ThreadListEventsQuery"
    )
  )(
    "keeps operation query validator zThreadsListEventsQuery aligned with Rust ($name, valid=$valid)",
    (fixture) => {
      expect(zThreadsListEventsQuery.safeParse(fixture.value).success).toBe(
        fixture.valid
      );
    }
  );

  it("rejects unknown query fields on all operation query validators", () => {
    expect(
      zThreadsListQuery.safeParse({ unknownField: "x" }).success
    ).toBeFalsy();
    expect(
      zApprovalsListPendingQuery.safeParse({ unknownField: "x" }).success
    ).toBeFalsy();
  });

  it("exports active @maltor/contract surface without retired oRPC contracts", () => {
    expect(contractRoot.HostConnectionPool).toBe(HostConnectionPool);
    expect(HostIdSchema.parse("  host-1  ")).toBe("host-1");
    expect(WsClientFrameSchema.parse({ type: "ping" })).toStrictEqual({
      type: "ping",
    });
    expect(DesktopThemeSourceSchema.parse("dark")).toBe("dark");
    expect(
      ["daemonContract", "systemContract"].filter((key) => key in contractRoot)
    ).toStrictEqual([]);
  });
});

const RuntimeJsonSchema = z.object({
  baseUrl: z.url(),
  token: z.string().min(1),
  daemonInstanceId: DaemonInstanceIdSchema,
});

type RuntimeJson = z.infer<typeof RuntimeJsonSchema>;

const pollCondition = async (
  predicate: () => boolean,
  deadline: number
): Promise<void> => {
  if (predicate()) {
    return;
  }
  if (Date.now() >= deadline) {
    throw new Error("Timed out waiting for live Rust maltord condition.");
  }
  await delay(25);
  await pollCondition(predicate, deadline);
};

const pollRuntimeJson = async (
  runtimeJsonPath: string,
  deadline: number
): Promise<RuntimeJson> => {
  if (fs.existsSync(runtimeJsonPath)) {
    try {
      const raw = fs.readFileSync(runtimeJsonPath, "utf-8");
      if (raw.trim().length > 0) {
        return RuntimeJsonSchema.parse(JSON.parse(raw));
      }
    } catch {
      // Atomic publish may still be settling on Windows filesystems.
    }
  }
  if (Date.now() >= deadline) {
    throw new Error(
      `Timed out waiting for Rust maltord runtime.json at ${runtimeJsonPath}`
    );
  }
  await delay(30);
  return await pollRuntimeJson(runtimeJsonPath, deadline);
};

describe("Live Rust maltord <-> @maltor/contract/hosts OpenAPI v1 & WS parity", () => {
  let dataDir = "";
  let daemonProc: ChildProcess | null = null;
  let runtime: RuntimeJson | null = null;

  beforeAll(async () => {
    ensureRustBinaries();
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "maltor-rust-hosts-"));
    daemonProc = spawn(
      MALTORD_BINARY,
      [
        "start",
        "--env",
        "test",
        "--host",
        "127.0.0.1",
        "--port",
        "0",
        "--data-dir",
        dataDir,
      ],
      {
        cwd: REPO_ROOT,
        env: {
          ...process.env,
          MALTOR_FORCE_FILE_SECRETS: "1",
        },
        stdio: ["ignore", "pipe", "pipe"],
      }
    );
    runtime = await pollRuntimeJson(
      path.join(dataDir, "runtime.json"),
      Date.now() + 15_000
    );
  }, 180_000);

  afterAll(async () => {
    const proc = daemonProc;
    daemonProc = null;
    if (proc !== null && proc.exitCode === null) {
      proc.kill("SIGTERM");
      try {
        await once(proc, "exit", { signal: AbortSignal.timeout(4000) });
      } catch {
        proc.kill("SIGKILL");
      }
    }
    if (dataDir.length > 0) {
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  }, 30_000);

  it("authenticates over /ws and executes OpenAPI v1 system & project RPCs with auto-idempotency", async () => {
    if (runtime === null) {
      throw new Error("Rust maltord runtime failed to initialize");
    }
    const activeRuntime = runtime;
    const pool = new HostConnectionPool();
    const hostId = HostIdSchema.parse("rust-live");
    try {
      pool.addHost({
        hostId,
        label: "Live Rust Maltord",
        baseUrl: activeRuntime.baseUrl,
        token: activeRuntime.token,
        isLocal: true,
      });
      await pollCondition(
        () => pool.getHostState(hostId)?.state === "connected",
        Date.now() + 10_000
      );

      const api = pool.getClient(hostId);
      if (api === undefined) {
        throw new Error("Expected HostApiClient for connected host");
      }
      const info = await api.system.info();
      expect(info.daemonInstanceId).toBe(activeRuntime.daemonInstanceId);

      const firstEcho = await api.system.echo({ message: "rust-ts-parity" });
      const replayedEcho = await api.system.echo({
        idempotencyKey: firstEcho.idempotencyKey,
        message: "rust-ts-parity",
      });
      expect(firstEcho.message).toBe("rust-ts-parity");
      expect(replayedEcho.echoedAt).toBe(firstEcho.echoedAt);

      const projectDir = path.join(dataDir, "workspace-alpha");
      fs.mkdirSync(projectDir, { recursive: true });
      const created = await api.projects.create({
        name: "Alpha Workspace",
        directories: [projectDir],
      });
      const deleted = await api.projects.delete(created.id);
      expect(created.name).toBe("Alpha Workspace");
      expect(deleted.deleted).toBeTruthy();
    } finally {
      pool.dispose();
    }
  });

  it("locks bad Bearer tokens into auth-expired over real Rust /ws without retry storm", async () => {
    if (runtime === null) {
      throw new Error("Rust maltord runtime failed to initialize");
    }
    const activeRuntime = runtime;
    const pool = new HostConnectionPool();
    const badHostId = HostIdSchema.parse("rust-bad-token");
    try {
      pool.addHost({
        hostId: badHostId,
        label: "Bad Token Host",
        baseUrl: activeRuntime.baseUrl,
        token: "invalid-token-value",
      });
      await pollCondition(
        () => pool.getHostState(badHostId)?.state === "auth-expired",
        Date.now() + 10_000
      );
      expect(pool.getHostState(badHostId)?.state).toBe("auth-expired");
      expect(pool.getHostState(badHostId)?.reconnectAttempt).toBe(0);
    } finally {
      pool.dispose();
    }
  });
});
