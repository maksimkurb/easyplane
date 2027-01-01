import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { instanceIdFor, type ManagedClient } from "@easyplane/server";
import { manage } from "@easyplane/proto";

import {
  authed,
  bootstrapAdmin,
  createTestApp,
  type LoginResult,
  type TestApp,
} from "../support/app.js";

/** Echoes the installed config, without the fields its version does not know. */
function fakeClient(name: string) {
  const state = {
    runs: [] as manage.NetworkConfig[],
    instanceId: null as string | null,
    deletes: 0,
    errorMsg: "",
  };
  const client = {
    id: `${name}-session`,
    isClosed: false,
    remote: {
      runNetworkInstance: async (request: { instId: string; config: manage.NetworkConfig }) => {
        state.runs.push(request.config);
        state.instanceId = request.instId;
        return {};
      },
      collectNetworkInfo: async (ids: string[]) => ({
        info: {
          map: Object.fromEntries(
            ids.map((id) => [
              id,
              { running: !state.errorMsg, errorMsg: state.errorMsg, routes: [], peers: [] },
            ]),
          ),
        },
      }),
      listNetworkInstance: async () => (state.instanceId ? [state.instanceId] : []),
      getNetworkInstanceConfig: async () => ({
        config: state.runs.at(-1) && { ...state.runs.at(-1)!, dns: undefined },
      }),
      listNetworkInstanceMeta: async () => ({ metas: [] }),
      deleteNetworkInstance: async () => {
        state.deletes += 1;
        state.instanceId = null;
        return {};
      },
    },
    close: () => undefined,
    remoteAddress: "127.0.0.1",
    transportKind: "ws",
    secure: true,
  } as unknown as ManagedClient;
  return { client, state };
}

interface Feature {
  feature: string;
  status: string;
  reason: string | null;
  available: boolean;
  blockedBy: Array<{ hostname: string; version: string }>;
}
interface NetworkDto {
  id: string;
  capabilities: Feature[];
  derp: {
    enabled: boolean;
    urls: string[];
    blockers: Array<{ code: string; subject: string | null; version: string | null }>;
  };
}
interface DeviceDto {
  id: string;
  hostname: string;
  state: string;
  capabilities: Feature[];
  lastPushError: string | null;
  keptOut: boolean;
  instanceError: string | null;
}

