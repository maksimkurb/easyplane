import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { ManagedClient } from "@easyplane/server";
import type { manage } from "@easyplane/proto";

import {
  authed,
  bootstrapAdmin,
  createTestApp,
  type LoginResult,
  type TestApp,
} from "../support/app.js";
import { createEmptyTestDatabase } from "../support/database.js";

interface LanAccess {
  asked: boolean;
  devices: {
    deviceId: string;
    name: string;
    receives: boolean;
    sameAddresses: boolean;
    withheld: string[];
    lanAddresses: string[];
  }[];
}

const DRIZZLE = join(import.meta.dirname, "../../apps/server/drizzle");

it("migration: only networks that already existed get the question", async () => {
  const database = await createEmptyTestDatabase();
  try {
    const files = readdirSync(DRIZZLE)
      .filter((file) => file.endsWith(".sql"))
      .sort();
    const apply = async (file: string) => {
      for (const part of readFileSync(join(DRIZZLE, file), "utf8").split(
        "--> statement-breakpoint",
      )) {
        if (part.trim()) await database.pool.query(part);
      }
    };
    const index = files.findIndex((file) => file.includes("lan_access_default"));
    for (const file of files.slice(0, index)) await apply(file);
    const org = "30000000-0000-4000-8000-000000000001";
    await database.pool.query(
      "INSERT INTO organisations (id, name, slug) VALUES ($1, 'o', 'o')",
      [org],
    );
    const add = (name: string) =>
      database.pool.query(
        "INSERT INTO networks (org_id, name, network_name, secret_ciphertext, ipv4_cidr) VALUES ($1, $2, $2, 'x', '10.1.0.0/24')",
        [org, name],
      );
    await add("old");
    await apply(files[index]!);
    await add("new");
    const { rows } = await database.pool.query<{ name: string; asked: boolean }>(
      "SELECT name, lan_access_asked_at IS NOT NULL AS asked FROM networks ORDER BY name",
    );
    expect(rows).toEqual([
      { name: "new", asked: true },
      { name: "old", asked: false },
    ]);
  } finally {
    await database.drop();
  }
});

