import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";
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
import {
  daemonContract,
  HostIdSchema,
  WsClientFrameSchema,
} from "../../src/index";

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
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "maltor-parity-"));
  try {
    if (fs.existsSync(EXPORT_BINARY)) {
      execFileSync(EXPORT_BINARY, [workDir], { cwd: REPO_ROOT, stdio: "pipe" });
    } else {
      execFileSync(
        "cargo",
        [
          "run",
          "--quiet",
          "-p",
          "maltor-contract",
          "--bin",
          "export_contract",
          "--",
          workDir,
        ],
        { cwd: REPO_ROOT, stdio: "pipe" }
      );
    }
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

  it("preserves existing handwritten @maltor/contract exports during Strangler coexistence", () => {
    expect(HostIdSchema.parse("  host-1  ")).toBe("host-1");
    expect(WsClientFrameSchema.parse({ type: "ping" })).toStrictEqual({
      type: "ping",
    });
    expect(daemonContract.system.health["~orpc"].outputSchema).toBeDefined();
  });
});