async function waitFor<T>(fn: () => Promise<T> | T, done: (value: T) => boolean): Promise<T> {
  const deadline = Date.now() + 10_000;
  for (;;) {
    const value = await fn();
    if (done(value)) return value;
    if (Date.now() > deadline) throw new Error(`condition not met: ${JSON.stringify(value)}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

const DERP = "derp://derp.example.com";

describe("client capabilities and DERP", () => {
  let test: TestApp;
  let admin: LoginResult;
  let machine = 0;

  const api = async (method: "GET" | "POST" | "PATCH", url: string, payload?: object) =>
    test.app.inject({
      method,
      url,
      headers: authed(admin, { "x-csrf-token": admin.csrfToken }),
      ...(payload ? { payload } : {}),
    });

  async function createNetwork(name: string) {
    const network = (await api("POST", "/api/networks", { name })).json() as NetworkDto;
    const invite = await api("POST", `/api/networks/${network.id}/invites`, {
      maxUses: null,
      expiresInHours: null,
    });
    return { id: network.id, token: (invite.json() as { token: string }).token };
  }

  async function join(network: { id: string; token: string }, hostname: string, version: string) {
    machine += 1;
    const machineId = `dddddddd-0000-4000-8000-${String(machine).padStart(12, "0")}`;
    const fake = fakeClient(hostname);
    const beat = (easytierVersion = version, failedInstanceIds: string[] = []) =>
      test.context.devices.handleHeartbeat({
        token: network.token,
        machineId,
        hostname,
        easytierVersion,
        osType: "linux",
        osVersion: "6.8",
        osDistribution: "debian",
        sourceIp: "127.0.0.1",
        failedInstanceIds,
        client: fake.client,
      });
    const { device } = await beat();
    return { id: device.id, fake, beat };
  }

  async function joinApproved(
    network: { id: string; token: string },
    hostname: string,
    version: string,
  ) {
    const device = await join(network, hostname, version);
    expect((await api("POST", `/api/devices/${device.id}/approve`, {})).statusCode).toBe(200);
    await waitFor(
      () => device.fake.state.runs.length,
      (runs) => runs > 0,
    );
    await test.context.push.ensure(device.id);
    return device;
  }

  const getNetwork = async (id: string) =>
    (await api("GET", `/api/networks/${id}`)).json() as NetworkDto;
  const getDevice = async (id: string) =>
    (await api("GET", `/api/devices/${id}`)).json() as DeviceDto;
  const setDerp = (id: string, derp: object, extra: object = {}) =>
    api("PATCH", `/api/networks/${id}`, { derp, ...extra });

  beforeAll(async () => {
    test = await createTestApp({
      oidc: false,
      env: { EASYPLANE_RECONCILE_INTERVAL_MS: "600000" },
    });
    admin = await bootstrapAdmin(test);
  });

  afterAll(async () => {
    await test?.stop();
  });

  it("does not send new fields to an old client or repush it forever", async () => {
    const network = await createNetwork("old-client");
    await api("PATCH", `/api/networks/${network.id}`, {
      magicDnsEnabled: true,
      magicDnsZone: "home.lan",
    });
    const old = await joinApproved(network, "old", "2.6.4-8428a89d");
    expect(old.fake.state.runs.at(-1)).toMatchObject({ enableMagicDns: true });
    expect(old.fake.state.runs.at(-1)?.dns).toBeUndefined();

    const runs = old.fake.state.runs.length;
    for (let tick = 0; tick < 3; tick += 1) {
      expect((await test.context.push.ensure(old.id)).status).toBe("already-in-sync");
    }
    expect(old.fake.state.runs).toHaveLength(runs);

    const current = await joinApproved(network, "current", "2.7.1");
    expect(current.fake.state.runs.at(-1)?.dns).toEqual({ domain: "home.lan." });

    const dto = await getDevice(old.id);
    expect(dto.capabilities.find((entry) => entry.feature === "dnsDomain")).toMatchObject({
      status: "unsupported",
      reason: "version_too_old",
      requiredVersion: "2.7.1",
    });
    expect(
      (await getNetwork(network.id)).capabilities.find((entry) => entry.feature === "dnsDomain"),
    ).toMatchObject({
      available: false,
      blockedBy: [{ hostname: "old", version: "2.6.4-8428a89d" }],
    });
  });

  it("refuses DERP in a mixed-version network and names the blockers", async () => {
    const network = await createNetwork("mixed");
    await joinApproved(network, "new", "2.7.2");
    await joinApproved(network, "old", "2.7.1");
    await joinApproved(network, "silent", "");
    const before = await getNetwork(network.id);
    expect(before.derp).toMatchObject({ enabled: false, urls: [] });
    expect(before.derp.blockers).toMatchObject([
      { code: "device_version", subject: "old", version: "2.7.1" },
      { code: "device_version", subject: "silent", version: "" },
    ]);
    const refused = await setDerp(network.id, { enabled: true, urls: [DERP] });
    expect(refused.statusCode).toBe(409);
    expect(refused.body).toContain("2.7.1");
    expect((await getNetwork(network.id)).derp.enabled).toBe(false);
  });

  it("refuses DERP when a device cannot switch to secure mode right now", async () => {
    const network = await createNetwork("sleeping");
    const device = await joinApproved(network, "laptop", "2.7.2");
    test.context.deviceSessions.unbindClient(device.fake.client);
    const refused = await setDerp(network.id, { enabled: true, urls: [DERP] });
    expect(refused.statusCode).toBe(409);
    expect(refused.body).toContain("device_offline laptop");
  });

  it("refuses DERP in credential mode, and credentials in a DERP network", async () => {
    const credentials = await createNetwork("with-credentials");
    await joinApproved(credentials, "anchor", "2.7.2");
    const device = (
      (await api("GET", `/api/devices?networkId=${credentials.id}`)).json() as DeviceDto[]
    )[0]!;
    const mode = (id: string, anchorDeviceIds: string[]) =>
      api("POST", `/api/networks/${id}/access-mode`, { mode: "credentials", anchorDeviceIds });
    expect((await mode(credentials.id, [device.id])).statusCode).toBe(200);
    const refused = await setDerp(credentials.id, { enabled: true, urls: [DERP] });
    expect(refused.statusCode).toBe(409);
    expect(refused.body).toContain("credentials_mode");

    const derp = await createNetwork("with-derp");
    expect((await setDerp(derp.id, { enabled: true, urls: [DERP] })).statusCode).toBe(200);
    expect((await mode(derp.id, [])).statusCode).toBe(409);
  });

  it("delivers DERP with secure mode, keeps old devices out and recovers", async () => {
    const network = await createNetwork("derp-net");
    const first = await joinApproved(network, "first", "2.7.2");
    const second = await joinApproved(network, "second", "2.7.2");
    expect((await setDerp(network.id, { enabled: true })).statusCode).toBe(400);
    expect((await setDerp(network.id, { enabled: true, urls: ["tcp://x:1"] })).statusCode).toBe(400);
    expect((await setDerp(network.id, { enabled: true, urls: [DERP] })).statusCode).toBe(200);
    for (const device of [first, second]) {
      const config = await waitFor(
        () => device.fake.state.runs.at(-1)!,
        (value) => value.peerUrls.includes(DERP),
      );
      expect(config.secureMode?.enabled).toBe(true);
    }

    // Nodes of unknown version may not be added either.
    const external = await api("POST", `/api/networks/${network.id}/peers`, {
      url: "tcp://203.0.113.5:11010",
    });
    expect(external.statusCode).toBe(409);

    // An older device waits for approval instead of breaking the mesh.
    const late = await join(network, "late", "2.6.4");
    const approval = await api("POST", `/api/devices/${late.id}/approve`, {});
    expect(approval.statusCode).toBe(409);
    expect((await getDevice(late.id)).state).toBe("pending");
    expect(late.fake.state.runs).toHaveLength(0);

    // A downgraded device is stopped alone, without a retry storm.
    const pushes = second.fake.state.runs.length;
    await second.beat("2.7.1");
    await test.context.push.ensure(second.id);
    const held = await waitFor(
      () => getDevice(second.id),
      (value) => value.lastPushError !== null,
    );
    expect(held.lastPushError).toContain("2.7.2");
    expect(held.keptOut).toBe(true);
    expect((await getDevice(first.id)).keptOut).toBe(false);
    await test.context.push.ensure(second.id);
    await test.context.push.pushNow(second.id);
    expect(second.fake.state.deletes).toBe(1);
    expect(second.fake.state.runs).toHaveLength(pushes);
    expect(first.fake.state.deletes).toBe(0);
    expect((await getNetwork(network.id)).derp.enabled).toBe(true);

    // The upgrade brings it back.
    await second.beat("2.7.2");
    await waitFor(
      () => getDevice(second.id),
      (value) => value.lastPushError === null,
    );
    expect(second.fake.state.runs.at(-1)?.peerUrls).toContain(DERP);

    // Switching DERP off keeps secure mode, so the network cannot split.
    expect((await setDerp(network.id, { enabled: false })).statusCode).toBe(200);
    const after = await waitFor(
      () => first.fake.state.runs.at(-1)!,
      (value) => !value.peerUrls.includes(DERP),
    );
    expect(after.secureMode?.enabled).toBe(true);
    expect((await getNetwork(network.id)).derp).toMatchObject({ enabled: false, urls: [DERP] });
  });

  it("shows why an instance stopped and clears it on recovery", async () => {
    const network = await createNetwork("failing");
    const device = await joinApproved(network, "failing", "2.7.0");
    const instanceId = instanceIdFor(network.id, device.id);
    device.fake.state.errorMsg = "tun device is busy";
    await device.beat("2.7.0", [instanceId]);
    await waitFor(
      () => getDevice(device.id),
      (value) => value.instanceError === "tun device is busy",
    );
    device.fake.state.errorMsg = "";
    await device.beat("2.7.0");
    await waitFor(
      () => getDevice(device.id),
      (value) => value.instanceError === null,
    );
  });
});
