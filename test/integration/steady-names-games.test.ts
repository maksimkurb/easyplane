import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type ManagedClient } from "@easyplane/server";
import { manage } from "@easyplane/proto";

import {
  authed,
  bootstrapAdmin,
  createTestApp,
  type LoginResult,
  type TestApp,
} from "../support/app.js";

/** A client that reports back only the fields its version knows. */
function fakeClient(name: string, old: boolean) {
  const runs: manage.NetworkConfig[] = [];
  let instanceId: string | null = null;
  const client = {
    id: `${name}-session`,
    isClosed: false,
    remote: {
      runNetworkInstance: async (request: { instId: string; config: manage.NetworkConfig }) => {
        runs.push(request.config);
        instanceId = request.instId;
        return {};
      },
      collectNetworkInfo: async (ids: string[]) => ({
        info: {
          map: Object.fromEntries(
            ids.map((id) => [id, { running: true, errorMsg: "", routes: [], peers: [] }]),
          ),
        },
      }),
      listNetworkInstance: async () => (instanceId ? [instanceId] : []),
      getNetworkInstanceConfig: async () => ({
        config:
          runs.at(-1) &&
          (old
            ? { ...runs.at(-1)!, dns: undefined, enableUdpFec: undefined, enableUdpFecKcp: undefined }
            : runs.at(-1)),
      }),
      listNetworkInstanceMeta: async () => ({ metas: [] }),
      deleteNetworkInstance: async () => ({}),
    },
    close: () => undefined,
    remoteAddress: "127.0.0.1",
    transportKind: "ws",
    secure: true,
  } as unknown as ManagedClient;
  return { client, runs };
}

interface DnsRecord {
  id: string;
  name: string;
  fqdn: string;
  address: string | null;
  ipv4: string | null;
  state: string;
}

