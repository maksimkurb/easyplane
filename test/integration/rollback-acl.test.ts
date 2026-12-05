import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { ManagedClient } from "@easyplane/server";
import { manage } from "@easyplane/proto";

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
    runNetworkInstance: async (request: { instId: string; config: manage.NetworkConfig }) => {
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

interface RevisionDto {
  revision: number;
  source: string;
  policyVersion: number | null;
  snapshot: { acl?: unknown; policyVersion?: number | null } | null;
}

describe("device rollback keeps the network's current ACL", () => {
  let test: TestApp;
  let admin: LoginResult;
  let networkId = "";
  let deviceId = "";
  const fake = fakeClient("rollback");

  function headers() {
    return authed(admin, { "x-csrf-token": admin.csrfToken });
  }

  async function revisions(): Promise<RevisionDto[]> {
    const response = await test.app.inject({
      method: "GET",
      url: `/api/devices/${deviceId}/revisions`,
      headers: authed(admin),
    });
    return response.json() as RevisionDto[];
  }

  async function appliedRevision(): Promise<number | null> {
    const response = await test.app.inject({
      method: "GET",
      url: `/api/devices/${deviceId}`,
      headers: authed(admin),
    });
    return (response.json() as { appliedRevision: number | null }).appliedRevision;
  }

  beforeAll(async () => {
    test = await createTestApp({ env: { EASYPLANE_RECONCILE_INTERVAL_MS: "60000" } });
    admin = await bootstrapAdmin(test);
    const network = await test.app.inject({
      method: "POST",
      url: "/api/networks",
      headers: headers(),
      payload: { name: "Rollback ACL", ipv4Cidr: "10.78.0.0/24" },
    });
    expect(network.statusCode).toBe(201);
    networkId = (network.json() as { id: string }).id;
    const invite = await test.app.inject({
      method: "POST",
      url: `/api/networks/${networkId}/invites`,
      headers: headers(),
      payload: { maxUses: null, expiresInHours: null },
    });
    const token = (invite.json() as { token: string }).token;
    const machineId = "abababab-1111-4111-8111-111111111111";
    await test.context.devices.handleHeartbeat({
      token,
      machineId,
      hostname: "router",
      easytierVersion: "2.7.1-81487c36",
      osType: "linux",
      osVersion: "6.8",
      osDistribution: "openwrt",
      sourceIp: "127.0.0.1",
      client: fake.client,
    });
    const list = await test.app.inject({
      method: "GET",
      url: `/api/devices?networkId=${networkId}`,
      headers: authed(admin),
    });
    deviceId = (list.json() as Array<{ id: string; machineId: string }>).find(
      (device) => device.machineId === machineId,
    )!.id;
    const approved = await test.app.inject({
      method: "POST",
      url: `/api/devices/${deviceId}/approve`,
      headers: headers(),
      payload: {},
    });
    expect(approved.statusCode).toBe(200);
  });

  afterAll(async () => {
    await test?.stop();
  });

  it("does not drop the ACL when rolling back to a revision from before the policy", async () => {
    const [beforePolicy] = await revisions();
    expect(beforePolicy?.policyVersion ?? 0).toBe(0);

    const saved = await test.app.inject({
      method: "PUT",
      url: `/api/networks/${networkId}/policy`,
      headers: headers(),
      payload: {
        document: {
          acls: [
            { name: "ssh", action: "accept", src: ["*"], dst: ["*:22"], proto: "tcp" },
          ],
        },
        note: "v1",
      },
    });
    expect(saved.statusCode).toBe(200);
    await waitFor(async () => fake.lastRun?.config, (config) => config.acl !== undefined);

    // A later device-only change, so the rollback has content to restore.
    const edited = await test.app.inject({
      method: "POST",
      url: `/api/devices/${deviceId}/revisions`,
      headers: headers(),
      payload: { config: { mtu: 1300 }, note: "mtu" },
    });
    expect(edited.statusCode).toBe(201);
    const editedRevision = (edited.json() as { revision: { revision: number } }).revision
      .revision;
    await waitFor(appliedRevision, (value) => value === editedRevision);
    expect(fake.lastRun?.config.mtu).toBe(1300);

    const rolled = await test.app.inject({
      method: "POST",
      url: `/api/devices/${deviceId}/revisions/${beforePolicy!.revision}/rollback`,
      headers: headers(),
    });
    expect(rolled.statusCode).toBe(201);
    const rollback = (rolled.json() as { revision: RevisionDto }).revision;
    expect(rollback.source).toBe("rollback");
    expect(rollback.policyVersion).toBe(1);

    await waitFor(appliedRevision, (value) => value === rollback.revision);
    const pushed = fake.lastRun!.config;
    expect(pushed.mtu).not.toBe(1300);
    expect(pushed.acl).toBeDefined();

    const [latest] = await revisions();
    expect(latest?.revision).toBe(rollback.revision);
    expect(latest?.snapshot?.acl).toBeDefined();
  });

  it("appends nothing when only the policy differs, and says so in the response", async () => {
    const before = await revisions();
    const target = before[0]!;
    const saved = await test.app.inject({
      method: "PUT",
      url: `/api/networks/${networkId}/policy`,
      headers: headers(),
      payload: {
        document: {
          acls: [
            { name: "web", action: "accept", src: ["*"], dst: ["*:443"], proto: "tcp" },
          ],
        },
        note: "v2",
      },
    });
    expect(saved.statusCode).toBe(200);
    // The policy save records a revision that differs from the previous one
    // only by the ACL.
    const policyRevision = (
      await waitFor(
        revisions,
        (rows) => rows[0]!.revision > target.revision,
      )
    )[0]!;
    await waitFor(appliedRevision, (value) => value === policyRevision.revision);

    const rolled = await test.app.inject({
      method: "POST",
      url: `/api/devices/${deviceId}/revisions/${target.revision}/rollback`,
      headers: headers(),
    });
    expect(rolled.statusCode).toBe(201);
    // The web client relies on this to avoid claiming a rollback happened.
    const result = (rolled.json() as { revision: RevisionDto }).revision;
    expect(result.revision).toBe(policyRevision.revision);
    expect(result.source).not.toBe("rollback");
    expect((await revisions())[0]?.revision).toBe(policyRevision.revision);
  });

  it("blocks the push instead of sending a config without the ACL when the policy fails to compile", async () => {
    const runsBefore = fake.runs.length;
    const policies = test.context.policies;
    const original = policies.compileForVersion.bind(policies);
    policies.compileForVersion = async () => {
      throw new Error("compiler exploded");
    };
    try {
      const edited = await test.app.inject({
        method: "POST",
        url: `/api/devices/${deviceId}/revisions`,
        headers: headers(),
        payload: { config: { mtu: 1280 }, note: "mtu while broken" },
      });
      expect(edited.statusCode).toBe(201);
      const device = await waitFor(
        async () => {
          const response = await test.app.inject({
            method: "GET",
            url: `/api/devices/${deviceId}`,
            headers: authed(admin),
          });
          return response.json() as { lastPushError: string | null };
        },
        (value) => value.lastPushError !== null,
      );
      expect(device.lastPushError).toContain("compiler exploded");
      expect(fake.runs.length).toBe(runsBefore);
    } finally {
      policies.compileForVersion = original;
    }
  });
});
