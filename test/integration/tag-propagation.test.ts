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

interface FakeRun {
  instId: string;
  config: manage.NetworkConfig;
}

/**
 * Client double that echoes back the config it last installed, so the push
 * service's desired/reported comparison behaves like a real in-sync device.
 */
function fakeClient(name: string) {
  const state = {
    closed: false,
    runs: [] as FakeRun[],
  };
  const remote = {
    runNetworkInstance: async (request: { instId: string; config: manage.NetworkConfig }) => {
      state.runs.push({ instId: request.instId, config: request.config });
      return { instId: request.instId };
    },
    collectNetworkInfo: async (instIds: string[]) => {
      const map: Record<string, manage.NetworkInstanceRunningInfo> = {};
      for (const instanceId of instIds) {
        map[instanceId] = { running: true } as manage.NetworkInstanceRunningInfo;
      }
      return { info: { map } };
    },
    listNetworkInstance: async () =>
      state.runs.length > 0 ? [state.runs[state.runs.length - 1]!.instId] : [],
    getNetworkInstanceConfig: async () => ({
      config: state.runs[state.runs.length - 1]?.config,
      source: manage.ConfigSource.ConfigSourceWeb,
    }),
    listNetworkInstanceMeta: async () => ({ metas: [] }),
    deleteNetworkInstance: async () => ({ remainInstIds: [] }),
  };
  const client = {
    id: `${name}-session`,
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
    get runs() {
      return state.runs;
    },
    get lastRun(): FakeRun | undefined {
      return state.runs[state.runs.length - 1];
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

interface DeviceDto {
  id: string;
  hostname: string;
  machineId: string;
  state: string;
  virtualIpv4: string | null;
  desiredRevision: number | null;
  appliedRevision: number | null;
  lastPushError: string | null;
  credential: { groups: string[] } | null;
}

interface TagDto {
  id: string;
  name: string;
  subject: string;
}

const MACHINES = {
  set: "eeeeeeee-1111-4111-8111-111111111111",
  bulk: "eeeeeeee-2222-4222-8222-222222222222",
  remove: "eeeeeeee-3333-4333-8333-333333333333",
  observer: "eeeeeeee-4444-4444-8444-444444444444",
  hub: "eeeeeeee-5555-4555-8555-555555555555",
  scope: "eeeeeeee-6666-4666-8666-666666666666",
  anchor: "eeeeeeee-7777-4777-8777-777777777777",
  creditor: "eeeeeeee-8888-4888-8888-888888888888",
} as const;

const chain = (action: "allow" | "block") => ({ default: action, enabled: true });

describe("tag changes propagate to every affected device and credential", () => {
  let test: TestApp;
  let admin: LoginResult;
  let member: LoginResult;
  let primaryId = "";
  let scopeId = "";
  let credentialsId = "";
  const clients = {
    set: fakeClient("set"),
    bulk: fakeClient("bulk"),
    remove: fakeClient("remove"),
    observer: fakeClient("observer"),
    hub: fakeClient("hub"),
    scope: fakeClient("scope"),
  };
  const devices: Record<
    "set" | "bulk" | "remove" | "observer" | "hub" | "scope" | "anchor" | "creditor",
    string
  > = {} as never;
  const tags: Record<"set" | "bulk" | "remove" | "wg" | "credA" | "credB", TagDto> =
    {} as never;

  function headers(login: LoginResult = admin, extra: Record<string, string> = {}) {
    return authed(login, { "x-csrf-token": login.csrfToken, ...extra });
  }

  async function enrol(
    networkId: string,
    token: string,
    machineId: string,
    hostname: string,
    client: ManagedClient,
    version = "2.7.1-81487c36",
  ): Promise<DeviceDto> {
    await test.context.devices.handleHeartbeat({
      token,
      machineId,
      hostname,
      easytierVersion: version,
      osType: "linux",
      osVersion: "6.8",
      osDistribution: "debian",
      sourceIp: "127.0.0.1",
      client,
    });
    const list = await test.app.inject({
      method: "GET",
      url: `/api/devices?networkId=${networkId}`,
      headers: authed(admin),
    });
    const device = (list.json() as DeviceDto[]).find(
      (entry) => entry.machineId === machineId,
    );
    if (!device) throw new Error(`${hostname} was not enrolled`);
    const approved = await test.app.inject({
      method: "POST",
      url: `/api/devices/${device.id}/approve`,
      headers: headers(),
      payload: {},
    });
    expect(approved.statusCode).toBe(200);
    return approved.json() as DeviceDto;
  }

  async function createInvite(networkId: string, role?: "anchor" | "member") {
    const invite = await test.app.inject({
      method: "POST",
      url: `/api/networks/${networkId}/invites`,
      headers: headers(),
      payload: {
        ...(role ? { role } : {}),
        maxUses: null,
        expiresInHours: null,
      },
    });
    expect(invite.statusCode).toBe(201);
    return (invite.json() as { token: string }).token;
  }

  async function createTag(name: string): Promise<TagDto> {
    const response = await test.app.inject({
      method: "POST",
      url: "/api/tags",
      headers: headers(),
      payload: { name },
    });
    expect([200, 201]).toContain(response.statusCode);
    return response.json() as TagDto;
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

  async function waitApplied(id: string): Promise<void> {
    await waitFor(
      () => getDevice(id),
      (device) =>
        device.desiredRevision !== null &&
        device.appliedRevision === device.desiredRevision &&
        device.lastPushError === null,
      25_000,
    );
  }

  function inboundRule(run: FakeRun | undefined, name: string) {
    return run?.config.acl?.aclV1?.chains
      .find((entry) => entry.name === "easyplane-inbound")
      ?.rules.find((rule) => rule.name === name);
  }

  async function savePolicy(
    networkId: string,
    rules: Array<Record<string, unknown>>,
  ): Promise<void> {
    const saved = await test.app.inject({
      method: "PUT",
      url: `/api/networks/${networkId}/policy`,
      headers: headers(),
      payload: {
        document: {
          version: 2,
          mode: "rules",
          chains: {
            inbound: chain("block"),
            outbound: chain("allow"),
            forward: chain("block"),
          },
          rules,
        },
      },
    });
    expect(saved.statusCode).toBe(200);
  }

  beforeAll(async () => {
    test = await createTestApp();
    admin = await loginWithMockIdp(test, "admin");
    member = await loginWithMockIdp(test, "member");

    const primary = await test.app.inject({
      method: "POST",
      url: "/api/networks",
      headers: headers(),
      payload: { name: "Tag propagation", ipv4Cidr: "10.90.0.0/24" },
    });
    expect(primary.statusCode).toBe(201);
    primaryId = (primary.json() as { id: string }).id;
    const primaryToken = await createInvite(primaryId);

    for (const name of ["set", "bulk", "remove", "observer", "hub"] as const) {
      const device = await enrol(
        primaryId,
        primaryToken,
        MACHINES[name],
        name === "observer" ? "observer" : `${name}-dev`,
        clients[name].client,
      );
      devices[name] = device.id;
    }

    const hub = await test.app.inject({
      method: "PUT",
      url: `/api/devices/${devices.hub}/hub`,
      headers: headers(),
      payload: { isHub: true },
    });
    expect(hub.statusCode).toBe(200);

    for (const [key, name] of [
      ["set", "set"],
      ["bulk", "bulk"],
      ["remove", "remove"],
      ["wg", "wg"],
      ["credA", "cred-a"],
      ["credB", "cred-b"],
    ] as const) {
      tags[key] = await createTag(name);
    }

    // `deleteDev` carries the removable tag before the policy exists, so the
    // baseline ACL contains its rule and the delete path has something to undo.
    const tagged = await test.app.inject({
      method: "PUT",
      url: `/api/devices/${devices.remove}/tags`,
      headers: headers(),
      payload: { tags: [tags.remove!.subject] },
    });
    expect(tagged.statusCode).toBe(200);

    await savePolicy(primaryId, [
      {
        name: "set-rule",
        action: "allow",
        from: [tags.set!.subject],
        to: [`device:observer`],
        protocol: "tcp",
        ports: ["1001"],
      },
      {
        name: "bulk-rule",
        action: "allow",
        from: [tags.bulk!.subject],
        to: [`device:observer`],
        protocol: "tcp",
        ports: ["1002"],
      },
      {
        name: "delete-rule",
        action: "allow",
        from: [tags.remove!.subject],
        to: [`device:observer`],
        protocol: "tcp",
        ports: ["1003"],
      },
      {
        name: "wg-rule",
        action: "allow",
        from: [tags.wg!.subject],
        to: [`device:observer`],
        protocol: "tcp",
        ports: ["1004"],
      },
    ]);
    for (const name of ["set", "bulk", "remove", "observer", "hub"] as const) {
      await waitApplied(devices[name]);
    }
    await waitFor(
      () => clients.observer.lastRun,
      (run) => inboundRule(run, "delete-rule-in") !== undefined,
      20_000,
    );

    const scope = await test.app.inject({
      method: "POST",
      url: "/api/networks",
      headers: headers(),
      payload: { name: "Tag scope", ipv4Cidr: "10.91.0.0/24" },
    });
    expect(scope.statusCode).toBe(201);
    scopeId = (scope.json() as { id: string }).id;
    const scopeToken = await createInvite(scopeId);
    devices.scope = (
      await enrol(scopeId, scopeToken, MACHINES.scope, "scope-dev", clients.scope.client)
    ).id;
    // This network has no tagged device; the tag only appears in its policy.
    await savePolicy(scopeId, [
      {
        name: "scope-bulk",
        action: "allow",
        from: [tags.bulk!.subject],
        to: ["device:scope-dev"],
        protocol: "tcp",
        ports: ["2002"],
      },
    ]);
    await waitApplied(devices.scope);

    const credentials = await test.app.inject({
      method: "POST",
      url: "/api/networks",
      headers: headers(),
      payload: { name: "Tag credentials", ipv4Cidr: "10.92.0.0/24" },
    });
    expect(credentials.statusCode).toBe(201);
    credentialsId = (credentials.json() as { id: string }).id;
    const anchorToken = await createInvite(credentialsId, "anchor");
    const memberToken = await createInvite(credentialsId, "member");
    devices.anchor = (
      await enrol(
        credentialsId,
        anchorToken,
        MACHINES.anchor,
        "cred-anchor",
        fakeClient("cred-anchor").client,
      )
    ).id;
    devices.creditor = (
      await enrol(
        credentialsId,
        memberToken,
        MACHINES.creditor,
        "cred-member",
        fakeClient("cred-member").client,
      )
    ).id;
    const migrated = await test.app.inject({
      method: "POST",
      url: `/api/networks/${credentialsId}/access-mode`,
      headers: headers(),
      payload: { mode: "credentials", anchorDeviceIds: [devices.anchor] },
    });
    expect(migrated.statusCode).toBe(200);
  });

  afterAll(async () => {
    await test?.stop();
  });

  it("pushes the new ACL to an untagged device when setTags changes a tag", async () => {
    const updated = await test.app.inject({
      method: "PUT",
      url: `/api/devices/${devices.set}/tags`,
      headers: headers(member),
      payload: { tags: [tags.set!.subject] },
    });
    expect(updated.statusCode).toBe(200);

    const rule = await waitFor(
      () => inboundRule(clients.observer.lastRun, "set-rule-in"),
      (value) => value !== undefined,
    );
    expect(rule?.sourceIps).toEqual([`${(await getDevice(devices.set)).virtualIpv4}/32`]);
  });

  it("pushes the new ACL to an untagged device when assignTag changes a tag", async () => {
    const schedule = vi.spyOn(test.context.push, "schedule");
    try {
      const assigned = await test.app.inject({
        method: "PUT",
        url: `/api/tags/${tags.bulk!.id}/devices`,
        headers: headers(member),
        payload: { deviceIds: [devices.bulk] },
      });
      expect(assigned.statusCode).toBe(200);

      const rule = await waitFor(
        () => inboundRule(clients.observer.lastRun, "bulk-rule-in"),
        (value) => value !== undefined,
      );
      expect(rule?.sourceIps).toEqual([
        `${(await getDevice(devices.bulk)).virtualIpv4}/32`,
      ]);
      // The secondary network names the tag in its policy but has no tagged
      // device, so only an explicit scope can cover it.
      expect(schedule.mock.calls.map(([deviceId]) => deviceId)).toContain(
        devices.scope,
      );
    } finally {
      schedule.mockRestore();
    }
  });

  it("pushes the ACL without the tag when deleteTag removes it", async () => {
    // The tag is also stored on WireGuard clients (their own column), which the
    // cascade delete cannot reach.
    const wgClient = await test.app.inject({
      method: "POST",
      url: `/api/networks/${primaryId}/wireguard-clients`,
      headers: headers(),
      payload: { name: "wg-remove", tags: [tags.remove!.subject] },
    });
    expect(wgClient.statusCode).toBe(201);
    const wgId = (wgClient.json() as { id: string }).id;

    const deleted = await test.app.inject({
      method: "DELETE",
      url: `/api/tags/${tags.remove!.id}`,
      headers: headers(),
    });
    expect(deleted.statusCode).toBe(200);

    await waitFor(
      () => clients.observer.lastRun,
      (run) => inboundRule(run, "delete-rule-in") === undefined,
    );
    const after = await test.app.inject({
      method: "GET",
      url: `/api/wireguard-clients/${wgId}`,
      headers: authed(admin),
    });
    expect((after.json() as { tags: string[] }).tags).toEqual([]);
  });

  it("pushes a changed WireGuard client tag into other devices' ACLs", async () => {
    const created = await test.app.inject({
      method: "POST",
      url: `/api/networks/${primaryId}/wireguard-clients`,
      headers: headers(),
      payload: { name: "wg-phone" },
    });
    expect(created.statusCode).toBe(201);
    const client = created.json() as { id: string; virtualIpv4: string };
    expect(inboundRule(clients.observer.lastRun, "wg-rule-in")).toBeUndefined();

    const tagged = await test.app.inject({
      method: "PUT",
      url: `/api/wireguard-clients/${client.id}/tags`,
      headers: headers(),
      payload: { tags: [tags.wg!.subject] },
    });
    expect(tagged.statusCode).toBe(200);

    const rule = await waitFor(
      () => inboundRule(clients.observer.lastRun, "wg-rule-in"),
      (value) => value !== undefined,
    );
    expect(rule?.sourceIps).toEqual([`${client.virtualIpv4}/32`]);
  });

  it("syncs credential groups on bulk tag assignment", async () => {
    expect((await getDevice(devices.creditor)).credential?.groups).toEqual([]);
    const assigned = await test.app.inject({
      method: "PUT",
      url: `/api/tags/${tags.credA!.id}/devices`,
      headers: headers(),
      payload: { deviceIds: [devices.creditor] },
    });
    expect(assigned.statusCode).toBe(200);
    expect((await getDevice(devices.creditor)).credential?.groups).toEqual([
      tags.credA!.subject,
    ]);
  });

  it("syncs credential groups when a tag is deleted", async () => {
    const tagged = await test.app.inject({
      method: "PUT",
      url: `/api/devices/${devices.creditor}/tags`,
      headers: headers(),
      payload: { tags: [tags.credA!.subject, tags.credB!.subject] },
    });
    expect(tagged.statusCode).toBe(200);
    expect((await getDevice(devices.creditor)).credential?.groups).toEqual([
      tags.credA!.subject,
      tags.credB!.subject,
    ]);

    const deleted = await test.app.inject({
      method: "DELETE",
      url: `/api/tags/${tags.credB!.id}`,
      headers: headers(),
    });
    expect(deleted.statusCode).toBe(200);
    expect((await getDevice(devices.creditor)).credential?.groups).toEqual([
      tags.credA!.subject,
    ]);
  });
});
