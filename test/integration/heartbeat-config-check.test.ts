import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { manage } from "@easyplane/proto";
import type { ManagedClient } from "@easyplane/server";
import { METRIC_NAMES, instanceIdFor } from "@easyplane/server";

import { SimulatedClient } from "../support/protocol-client.js";
import {
  authed,
  bootstrapAdmin,
  createTestApp,
  type LoginResult,
  type TestApp,
} from "../support/app.js";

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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function poll<T>(
  label: string,
  fn: () => Promise<T> | T,
  predicate: (value: T) => boolean,
  timeoutMs = 20_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last: T | undefined;
  while (Date.now() < deadline) {
    last = await fn();
    if (predicate(last)) return last;
    await sleep(100);
  }
  throw new Error(
    `${label}: condition not met within ${timeoutMs}ms; last=${JSON.stringify(last)}`,
  );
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

interface DeviceDto {
  id: string;
  state: "pending" | "approved" | "blocked";
  appliedRevision: number | null;
  desiredRevision: number | null;
}

describe("heartbeat: a new config-server session checks the device config", () => {
  let test: TestApp;
  let admin: LoginResult;
  let deviceId = "";
  const machineId = "11111111-1111-4111-8111-111111111111";
  let token = "";

  function headers(extra: Record<string, string> = {}) {
    return authed(admin, { "x-csrf-token": admin.csrfToken, ...extra });
  }

  async function heartbeat(client: ManagedClient) {
    return test.context.devices.handleHeartbeat({
      token,
      machineId,
      hostname: "node",
      easytierVersion: "2.6.4-81487c36",
      osType: "linux",
      osVersion: "6.8",
      osDistribution: "debian",
      sourceIp: "127.0.0.1",
      client,
    });
  }

  async function setDevice(fields: {
    appliedRevision?: number | null;
    desiredRevision?: number | null;
    lastPushError?: string | null;
  }): Promise<void> {
    const sets: string[] = [];
    const values: unknown[] = [];
    const assign = (column: string, value: unknown) => {
      values.push(value);
      sets.push(`${column} = $${values.length}`);
    };
    if (fields.appliedRevision !== undefined) {
      assign("applied_revision", fields.appliedRevision);
    }
    if (fields.desiredRevision !== undefined) {
      assign("desired_revision", fields.desiredRevision);
    }
    if (fields.lastPushError !== undefined) {
      assign("last_push_error", fields.lastPushError);
    }
    values.push(deviceId);
    await test.database.pool.query(
      `UPDATE devices SET ${sets.join(", ")} WHERE id = $${values.length}`,
      values,
    );
  }

  beforeAll(async () => {
    test = await createTestApp({ oidc: false });
    admin = await bootstrapAdmin(test);
    const network = await test.app.inject({
      method: "POST",
      url: "/api/networks",
      headers: headers(),
      payload: { name: "Heartbeat", ipv4Cidr: "10.88.0.0/24" },
    });
    expect(network.statusCode).toBe(201);
    const networkId = (network.json() as { id: string }).id;
    const invite = await test.app.inject({
      method: "POST",
      url: `/api/networks/${networkId}/invites`,
      headers: headers(),
      payload: { maxUses: null, expiresInHours: null },
    });
    expect(invite.statusCode).toBe(201);
    token = (invite.json() as { token: string }).token;

    // Enrol with a stub client and drop the session again: the scheduling
    // assertions below do not need (and must not race) a real push.
    const schedule = vi
      .spyOn(test.context.push, "schedule")
      .mockImplementation(() => {});
    const enrolClient = stubClient("session-enrol");
    await heartbeat(enrolClient);
    test.context.deviceSessions.unbindClient(enrolClient);

    const list = await test.app.inject({
      method: "GET",
      url: `/api/devices?networkId=${networkId}`,
      headers: authed(admin),
    });
    const device = (list.json() as DeviceDto[])[0];
    if (!device) throw new Error("enrolled device not found");
    deviceId = device.id;
    const approved = await test.app.inject({
      method: "POST",
      url: `/api/devices/${deviceId}/approve`,
      headers: headers(),
      payload: {},
    });
    expect(approved.statusCode).toBe(200);
    // Pretend the panel already converged this device: the only remaining
    // reason to schedule a push is the new session itself.
    const approvedDevice = approved.json() as DeviceDto;
    await setDevice({
      appliedRevision: approvedDevice.desiredRevision,
      desiredRevision: approvedDevice.desiredRevision,
      lastPushError: null,
    });
    schedule.mockRestore();
  });

  afterAll(async () => {
    await test?.stop();
  });

  it("schedules a check on the first heartbeat of a new session only", async () => {
    const schedule = vi
      .spyOn(test.context.push, "schedule")
      .mockImplementation(() => {});

    const first = stubClient("session-first");
    await heartbeat(first);
    expect(schedule).toHaveBeenCalledTimes(1);
    expect(schedule).toHaveBeenNthCalledWith(1, deviceId, "new session");

    // Same session: the device is converged, so later heartbeats stay quiet.
    schedule.mockClear();
    await heartbeat(first);
    await heartbeat(first);
    expect(schedule).not.toHaveBeenCalled();

    // A replaced connection is a new session again.
    schedule.mockClear();
    const second = stubClient("session-second");
    await heartbeat(second);
    expect(schedule).toHaveBeenCalledTimes(1);
    expect(schedule).toHaveBeenNthCalledWith(1, deviceId, "new session");

    schedule.mockClear();
    await heartbeat(second);
    expect(schedule).not.toHaveBeenCalled();

    schedule.mockRestore();
  });

  it("still schedules on later heartbeats when the existing conditions hold", async () => {
    const schedule = vi
      .spyOn(test.context.push, "schedule")
      .mockImplementation(() => {});
    const client = stubClient("session-conditions");
    await heartbeat(client);
    schedule.mockClear();

    // desired > applied
    await setDevice({ appliedRevision: 1, desiredRevision: 2 });
    await heartbeat(client);
    expect(schedule).toHaveBeenNthCalledWith(1, deviceId, "heartbeat");

    // never applied
    schedule.mockClear();
    await setDevice({ appliedRevision: null, desiredRevision: 2 });
    await heartbeat(client);
    expect(schedule).toHaveBeenNthCalledWith(1, deviceId, "heartbeat");

    // a push error is pending
    schedule.mockClear();
    await setDevice({
      appliedRevision: 2,
      desiredRevision: 2,
      lastPushError: "boom",
    });
    await heartbeat(client);
    expect(schedule).toHaveBeenNthCalledWith(1, deviceId, "heartbeat");

    // an empty error string is not an error
    schedule.mockClear();
    await setDevice({ lastPushError: "" });
    await heartbeat(client);
    expect(schedule).not.toHaveBeenCalled();

    schedule.mockRestore();
  });
});

describe("new config-server connection: immediate config check with a real client", () => {
  let test: TestApp;
  let admin: LoginResult;
  let deviceId = "";
  let instanceId = "";
  let desiredConfig: manage.NetworkConfig;
  let wsUrl = "";
  let active: SimulatedClient | undefined;
  const machineId = "22222222-2222-4222-8222-222222222222";
  let token = "";

  function headers(extra: Record<string, string> = {}) {
    return authed(admin, { "x-csrf-token": admin.csrfToken, ...extra });
  }

  /**
   * Connects a fresh protocol client (real tunnel, Noise and RPC codec). A
   * previous client's instances can be carried over to model a config-server
   * reconnect, seeded with a modified config for a stale instance, or left
   * empty for a client that restarted and lost its instance.
   */
  async function connect(
    seed?: Map<string, manage.NetworkConfig>,
  ): Promise<SimulatedClient> {
    const client = new SimulatedClient({
      url: wsUrl,
      token,
      machineId,
      hostname: "node",
      heartbeatIntervalMs: 250,
    });
    if (seed) {
      for (const [id, config] of seed) client.instances.set(id, config);
    }
    await client.connect();
    active = client;
    return client;
  }

  async function storedDevice() {
    const row = await test.context.db.query.devices.findFirst({
      where: (table, { eq }) => eq(table.id, deviceId),
    });
    if (!row) throw new Error("device row missing");
    return row;
  }

  beforeAll(async () => {
    test = await createTestApp({ oidc: false });
    admin = await bootstrapAdmin(test);
    const network = await test.app.inject({
      method: "POST",
      url: "/api/networks",
      headers: headers(),
      payload: { name: "Real client", ipv4Cidr: "10.89.0.0/24" },
    });
    expect(network.statusCode).toBe(201);
    const networkId = (network.json() as { id: string }).id;
    const invite = await test.app.inject({
      method: "POST",
      url: `/api/networks/${networkId}/invites`,
      headers: headers(),
      payload: { maxUses: null, expiresInHours: null },
    });
    expect(invite.statusCode).toBe(201);
    token = (invite.json() as { token: string }).token;

    const addresses = await test.context.controlPlane.start();
    if (addresses.wsPort === null) throw new Error("ws listener did not start");
    wsUrl = `ws://127.0.0.1:${addresses.wsPort}/${token}`;

    const client = await connect();
    const devices = await poll(
      "device enrolment",
      async () => {
        const response = await test.app.inject({
          method: "GET",
          url: `/api/devices?networkId=${networkId}`,
          headers: authed(admin),
        });
        return response.json() as DeviceDto[];
      },
      (rows) => rows.length > 0,
    );
    deviceId = devices[0]!.id;
    const approved = await test.app.inject({
      method: "POST",
      url: `/api/devices/${deviceId}/approve`,
      headers: headers(),
      payload: {},
    });
    expect(approved.statusCode).toBe(200);

    instanceId = instanceIdFor(networkId, deviceId);
    await poll(
      "initial push",
      async () => ({
        instances: client.instances.size,
        applied: (await storedDevice()).appliedRevision,
        runs: client.stats.runRequests,
      }),
      (state) => state.instances > 0 && state.applied !== null && state.runs > 0,
    );
    const config = client.instances.get(instanceId);
    if (!config) throw new Error("the real client did not receive the config");
    desiredConfig = config;
    client.close();
    active = undefined;
  });

  // Two clients with the same machine id must not heartbeat concurrently:
  // each reconnect would look like a new session and falsify the scheduling
  // assertions below.
  afterEach(() => {
    active?.close();
    active = undefined;
  });

  afterAll(async () => {
    active?.close();
    try {
      await test?.context.controlPlane.stop();
    } finally {
      await test?.stop();
    }
  });

  it("leaves a matching instance running after a connection drop (no restart)", async () => {
    const before = pushCount(test, "in-sync");
    const client = await connect(new Map([[instanceId, desiredConfig]]));

    // The check ran: the panel compared and found the reported config matches.
    await poll(
      "in-sync check",
      () => pushCount(test, "in-sync"),
      (count) => count > before,
    );
    // Give the 250 ms heartbeat loop a few more turns: a re-check on every
    // heartbeat would raise the metric and could restart the instance.
    await sleep(1_200);
    expect(pushCount(test, "in-sync")).toBe(before + 1);
    // No RunNetworkInstance: the instance was left running untouched.
    expect(client.stats.runRequests).toBe(0);
    expect(client.instances.get(instanceId)).toBe(desiredConfig);
    expect((await storedDevice()).lastPushError).toBeNull();
  });

  it("clears a stale push error after a matching config is confirmed", async () => {
    // The production case: a push failed (e.g. heartbeat timeout), the device
    // reconnected and already runs the desired config. The error is stale, but
    // nothing used to clear it, so the UI kept showing it forever.
    await test.database.pool.query(
      "UPDATE devices SET last_push_error = $1 WHERE id = $2",
      ["heartbeat timeout", deviceId],
    );
    const publish = vi.spyOn(test.context.realtime, "publish");

    const client = await connect(new Map([[instanceId, desiredConfig]]));
    try {
      await poll(
        "stale push error cleared",
        () => storedDevice(),
        (device) => device.lastPushError === null,
      );
      // The panel must be told, exactly like after a push result change.
      await poll(
        "device.updated with a cleared push error",
        () =>
          publish.mock.calls
            .map(([event]) => event)
            .filter(
              (event) =>
                event.type === "device.updated" &&
                event.deviceId === deviceId &&
                (
                  event.data as { lastPushError?: string | null }
                ).lastPushError === null,
            ),
        (events) => events.length > 0,
      );
    } finally {
      publish.mockRestore();
    }

    // The heartbeat handler schedules a check only while an error is pending.
    // Once cleared, a long run of heartbeats must not schedule another push.
    const schedule = vi.spyOn(test.context.push, "schedule");
    await sleep(1_200);
    expect(schedule).not.toHaveBeenCalled();
    schedule.mockRestore();
    expect(client.instances.get(instanceId)).toBe(desiredConfig);
  });

  it("pushes a new config right away when the running instance is stale", async () => {
    const stale: manage.NetworkConfig = { ...desiredConfig, hostname: "stale-host" };
    const client = await connect(new Map([[instanceId, stale]]));

    await poll("stale repush", () => client.stats.runRequests, (runs) => runs >= 1);
    const converged = await poll(
      "stale config replaced",
      () => client.instances.get(instanceId),
      (config) => config?.hostname === desiredConfig.hostname,
    );
    if (!converged) throw new Error("stale instance was not replaced");
    expect(converged.hostname).not.toBe("stale-host");
    expect((await storedDevice()).desiredRevision).toBe(
      (await storedDevice()).appliedRevision,
    );
  });

  it("pushes the config right away when the instance is missing after a client restart", async () => {
    // No seed: the restarted core lost its instance.
    const client = await connect();
    expect(client.instances.size).toBe(0);

    await poll("missing instance push", () => client.stats.runRequests, (runs) => runs >= 1);
    const restored = await poll(
      "instance restored",
      () => client.instances.get(instanceId),
      (config) => config !== undefined,
    );
    if (!restored) throw new Error("instance was not restored");
    expect(restored.hostname).toBe(desiredConfig.hostname);
    expect((await storedDevice()).lastPushError).toBeNull();
  });
});