describe("steady connection, own names and LAN games", () => {
  let test: TestApp;
  let admin: LoginResult;
  let machine = 0;

  const api = async (
    method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
    url: string,
    payload?: object,
  ) =>
    test.app.inject({
      method,
      url,
      headers: authed(admin, { "x-csrf-token": admin.csrfToken }),
      ...(payload ? { payload } : {}),
    });

  async function createNetwork(name: string) {
    const { id } = (await api("POST", "/api/networks", { name })).json() as { id: string };
    const invite = await api("POST", `/api/networks/${id}/invites`, {
      maxUses: null,
      expiresInHours: null,
    });
    return { id, token: (invite.json() as { token: string }).token };
  }

  async function join(
    network: { id: string; token: string },
    hostname: string,
    easytierVersion: string,
    osType = "linux",
  ) {
    machine += 1;
    const fake = fakeClient(hostname, easytierVersion.startsWith("2.6"));
    const { device } = await test.context.devices.handleHeartbeat({
      token: network.token,
      machineId: `eeeeeeee-0000-4000-8000-${String(machine).padStart(12, "0")}`,
      hostname,
      easytierVersion,
      osType,
      osVersion: "1",
      osDistribution: "",
      sourceIp: "127.0.0.1",
      client: fake.client,
    });
    expect((await api("POST", `/api/devices/${device.id}/approve`, {})).statusCode).toBe(200);
    await settle([device.id]);
    return { id: device.id, runs: fake.runs };
  }

  /** Waits for scheduled pushes, then proves that nothing repushes. */
  async function settle(ids: string[]) {
    for (const id of ids) {
      await expect
        .poll(() => test.context.push.ensure(id), { timeout: 10_000 })
        .toMatchObject({ status: "already-in-sync" });
    }
  }

  const records = async (id: string) =>
    ((await api("GET", `/api/networks/${id}/dns`)).json() as { records: DnsRecord[] }).records;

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

  it("switches a mixed network, the exit included, without repushing forever", async () => {
    const network = await createNetwork("steady");
    const exit = await join(network, "exit", "2.7.2");
    const user = await join(network, "user", "2.7.1");
    const old = await join(network, "old", "2.6.4");
    const ids = [exit.id, user.id, old.id];
    await api("POST", `/api/devices/${exit.id}/routes`, { kind: "exit_node" });
    await api("PUT", `/api/devices/${user.id}/exit-node`, { deviceId: exit.id });
    await settle(ids);
    for (const device of [exit, user, old]) {
      expect(device.runs.at(-1)).not.toHaveProperty("enableKcpProxy");
      expect(device.runs.at(-1)).not.toHaveProperty("disableKcpInput");
    }

    const on = await api("PATCH", `/api/networks/${network.id}`, { steadyConnection: true });
    expect(on.statusCode).toBe(200);
    expect(on.json()).toMatchObject({ steadyConnection: true });
    await settle(ids);
    expect(exit.runs.at(-1)).toMatchObject({ enableExitNode: true, enableKcpProxy: true, enableUdpFec: true });
    expect(user.runs.at(-1)).toMatchObject({ enableKcpProxy: true, enableUdpFec: true });
    expect(user.runs.at(-1)?.exitNodes).toHaveLength(1);
    expect(old.runs.at(-1)).toMatchObject({ disableKcpInput: true });
    expect(old.runs.at(-1)).not.toHaveProperty("enableUdpFec");

    const pushed = [exit, user, old].map((device) => device.runs.length);
    await settle(ids);
    await settle(ids);
    expect([exit, user, old].map((device) => device.runs.length)).toEqual(pushed);

    await api("PATCH", `/api/networks/${network.id}`, { steadyConnection: false });
    await settle(ids);
    expect(exit.runs.at(-1)).not.toHaveProperty("enableKcpProxy");
    expect(old.runs.at(-1)).not.toHaveProperty("disableKcpInput");
  });

  it("gives names to devices and to addresses in an open home network", async () => {
    const network = await createNetwork("names");
    const router = await join(network, "router", "2.7.2");
    const old = await join(network, "old", "2.6.4");
    const url = `/api/networks/${network.id}/dns/records`;
    await api("PATCH", `/api/networks/${network.id}`, {
      magicDnsEnabled: true,
      magicDnsZone: "home.lan",
    });
    const printer = { name: "Printer", deviceId: router.id, address: "192.168.50.20" };

    const outside = await api("POST", url, printer);
    expect(outside.json()).toMatchObject({ code: "dns_address_outside_lan" });
    const route = await api("POST", `/api/devices/${router.id}/routes`, {
      kind: "subnet",
      cidr: "192.168.50.0/24",
    });
    const added = await api("POST", url, printer);
    expect(added.statusCode).toBe(201);
    expect(added.json()).toMatchObject({ name: "printer", fqdn: "printer.home.lan.", state: "active" });
    expect((await api("POST", url, { name: "files", deviceId: old.id })).statusCode).toBe(201);

    for (const name of ["printer", "ROUTER", "old"]) {
      const taken = await api("POST", url, { name, deviceId: router.id });
      expect(taken.statusCode, name).toBe(409);
      expect(taken.json()).toMatchObject({ code: "name_taken" });
    }
    expect((await api("POST", url, { name: "принтер", deviceId: router.id })).json()).toMatchObject({
      code: "dns_name_invalid",
    });
    // The other way round: a device can not take a name either.
    const rename = await api("PUT", `/api/devices/${old.id}/hostname`, { dnsName: "printer" });
    expect(rename.statusCode).toBe(409);
    const late = await join(network, "printer", "2.7.2");
    expect(
      ((await api("GET", `/api/devices/${late.id}`)).json() as { dnsName: string }).dnsName,
    ).toBe("printer-2");

    await settle([router.id, old.id]);
    const sent = () =>
      router.runs.at(-1)?.dns?.zone?.items[0]?.records?.items.map(
        (entry) => `${entry.name}=${entry.value}`,
      );
    const oldIp = (await records(network.id)).find((entry) => entry.name === "files")!.ipv4;
    expect(sent()).toEqual([`files=${oldIp}`, "printer=192.168.50.20"]);
    expect(old.runs.at(-1)?.dns).toBeUndefined();

    // Renaming keeps the record; closing the LAN takes the name away, not the record.
    const [files, entry] = await records(network.id);
    expect((await api("PUT", `${url}/${entry!.id}`, { ...printer, name: "hp" })).statusCode).toBe(200);
    await settle([router.id]);
    expect(sent()).toEqual([`files=${oldIp}`, "hp=192.168.50.20"]);
    await api("POST", `/api/routes/${(route.json() as { id: string }).id}/decision`, {
      state: "rejected",
    });
    expect((await records(network.id)).find((row) => row.id === entry!.id)).toMatchObject({
      name: "hp",
      state: "lan_closed",
    });
    await settle([router.id]);
    expect(sent()).toEqual([`files=${oldIp}`]);
    expect((await api("DELETE", `${url}/${files!.id}`)).statusCode).toBe(200);
    expect((await api("DELETE", `${url}/${files!.id}`)).statusCode).toBe(404);
    await settle([router.id]);
    expect(router.runs.at(-1)?.dns).toEqual({ domain: "home.lan." });
  });

  it("offers LAN games to supported Windows devices only", async () => {
    const network = await createNetwork("games");
    const pc = await join(network, "pc", "2.6.4", "windows");
    const stale = await join(network, "stale", "2.6.3", "windows");
    const nas = await join(network, "nas", "2.7.2");
    const set = (id: string, enabled: boolean) =>
      api("PUT", `/api/devices/${id}/lan-games`, { enabled });
    for (const device of [stale, nas]) {
      const refused = await set(device.id, true);
      expect(refused.statusCode).toBe(409);
      expect(refused.json()).toMatchObject({ code: "lan_games_unsupported" });
    }
    const on = await set(pc.id, true);
    expect(on.json()).toMatchObject({ lanGames: true });
    await settle([pc.id, nas.id]);
    expect(pc.runs.at(-1)?.enableUdpBroadcastRelay).toBe(true);
    expect(nas.runs.at(-1)).not.toHaveProperty("enableUdpBroadcastRelay");
    await set(pc.id, false);
    await settle([pc.id]);
    expect(pc.runs.at(-1)).not.toHaveProperty("enableUdpBroadcastRelay");
  });
});
