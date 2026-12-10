import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { ManagedClient } from "@easyplane/server";
import { schema } from "@easyplane/server";

import {
  authed,
  createTestApp,
  loginWithMockIdp,
  TEST_HOST,
  type LoginResult,
  type TestApp,
} from "../support/app.js";

interface DeviceDto {
  id: string;
  hostname: string;
}

interface DeviationDto {
  id: string;
  deviceId: string;
  field: string;
  firstSeenAt: string;
  lastSeenAt: string;
}

function fakeClient(id: string): ManagedClient {
  return {
    id,
    isClosed: false,
    remote: {
      runNetworkInstance: async () => ({ instId: id }),
      collectNetworkInfo: async (instIds: string[]) => ({
        info: { map: Object.fromEntries(instIds.map((instId) => [instId, { running: true }])) },
      }),
      listNetworkInstance: async () => [],
      getNetworkInstanceConfig: async () => ({}),
      listNetworkInstanceMeta: async () => ({ metas: [] }),
      deleteNetworkInstance: async () => ({ remainInstIds: [] }),
    },
    close: () => undefined,
    heartbeatCount: 1,
    transportKind: "ws",
    secure: true,
    remoteAddress: "127.0.0.1",
    latestHeartbeat: undefined,
  } as unknown as ManagedClient;
}

describe("network deviations", () => {
  let test: TestApp;
  let admin: LoginResult;
  let networkId = "";
  let otherNetworkId = "";
  let deviceId = "";
  let secondDeviceId = "";
  let otherDeviceId = "";
  let earlyId = "";
  let lateId = "";
  let otherId = "";

  function headers(): Record<string, string> {
    return authed(admin, { "x-csrf-token": admin.csrfToken });
  }

  async function createNetwork(name: string, ipv4Cidr: string): Promise<string> {
    const created = await test.app.inject({
      method: "POST",
      url: "/api/networks",
      headers: headers(),
      payload: { name, ipv4Cidr },
    });
    expect(created.statusCode).toBe(201);
    return (created.json() as { id: string }).id;
  }

  async function enrol(network: string, machineId: string, hostname: string): Promise<string> {
    const invite = await test.app.inject({
      method: "POST",
      url: `/api/networks/${network}/invites`,
      headers: headers(),
      payload: {},
    });
    expect(invite.statusCode).toBe(201);
    const token = (invite.json() as { token: string }).token;

    await test.context.devices.handleHeartbeat({
      token,
      machineId,
      hostname,
      easytierVersion: "2.6.4-81487c36",
      osType: "linux",
      osVersion: "6.8",
      osDistribution: "debian",
      sourceIp: "127.0.0.1",
      client: fakeClient(`session-${hostname}`),
    });

    const list = await test.app.inject({
      method: "GET",
      url: "/api/devices",
      headers: authed(admin),
    });
    expect(list.statusCode).toBe(200);
    const device = (list.json() as DeviceDto[]).find(
      (entry) => entry.hostname === hostname,
    );
    if (!device) throw new Error(`device ${hostname} not enrolled`);
    return device.id;
  }

  async function insertDeviation(input: {
    networkId: string;
    deviceId: string;
    firstSeenAt: Date;
    resolvedAt?: Date;
  }): Promise<string> {
    const rows = await test.context.db
      .insert(schema.deviceDeviations)
      .values({
        orgId: test.context.organisation.id,
        networkId: input.networkId,
        deviceId: input.deviceId,
        field: "exit_nodes",
        baseRevision: 1,
        panelValue: [],
        clientValue: ["10.101.0.200"],
        origin: "client",
        firstSeenAt: input.firstSeenAt,
        lastSeenAt: input.firstSeenAt,
        resolvedAt: input.resolvedAt ?? null,
      })
      .returning();
    const row = rows[0];
    if (!row) throw new Error("failed to insert deviation");
    return row.id;
  }

  async function listDeviations(network: string): Promise<DeviationDto[]> {
    const response = await test.app.inject({
      method: "GET",
      url: `/api/networks/${network}/deviations`,
      headers: authed(admin),
    });
    expect(response.statusCode).toBe(200);
    return response.json() as DeviationDto[];
  }

  beforeAll(async () => {
    test = await createTestApp();
    admin = await loginWithMockIdp(test, "admin");
    networkId = await createNetwork("Deviation batch", "10.101.0.0/24");
    otherNetworkId = await createNetwork("Other network", "10.102.0.0/24");
    deviceId = await enrol(
      networkId,
      "aaaaaaaa-1111-4111-8111-111111111111",
      "node-a",
    );
    secondDeviceId = await enrol(
      networkId,
      "cccccccc-3333-4333-8333-333333333333",
      "node-c",
    );
    otherDeviceId = await enrol(
      otherNetworkId,
      "bbbbbbbb-2222-4222-8222-222222222222",
      "node-b",
    );

    const base = Date.UTC(2026, 0, 1);
    lateId = await insertDeviation({
      networkId,
      deviceId,
      firstSeenAt: new Date(base + 1000),
    });
    earlyId = await insertDeviation({
      networkId,
      deviceId: secondDeviceId,
      firstSeenAt: new Date(base),
    });
    // A resolved row and a row of another network must both stay out.
    await insertDeviation({
      networkId,
      deviceId,
      firstSeenAt: new Date(base - 1000),
      resolvedAt: new Date(base + 2000),
    });
    otherId = await insertDeviation({
      networkId: otherNetworkId,
      deviceId: otherDeviceId,
      firstSeenAt: new Date(base - 2000),
    });
  });

  afterAll(async () => {
    await test?.stop();
  });

  it("returns only active deviations of the network's devices", async () => {
    const rows = await listDeviations(networkId);
    expect(rows.map((row) => row.id)).toEqual([earlyId, lateId]);
    expect(new Set(rows.map((row) => row.deviceId))).toEqual(
      new Set([deviceId, secondDeviceId]),
    );
  });

  it("orders deviations by firstSeenAt and id", async () => {
    const rows = await listDeviations(networkId);
    expect(rows.map((row) => row.id)).toEqual([earlyId, lateId]);
  });

  it("keeps each network's deviations separate", async () => {
    const rows = await listDeviations(networkId);
    expect(rows.map((row) => row.id)).not.toContain(otherId);
    expect((await listDeviations(otherNetworkId)).map((row) => row.id)).toEqual([
      otherId,
    ]);
  });

  it("counts active deviations in the network decision counts", async () => {
    const response = await test.app.inject({
      method: "GET",
      url: "/api/networks",
      headers: authed(admin),
    });
    expect(response.statusCode).toBe(200);
    const networks = response.json() as Array<{
      id: string;
      deviceCounts: { deviations: number };
    }>;
    expect(
      networks.find((network) => network.id === networkId)?.deviceCounts
        .deviations,
    ).toBe(2);
    // Resolved rows and other networks do not leak into this count.
    expect(
      networks.find((network) => network.id === otherNetworkId)?.deviceCounts
        .deviations,
    ).toBe(1);
  });

  it("rejects an unauthenticated request", async () => {
    const response = await test.app.inject({
      method: "GET",
      url: `/api/networks/${networkId}/deviations`,
      headers: { host: TEST_HOST },
    });
    expect(response.statusCode).toBe(401);
  });

  it("returns 404 for an unknown network", async () => {
    const response = await test.app.inject({
      method: "GET",
      url: "/api/networks/00000000-0000-4000-8000-000000000000/deviations",
      headers: authed(admin),
    });
    expect(response.statusCode).toBe(404);
  });
});
