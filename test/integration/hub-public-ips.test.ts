import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { manage } from "@easyplane/proto";
import type { ManagedClient } from "@easyplane/server";

import {
  authed,
  bootstrapAdmin,
  createTestApp,
  type LoginResult,
  type TestApp,
} from "../support/app.js";

/**
 * A hub's STUN answer can alternate between including and excluding an extra
 * address (for example a second uplink). Every change used to be persisted
 * immediately and repushed to the whole network, restarting each EasyTier
 * instance. The topology collector now stabilises the hub address set; this
 * test drives real collections and counts actual `RunNetworkInstance` calls on
 * a leaf device.
 */

const HUB_MAIN = "188.235.151.99";
const HUB_EXTRA = "104.28.230.248";
const HUB_REPLACEMENT = "198.51.100.7";
const PORT = 11010;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Polls with a real-time cap even while `Date.now` is mocked by the test. */
async function waitFor<T>(
  label: string,
  fn: () => Promise<T> | T,
  predicate: (value: T) => boolean,
  attempts = 400,
): Promise<T> {
  let last: T | undefined;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    last = await fn();
    if (predicate(last)) return last;
    await sleep(25);
  }
  throw new Error(
    `${label}: condition not met; last=${JSON.stringify(last)}`,
  );
}

interface FakeClientState {
  closed: boolean;
  configs: Map<string, manage.NetworkConfig>;
  runRequests: number;
  publicIps: string[];
}

function fakeClient(id: string, publicIps: string[] = []) {
  const state: FakeClientState = {
    closed: false,
    configs: new Map(),
    runRequests: 0,
    publicIps: [...publicIps],
  };
  const remote = {
    runNetworkInstance: async (request: {
      instId: string;
      config: manage.NetworkConfig;
    }) => {
      state.runRequests += 1;
      state.configs.set(request.instId, request.config);
      return { instId: request.instId };
    },
    collectNetworkInfo: async (instIds: string[]) => {
      const ids =
        instIds.length > 0 ? instIds : [...state.configs.keys()];
      const map: Record<string, manage.NetworkInstanceRunningInfo> = {};
      for (const instanceId of ids) {
        map[instanceId] = {
          running: true,
          errorMsg: "",
          myNodeInfo: {
            version: "2.6.4-81487c36",
            stunInfo: { publicIp: [...state.publicIps] },
          },
          peers: [],
          routes: [],
          events: [],
        } as unknown as manage.NetworkInstanceRunningInfo;
      }
      return { info: { map } };
    },
    listNetworkInstance: async () => [...state.configs.keys()],
    getNetworkInstanceConfig: async (instId: string) => ({
      config: state.configs.get(instId),
      source: manage.ConfigSource.ConfigSourceWeb,
    }),
    listNetworkInstanceMeta: async () => ({ metas: [] }),
  };
  const client = {
    id,
    get isClosed() {
      return state.closed;
    },
    remote,
    close: () => {
      state.closed = true;
    },
    heartbeatCount: 1,
    transportKind: "ws",
    secure: true,
    remoteAddress: "127.0.0.1",
    latestHeartbeat: undefined,
  } as unknown as ManagedClient;
  return { client, state };
}

interface DeviceDto {
  id: string;
  hostname: string;
  isHub: boolean;
  publicIps: string[];
  appliedRevision: number | null;
  desiredRevision: number | null;
  lastPushError: string | null;
  externalPort: number | null;
}

const MACHINES = {
  hub: "11111111-aaaa-4aaa-8aaa-111111111111",
  leaf: "22222222-bbbb-4bbb-8bbb-222222222222",
} as const;

