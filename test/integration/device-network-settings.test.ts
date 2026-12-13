import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { ManagedClient } from "@easyplane/server";
import { common, manage } from "@easyplane/proto";

import {
  authed,
  bootstrapAdmin,
  createTestApp,
  type LoginResult,
  type TestApp,
} from "../support/app.js";

interface FakeRun {
  instId: string;
  config: manage.NetworkConfig;
}

/** Client double that echoes back the config it last installed. */
function fakeClient(name: string) {
  const runs: FakeRun[] = [];
  const remote = {
    runNetworkInstance: async (request: {
      instId: string;
      config: manage.NetworkConfig;
    }) => {
      runs.push({ instId: request.instId, config: request.config });
      return { instId: request.instId };
    },
    collectNetworkInfo: async (instIds: string[]) => {
      const map: Record<string, manage.NetworkInstanceRunningInfo> = {};
      for (const id of instIds) {
        map[id] = { running: true } as manage.NetworkInstanceRunningInfo;
      }
      return { info: { map } };
    },
    listNetworkInstance: async () =>
      runs.length > 0 ? [runs[runs.length - 1]!.instId] : [],
    getNetworkInstanceConfig: async () => ({
      config: runs[runs.length - 1]?.config,
      source: manage.ConfigSource.ConfigSourceWeb,
    }),
    listNetworkInstanceMeta: async () => ({ metas: [] }),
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
  return {
    client,
    runs,
    get lastRun(): FakeRun | undefined {
      return runs[runs.length - 1];
    },
  };
}

async function waitFor<T>(
  fn: () => Promise<T | undefined> | T | undefined,
  predicate: (value: T) => boolean,
  timeoutMs = 15_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last: T | undefined;
  while (Date.now() < deadline) {
    last = await fn();
    if (last !== undefined && predicate(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`condition not met; last value: ${JSON.stringify(last)}`);
}

interface NetworkSettingsDto {
  revision: number | null;
  network: Record<string, unknown>;
  effective: Record<string, unknown>;
  overrides: Record<string, unknown>;
  portForwards: Array<Record<string, unknown>>;
  socks5: { enabled: boolean; port: number | null };
  supported: Record<string, boolean>;
  connection: {
    isHub: boolean;
    listenPort: number | null;
    protocols: string[];
    addresses?: string[];
  };
}

describe("network and connection settings", () => {
  let test: TestApp;
  let admin: LoginResult;
  let networkId = "";
  let modernDeviceId = "";
  let legacyDeviceId = "";
  const modern = fakeClient("modern");
  const legacy = fakeClient("legacy");

  function headers() {
    return authed(admin, { "x-csrf-token": admin.csrfToken });
  }

  async function settings(deviceId: string): Promise<NetworkSettingsDto> {
    const response = await test.app.inject({
      method: "GET",
      url: `/api/devices/${deviceId}/network`,
      headers: authed(admin),
    });
    expect(response.statusCode).toBe(200);
    return response.json() as NetworkSettingsDto;
  }

  async function patch(
    deviceId: string,
    payload: Record<string, unknown>,
  ): Promise<{ revision: { revision: number; source: string }; device: unknown }> {
    const response = await test.app.inject({
      method: "PATCH",
      url: `/api/devices/${deviceId}/network`,
      headers: headers(),
      payload,
    });
    expect(response.statusCode).toBe(200);
    return response.json() as {
      revision: { revision: number; source: string };
      device: unknown;
    };
  }

  async function joinDevice(
    token: string,
    machineId: string,
    hostname: string,
    version: string,
    client: ManagedClient,
  ): Promise<string> {
    await test.context.devices.handleHeartbeat({
      token,
      machineId,
      hostname,
      easytierVersion: version,
      osType: "linux",
      osVersion: "6.8",
      osDistribution: "openwrt",
      sourceIp: "127.0.0.1",
      client,
    });
    const list = await test.app.inject({
      method: "GET",
      url: `/api/devices?networkId=${networkId}`,
      headers: authed(admin),
    });
    const id = (
      list.json() as Array<{ id: string; machineId: string }>
    ).find((device) => device.machineId === machineId)!.id;
    const approved = await test.app.inject({
      method: "POST",
      url: `/api/devices/${id}/approve`,
      headers: headers(),
      payload: {},
    });
    expect(approved.statusCode).toBe(200);
    return id;
  }

  beforeAll(async () => {
    test = await createTestApp({
      env: { EASYPLANE_RECONCILE_INTERVAL_MS: "60000" },
    });
    admin = await bootstrapAdmin(test);
    const network = await test.app.inject({
      method: "POST",
      url: "/api/networks",
      headers: headers(),
      payload: { name: "Settings", ipv4Cidr: "10.88.0.0/24" },
    });
    expect(network.statusCode).toBe(201);
    networkId = (network.json() as { id: string }).id;
    const invite = await test.app.inject({
      method: "POST",
      url: `/api/networks/${networkId}/invites`,
      headers: headers(),
      payload: { maxUses: 2, expiresInHours: null },
    });
    const token = (invite.json() as { token: string }).token;
    modernDeviceId = await joinDevice(
      token,
      "cccccccc-1111-4111-8111-111111111111",
      "modern",
      "2.7.1",
      modern.client,
    );
    legacyDeviceId = await joinDevice(
      token,
      "dddddddd-1111-4111-8111-111111111111",
      "legacy",
      "2.6.3",
      legacy.client,
    );
    await waitFor(() => modern.lastRun?.config, (config) => config.mtu === 1380);
    await waitFor(() => legacy.lastRun?.config, (config) => config.mtu === 1380);
  });

  afterAll(async () => {
    await test?.stop();
  });

  it("returns the network defaults and the device's effective settings", async () => {
    const view = await settings(modernDeviceId);
    expect(view.network).toMatchObject({
      mtu: 1380,
      latencyFirst: false,
      p2pOnly: false,
      disableP2p: false,
      relayData: true,
      dataCompressAlgo: "none",
      noTun: false,
      proxyForwardBySystem: false,
    });
    expect(view.effective).toEqual(view.network);
    expect(view.overrides).toEqual({});
    expect(view.supported.compression).toBe(true);
    expect(view.connection.protocols).toEqual([]);
  });

  it("pushes every field and records a settings revision", async () => {
    const result = await patch(modernDeviceId, {
      settings: {
        mtu: 1400,
        latencyFirst: true,
        p2pOnly: false,
        disableP2p: false,
        relayData: false,
        dataCompressAlgo: "zstd",
        noTun: false,
        proxyForwardBySystem: false,
      },
      portForwards: [
        {
          proto: "tcp",
          bindIp: "0.0.0.0",
          bindPort: 8080,
          dstIp: "192.168.1.10",
          dstPort: 80,
          label: "NAS",
        },
      ],
      socks5: { enabled: true, port: 1080 },
      note: "home router settings",
    });
    expect(result.revision.source).toBe("settings");

    const pushed = await waitFor(
      () => modern.lastRun?.config,
      (config) =>
        config.mtu === 1400 &&
        config.enableSocks5 === true &&
        config.portForwards.length === 1,
    );
    expect(pushed).toMatchObject({
      mtu: 1400,
      latencyFirst: true,
      disableRelayData: true,
      dataCompressAlgo: common.CompressionAlgoPb.Zstd,
      enableSocks5: true,
      socks5Port: 1080,
      p2pOnly: false,
    });
    expect(pushed.portForwards[0]).toMatchObject({
      proto: "tcp",
      bindIp: "0.0.0.0",
      bindPort: 8080,
      dstIp: "192.168.1.10",
      dstPort: 80,
    });

    const view = await settings(modernDeviceId);
    expect(view.overrides).toMatchObject({
      mtu: 1400,
      latencyFirst: true,
      relayData: false,
      dataCompressAlgo: "zstd",
    });
    expect(view.portForwards[0]).toMatchObject({ label: "NAS" });

    const audits = await test.context.db.query.auditLog.findMany({
      where: (table, { and, eq }) =>
        and(
          eq(table.action, "device.network_settings_updated"),
          eq(table.targetId, modernDeviceId),
        ),
    });
    expect(audits.length).toBe(1);
    expect(JSON.stringify(audits[0]!.metadata)).not.toContain("secret");
  });

  it("follows a network default change unless the device overrides it", async () => {
    const saved = await test.app.inject({
      method: "PATCH",
      url: `/api/networks/${networkId}`,
      headers: headers(),
      payload: { networkSettings: { mtu: 1300, relayData: true } },
    });
    expect(saved.statusCode).toBe(200);
    const body = saved.json() as { networkSettings: { mtu: number; relayData: boolean } };
    expect(body.networkSettings).toMatchObject({ mtu: 1300, relayData: true });

    // The modern device overrides both, so its pushed config does not move.
    const modernView = await settings(modernDeviceId);
    expect(modernView.network.mtu).toBe(1300);
    expect(modernView.effective.mtu).toBe(1400);
    expect(modernView.effective.relayData).toBe(false);

    // The legacy device inherits the new default (relayData is reported by
    // 2.6.4+, but this build is 2.6.3, so it is not compared).
    const legacyView = await settings(legacyDeviceId);
    expect(legacyView.effective.mtu).toBe(1300);
    expect(legacyView.overrides).toEqual({});
    await waitFor(() => legacy.lastRun?.config, (config) => config.mtu === 1300);
  });

  it("resets an overridden row back to the network default", async () => {
    await patch(modernDeviceId, {
      settings: {
        mtu: 1300,
        latencyFirst: false,
        p2pOnly: false,
        disableP2p: false,
        relayData: true,
        dataCompressAlgo: "none",
        noTun: false,
        proxyForwardBySystem: false,
      },
      portForwards: [],
      socks5: { enabled: false, port: null },
    });
    await waitFor(
      () => modern.lastRun?.config,
      (config) => config.mtu === 1300 && config.enableSocks5 === false,
    );
    const view = await settings(modernDeviceId);
    expect(view.overrides).toEqual({});
    expect(view.effective).toEqual(view.network);
  });

  it("pushes proxyForwardBySystem as an override and reports drift", async () => {
    await patch(modernDeviceId, {
      settings: {
        mtu: 1300,
        latencyFirst: false,
        p2pOnly: false,
        disableP2p: false,
        relayData: true,
        dataCompressAlgo: "none",
        noTun: false,
        proxyForwardBySystem: true,
      },
    });
    const pushed = await waitFor(
      () => modern.lastRun?.config,
      (config) => config.proxyForwardBySystem === true,
    );
    expect(pushed.proxyForwardBySystem).toBe(true);
    const view = await settings(modernDeviceId);
    expect(view.overrides).toMatchObject({ proxyForwardBySystem: true });
    expect(view.effective).toMatchObject({ proxyForwardBySystem: true });

    await patch(modernDeviceId, {
      settings: {
        mtu: 1300,
        latencyFirst: false,
        p2pOnly: false,
        disableP2p: false,
        relayData: true,
        dataCompressAlgo: "none",
        noTun: false,
        proxyForwardBySystem: false,
      },
    });
    await waitFor(
      () => modern.lastRun?.config,
      (config) => config.proxyForwardBySystem === false,
    );
    expect((await settings(modernDeviceId)).overrides).toEqual({});
  });

  it("does not send or compare compression and relaying to a 2.6.3 client", async () => {
    await patch(legacyDeviceId, {
      settings: {
        mtu: 1300,
        latencyFirst: false,
        p2pOnly: false,
        disableP2p: false,
        relayData: true,
        dataCompressAlgo: "zstd",
        noTun: false,
        proxyForwardBySystem: false,
      },
    });
    // Give the push time to run, then assert the field never reached the client.
    await new Promise((resolve) => setTimeout(resolve, 300));
    const last = legacy.lastRun?.config;
    expect(last?.dataCompressAlgo).toBeUndefined();
    expect(last?.disableRelayData).toBeUndefined();
    const view = await settings(legacyDeviceId);
    expect(view.supported.compression).toBe(false);
  });

  it("rejects contradictory connection modes and a missing SOCKS5 port", async () => {
    const contradictory = await test.app.inject({
      method: "PATCH",
      url: `/api/devices/${modernDeviceId}/network`,
      headers: headers(),
      payload: {
        settings: {
          mtu: 1380,
          latencyFirst: false,
          p2pOnly: true,
          disableP2p: true,
          relayData: true,
          dataCompressAlgo: "none",
          noTun: false,
          proxyForwardBySystem: false,
        },
      },
    });
    expect(contradictory.statusCode).toBe(400);

    const socks = await test.app.inject({
      method: "PATCH",
      url: `/api/devices/${modernDeviceId}/network`,
      headers: headers(),
      payload: {
        settings: {
          mtu: 1380,
          latencyFirst: false,
          p2pOnly: false,
          disableP2p: false,
          relayData: true,
          dataCompressAlgo: "none",
          noTun: false,
          proxyForwardBySystem: false,
        },
        socks5: { enabled: true, port: null },
      },
    });
    expect(socks.statusCode).toBe(400);
  });
});
