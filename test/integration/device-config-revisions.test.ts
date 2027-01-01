import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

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
  state: "pending" | "approved" | "blocked";
  desiredRevision: number | null;
  appliedRevision: number | null;
  exitNodeDeviceId: string | null;
  lastPushError: string | null;
}

interface RevisionDto {
  revision: number;
  config: Record<string, unknown>;
  source: string;
  snapshot: Record<string, unknown> | null;
}

interface DeviationDto {
  id: string;
  field: string;
  baseRevision: number;
  panelValue: unknown;
  clientValue: unknown;
  origin: string;
}

interface RouteDto {
  id: string;
  kind: string;
  state: string;
  source: string;
}

interface FakeClient {
  client: ManagedClient;
  readonly runCalls: number;
  readonly lastRun: { instId: string; config: manage.NetworkConfig } | null;
  localExitNodes: (value: string[]) => void;
}

function fakeClient(id: string): FakeClient {
  const state = {
    closed: false,
    runCalls: 0,
    lastRun: null as { instId: string; config: manage.NetworkConfig } | null,
  };
  const remote = {
    runNetworkInstance: vi.fn(
      async (request: { instId: string; config: manage.NetworkConfig }) => {
        state.runCalls += 1;
        state.lastRun = {
          instId: request.instId,
          config: structuredClone(request.config),
        };
        return { instId: request.instId };
      },
    ),
    collectNetworkInfo: vi.fn(async (instIds: string[]) => {
      const map: Record<string, manage.NetworkInstanceRunningInfo> = {};
      for (const instanceId of instIds) {
        map[instanceId] = { running: true } as manage.NetworkInstanceRunningInfo;
      }
      return { info: { map } };
    }),
    listNetworkInstance: vi.fn(async () =>
      state.lastRun ? [state.lastRun.instId] : [],
    ),
    getNetworkInstanceConfig: vi.fn(async () => ({
      config: state.lastRun
        ? structuredClone(state.lastRun.config)
        : undefined,
      source: manage.ConfigSource.ConfigSourceWeb,
    })),
    deleteNetworkInstance: vi.fn(async () => ({ remainInstIds: [] })),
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
  return {
    client,
    get runCalls() {
      return state.runCalls;
    },
    get lastRun() {
      return state.lastRun;
    },
    localExitNodes: (value: string[]) => {
      if (!state.lastRun) throw new Error("client has no running instance");
      state.lastRun.config.exitNodes = value;
    },
  };
}

async function waitFor<T>(
  fn: () => Promise<T> | T,
  predicate: (value: T) => boolean,
  timeoutMs = 15_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last: T | undefined;
  while (Date.now() < deadline) {
    last = await fn();
    if (predicate(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`condition not met; last value: ${JSON.stringify(last)}`);
}

const MACHINES = {
  a: "aaaaaaaa-1111-4111-8111-111111111111",
  b: "bbbbbbbb-2222-4222-8222-222222222222",
  user: "cccccccc-3333-4333-8333-333333333333",
  legacy: "dddddddd-4444-4444-8444-444444444444",
} as const;

describe("device revisions and client-side deviations", () => {
  let test: TestApp;
  let admin: LoginResult;
  let networkId = "";
  let inviteToken = "";
  const clients = {
    a: fakeClient("session-a"),
    b: fakeClient("session-b"),
    user: fakeClient("session-user"),
    legacy: fakeClient("session-legacy"),
  };
  const devices: Partial<Record<keyof typeof clients, DeviceDto>> = {};

  function headers(): Record<string, string> {
    return authed(admin, { "x-csrf-token": admin.csrfToken });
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

  async function revisions(name: keyof typeof clients): Promise<RevisionDto[]> {
    const response = await test.app.inject({
      method: "GET",
      url: `/api/devices/${devices[name]!.id}/revisions`,
      headers: authed(admin),
    });
    expect(response.statusCode).toBe(200);
    return response.json() as RevisionDto[];
  }

  async function deviations(
    name: keyof typeof clients,
  ): Promise<DeviationDto[]> {
    const response = await test.app.inject({
      method: "GET",
      url: `/api/devices/${devices[name]!.id}/deviations`,
      headers: authed(admin),
    });
    expect(response.statusCode).toBe(200);
    return response.json() as DeviationDto[];
  }

  async function setExit(name: keyof typeof clients, target: string | null) {
    return test.app.inject({
      method: "PUT",
      url: `/api/devices/${devices[name]!.id}/exit-node`,
      headers: headers(),
      payload: { deviceId: target },
    });
  }

  async function approveRoute(device: keyof typeof clients) {
    const row = await test.context.db.query.devices.findFirst({
      where: (table, { eq }) => eq(table.id, devices[device]!.id),
    });
    if (!row) throw new Error("device row missing");
    await test.context.routes.recordReport(row, {
      instances: [
        {
          instanceId: `managed-${device}`,
          networkName: "revision-lab",
          hostname: row.hostname,
          proxyCidrs: [],
          exitNode: true,
          unmanaged: false,
          removable: true,
        },
      ],
      peerObservations: [],
      declared: { subnetCidrs: [], exitNode: true },
    });
    const list = await test.app.inject({
      method: "GET",
      url: `/api/devices/${devices[device]!.id}/routes`,
      headers: authed(admin),
    });
    const route = (list.json() as RouteDto[]).find(
      (entry) => entry.kind === "exit_node",
    );
    if (!route) throw new Error("declared exit route missing");
    const decided = await test.app.inject({
      method: "POST",
      url: `/api/routes/${route.id}/decision`,
      headers: headers(),
      payload: { state: "approved" },
    });
    expect(decided.statusCode).toBe(200);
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
    await waitFor(
      () => getDevice(name),
      (device) => device.appliedRevision === 1 && device.lastPushError === null,
    );
  }

  beforeAll(async () => {
    test = await createTestApp({
      env: { EASYPLANE_RECONCILE_INTERVAL_MS: "600000" },
    });
    admin = await loginWithMockIdp(test, "admin");

    const network = await test.app.inject({
      method: "POST",
      url: "/api/networks",
      headers: headers(),
      payload: { name: "Revision lab", ipv4Cidr: "10.99.0.0/24" },
    });
    expect(network.statusCode).toBe(201);
    networkId = (network.json() as { id: string }).id;

    const invite = await test.app.inject({
      method: "POST",
      url: `/api/networks/${networkId}/invites`,
      headers: headers(),
      payload: {},
    });
    expect(invite.statusCode).toBe(201);
    inviteToken = (invite.json() as { token: string }).token;

    for (const name of ["a", "b", "user"] as const) await enrol(name);
    await approveRoute("a");
    await approveRoute("b");
  });

  afterAll(async () => {
    await test?.stop();
  });

  it("records an admin exit change as a revision with a compiled snapshot", async () => {
    const before = (await revisions("user")).length;
    const response = await setExit("user", devices.a!.id);
    expect(response.statusCode).toBe(200);
    await waitFor(
      () => clients.user.lastRun?.config.exitNodes ?? [],
      (value) => JSON.stringify(value) === JSON.stringify([devices.a!.virtualIpv4]),
    );
    const rows = await revisions("user");
    expect(rows.length).toBeGreaterThan(before);
    const latest = rows[0]!;
    expect(latest.source).toBe("settings");
    expect(latest.config.exitNodes).toEqual([devices.a!.id]);
    expect(latest.snapshot).toMatchObject({
      exitNodes: [devices.a!.virtualIpv4],
    });
    expect((await getDevice("user")).exitNodeDeviceId).toBe(devices.a!.id);
  });

  it("does not restart an in-sync device or append a revision", async () => {
    const beforeRuns = clients.user.runCalls;
    const beforeRevisions = (await revisions("user")).length;
    const result = await test.context.push.retry(devices.user!.id);
    expect(result.status).toBe("already-in-sync");
    expect(clients.user.runCalls).toBe(beforeRuns);
    expect((await revisions("user")).length).toBe(beforeRevisions);
  });

  it("adopts a client-side change as a deviation without pushing or revising", async () => {
    const beforeRuns = clients.user.runCalls;
    const beforeRevisions = (await revisions("user")).length;
    clients.user.localExitNodes([devices.b!.virtualIpv4!]);

    const result = await test.context.push.retry(devices.user!.id);
    expect(result.status).toBe("already-in-sync");
    expect(clients.user.runCalls).toBe(beforeRuns);
    expect((await revisions("user")).length).toBe(beforeRevisions);

    const active = await deviations("user");
    expect(active).toHaveLength(1);
    expect(active[0]).toMatchObject({
      field: "exit_nodes",
      baseRevision: (await revisions("user"))[0]!.revision,
      origin: "client",
    });
    expect(active[0]!.clientValue).toEqual([devices.b!.virtualIpv4]);

    const audits = await test.context.db.query.auditLog.findMany({
      where: (table, { and, eq }) =>
        and(
          eq(table.action, "device.config.deviation_observed"),
          eq(table.targetId, devices.user!.id),
        ),
    });
    expect(audits.length).toBeGreaterThan(0);
  });

  it("keeps the accepted deviation on later panel pushes from a new revision", async () => {
    const latest = (await revisions("user"))[0]!;
    const response = await test.app.inject({
      method: "POST",
      url: `/api/devices/${devices.user!.id}/revisions`,
      headers: headers(),
      payload: {
        config: { ...latest.config, mtu: 1300 },
        note: "metadata change",
      },
    });
    expect(response.statusCode).toBe(201);
    await waitFor(
      () => getDevice("user"),
      (device) =>
        device.appliedRevision === device.desiredRevision &&
        device.lastPushError === null,
    );
    await waitFor(
      () => clients.user.lastRun?.config,
      (config) =>
        JSON.stringify(config?.exitNodes ?? []) ===
          JSON.stringify([devices.b!.virtualIpv4]) && config?.mtu === 1300,
    );
    expect(await deviations("user")).toHaveLength(1);
  });

  it("clears the deviation when the client returns to the revision value", async () => {
    await waitFor(
      () => getDevice("user"),
      (device) =>
        device.appliedRevision === device.desiredRevision &&
        device.lastPushError === null,
    );
    const beforeRuns = clients.user.runCalls;
    clients.user.localExitNodes([devices.a!.virtualIpv4!]);
    const result = await test.context.push.retry(devices.user!.id);
    expect(result.status).toBe("already-in-sync");
    expect(clients.user.runCalls).toBe(beforeRuns);
    expect(await deviations("user")).toHaveLength(0);
  });

  it("reverts a deviation on request and pushes the panel value", async () => {
    clients.user.localExitNodes([devices.b!.virtualIpv4!]);
    await test.context.push.retry(devices.user!.id);
    expect(await deviations("user")).toHaveLength(1);
    const beforeRuns = clients.user.runCalls;

    const response = await test.app.inject({
      method: "POST",
      url: `/api/devices/${devices.user!.id}/deviations/exit_nodes/revert`,
      headers: headers(),
    });
    expect(response.statusCode).toBe(200);
    await waitFor(
      () => clients.user.lastRun?.config.exitNodes ?? [],
      (value) => JSON.stringify(value) === JSON.stringify([devices.a!.virtualIpv4]),
    );
    expect(clients.user.runCalls).toBeGreaterThan(beforeRuns);
    expect(await deviations("user")).toHaveLength(0);
  });

  it("lets an admin change win over an active deviation", async () => {
    clients.user.localExitNodes([devices.b!.virtualIpv4!]);
    await test.context.push.retry(devices.user!.id);
    expect(await deviations("user")).toHaveLength(1);

    const response = await setExit("user", devices.b!.id);
    expect(response.statusCode).toBe(200);
    await waitFor(
      () => clients.user.lastRun?.config.exitNodes ?? [],
      (value) => JSON.stringify(value) === JSON.stringify([devices.b!.virtualIpv4]),
    );
    expect(await deviations("user")).toHaveLength(0);
    const latest = (await revisions("user"))[0]!;
    expect(latest.config.exitNodes).toEqual([devices.b!.id]);
  });

  it("recomputes exit users when the target address changes", async () => {
    const targetRevisions = await revisions("b");
    const targetLatest = targetRevisions[0]!;
    const beforeRuns = clients.user.runCalls;
    const created = await test.app.inject({
      method: "POST",
      url: `/api/devices/${devices.b!.id}/revisions`,
      headers: headers(),
      payload: {
        config: { ...targetLatest.config, virtualIpv4: "10.99.0.42" },
        note: "move the exit",
      },
    });
    expect(created.statusCode).toBe(201);
    devices.b!.virtualIpv4 = "10.99.0.42";
    await waitFor(
      () => clients.user.lastRun?.config.exitNodes ?? [],
      (value) => JSON.stringify(value) === JSON.stringify(["10.99.0.42"]),
    );
    expect(clients.user.runCalls).toBeGreaterThan(beforeRuns);
    const latest = (await revisions("user"))[0]!;
    expect(latest.source).toBe("system");
    expect(latest.config.exitNodes).toEqual([devices.b!.id]);
    expect(latest.snapshot).toMatchObject({ exitNodes: ["10.99.0.42"] });
  });

  it("shows an existing local value as a deviation on upgrade, without a push", async () => {
    await enrol("legacy");
    await test.context.pool.query(
      "UPDATE devices SET config_baseline = NULL WHERE id = $1",
      [devices.legacy!.id],
    );
    clients.legacy.localExitNodes(["10.99.0.200"]);
    const beforeRuns = clients.legacy.runCalls;
    const beforeRevisions = (await revisions("legacy")).length;
    const result = await test.context.push.retry(devices.legacy!.id);
    expect(result.status).toBe("already-in-sync");
    expect(clients.legacy.runCalls).toBe(beforeRuns);
    expect((await revisions("legacy")).length).toBe(beforeRevisions);
    // The retry may join a check that was already running with the old config.
    await waitFor(
      () => deviations("legacy"),
      (list) => list.length === 1,
    );
    expect(await deviations("legacy")).toMatchObject([
      { panelValue: [], clientValue: ["10.99.0.200"] },
    ]);
    expect(clients.legacy.lastRun?.config.exitNodes).toEqual(["10.99.0.200"]);
  });

  it("selects a panel-approved exit node as another device's exit", async () => {
    const requested = await test.app.inject({
      method: "POST",
      url: `/api/devices/${devices.user!.id}/routes`,
      headers: headers(),
      payload: { kind: "exit_node", note: "panel exit" },
    });
    expect(requested.statusCode).toBe(201);
    const route = requested.json() as RouteDto;
    expect(route).toMatchObject({
      kind: "exit_node",
      state: "pending",
      source: "panel",
    });
    const decided = await test.app.inject({
      method: "POST",
      url: `/api/routes/${route.id}/decision`,
      headers: headers(),
      payload: { state: "approved" },
    });
    expect(decided.statusCode).toBe(200);

    const options = await test.app.inject({
      method: "GET",
      url: `/api/devices/${devices.a!.id}/exit-node`,
      headers: authed(admin),
    });
    expect(options.statusCode).toBe(200);
    const targets = (
      options.json() as { targets: Array<{ deviceId: string }> }
    ).targets.map((entry) => entry.deviceId);
    expect(targets).toContain(devices.user!.id);

    const response = await setExit("a", devices.user!.id);
    expect(response.statusCode).toBe(200);
    await waitFor(
      () => getDevice("a"),
      (device) => device.exitNodeDeviceId === devices.user!.id,
    );
    const latest = (await revisions("a"))[0]!;
    expect(latest.source).toBe("settings");
    expect(latest.config.exitNodes).toEqual([devices.user!.id]);
    await waitFor(
      () => clients.a.lastRun?.config.exitNodes ?? [],
      (value) =>
        JSON.stringify(value) === JSON.stringify([devices.user!.virtualIpv4]),
    );
  });

  it("re-pushes the exit when the devices that may use it change", async () => {
    const exit = devices.user!;
    const source = `${devices.a!.virtualIpv4}/32`;
    const admits = () =>
      (clients.user.lastRun?.config.acl?.aclV1?.chains ?? [])
        .flatMap((chain) => chain.rules)
        .find((rule) => rule.name === "internet-exit-fwd")?.sourceIps ?? [];
    const reach = async (deviceId: string, dstCidr: string) => {
      const response = await test.app.inject({
        method: "POST",
        url: `/api/networks/${networkId}/policy/test`,
        headers: headers(),
        payload: { srcDeviceId: deviceId, dstCidr, port: 443, protocol: "tcp" },
      });
      return response.statusCode === 200
        ? (response.json() as { reachability: { allowed: boolean } }).reachability.allowed
        : (response.json() as { error: unknown }).error;
    };

    // Rules mode with no rule at all: the selection alone opens the internet.
    const saved = await test.app.inject({
      method: "PUT",
      url: `/api/networks/${networkId}/policy`,
      headers: headers(),
      payload: { document: { version: 2, mode: "rules", rules: [] } },
    });
    expect(saved.statusCode).toBe(200);
    await waitFor(admits, (list) => list.includes(source));
    expect(await reach(devices.a!.id, "0.0.0.0/0")).toBe(true);
    expect(await reach(devices.a!.id, "192.168.1.1/32")).toBe(false);
    expect(await reach(devices.b!.id, "0.0.0.0/0")).not.toBe(true);

    const withExit = (await revisions("a"))[0]!.revision;
    expect((await setExit("a", null)).statusCode).toBe(200);
    await waitFor(admits, (list) => !list.includes(source));

    const rolledBack = await test.app.inject({
      method: "POST",
      url: `/api/devices/${devices.a!.id}/revisions/${withExit}/rollback`,
      headers: headers(),
    });
    expect(rolledBack.statusCode).toBe(201);
    await waitFor(admits, (list) => list.includes(source));

    // A value the client sets by itself is no permission to use the exit.
    clients.b.localExitNodes([exit.virtualIpv4!]);
    await test.context.push.retry(devices.b!.id);
    await test.context.push.retry(exit.id);
    expect(admits()).toEqual([source]);
  });
});
