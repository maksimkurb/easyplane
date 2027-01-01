import { describe, expect, it } from "vitest";

import { coreConfig } from "@easyplane/proto";
import {
  buildNetworkConfig,
  compileDnsRecords,
  configMatchesDesired,
  featureStatus,
  featureSupportFor,
  networkFeatures,
  normalizeDesiredConfig,
  type BuildNetworkConfigOptions,
  type RouteRecord,
} from "@easyplane/server";

const client = (easytierVersion: string, osType = "linux") => ({
  easytierVersion,
  osType,
  clientCapabilities: { portForwardComments: true },
});

const build = (
  device: ReturnType<typeof client>,
  extra: Partial<BuildNetworkConfigOptions> = {},
) =>
  buildNetworkConfig({
    networkId: "n",
    deviceId: "d",
    instanceId: "33333333-3333-4333-8333-333333333333",
    hostname: "node",
    networkName: "net",
    networkSecret: "secret",
    assignedIpv4: "10.0.0.2",
    ipv4Cidr: "10.0.0.0/24",
    support: featureSupportFor(device),
    stored: normalizeDesiredConfig({}),
    ...extra,
  });

const NEW_FIELDS = [
  "enableKcpProxy",
  "enableUdpFec",
  "enableUdpFecKcp",
  "disableKcpInput",
  "enableUdpBroadcastRelay",
] as const;

describe("steady connection", () => {
  it("sends KCP and FEC together from 2.7.1 on", () => {
    expect(build(client("2.7.1"), { steadyConnection: true })).toMatchObject({
      enableKcpProxy: true,
      enableUdpFec: true,
      enableUdpFecKcp: true,
    });
  });

  it("keeps an older client on plain TCP, and an unknown one untouched", () => {
    const old = build(client("2.6.4"), { steadyConnection: true });
    expect(old).toMatchObject({ disableKcpInput: true });
    expect(old).not.toHaveProperty("enableKcpProxy");
    expect(old).not.toHaveProperty("enableUdpFec");
    const unknown = build(client(""), { steadyConnection: true });
    for (const field of NEW_FIELDS) expect(unknown).not.toHaveProperty(field);
  });

  it("does not leave out devices that use or provide an internet exit", () => {
    for (const exit of [{ enableExitNode: true }, { exitNodes: ["10.0.0.9"] }]) {
      expect(build(client("2.7.2"), { steadyConnection: true, ...exit })).toMatchObject({
        enableKcpProxy: true,
        enableUdpFec: true,
      });
    }
  });

  it("sends nothing while it is off, and existing devices stay in sync", () => {
    for (const device of [client("2.7.2"), client("2.6.4"), client("2.7.2", "windows")]) {
      const config = build(device);
      for (const field of NEW_FIELDS) expect(config).not.toHaveProperty(field);
      // 2.6.x reports every flag, 2.7.x only the ones that are set.
      const explicit = { ...config, ...Object.fromEntries(NEW_FIELDS.map((f) => [f, false])) };
      const support = featureSupportFor(device);
      expect(configMatchesDesired(explicit, config, support)).toBe(true);
      expect(configMatchesDesired(config, config, support)).toBe(true);
    }
  });

  it("notices a missed switch only where the client can report it", () => {
    const on = build(client("2.7.2"), { steadyConnection: true });
    const off = build(client("2.7.2"));
    const support = featureSupportFor(client("2.7.2"));
    expect(configMatchesDesired(off, on, support)).toBe(false);
    expect(configMatchesDesired(on, off, support)).toBe(false);
    expect(configMatchesDesired(off, on, featureSupportFor(client("")))).toBe(true);
    // 2.6.4 drops the FEC fields it does not know.
    const old = featureSupportFor(client("2.6.4"));
    const sent = build(client("2.6.4"), { steadyConnection: true });
    expect(configMatchesDesired({ ...sent, enableKcpProxy: false }, sent, old)).toBe(true);
  });
});

