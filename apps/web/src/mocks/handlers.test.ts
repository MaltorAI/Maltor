import { HostIdSchema, IdempotencyKeySchema } from "@maltor/contract";
import { ContractClientError } from "@maltor/contract/hosts";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { HostConnectionPool } from "@/features/hosts";

import { FakeWebSocket } from "../../test/helpers/fake-ws";
import { handlers } from "./handlers";

const mswServer = setupServer(...handlers);

const createPool = () =>
  new HostConnectionPool({
    autoBindNetworkEvents: false,
    webSocketFactory: (url) => new FakeWebSocket(url),
  });

describe("MSW OpenAPI v1 handlers with HostApiClient", () => {
  beforeAll(() => {
    mswServer.listen();
  });

  afterEach(() => {
    mswServer.resetHandlers();
  });

  afterAll(() => {
    mswServer.close();
  });

  it("serves system health, info, echo idempotency replay/conflict, and 401 unauthorized errors", async () => {
    const pool = createPool();
    const mockHostId = HostIdSchema.parse("mock-local");
    pool.addHost({
      hostId: mockHostId,
      label: "Mock Local",
      baseUrl: "http://127.0.0.1:14310",
      token: "mock-local-token",
      isLocal: true,
    });

    const client = pool.getClient(mockHostId);
    if (client === undefined) {
      throw new Error("Expected HostApiClient");
    }

    const health = await client.system.health();
    const info = await client.system.info();
    const echoKey = IdempotencyKeySchema.parse("idem-web-adapter-1");
    const echo1 = await pool.getConnection(mockHostId)?.echo("hello", echoKey);
    const echoReplay = await client.system.echo({
      message: "hello",
      idempotencyKey: echoKey,
    });

    expect({
      healthOk: health.ok,
      runtimeVersion: info.runtimeVersion,
      ptyCapability: info.capabilities.pty,
      echoKey: echo1?.idempotencyKey,
      storedEcho: pool.getHostStore(mockHostId)?.getState().lastEcho,
      replayMatches: echoReplay,
    }).toStrictEqual({
      healthOk: true,
      runtimeVersion: "v24.15.0",
      ptyCapability: true,
      echoKey,
      storedEcho: echo1,
      replayMatches: echo1,
    });

    await expect(
      client.system.echo({ message: "conflict", idempotencyKey: echoKey })
    ).rejects.toMatchObject({
      name: "ContractClientError",
      code: "IDEMPOTENCY_CONFLICT",
      status: 409,
    });

    const badHostId = HostIdSchema.parse("bad-auth");
    pool.addHost({
      hostId: badHostId,
      label: "Bad Auth",
      baseUrl: "http://127.0.0.1:14310",
      token: "wrong-token",
    });
    await expect(
      pool.getClient(badHostId)?.system.info()
    ).rejects.toMatchObject({ code: "UNAUTHORIZED", status: 401 });

    pool.disposeAll();
  });

  it("supports projects CRUD and returns 404 DomainErrorEnvelope after deletion", async () => {
    const pool = createPool();
    const mockHostId = HostIdSchema.parse("mock-local");
    pool.addHost({
      hostId: mockHostId,
      label: "Mock Local",
      baseUrl: "http://127.0.0.1:14310",
      token: "mock-local-token",
      isLocal: true,
    });

    const client = pool.getClient(mockHostId);
    if (client === undefined) {
      throw new Error("Expected HostApiClient");
    }

    const listed = await client.projects.list();
    const created = await client.projects.create({
      name: "MSW Test Project",
      directories: ["/tmp/msw"],
    });
    const fetched = await client.projects.get(created.id);
    const updated = await client.projects.update(created.id, {
      name: "MSW Renamed",
    });
    const deleted = await client.projects.delete(created.id);

    expect({
      hadSeededProjects: listed.projects.length >= 1,
      fetchedName: fetched.name,
      updatedName: updated.name,
      deleted,
    }).toStrictEqual({
      hadSeededProjects: true,
      fetchedName: "MSW Test Project",
      updatedName: "MSW Renamed",
      deleted: { projectId: created.id, deleted: true },
    });

    await expect(client.projects.get(created.id)).rejects.toBeInstanceOf(
      ContractClientError
    );

    pool.disposeAll();
  });

  it("supports threads lifecycle, lastSeq event replay, and approvals resolution conflicts", async () => {
    const pool = createPool();
    const mockHostId = HostIdSchema.parse("mock-local");
    pool.addHost({
      hostId: mockHostId,
      label: "Mock Local",
      baseUrl: "http://127.0.0.1:14310",
      token: "mock-local-token",
      isLocal: true,
    });

    const client = pool.getClient(mockHostId);
    if (client === undefined) {
      throw new Error("Expected HostApiClient");
    }

    const listedProjects = await client.projects.list();
    const listedThreads = await client.threads.list();
    const [primaryThread] = listedThreads.threads;
    if (primaryThread === undefined) {
      throw new Error("Expected seeded thread");
    }

    const detail = await client.threads.get(primaryThread.id);
    const eventsAfter3 = await client.threads.listEvents(primaryThread.id, {
      lastSeq: 3,
      limit: 2,
    });
    const createdThread = await client.threads.create({
      projectId: listedProjects.projects[0]?.id ?? null,
      title: "Created via OpenAPI v1",
    });
    const sent = await client.threads.sendMessage(createdThread.id, {
      content: "ping",
    });
    const interrupted = await client.threads.interrupt(createdThread.id);

    const pending = await client.approvals.listPending();
    const [firstApproval] = pending.approvals;
    if (firstApproval === undefined) {
      throw new Error("Expected seeded pending approval");
    }
    const resolved = await client.approvals.resolve(firstApproval.id, {
      decision: "approved_once",
      reason: "test",
    });

    expect({
      detailThreadId: detail.thread.id,
      allEventsAfter3: eventsAfter3.events.every((evt) => evt.seq > 3),
      withinLimit: eventsAfter3.events.length <= 2,
      sentThreadId: sent.threadId,
      interrupted: interrupted.interrupted,
      resolvedStatus: resolved.status,
    }).toStrictEqual({
      detailThreadId: primaryThread.id,
      allEventsAfter3: true,
      withinLimit: true,
      sentThreadId: createdThread.id,
      interrupted: true,
      resolvedStatus: "approved_once",
    });

    await expect(
      client.approvals.resolve(firstApproval.id, { decision: "denied" })
    ).rejects.toMatchObject({ code: "CONFLICT", status: 409 });

    pool.disposeAll();
  });
});