describe("hub public addresses: hysteresis prevents network restarts", () => {
  let test: TestApp;
  let admin: LoginResult;
  let networkId = "";
  let inviteToken = "";
  let hubId = "";
  let leafId = "";
  const hub = fakeClient("session-hub");
  const leaf = fakeClient("session-leaf");
  let nowSpy: ReturnType<typeof vi.spyOn> | undefined;
  let fakeNow = Date.parse("2026-06-01T00:00:00Z");

  function headers(extra: Record<string, string> = {}) {
    return authed(admin, { "x-csrf-token": admin.csrfToken, ...extra });
  }

  function advance(ms: number) {
    fakeNow += ms;
  }

  async function getDevice(id: string): Promise<DeviceDto> {
    const response = await test.app.inject({
      method: "GET",
      url: `/api/devices/${id}`,
      headers: authed(admin),
    });
    expect(response.statusCode).toBe(200);
    return response.json() as DeviceDto;
  }

  async function collect() {
    await test.context.topology.collect(networkId, "test");
    // Give a scheduled push (if any) a chance to start and finish. Tests that
    // assert "no push" sleep here too, so a regression is visible.
    await sleep(150);
  }

  function endpoint(address: string): string {
    return `tcp://${address}:${PORT}`;
  }

  function leafPeerUrls(): string[] {
    const config = [...leaf.state.configs.values()].at(-1);
    return config?.peerUrls ?? [];
  }

  async function convergeLeaf(peerUrls: string[], previousRuns: number) {
    await waitFor(
      "leaf config",
      () => leaf.state.runRequests,
      (runs) => runs > previousRuns,
    );
    await waitFor(
      "leaf peer URLs",
      () => leafPeerUrls(),
      (urls) => urls.join(",") === peerUrls.join(","),
    );
  }

  beforeAll(async () => {
    test = await createTestApp({
      env: {
        // Keep route reports from racing the address updates under test.
        EASYPLANE_ROUTE_REPORT_INTERVAL_MS: "600000",
        EASYPLANE_RECONCILE_INTERVAL_MS: "600000",
      },
    });
    admin = await bootstrapAdmin(test);
    const network = await test.app.inject({
      method: "POST",
      url: "/api/networks",
      headers: headers(),
      payload: { name: "Hub addresses", ipv4Cidr: "10.90.0.0/24" },
    });
    expect(network.statusCode).toBe(201);
    networkId = (network.json() as { id: string }).id;
    const invite = await test.app.inject({
      method: "POST",
      url: `/api/networks/${networkId}/invites`,
      headers: headers(),
      payload: { maxUses: null, expiresInHours: null },
    });
    expect(invite.statusCode).toBe(201);
    inviteToken = (invite.json() as { token: string }).token;

    for (const [role, fake, machineId] of [
      ["hub", hub, MACHINES.hub],
      ["leaf", leaf, MACHINES.leaf],
    ] as const) {
      await test.context.devices.handleHeartbeat({
        token: inviteToken,
        machineId,
        hostname: `node-${role}`,
        easytierVersion: "2.6.4-81487c36",
        osType: "linux",
        osVersion: "6.8",
        osDistribution: "debian",
        sourceIp: "127.0.0.1",
        client: fake.client,
      });
      const list = await test.app.inject({
        method: "GET",
        url: `/api/devices?networkId=${networkId}`,
        headers: authed(admin),
      });
      const device = (list.json() as DeviceDto[]).find(
        (entry) => entry.hostname === `node-${role}`,
      );
      if (!device) throw new Error(`device node-${role} not enrolled`);
      const approved = await test.app.inject({
        method: "POST",
        url: `/api/devices/${device.id}/approve`,
        headers: headers(),
        payload: {},
      });
      expect(approved.statusCode).toBe(200);
      if (role === "hub") hubId = device.id;
      else leafId = device.id;
    }
    for (const [id, fake] of [
      [hubId, hub],
      [leafId, leaf],
    ] as const) {
      await waitFor(
        `initial convergence of ${id}`,
        () => getDevice(id),
        (device) =>
          device.appliedRevision !== null &&
          device.appliedRevision === device.desiredRevision &&
          device.lastPushError === null,
      );
      expect(fake.state.runRequests).toBeGreaterThan(0);
    }

    const hubUpdate = await test.app.inject({
      method: "PUT",
      url: `/api/devices/${hubId}/hub`,
      headers: headers(),
      payload: { isHub: true, externalPort: PORT },
    });
    expect(hubUpdate.statusCode).toBe(200);
    expect((hubUpdate.json() as DeviceDto).isHub).toBe(true);
    // Let the hub-flag push (if any) settle before counting pushes.
    await sleep(300);

    // Time only moves when a test advances it; the collector's own cycle is
    // driven explicitly through `collect()`.
    nowSpy = vi.spyOn(Date, "now").mockImplementation(() => fakeNow);
  });

  afterAll(async () => {
    nowSpy?.mockRestore();
    await test?.stop();
  });

  it("adopts the first public address immediately", async () => {
    const before = leaf.state.runRequests;
    hub.state.publicIps = [HUB_MAIN];
    await collect();
    await convergeLeaf([endpoint(HUB_MAIN)], before);
    expect((await getDevice(hubId)).publicIps).toEqual([HUB_MAIN]);
  });

  it("does not push again while the extra address flaps", async () => {
    // The extra address has to be observed for two minutes to be adopted.
    hub.state.publicIps = [HUB_MAIN, HUB_EXTRA];
    await collect();
    expect(leafPeerUrls()).toEqual([endpoint(HUB_MAIN)]);

    const beforeAdoption = leaf.state.runRequests;
    advance(2 * 60_000);
    await collect();
    await convergeLeaf(
      [endpoint(HUB_EXTRA), endpoint(HUB_MAIN)],
      beforeAdoption,
    );
    const afterAdoption = leaf.state.runRequests;

    // Alternate the observation in five-minute blocks. Peak absence is ten
    // minutes, far below the 30-minute removal window, so the advertised set
    // and therefore the pushed config must not change again.
    for (let cycle = 0; cycle < 4; cycle += 1) {
      advance(5 * 60_000);
      hub.state.publicIps = [HUB_MAIN];
      await collect();
      expect(leaf.state.runRequests).toBe(afterAdoption);

      advance(5 * 60_000);
      hub.state.publicIps = [HUB_MAIN, HUB_EXTRA];
      await collect();
      expect(leaf.state.runRequests).toBe(afterAdoption);
    }
    expect((await getDevice(hubId)).publicIps).toEqual([
      HUB_EXTRA,
      HUB_MAIN,
    ]);
  });

  it("propagates a real address move and eventually drops the dead ones", async () => {
    // A genuine move: the hub reports only the new address.
    hub.state.publicIps = [HUB_REPLACEMENT];
    await collect();
    const beforeNew = leaf.state.runRequests;
    advance(2 * 60_000);
    await collect();
    await waitFor(
      "new address adopted",
      () => leaf.state.runRequests,
      (runs) => runs > beforeNew,
    );
    expect(leafPeerUrls()).toContain(endpoint(HUB_REPLACEMENT));

    // The old addresses are gone; after the removal window they stop being
    // advertised, so they cannot keep being dialled forever.
    const beforeRemoval = leaf.state.runRequests;
    advance(31 * 60_000);
    await collect();
    await convergeLeaf([endpoint(HUB_REPLACEMENT)], beforeRemoval);
    expect((await getDevice(hubId)).publicIps).toEqual([HUB_REPLACEMENT]);
  });

  it("keeps a retired address if it returns, without a second restart cycle", async () => {
    // HUB_EXTRA was removed above and is now retired. Seeing it again adds it
    // back at once, and a short absence no longer removes it.
    const beforeReadd = leaf.state.runRequests;
    hub.state.publicIps = [HUB_REPLACEMENT, HUB_EXTRA];
    await collect();
    await convergeLeaf(
      [endpoint(HUB_EXTRA), endpoint(HUB_REPLACEMENT)],
      beforeReadd,
    );
    const afterReadd = leaf.state.runRequests;

    hub.state.publicIps = [HUB_REPLACEMENT];
    advance(10 * 30 * 60_000);
    await collect();
    expect(leaf.state.runRequests).toBe(afterReadd);
    expect(leafPeerUrls()).toEqual([
      endpoint(HUB_EXTRA),
      endpoint(HUB_REPLACEMENT),
    ]);
  });
});
