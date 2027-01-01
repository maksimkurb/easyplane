import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { ManagedClient } from "@easyplane/server";

import {
  authed,
  bootstrapAdmin,
  createTestApp,
  loginWithMockIdp,
  type LoginResult,
  type TestApp,
} from "../support/app.js";

interface Access {
  version: number;
  mode: string;
  enforced: boolean;
  configured: boolean;
  automaticRule: boolean;
  access: { guests: string[]; default: string; resources: Record<string, unknown> };
  guestDeviceIds: string[];
  resources: Array<{ key: string; name: string }>;
  reach: Array<{ deviceId: string; full: string[]; partly: string[] }>;
  groupUses: Array<{ ref: string; places: Array<{ kind: string; target: string }> }>;
}

describe("access list API", () => {
  let test: TestApp;
  let admin: LoginResult;
  let member: LoginResult;
  let networkId = "";
  let token = "";
  const ids: Record<string, string> = {};

  async function call(
    login: LoginResult,
    method: "GET" | "POST" | "PUT" | "DELETE",
    url: string,
    payload?: unknown,
  ) {
    const response = await test.app.inject({
      method,
      url,
      headers: authed(login, { "x-csrf-token": login.csrfToken }),
      ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : {}),
    });
    return { status: response.statusCode, body: response.json() as never };
  }

  async function enrol(hostname: string, index: number): Promise<string> {
    const client = {
      id: `session-${index}`,
      isClosed: false,
      close: () => undefined,
      latestHeartbeat: undefined,
      remoteAddress: "127.0.0.1",
      transportKind: "ws",
      secure: true,
    } as unknown as ManagedClient;
    const { device } = await test.context.devices.handleHeartbeat({
      token,
      machineId: `${index}1111111-1111-4111-8111-111111111111`,
      hostname,
      easytierVersion: "2.7.2",
      osType: "linux",
      osVersion: "6.8",
      osDistribution: "debian",
      sourceIp: "127.0.0.1",
      client,
    });
    test.context.deviceSessions.unbindClient(client);
    expect((await call(admin, "POST", `/api/devices/${device.id}/approve`, {})).status).toBe(200);
    return device.id;
  }

  const policyUrl = () => `/api/networks/${networkId}/policy`;
  const access = async (): Promise<Access> =>
    (await call(admin, "GET", `${policyUrl()}/access`)).body;
  const save = async (value: unknown, rest: Record<string, unknown> = {}) =>
    call(admin, "PUT", policyUrl(), { document: { version: 2, access: value }, mode: "rules", ...rest });
  const opens = async (name: string) =>
    (await access()).reach.find((entry) => entry.deviceId === ids[name])!.full;

  beforeAll(async () => {
    test = await createTestApp({ env: { EASYPLANE_RECONCILE_INTERVAL_MS: "60000" } });
    admin = await bootstrapAdmin(test);
    member = await loginWithMockIdp(test, "member");
    networkId = (
      (await call(admin, "POST", "/api/networks", { name: "Access", ipv4Cidr: "10.79.0.0/24" }))
        .body as { id: string }
    ).id;
    token = (
      (await call(admin, "POST", `/api/networks/${networkId}/invites`, { maxUses: null, expiresInHours: null }))
        .body as { token: string }
    ).token;
    for (const [index, name] of ["laptop", "tv", "nas", "router"].entries()) {
      ids[name] = await enrol(name, index + 1);
    }
  });

  afterAll(async () => {
    await test?.stop();
  });

  it("describes an open network and previews the first restriction", async () => {
    const state = await access();
    expect(state).toMatchObject({
      version: 0,
      mode: "open",
      enforced: false,
      configured: false,
      access: { guests: [], default: "members", resources: {} },
    });
    expect(state.reach.every((entry) => entry.full.length === 3)).toBe(true);

    const preview = await call(admin, "POST", `${policyUrl()}/validate`, {
      document: {
        version: 2,
        access: { guests: [], resources: { [`device:${ids.nas}`]: { who: [`device:${ids.laptop}`] } } },
      },
      mode: "rules",
    });
    expect(preview.status).toBe(200);
    const changes = (preview.body as { accessChanges: Array<{ source: { name: string } }> }).accessChanges;
    expect(changes).toEqual([
      expect.objectContaining({ lost: true, before: "full", after: "none" }),
      expect.objectContaining({ lost: true, before: "full", after: "none" }),
    ]);
    expect(
      changes.map((change) => change.source.name).sort(),
    ).toEqual(["router", "tv"]);
    // A preview stores nothing.
    expect((await access()).version).toBe(0);
  });

  it("keeps guests out, also of what is added later", async () => {
    expect((await save({ guests: [`device:${ids.tv}`] }, { expectedVersion: 0 })).status).toBe(200);
    const stale = await save({ guests: [] }, { expectedVersion: 0 });
    expect(stale).toMatchObject({ status: 409, body: { code: "policy_conflict" } });

    ids.camera = await enrol("camera", 5);
    const route = await call(admin, "POST", `/api/devices/${ids.router}/routes`, {
      kind: "subnet",
      cidr: "192.168.60.0/24",
    });
    expect(route.status).toBe(201);
    const lan = `lan:${ids.router}:192.168.60.0/24`;
    expect(await opens("tv")).toEqual([]);
    expect(await opens("laptop")).toEqual(
      expect.arrayContaining([`device:${ids.camera}`, `device:${ids.nas}`, lan]),
    );

    // The pushed ACL says the same: the router forwards for members only.
    const compiled = (await call(admin, "GET", `${policyUrl()}/compiled/${ids.router}`)).body as {
      chains: Array<{ chainType: string; rules: Array<{ sourceIps: string[]; destinationIps: string[] }> }>;
    };
    const forward = compiled.chains.find((chain) => chain.chainType === "Forward")!;
    expect(forward.rules).toHaveLength(1);
    expect(forward.rules[0]!.destinationIps).toEqual(["192.168.60.0/24"]);
    expect(forward.rules[0]!.sourceIps).toHaveLength(4);

    // A rename changes neither the list nor what it means.
    await call(admin, "PUT", `/api/devices/${ids.tv}/hostname`, { hostname: "living-room" });
    expect(await opens("tv")).toEqual([]);
    expect((await access()).guestDeviceIds).toEqual([ids.tv]);
  });

  it("does not let a member or a group deletion change who is a guest", async () => {
    const tag = async (name: string) =>
      ((await call(admin, "POST", "/api/tags", { name })).body as { id: string }).id;
    const guests = await tag("visitors");
    const friends = await tag("friends");
    const free = await tag("free");
    expect(
      (await call(admin, "PUT", `/api/tags/${guests}/devices`, { deviceIds: [ids.tv] })).status,
    ).toBe(200);
    const list = {
      guests: [`tag:${guests}`],
      resources: { [`device:${ids.nas}`]: { who: [`tag:${friends}`] } },
    };
    expect((await save(list)).status).toBe(200);
    expect(await opens("tv")).toEqual([]);

    for (const id of [guests, friends]) {
      expect(
        (await call(member, "PUT", `/api/tags/${id}/devices`, { deviceIds: [ids.laptop] })).status,
      ).toBe(403);
    }
    expect((await call(member, "PUT", `/api/devices/${ids.tv}/tags`, { tags: [] })).status).toBe(403);
    expect((await call(member, "PUT", `/api/devices/${ids.laptop}/tags`, { tags: ["friends"] })).status).toBe(403);
    expect((await call(member, "PUT", `/api/devices/${ids.laptop}/tags`, { tags: ["free"] })).status).toBe(200);
    expect(free).toBeTruthy();

    expect(await call(admin, "DELETE", `/api/tags/${guests}`)).toMatchObject({
      status: 409,
      body: { code: "group_marks_guests" },
    });
    expect((await access()).groupUses).toEqual(
      expect.arrayContaining([
        { ref: `tag:${guests}`, places: [expect.objectContaining({ kind: "guests" })] },
        {
          ref: `tag:${friends}`,
          places: [expect.objectContaining({ kind: "resource", target: `device:${ids.nas}` })],
        },
      ]),
    );
    // Deleting a listed group only narrows access, and the next save works.
    expect((await call(admin, "DELETE", `/api/tags/${friends}`)).status).toBe(200);
    expect(await opens("laptop")).not.toContain(`device:${ids.nas}`);
    expect((await save(list)).status).toBe(200);
  });

  it("filters after switching the mode back, whatever mode the document was saved in", async () => {
    await call(admin, "PUT", policyUrl(), {
      document: { version: 2, access: { guests: [`device:${ids.tv}`] } },
      mode: "open",
    });
    expect((await access()).enforced).toBe(false);
    expect((await call(admin, "POST", `${policyUrl()}/mode`, { mode: "rules" })).status).toBe(200);
    expect((await access()).enforced).toBe(true);
    expect(await opens("tv")).toEqual([]);
    const compiled = (await call(admin, "GET", `${policyUrl()}/compiled/${ids.nas}`)).body as {
      enabled: boolean;
    };
    expect(compiled.enabled).toBe(true);
  });

  it("refuses a restriction nothing can enforce", async () => {
    await test.context.pool.query(
      `insert into wireguard_clients (org_id, network_id, hub_device_id, name, virtual_ipv4)
       select org_id, network_id, id, 'qr-phone', '10.79.0.200' from devices where id = $1`,
      [ids.router],
    );
    const phone = (
      (await call(admin, "GET", `/api/networks/${networkId}/wireguard-clients`)).body as unknown as Array<{ id: string }>
    )[0]!.id;
    expect(await save({ resources: { [`device:${phone}`]: { who: [] } } })).toMatchObject({
      status: 400,
      body: { code: "access_not_enforceable" },
    });
    // As a sender it is an ordinary subject, a guest included.
    expect((await save({ guests: [`device:${phone}`, `device:${ids.tv}`] })).status).toBe(200);
    expect((await access()).reach.find((entry) => entry.deviceId === phone)!.full).toEqual([]);
  });

  it("requires an admin to change the internet exit through revisions and rollback", async () => {
    await call(admin, "POST", `/api/devices/${ids.router}/routes`, { kind: "exit_node" });
    const url = `/api/devices/${ids.laptop}/revisions`;
    const exit = { config: { exitNodes: [ids.router] } };
    expect(await call(member, "POST", url, exit)).toMatchObject({ status: 403, body: { code: "forbidden" } });
    // Everything else in a revision stays open to members.
    expect((await call(member, "POST", url, { config: { mtu: 1300 } })).status).toBe(201);
    const before = (
      (await call(admin, "GET", url)).body as Array<{ revision: number }>
    )[0]!.revision;

    const granted = await call(admin, "POST", url, exit);
    expect(granted.status).toBe(201);
    const withExit = (granted.body as { revision: { revision: number } }).revision.revision;
    // Keeping the current exit is not a change, dropping it is.
    expect((await call(member, "POST", url, { config: { ...exit.config, mtu: 1310 } })).status).toBe(201);
    expect((await call(member, "POST", `${url}/${before}/rollback`)).status).toBe(403);
    expect((await call(admin, "POST", `${url}/${before}/rollback`)).status).toBe(201);
    expect((await call(member, "POST", `${url}/${withExit}/rollback`)).status).toBe(403);
    const device = (await call(admin, "GET", `/api/devices/${ids.laptop}`)).body as {
      exitNodeDeviceId: string | null;
    };
    expect(device.exitNodeDeviceId).toBeNull();
  });
});
