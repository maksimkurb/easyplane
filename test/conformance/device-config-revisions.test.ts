import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { instanceIdFor, type ManagedClient } from "@easyplane/server";

import {
  PORTS,
  prepareDockerConformanceEnvironment,
  safeStringify,
  startCore,
  stopAllCores,
  type CoreHandle,
} from "./helpers/index.js";
import {
  authed,
  bootstrapAdmin,
  createTestApp,
  type LoginResult,
  type TestApp,
} from "../support/app.js";

interface DeviceDto {
  id: string;
  hostname: string;
  state: "pending" | "approved" | "blocked";
  virtualIpv4: string | null;
  desiredRevision: number | null;
  appliedRevision: number | null;
  lastPushError: string | null;
}

interface RevisionDto {
  revision: number;
  source: string;
  config: Record<string, unknown>;
  snapshot: Record<string, unknown> | null;
}

interface DeviationDto {
  field: string;
  clientValue: unknown;
}

async function poll<T>(
  label: string,
  fn: () => Promise<T> | T,
  predicate: (value: T) => boolean,
  timeoutMs = 60_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last: T | undefined;
  while (Date.now() < deadline) {
    last = await fn();
    if (predicate(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(
    `${label}: condition not met within ${timeoutMs}ms; last=${safeStringify(last)}`,
  );
}

function stubClient(id: string): ManagedClient {
  return {
    id,
    isClosed: false,
    close: () => undefined,
    latestHeartbeat: undefined,
    remoteAddress: "127.0.0.1",
    transportKind: "ws",
    secure: true,
  } as unknown as ManagedClient;
}

describe("device revisions and client-side exit changes (real easytier-core)", () => {
  let test: TestApp;
  let admin: LoginResult;
  let networkId = "";
  let token = "";
  let core: CoreHandle;
  let user: DeviceDto;
  let target: DeviceDto;
  let instanceId = "";

  function headers(extra: Record<string, string> = {}): Record<string, string> {
    return authed(admin, { "x-csrf-token": admin.csrfToken, ...extra });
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

  async function revisions(id: string): Promise<RevisionDto[]> {
    const response = await test.app.inject({
      method: "GET",
      url: `/api/devices/${id}/revisions`,
      headers: authed(admin),
    });
    expect(response.statusCode).toBe(200);
    return response.json() as RevisionDto[];
  }

  async function deviations(id: string): Promise<DeviationDto[]> {
    const response = await test.app.inject({
      method: "GET",
      url: `/api/devices/${id}/deviations`,
      headers: authed(admin),
    });
    expect(response.statusCode).toBe(200);
    return response.json() as DeviationDto[];
  }

  async function pushedAudits(id: string): Promise<number> {
    const rows = await test.context.db.query.auditLog.findMany({
      where: (table, { and, eq }) =>
        and(eq(table.action, "device.config.pushed"), eq(table.targetId, id)),
    });
    return rows.length;
  }

  async function deviceConfig() {
    const client = await test.context.controlPlane.waitForClient({
      timeoutMs: 30_000,
    });
    return client.remote.getNetworkInstanceConfig(instanceId);
  }

  async function inSync() {
    return poll(
      "in sync",
      () => getDevice(user.id),
      (row) =>
        row.appliedRevision === row.desiredRevision &&
        row.lastPushError === null,
    );
  }

  beforeAll(async () => {
    prepareDockerConformanceEnvironment();
    test = await createTestApp({
      oidc: false,
      env: {
        EASYPLANE_WS_PORT: String(PORTS.revisions),
        EASYPLANE_TCP_PORT: "0",
        EASYPLANE_UDP_PORT: "0",
        EASYPLANE_DEVICE_ONLINE_TIMEOUT_MS: "3000",
        EASYPLANE_RECONCILE_INTERVAL_MS: "600000",
      },
    });
    await test.context.controlPlane.start();
    test.context.push.start(600_000);
    admin = await bootstrapAdmin(test);

    const network = await test.app.inject({
      method: "POST",
      url: "/api/networks",
      headers: headers(),
      payload: {
        name: "revision-conformance",
        ipv4Cidr: "10.255.234.0/24",
        defaultConfig: { noTun: true },
      },
    });
    expect(network.statusCode).toBe(201);
    networkId = (network.json() as { id: string }).id;
    const invite = await test.app.inject({
      method: "POST",
      url: `/api/networks/${networkId}/invites`,
      headers: headers(),
      payload: { label: "rev", maxUses: null, expiresInHours: null },
    });
    expect(invite.statusCode).toBe(201);
    token = (invite.json() as { token: string }).token;

    core = startCore(
      "core-ws",
      `ws://127.0.0.1:${PORTS.revisions}/${encodeURIComponent(token)}`,
    );
    const client = await test.context.controlPlane.waitForClient({
      timeoutMs: 60_000,
    });
    await client.waitForHeartbeats(2, 30_000);
    user = await poll(
      "pending device",
      async () => {
        const response = await test.app.inject({
          method: "GET",
          url: `/api/devices?networkId=${networkId}`,
          headers: authed(admin),
        });
        return (response.json() as DeviceDto[])[0]!;
      },
      (row) => row?.state === "pending",
    );
    const approved = await test.app.inject({
      method: "POST",
      url: `/api/devices/${user.id}/approve`,
      headers: headers(),
      payload: {},
    });
    expect(approved.statusCode).toBe(200);
    user = await poll(
      "applied revision 1",
      () => getDevice(user.id),
      (row) => row.appliedRevision === 1 && row.lastPushError === null,
    );
    instanceId = instanceIdFor(networkId, user.id);

    const targetClient = stubClient("session-exit-target");
    await test.context.devices.handleHeartbeat({
      token,
      machineId: "dddddddd-4444-4444-8444-444444444444",
      hostname: "exit-target",
      easytierVersion: "2.6.4-81487c36",
      osType: "linux",
      osVersion: "6.8",
      osDistribution: "debian",
      sourceIp: "127.0.0.1",
      client: targetClient,
    });
    test.context.deviceSessions.unbindClient(targetClient);
    const list = await test.app.inject({
      method: "GET",
      url: `/api/devices?networkId=${networkId}`,
      headers: authed(admin),
    });
    const pendingTarget = (list.json() as DeviceDto[]).find(
      (entry) => entry.hostname === "exit-target",
    );
    if (!pendingTarget) throw new Error("exit target did not enrol");
    const targetApproved = await test.app.inject({
      method: "POST",
      url: `/api/devices/${pendingTarget.id}/approve`,
      headers: headers(),
      payload: {},
    });
    expect(targetApproved.statusCode).toBe(200);
    target = targetApproved.json() as DeviceDto;
    expect(target.virtualIpv4).not.toBeNull();

    const targetRow = await test.context.db.query.devices.findFirst({
      where: (table, { eq }) => eq(table.id, target.id),
    });
    if (!targetRow) throw new Error("target row missing");
    await test.context.routes.recordReport(targetRow, {
      instances: [
        {
          instanceId: "managed-exit-target",
          networkName: "revision-conformance",
          hostname: targetRow.hostname,
          proxyCidrs: [],
          exitNode: true,
          unmanaged: false,
          removable: true,
        },
      ],
      peerObservations: [],
      declared: { subnetCidrs: [], exitNode: true },
    });
    const routeResponse = await test.app.inject({
      method: "GET",
      url: `/api/devices/${target.id}/routes`,
      headers: authed(admin),
    });
    const route = (routeResponse.json() as Array<{ id: string; kind: string }>).find(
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
  });

  afterAll(async () => {
    stopAllCores();
    await test?.context.push.stop();
    await test?.context.controlPlane.stop();
    await test?.stop();
  });

  it("does not restart a device with no exit after the upgrade", async () => {
    await inSync();
    const before = await pushedAudits(user.id);
    const result = await test.context.push.retry(user.id);
    expect(result.status).toBe("already-in-sync");
    expect(await pushedAudits(user.id)).toBe(before);
    expect((await deviceConfig()).config?.exitNodes ?? []).toEqual([]);
  });

  it("round-trips a panel exit without drift", async () => {
    const response = await test.app.inject({
      method: "PUT",
      url: `/api/devices/${user.id}/exit-node`,
      headers: headers(),
      payload: { deviceId: target.id },
    });
    expect(response.statusCode).toBe(200);
    user = await inSync();
    const config = await deviceConfig();
    expect(config.config?.exitNodes).toEqual([target.virtualIpv4]);

    const latest = (await revisions(user.id))[0]!;
    expect(latest.config.exitNodes).toEqual([target.id]);
    expect(latest.snapshot).toMatchObject({
      exitNodes: [target.virtualIpv4],
    });

    const before = await pushedAudits(user.id);
    expect((await test.context.push.retry(user.id)).status).toBe(
      "already-in-sync",
    );
    expect(await pushedAudits(user.id)).toBe(before);
    expect((await deviceConfig()).config?.exitNodes).toEqual([
      target.virtualIpv4,
    ]);
  });

  it("adopts a client-side exit change without a panel restart or revision", async () => {
    const client = await test.context.controlPlane.waitForClient({
      timeoutMs: 30_000,
    });
    const current = await deviceConfig();
    const localExit = "10.255.234.250";
    // The client changes its own running config (as its GUI/PatchConfig does).
    await client.remote.runNetworkInstance({
      instId: instanceId,
      config: { ...current.config!, exitNodes: [localExit] },
      overwrite: true,
    });
    await poll(
      "client config changed locally",
      async () => (await deviceConfig()).config?.exitNodes,
      (value) => JSON.stringify(value) === JSON.stringify([localExit]),
    );

    const beforePushes = await pushedAudits(user.id);
    const beforeRevisions = (await revisions(user.id)).length;
    const result = await test.context.push.retry(user.id);
    expect(result.status).toBe("already-in-sync");
    expect(await pushedAudits(user.id)).toBe(beforePushes);
    expect((await revisions(user.id)).length).toBe(beforeRevisions);
    const active = await deviations(user.id);
    expect(active).toHaveLength(1);
    expect(active[0]!.field).toBe("exit_nodes");
    expect(active[0]!.clientValue).toEqual([localExit]);
    // The panel did not restart it: the locally changed list is still running.
    expect((await deviceConfig()).config?.exitNodes).toEqual([localExit]);
  });

  it("reverts the deviation and pushes the panel value", async () => {
    const beforePushes = await pushedAudits(user.id);
    const response = await test.app.inject({
      method: "POST",
      url: `/api/devices/${user.id}/deviations/exit_nodes/revert`,
      headers: headers(),
    });
    expect(response.statusCode).toBe(200);
    await poll(
      "panel exit restored",
      async () => (await deviceConfig()).config?.exitNodes,
      (value) => JSON.stringify(value) === JSON.stringify([target.virtualIpv4]),
    );
    expect(await pushedAudits(user.id)).toBeGreaterThan(beforePushes);
    expect(await deviations(user.id)).toHaveLength(0);
  });

  it("keeps an existing local exit quietly after a baseline reset", async () => {
    const cleared = await test.app.inject({
      method: "PUT",
      url: `/api/devices/${user.id}/exit-node`,
      headers: headers(),
      payload: { deviceId: null },
    });
    expect(cleared.statusCode).toBe(200);
    await inSync();
    await poll(
      "panel exit cleared",
      async () => (await deviceConfig()).config?.exitNodes ?? [],
      (value) => value.length === 0,
    );
    const client = await test.context.controlPlane.waitForClient({
      timeoutMs: 30_000,
    });
    const current = await deviceConfig();
    const localExit = "10.255.234.251";
    await client.remote.runNetworkInstance({
      instId: instanceId,
      config: { ...current.config!, exitNodes: [localExit] },
      overwrite: true,
    });
    await poll(
      "client config changed locally",
      async () => (await deviceConfig()).config?.exitNodes,
      (value) => JSON.stringify(value) === JSON.stringify([localExit]),
    );
    await test.context.pool.query(
      "UPDATE devices SET config_baseline = NULL WHERE id = $1",
      [user.id],
    );
    const beforePushes = await pushedAudits(user.id);
    const beforeRevisions = (await revisions(user.id)).length;
    const result = await test.context.push.retry(user.id);
    expect(result.status).toBe("already-in-sync");
    expect(await pushedAudits(user.id)).toBe(beforePushes);
    expect((await revisions(user.id)).length).toBe(beforeRevisions);
    expect(await deviations(user.id)).toMatchObject([
      { panelValue: [], clientValue: [localExit] },
    ]);
    expect((await deviceConfig()).config?.exitNodes).toEqual([localExit]);
  });
});
