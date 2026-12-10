import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { manage } from "@easyplane/proto";
import { METRIC_NAMES, instanceIdFor } from "@easyplane/server";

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
  state: "pending" | "approved" | "blocked";
  hostname: string;
  appliedRevision: number | null;
  desiredRevision: number | null;
  lastPushAt: string | null;
  lastPushError: string | null;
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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** One sample of `easyplane_config_pushes_total` for a status label. */
function pushCount(test: TestApp, status: string): number {
  const key = `${METRIC_NAMES.pushes}{status="${status}"}`;
  const line = test.context.metrics
    .render()
    .split("\n")
    .find((entry) => entry.startsWith(`${key} `));
  return line ? Number(line.slice(key.length + 1)) : 0;
}

describe("new config-server connection: immediate config check (real easytier-core)", () => {
  let test: TestApp;
  let admin: LoginResult;
  let networkId = "";
  let networkName = "";
  let token = "";
  let device: DeviceDto;
  let core: CoreHandle;
  let instanceId = "";
  let desiredHostname = "";

  function headers(extra: Record<string, string> = {}): Record<string, string> {
    return authed(admin, { "x-csrf-token": admin.csrfToken, ...extra });
  }

  async function getDevice(): Promise<DeviceDto> {
    const response = await test.app.inject({
      method: "GET",
      url: `/api/devices/${device.id}`,
      headers: authed(admin),
    });
    expect(response.statusCode).toBe(200);
    return response.json() as DeviceDto;
  }

  async function pushedAudits(): Promise<number> {
    const rows = await test.context.db.query.auditLog.findMany({
      where: (table, { and, eq }) =>
        and(
          eq(table.action, "device.config.pushed"),
          eq(table.targetId, device.id),
        ),
    });
    return rows.length;
  }

  /** Waits for the reconnected real client and a couple of heartbeats. */
  async function waitForNewSession(previousId?: string) {
    const client = await poll(
      "reconnected client",
      () =>
        test.context.controlPlane
          .listClients()
          .find(
            (entry) => entry.heartbeatCount > 0 && entry.id !== previousId,
          ),
      (entry) => entry !== undefined,
    );
    if (!client) throw new Error("the real client did not reconnect");
    await client.waitForHeartbeats(2, 30_000);
    return client;
  }

  beforeAll(async () => {
    prepareDockerConformanceEnvironment();
    test = await createTestApp({
      oidc: false,
      env: {
        EASYPLANE_WS_PORT: String(PORTS.hb),
        EASYPLANE_TCP_PORT: "0",
        EASYPLANE_UDP_PORT: "0",
        EASYPLANE_DEVICE_ONLINE_TIMEOUT_MS: "3000",
        // The timer must not be the thing that notices: only the heartbeat.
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
      payload: { name: "New session", ipv4Cidr: "10.255.232.0/24", defaultConfig: { noTun: true } },
    });
    expect(network.statusCode).toBe(201);
    const created = network.json() as { id: string; networkName: string };
    networkId = created.id;
    networkName = created.networkName;
    const invite = await test.app.inject({
      method: "POST",
      url: `/api/networks/${networkId}/invites`,
      headers: headers(),
      payload: { label: "hb", maxUses: null, expiresInHours: null },
    });
    expect(invite.statusCode).toBe(201);
    token = (invite.json() as { token: string }).token;

    core = startCore(
      "core-ws",
      `ws://127.0.0.1:${PORTS.hb}/${encodeURIComponent(token)}`,
    );
    const client = await test.context.controlPlane.waitForClient({
      timeoutMs: 60_000,
    });
    await client.waitForHeartbeats(2, 30_000);
    device = await poll("pending device", async () => {
      const response = await test.app.inject({
        method: "GET",
        url: `/api/devices?networkId=${networkId}`,
        headers: authed(admin),
      });
      return (response.json() as DeviceDto[])[0]!;
    }, (row) => row?.state === "pending");

    const approved = await test.app.inject({
      method: "POST",
      url: `/api/devices/${device.id}/approve`,
      headers: headers(),
      payload: {},
    });
    expect(approved.statusCode).toBe(200);
    device = await poll(
      "applied revision 1",
      getDevice,
      (row) => row.appliedRevision === 1,
    );
    instanceId = instanceIdFor(networkId, device.id);
    const running = await poll(
      "instance running",
      async () => (await client.remote.collectNetworkInfo([instanceId])).info?.map[instanceId],
      (info) => info?.running === true,
      30_000,
    );
    expect(running).toBeDefined();
    const config = await client.remote.getNetworkInstanceConfig(instanceId);
    if (!config.config) throw new Error("the client did not store the config");
    desiredHostname = config.config.hostname ?? "";
    expect(desiredHostname).not.toBe("");
    expect(config.config.networkName).toBe(networkName);
  });

  afterAll(async () => {
    stopAllCores();
    await test?.context.push.stop();
    await test?.context.controlPlane.stop();
    await test?.stop();
  });

  it("leaves a matching instance running when the client reconnects", async () => {
    const applied = device.appliedRevision;
    const beforePushes = await pushedAudits();
    const beforeLastPush = device.lastPushAt;
    const beforeInSync = pushCount(test, "in-sync");
    const previousId = test.context.controlPlane.listClients()[0]?.id;

    // A panel-side restart drops every config-server link; the real client
    // reconnects on its own while its instance keeps running.
    await test.context.controlPlane.stop();
    await sleep(1_500);
    await test.context.controlPlane.start();

    const client = await waitForNewSession(previousId);
    // The first heartbeat of the new session triggers the comparison; seeing
    // it in the metrics proves the check ran on the reconnect, not on a timer.
    await poll(
      "in-sync check on the new session",
      () => pushCount(test, "in-sync"),
      (count) => count > beforeInSync,
    );
    // Several heartbeats on the new session; a repush would follow the first.
    await sleep(4_000);
    expect(pushCount(test, "in-sync")).toBe(beforeInSync + 1);
    expect(await pushedAudits()).toBe(beforePushes);
    const row = await getDevice();
    expect(row.appliedRevision).toBe(applied);
    expect(row.lastPushAt).toBe(beforeLastPush);
    expect(row.lastPushError).toBeNull();

    const running = await poll(
      "instance still running",
      async () => (await client.remote.collectNetworkInfo([instanceId])).info?.map[instanceId],
      (info) => info?.running === true,
      30_000,
    );
    expect(running).toBeDefined();
    const config = await client.remote.getNetworkInstanceConfig(instanceId);
    expect(config.config?.hostname).toBe(desiredHostname);
  });

  it("pushes the desired config when the reconnect reports a stale one", async () => {
    const client = await test.context.controlPlane.waitForClient({ timeoutMs: 30_000 });
    const current = await client.remote.getNetworkInstanceConfig(instanceId);
    if (!current.config) throw new Error("instance config missing");
    // Out-of-band edit: the running instance now carries a different config
    // while the panel's revision is unchanged.
    await client.remote.runNetworkInstance({
      instId: instanceId,
      config: { ...current.config, hostname: "stale-host" },
      overwrite: true,
      source: manage.ConfigSource.ConfigSourceWeb,
    });
    await poll(
      "stale config applied",
      async () => (await client.remote.getNetworkInstanceConfig(instanceId)).config?.hostname,
      (hostname) => hostname === "stale-host",
      30_000,
    );
    const beforePushes = await pushedAudits();

    const previousId = test.context.controlPlane.listClients()[0]?.id;
    await test.context.controlPlane.stop();
    await sleep(1_500);
    await test.context.controlPlane.start();

    const reconnected = await waitForNewSession(previousId);
    await poll(
      "stale config repushed",
      async () => (await reconnected.remote.getNetworkInstanceConfig(instanceId)).config?.hostname,
      (hostname) => hostname === desiredHostname,
      60_000,
    );
    expect(await pushedAudits()).toBeGreaterThan(beforePushes);
    expect((await getDevice()).lastPushError).toBeNull();
  });

  it("pushes the config when the instance is missing after a client restart", async () => {
    const beforePushes = await pushedAudits();
    const beforeLastPush = (await getDevice()).lastPushAt;
    const previousId = test.context.controlPlane.listClients()[0]?.id;

    // A process restart loses the in-memory instance and opens a new session.
    core.stop();
    await sleep(1_000);
    core.start();

    const client = await waitForNewSession(previousId);
    await poll(
      "instance restored",
      async () => (await client.remote.collectNetworkInfo([instanceId])).info?.map[instanceId],
      (info) => info?.running === true,
      60_000,
    );
    expect(await pushedAudits()).toBeGreaterThan(beforePushes);
    const row = await getDevice();
    expect(row.lastPushError).toBeNull();
    expect(row.lastPushAt).not.toBe(beforeLastPush);
  });
});
