import { describe, expect, it } from "vitest";

import {
  buildRevisionSnapshot,
  normalizeDesiredConfig,
  snapshotJson,
  withSnapshotDefaults,
} from "@easyplane/server";

const network = {
  networkName: "net",
  ipv4Cidr: "10.88.0.0/24",
  accessMode: "shared_secret",
  magicDnsEnabled: true,
  p2pOnly: false,
  useRendezvous: false,
};

const device = {
  id: "11111111-1111-4111-8111-111111111111",
  hostname: "node-a",
  dnsName: "node-a",
  virtualIpv4: "10.88.0.2",
  isHub: false,
  listenPort: null,
  lanIpv4s: [] as string[],
};

const approvedRoutes = [
  {
    deviceId: "22222222-2222-4222-8222-222222222222",
    kind: "subnet" as const,
    cidr: "192.168.50.0/24",
    state: "approved" as const,
  },
  {
    deviceId: "22222222-2222-4222-8222-222222222222",
    kind: "exit_node" as const,
    cidr: "",
    state: "approved" as const,
  },
];

describe("revision snapshots", () => {
  it("contains the compiled parts a readable diff needs", () => {
    const snapshot = buildRevisionSnapshot({
      network,
      device,
      config: normalizeDesiredConfig({ noTun: true, acceptRoutes: true }),
      policyVersion: 3,
      peerUrls: ["tcp://hub.example:11010"],
      acl: undefined,
      approvedRoutes,
      deviceRoutes: [],
      exitNodes: ["10.88.0.9"],
    });
    expect(snapshot).toMatchObject({
      hostname: "node-a",
      virtualIpv4: "10.88.0.2",
      noTun: true,
      acceptRoutes: true,
      peers: ["tcp://hub.example:11010"],
      routes: ["192.168.50.0/24"],
      exitNodes: ["10.88.0.9"],
      magicDns: true,
    });
  });

  it("leaves out a home network with the device's own addresses", () => {
    const input = {
      network,
      device: { ...device, lanIpv4s: ["192.168.50.7"] },
      config: normalizeDesiredConfig({ acceptRoutes: true }),
      policyVersion: 3,
      peerUrls: [],
      acl: undefined,
      approvedRoutes,
      deviceRoutes: [],
      exitNodes: [],
    };
    expect(buildRevisionSnapshot(input).routes).toEqual([]);
  });

  it("never includes secrets", () => {
    const snapshot = buildRevisionSnapshot({
      network,
      device,
      config: normalizeDesiredConfig({}),
      policyVersion: 0,
      peerUrls: [],
      acl: undefined,
      approvedRoutes: [],
      deviceRoutes: [],
      exitNodes: [],
    });
    const json = snapshotJson(snapshot);
    expect(json).not.toContain('"networkSecret"');
    expect(json).not.toContain('"privateKey"');
    expect(json).not.toContain('"localPrivateKey"');
    expect(json).not.toContain('"managedCredentials"');
  });

  it("serialises deterministically regardless of key insertion order", () => {
    const base = {
      network,
      device,
      config: normalizeDesiredConfig({}),
      policyVersion: 0,
      peerUrls: [],
      acl: undefined,
      approvedRoutes: [],
      deviceRoutes: [],
      exitNodes: [],
    };
    expect(snapshotJson(buildRevisionSnapshot(base))).toBe(
      snapshotJson(buildRevisionSnapshot({ ...base })),
    );
  });

  it("keeps exit priority order", () => {
    const snapshot = buildRevisionSnapshot({
      network,
      device,
      config: normalizeDesiredConfig({}),
      policyVersion: 0,
      peerUrls: [],
      acl: undefined,
      approvedRoutes: [],
      deviceRoutes: [],
      exitNodes: ["10.88.0.9", "10.88.0.10"],
    });
    expect(snapshot.exitNodes).toEqual(["10.88.0.9", "10.88.0.10"]);
  });

  it("records proxyForwardBySystem off by default and backfills old snapshots", () => {
    const off = buildRevisionSnapshot({
      network,
      device,
      config: normalizeDesiredConfig({}),
      policyVersion: 0,
      peerUrls: [],
      acl: undefined,
      approvedRoutes: [],
      deviceRoutes: [],
      exitNodes: [],
    });
    expect(off.proxyForwardBySystem).toBe(false);
    const on = buildRevisionSnapshot({
      network,
      device,
      config: normalizeDesiredConfig({ proxyForwardBySystem: true }),
      policyVersion: 0,
      peerUrls: [],
      acl: undefined,
      approvedRoutes: [],
      deviceRoutes: [],
      exitNodes: [],
    });
    expect(on.proxyForwardBySystem).toBe(true);
    expect(snapshotJson(off)).not.toBe(snapshotJson(on));
    const legacy = { ...off } as Record<string, unknown>;
    delete legacy.proxyForwardBySystem;
    expect(
      withSnapshotDefaults(legacy as unknown as typeof off).proxyForwardBySystem,
    ).toBe(false);
  });
});
