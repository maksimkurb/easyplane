import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { ManagedClient } from "@easyplane/server";
import { manage } from "@easyplane/proto";

import {
  authed,
  createTestApp,
  loginWithMockIdp,
  type LoginResult,
  type TestApp,
} from "../support/app.js";

interface DeviceDto {
  id: string;
  hostname: string;
  virtualIpv4: string | null;
}

interface RevisionDto {
  revision: number;
  config: Record<string, unknown>;
}

function fakeClient(name: string) {
  const lastRun = { instId: "", config: null as manage.NetworkConfig | null };
  const remote = {
    runNetworkInstance: async (request: {
      instId: string;
      config: manage.NetworkConfig;
    }) => {
      lastRun.instId = request.instId;
      lastRun.config = structuredClone(request.config);
      return { instId: request.instId };
    },
    collectNetworkInfo: async (instIds: string[]) => {
      const map: Record<string, manage.NetworkInstanceRunningInfo> = {};
      for (const id of instIds) {
        map[id] = { running: true } as manage.NetworkInstanceRunningInfo;
      }
      return { info: { map } };
    },
    listNetworkInstance: async () => (lastRun.config ? [lastRun.instId] : []),
    getNetworkInstanceConfig: async () => ({
      config: lastRun.config ?? undefined,
      source: manage.ConfigSource.ConfigSourceWeb,
    }),
    deleteNetworkInstance: async () => ({ remainInstIds: [] }),
  };
  const client = {
    id: `${name}-session`,
    isClosed: false,
    remote,
    close: () => undefined,
    heartbeatCount: 1,
    transportKind: "ws",
    secure: true,
    remoteAddress: "127.0.0.1",
    latestHeartbeat: undefined,
  } as unknown as ManagedClient;
  return { client, lastRun };
}

const MACHINES = {
  a: "a1a1a1a1-1111-4111-8111-111111111111",
  b: "b2b2b2b2-2222-4222-8222-222222222222",
} as const;