describe("home networks are visible by default, older devices are asked once", () => {
  let test: TestApp;
  let admin: LoginResult;
  let networkId = "";
  let token = "";
  const ids: Record<string, string> = {};

  const call = (method: "GET" | "POST", url: string, payload?: object) =>
    test.app.inject({
      method,
      url,
      headers: authed(admin, { "x-csrf-token": admin.csrfToken }),
      ...(payload ? { payload } : {}),
    });
  const lanAccess = async () =>
    (await call("GET", `/api/networks/${networkId}/lan-access`)).json() as LanAccess;
  const latestConfig = async (id: string) =>
    ((await call("GET", `/api/devices/${id}/revisions`)).json() as {
      config: { acceptRoutes: boolean };
    }[])[0]!.config;
  const revisionCount = async (id: string) =>
    ((await call("GET", `/api/devices/${id}/revisions`)).json() as unknown[]).length;

  async function enrol(hostname: string, machineId: string) {
    const client = {
      id: `session-${machineId}`,
      isClosed: false,
      close: () => undefined,
      remoteAddress: "127.0.0.1",
      transportKind: "ws",
      secure: true,
    } as unknown as ManagedClient;
    await test.context.devices.handleHeartbeat({
      token,
      machineId,
      hostname,
      easytierVersion: "2.7.2",
      osType: "linux",
      osVersion: "6.8",
      osDistribution: "debian",
      sourceIp: "127.0.0.1",
      client,
    });
    test.context.deviceSessions.unbindClient(client);
    const list = (await call("GET", `/api/devices?networkId=${networkId}`)).json() as {
      id: string;
      hostname: string;
    }[];
    const id = list.find((entry) => entry.hostname === hostname)!.id;
    expect((await call("POST", `/api/devices/${id}/approve`, {})).statusCode).toBe(200);
    ids[hostname] = id;
    return id;
  }

  /** What a device looked like before the default changed. */
  async function makeOld(id: string) {
    const config = await latestConfig(id);
    const response = await call("POST", `/api/devices/${id}/revisions`, {
      config: { ...config, acceptRoutes: false },
      note: "before the default",
    });
    expect(response.statusCode).toBe(201);
  }

  beforeAll(async () => {
    test = await createTestApp({ oidc: false });
    admin = await bootstrapAdmin(test);
    const network = await call("POST", "/api/networks", {
      name: "Home",
      ipv4Cidr: "10.90.0.0/24",
    });
    expect(network.statusCode).toBe(201);
    networkId = (network.json() as { id: string }).id;
    const invite = await call("POST", `/api/networks/${networkId}/invites`, {
      maxUses: null,
      expiresInHours: null,
    });
    expect(invite.statusCode).toBe(201);
    token = (invite.json() as { token: string }).token;
    await enrol("router", "11111111-0000-4000-8000-000000000001");
    await enrol("nas", "11111111-0000-4000-8000-000000000002");
    await enrol("laptop", "11111111-0000-4000-8000-000000000003");
  });

  afterAll(async () => {
    await test?.stop();
  });

  it("gives a new device the home networks and a new network no question", async () => {
    expect((await latestConfig(ids.nas!)).acceptRoutes).toBe(true);
    const access = await lanAccess();
    expect(access.asked).toBe(true);
    expect(access.devices.every((entry) => entry.receives)).toBe(true);
  });

  it("never changes existing devices by itself and flags the same addresses", async () => {
    await test.database.pool.query(
      "UPDATE networks SET lan_access_asked_at = NULL WHERE id = $1",
      [networkId],
    );
    await makeOld(ids.nas!);
    await makeOld(ids.laptop!);
    const shared = await call("POST", `/api/devices/${ids.router}/routes`, {
      kind: "subnet",
      cidr: "192.168.50.0/24",
    });
    expect(shared.json()).toMatchObject({ state: "approved" });
    expect((await latestConfig(ids.nas!)).acceptRoutes).toBe(false);

    for (const [id, lan] of [
      [ids.router, ["192.168.50.1", "10.90.0.1", "172.17.0.1", "203.0.113.5"]],
      [ids.laptop, ["192.168.50.77"]],
    ]) {
      await test.database.pool.query("UPDATE devices SET lan_ipv4s = $2 WHERE id = $1", [id, lan]);
    }
    const access = await lanAccess();
    expect(access.asked).toBe(false);
    const byName = new Map(access.devices.map((entry) => [entry.name, entry]));
    // Overlay, docker and public addresses are not a home network.
    expect(byName.get("router")).toMatchObject({
      receives: true,
      sameAddresses: false,
      lanAddresses: ["192.168.50.1"],
    });
    expect(byName.get("laptop")).toMatchObject({ receives: false, sameAddresses: true });
    expect(byName.get("nas")).toMatchObject({ receives: false, sameAddresses: false });
  });

  it("never routes a home network to a device with the same addresses", async () => {
    const runs: manage.NetworkConfig[] = [];
    let instance = "";
    let lan: string[] = [];
    const toNumber = (ip: string) =>
      ip.split(".").reduce((value, part) => value * 256 + Number(part), 0);
    const client = {
      id: "session-dacha",
      isClosed: false,
      close: () => undefined,
      remoteAddress: "127.0.0.1",
      transportKind: "ws",
      secure: true,
      remote: {
        runNetworkInstance: async (request: { instId: string; config: manage.NetworkConfig }) => {
          instance = request.instId;
          runs.push(request.config);
          return {};
        },
        collectNetworkInfo: async () => ({
          info: {
            map: {
              [instance]: {
                running: true,
                routes: [],
                peers: [],
                myNodeInfo: {
                  ips: { interfaceIpv4s: lan.map((ip) => ({ addr: toNumber(ip) })) },
                },
              },
            },
          },
        }),
        listNetworkInstance: async () => [instance],
        listNetworkInstanceMeta: async () => ({ metas: [] }),
        getNetworkInstanceConfig: async () => ({ config: runs.at(-1) }),
      },
    } as unknown as ManagedClient;
    const { device } = await test.context.devices.handleHeartbeat({
      token,
      machineId: "11111111-0000-4000-8000-000000000004",
      hostname: "dacha",
      easytierVersion: "2.7.2",
      osType: "linux",
      osVersion: "6.8",
      osDistribution: "openwrt",
      sourceIp: "127.0.0.1",
      client,
    });
    expect((await call("POST", `/api/devices/${device.id}/approve`, {})).statusCode).toBe(200);
    // A push reads the device's own addresses back; a running one is joined.
    const pushed = (routes: string[]) =>
      vi.waitFor(
        async () => {
          await test.context.push.pushNow(device.id);
          expect(runs.at(-1)?.routes).toEqual(routes);
        },
        { timeout: 10_000, interval: 100 },
      );

    // Unknown LAN: nothing to compare with yet.
    await pushed(["192.168.50.0/24"]);
    // It becomes known with the next report, and the route goes.
    lan = ["192.168.50.20"];
    await pushed([]);
    const entry = (await lanAccess()).devices.find((item) => item.deviceId === device.id);
    expect(entry).toMatchObject({
      receives: true,
      sameAddresses: true,
      withheld: ["192.168.50.0/24"],
    });
    const [latest] = (await call("GET", `/api/devices/${device.id}/revisions`)).json() as {
      note: string;
      snapshot: { routes: string[] };
    }[];
    expect(latest).toMatchObject({ note: "system:own_lan_changed", snapshot: { routes: [] } });
    // It moves to another network, and the home network comes back.
    lan = ["192.168.1.20"];
    await pushed(["192.168.50.0/24"]);
    test.context.deviceSessions.unbindClient(client);
  });

  it("applies only to the chosen devices and remembers the answer", async () => {
    const before = await revisionCount(ids.laptop!);
    const answer = await call("POST", `/api/networks/${networkId}/lan-access`, {
      deviceIds: [ids.nas],
    });
    expect(answer.statusCode).toBe(200);
    expect((answer.json() as LanAccess).asked).toBe(true);
    expect((await latestConfig(ids.nas!)).acceptRoutes).toBe(true);
    expect((await latestConfig(ids.laptop!)).acceptRoutes).toBe(false);
    expect(await revisionCount(ids.laptop!)).toBe(before);
  });

  it("accepts 'not now' and refuses devices of another network", async () => {
    const before = await revisionCount(ids.laptop!);
    expect(
      (await call("POST", `/api/networks/${networkId}/lan-access`, { deviceIds: [] }))
        .statusCode,
    ).toBe(200);
    expect(await revisionCount(ids.laptop!)).toBe(before);
    expect(
      (
        await call("POST", `/api/networks/${networkId}/lan-access`, {
          deviceIds: ["00000000-0000-4000-8000-000000000000"],
        })
      ).statusCode,
    ).toBe(400);
  });
});
