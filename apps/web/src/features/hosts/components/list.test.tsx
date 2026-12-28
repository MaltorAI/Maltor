// @vitest-environment happy-dom

import {
  DaemonInstanceIdSchema,
  EventIdSchema,
  HostIdSchema,
} from "@maltor/contract";
import { TooltipProvider } from "@maltor/ui/components/ui/tooltip";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { i18n, setAppLanguage } from "@/i18n";

import { FakeClock } from "../../../../test/helpers/fake-clock";
import { FakeWebSocket } from "../../../../test/helpers/fake-ws";
import { HostConnectionPool } from "../connection-pool";
import { HostPoolProvider, useHostPoolSnapshot } from "../pool-context";
import { HostList } from "./list";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const HOST_LOCAL = HostIdSchema.parse("host-local");
const HOST_REMOTE = HostIdSchema.parse("host-remote");
const DAEMON_LOCAL = DaemonInstanceIdSchema.parse("daemon-local-1");
const DAEMON_REMOTE = DaemonInstanceIdSchema.parse("daemon-remote-1");

const ConnectedHostListHarness = ({
  pool,
}: {
  readonly pool: HostConnectionPool;
}) => {
  const snapshot = useHostPoolSnapshot();
  return (
    <HostList
      activeHostId={snapshot.activeHostId}
      hostIds={snapshot.hosts.map((host) => host.hostId)}
      onRemoveHost={(hostId) => {
        pool.removeHost(hostId);
      }}
      onSelectHost={(hostId) => {
        pool.setActiveHost(hostId);
      }}
    />
  );
};

describe(HostList, () => {
  let container: HTMLDivElement;
  let root: Root;
  let clock: FakeClock;
  let sockets: FakeWebSocket[];
  let pool: HostConnectionPool;

  beforeEach(async () => {
    await setAppLanguage("en");
    clock = new FakeClock();
    sockets = [];
    pool = new HostConnectionPool({
      clock,
      autoBindNetworkEvents: false,
      webSocketFactory: (url) => {
        const socket = new FakeWebSocket(url);
        sockets.push(socket);
        return socket;
      },
    });
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    pool.disposeAll();
    container.remove();
  });

  const renderList = () => {
    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <TooltipProvider>
            <HostPoolProvider pool={pool}>
              <ConnectedHostListHarness pool={pool} />
            </HostPoolProvider>
          </TooltipProvider>
        </I18nextProvider>
      );
    });
  };

  it("renders empty when no hosts exist", () => {
    renderList();
    expect(
      container.querySelectorAll('[data-testid="host-list-item"]')
    ).toHaveLength(0);
  });

  it("displays added hosts, updates connection status and heartbeat live, switches active host, reconnects, and removes a host", () => {
    renderList();

    act(() => {
      pool.addHost({
        hostId: HOST_LOCAL,
        label: "Local Mac",
        baseUrl: "http://127.0.0.1:4310",
        token: "tok-local",
        isLocal: true,
      });
      pool.addHost({
        hostId: HOST_REMOTE,
        label: "Build Server",
        baseUrl: "https://build.ts.net",
        token: "tok-remote",
        isLocal: false,
      });
    });

    const items = container.querySelectorAll<HTMLElement>(
      '[data-testid="host-list-item"]'
    );
    expect({
      count: items.length,
      firstActive: items[0]?.dataset.hostActive,
      firstState: items[0]?.dataset.hostState,
      secondActive: items[1]?.dataset.hostActive,
      secondState: items[1]?.dataset.hostState,
    }).toStrictEqual({
      count: 2,
      firstActive: "true",
      firstState: "connecting",
      secondActive: "false",
      secondState: "connecting",
    });

    const [sockLocal, sockRemote] = sockets;
    if (sockLocal === undefined || sockRemote === undefined) {
      throw new Error("Expected two FakeWebSocket instances");
    }

    act(() => {
      sockLocal.open();
      sockLocal.emitServerFrame({
        type: "auth_ok",
        daemonInstanceId: DAEMON_LOCAL,
      });
      sockRemote.open();
      sockRemote.emitServerFrame({
        type: "auth_ok",
        daemonInstanceId: DAEMON_REMOTE,
      });
      sockLocal.emitServerFrame({
        type: "event",
        event: {
          daemonInstanceId: DAEMON_LOCAL,
          stream: "host.status",
          seq: 1,
          eventId: EventIdSchema.parse("evt-status-1"),
          occurredAt: "2026-12-28T00:00:01Z",
          type: "host.status",
          payload: { activeRuns: 0, pendingApprovals: 0, uptimeMs: 1000 },
        },
      });
    });

    const liveItems = container.querySelectorAll<HTMLElement>(
      '[data-testid="host-list-item"]'
    );
    expect({
      firstState: liveItems[0]?.dataset.hostState,
      secondState: liveItems[1]?.dataset.hostState,
      heartbeatText: liveItems[0]?.querySelector(
        '[data-testid="host-heartbeat-count"]'
      )?.textContent,
    }).toStrictEqual({
      firstState: "connected",
      secondState: "connected",
      heartbeatText: "Heartbeats: 1",
    });

    // Click the second host to switch active focus.
    const selectButtons = container.querySelectorAll<HTMLButtonElement>(
      '[data-testid="host-select-button"]'
    );
    act(() => {
      selectButtons[1]?.click();
    });

    const afterSwitch = container.querySelectorAll<HTMLElement>(
      '[data-testid="host-list-item"]'
    );
    expect({
      activeHostId: pool.getActiveHostId(),
      firstActive: afterSwitch[0]?.dataset.hostActive,
      secondActive: afterSwitch[1]?.dataset.hostActive,
    }).toStrictEqual({
      activeHostId: HOST_REMOTE,
      firstActive: "false",
      secondActive: "true",
    });

    // Trigger reconnect on the active host and verify a new socket opens and status transitions.
    act(() => {
      pool.reconnectHost(HOST_REMOTE);
    });
    expect({
      reopenedSocketCount: sockets.length >= 3,
      remoteState: container.querySelectorAll<HTMLElement>(
        '[data-testid="host-list-item"]'
      )[1]?.dataset.hostState,
    }).toStrictEqual({
      reopenedSocketCount: true,
      remoteState: "connecting",
    });

    // Remove the first host via its accessible remove button.
    const removeButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Remove host: Local Mac"]'
    );
    if (removeButton === null) {
      throw new Error("Expected remove button for Local Mac");
    }
    act(() => {
      removeButton.click();
    });

    const remaining = container.querySelectorAll<HTMLElement>(
      '[data-testid="host-list-item"]'
    );
    expect({
      count: remaining.length,
      label: remaining[0]?.dataset.hostLabel,
    }).toStrictEqual({
      count: 1,
      label: "Build Server",
    });
  });
});