describe("LAN games", () => {
  it("exist on Windows from 2.6.4 on", () => {
    expect(featureStatus(client("2.6.4", "windows"), "lanGames").status).toBe("supported");
    expect(featureStatus(client("2.6.3", "windows"), "lanGames").reason).toBe("version_too_old");
    expect(featureStatus(client("", "windows"), "lanGames").status).toBe("unknown");
    for (const os of ["linux", "macos", "darwin", ""]) {
      expect(featureStatus(client("2.7.2", os), "lanGames").reason, os).toBe("os_unsupported");
    }
    expect(build(client("2.7.2", "windows"), { lanGames: true }).enableUdpBroadcastRelay).toBe(true);
    for (const device of [client("2.7.2"), client("2.6.3", "windows")]) {
      expect(build(device, { lanGames: true })).not.toHaveProperty("enableUdpBroadcastRelay");
    }
  });

  it("does not ask to update devices of another system", () => {
    const row = (id: string, version: string, os: string) => ({
      id,
      hostname: id,
      dnsName: null,
      ...client(version, os),
    });
    const games = networkFeatures([
      row("nas", "2.7.2", "linux"),
      row("pc", "2.6.3", "windows"),
    ]).find((entry) => entry.feature === "lanGames");
    expect(games?.blockedBy.map((entry) => entry.deviceId)).toEqual(["pc"]);
  });
});

describe("own names", () => {
  const routes: RouteRecord[] = [
    { deviceId: "router", kind: "subnet", cidr: "192.168.50.0/24", state: "approved" },
    { deviceId: "router", kind: "subnet", cidr: "192.168.60.7/32", state: "approved" },
    { deviceId: "router", kind: "subnet", cidr: "192.168.70.0/24", state: "pending" },
  ];
  const device = (id: string, state = "approved") => ({
    id,
    state,
    dnsName: id,
    virtualIpv4: "10.0.0.5",
  });

  it("keeps only names that lead somewhere", () => {
    const record = (name: string, address: string | null, deviceId = "router") => ({
      name,
      deviceId,
      address,
    });
    expect(
      compileDnsRecords(
        [
          record("files", null),
          record("printer", "192.168.50.20"),
          record("single", "192.168.60.7"),
          record("closed", "192.168.70.9"),
          record("other-home", "192.168.50.20", "nas"),
          record("gone", null, "blocked"),
          record("nas", "192.168.50.3"),
        ],
        [device("router"), device("nas"), device("blocked", "blocked")],
        routes,
      ),
    ).toEqual([
      { name: "files", ipv4: "10.0.0.5" },
      { name: "printer", ipv4: "192.168.50.20" },
      { name: "single", ipv4: "192.168.60.7" },
    ]);
  });

  it("are sent and compared from 2.7.1 on, in any order", () => {
    const names = {
      magicDnsEnabled: true,
      magicDnsZone: "home.lan.",
      dnsRecords: [
        { name: "printer", ipv4: "192.168.50.20" },
        { name: "files", ipv4: "10.0.0.5" },
      ],
    };
    const current = client("2.7.1");
    const desired = build(current, names);
    expect(desired.dns?.zone?.items).toEqual([
      {
        origin: "home.lan.",
        ttl: 60,
        records: {
          items: [
            { name: "printer", type: coreConfig.DnsRecordType.A, value: "192.168.50.20" },
            { name: "files", type: coreConfig.DnsRecordType.A, value: "10.0.0.5" },
          ],
        },
      },
    ]);
    const support = featureSupportFor(current);
    const zone = desired.dns!.zone!.items[0]!;
    const reordered = {
      ...desired,
      dns: {
        domain: "home.lan",
        zone: {
          items: [
            { ...zone, origin: "home.lan", records: { items: [...zone.records!.items].reverse() } },
          ],
        },
      },
    };
    expect(configMatchesDesired(reordered, desired, support)).toBe(true);
    const none = build(current, { ...names, dnsRecords: [] });
    expect(none.dns).toEqual({ domain: "home.lan." });
    expect(configMatchesDesired(none, desired, support)).toBe(false);
    expect(configMatchesDesired(desired, none, support)).toBe(false);

    expect(build(client("2.7.0"), names).dns).toBeUndefined();
    expect(build(current, { ...names, magicDnsEnabled: false }).dns).toBeUndefined();
    expect(configMatchesDesired(none, desired, featureSupportFor(client("2.6.4")))).toBe(true);
  });
});