describe("device revision address inheritance", () => {
  let test: TestApp;
  let admin: LoginResult;
  let networkId = "";
  let inviteToken = "";
  let defaultConfig: Record<string, unknown>;
  const clients = { a: fakeClient("a"), b: fakeClient("b") };
  const devices: Partial<Record<keyof typeof clients, DeviceDto>> = {};

  function headers(): Record<string, string> {
    return authed(admin, { "x-csrf-token": admin.csrfToken });
  }

  async function revisions(name: keyof typeof clients): Promise<RevisionDto[]> {
    const response = await test.app.inject({
      method: "GET",
      url: `/api/devices/${devices[name]!.id}/revisions`,
      headers: authed(admin),
    });
    expect(response.statusCode).toBe(200);
    return response.json() as RevisionDto[];
  }

  async function getDevice(name: keyof typeof clients): Promise<DeviceDto> {
    const response = await test.app.inject({
      method: "GET",
      url: `/api/devices/${devices[name]!.id}`,
      headers: authed(admin),
    });
    expect(response.statusCode).toBe(200);
    return response.json() as DeviceDto;
  }

  async function postRevision(
    name: keyof typeof clients,
    config: Record<string, unknown>,
  ) {
    return test.app.inject({
      method: "POST",
      url: `/api/devices/${devices[name]!.id}/revisions`,
      headers: headers(),
      payload: { config, note: "test change" },
    });
  }

  async function enrol(name: keyof typeof clients) {
    await test.context.devices.handleHeartbeat({
      token: inviteToken,
      machineId: MACHINES[name],
      hostname: `node-${name}`,
      easytierVersion: "2.6.4-81487c36",
      osType: "linux",
      osVersion: "6.8",
      osDistribution: "debian",
      sourceIp: "127.0.0.1",
      client: clients[name].client,
    });
    const list = await test.app.inject({
      method: "GET",
      url: "/api/devices",
      headers: authed(admin),
    });
    const device = (list.json() as DeviceDto[]).find(
      (entry) => entry.hostname === `node-${name}`,
    );
    if (!device) throw new Error(`device node-${name} not enrolled`);
    const approved = await test.app.inject({
      method: "POST",
      url: `/api/devices/${device.id}/approve`,
      headers: headers(),
      payload: {},
    });
    expect(approved.statusCode).toBe(200);
    devices[name] = approved.json() as DeviceDto;
  }

  beforeAll(async () => {
    test = await createTestApp({
      env: { EASYPLANE_RECONCILE_INTERVAL_MS: "600000" },
    });
    admin = await loginWithMockIdp(test, "admin");

    // What an imported network used to look like: one device's whole config
    // (including its address) stored as the network default.
    const network = await test.app.inject({
      method: "POST",
      url: "/api/networks",
      headers: headers(),
      payload: {
        name: "Address lab",
        ipv4Cidr: "10.50.0.0/24",
        defaultConfig: {
          noTun: true,
          peerUrls: ["tcp://relay.example.com:11010"],
          virtualIpv4: "10.50.0.3",
          hostname: "owrt-h3",
          dhcp: true,
          networkLength: 16,
          listenerUrls: ["tcp://0.0.0.0:11010"],
          proxyCidrs: ["192.168.1.0/24"],
          routes: ["192.168.1.0/24"],
          acceptRoutes: true,
          exitNodes: ["0f0e0d0c-0b0a-4908-8706-050403020100"],
        },
      },
    });
    expect(network.statusCode).toBe(201);
    const body = network.json() as {
      id: string;
      defaultConfig: Record<string, unknown>;
    };
    networkId = body.id;
    defaultConfig = body.defaultConfig;

    const invite = await test.app.inject({
      method: "POST",
      url: `/api/networks/${networkId}/invites`,
      headers: headers(),
      payload: {},
    });
    expect(invite.statusCode).toBe(201);
    inviteToken = (invite.json() as { token: string }).token;

    await enrol("a");
    await enrol("b");
  });

  afterAll(async () => {
    await test?.stop();
  });

  it("stores no per-device identity in the network defaults", () => {
    expect(defaultConfig).toEqual({
      networkingMethod: "standalone",
      peerUrls: ["tcp://relay.example.com:11010"],
      publicServerUrl: "",
      relayNetworkWhitelist: [],
      listenerUrls: ["tcp://0.0.0.0:11010"],
      noTun: true,
    });
  });

  it("gives each approved device a first revision with its own address", async () => {
    expect(devices.a!.virtualIpv4).toBe("10.50.0.2");
    expect(devices.b!.virtualIpv4).toBe("10.50.0.3");
    expect((await revisions("a"))[0]!.config.virtualIpv4).toBe("10.50.0.2");
    expect((await revisions("b"))[0]!.config.virtualIpv4).toBe("10.50.0.3");
  });

  it("accepts a posted config that repeats a stale historical address", async () => {
    const latest = (await revisions("a"))[0]!;
    // Simulate the legacy data: device a's revision claims device b's address.
    await test.context.pool.query(
      `UPDATE config_revisions
       SET config = jsonb_set(config, '{virtualIpv4}', to_jsonb($3::text))
       WHERE device_id = $1 AND revision = $2`,
      [devices.a!.id, latest.revision, devices.b!.virtualIpv4],
    );

    const response = await postRevision("a", {
      ...latest.config,
      virtualIpv4: devices.b!.virtualIpv4,
      acceptRoutes: false,
    });
    expect(response.statusCode).toBe(201);

    const created = (await revisions("a"))[0]!;
    expect(created.revision).toBeGreaterThan(latest.revision);
    expect(created.config.virtualIpv4).toBe(devices.a!.virtualIpv4);
    expect(created.config.acceptRoutes).toBe(false);
    // The stale value is history, never a move request.
    expect((await getDevice("a")).virtualIpv4).toBe(devices.a!.virtualIpv4);
  });

  it("still allows a deliberate address change and rejects a collision", async () => {
    const latest = (await revisions("a"))[0]!;
    const moved = await postRevision("a", {
      ...latest.config,
      virtualIpv4: "10.50.0.50",
    });
    expect(moved.statusCode).toBe(201);
    expect((await getDevice("a")).virtualIpv4).toBe("10.50.0.50");
    expect((await revisions("a"))[0]!.config.virtualIpv4).toBe("10.50.0.50");

    const collision = await postRevision("a", {
      ...(await revisions("a"))[0]!.config,
      virtualIpv4: devices.b!.virtualIpv4,
    });
    expect(collision.statusCode).toBe(409);
    expect((collision.json() as { error: string }).error).toContain(
      "already allocated",
    );
    expect((await getDevice("a")).virtualIpv4).toBe("10.50.0.50");
  });
});
