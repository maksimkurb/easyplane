import { describe, expect, it } from "vitest";

import {
  eligibleExitNodeTargets,
  isApprovedExitNode,
  isEligibleExitNodeTarget,
  normalizeExitNodeIps,
  resolveExitNodeIps,
  sameExitNodeList,
} from "@easyplane/server";

const source = {
  id: "11111111-1111-4111-8111-111111111111",
  networkId: "22222222-2222-4222-8222-222222222222",
};

const devices = [
  {
    id: "33333333-3333-4333-8333-333333333333",
    networkId: source.networkId,
    state: "approved" as const,
    virtualIpv4: "10.88.0.10",
  },
  {
    id: "44444444-4444-4444-8444-444444444444",
    networkId: source.networkId,
    state: "approved" as const,
    virtualIpv4: "10.88.0.11",
  },
  {
    id: "55555555-5555-4555-8555-555555555555",
    networkId: source.networkId,
    state: "pending" as const,
    virtualIpv4: "10.88.0.12",
  },
  {
    id: "66666666-6666-4666-8666-666666666666",
    networkId: source.networkId,
    state: "approved" as const,
    virtualIpv4: "10.88.0.13",
  },
];

const routes = [
  {
    deviceId: devices[0]!.id,
    kind: "exit_node" as const,
    cidr: "",
    state: "approved" as const,
    source: "device_declared" as const,
  },
  {
    deviceId: devices[1]!.id,
    kind: "exit_node" as const,
    cidr: "",
    state: "approved" as const,
    source: "device_declared" as const,
  },
  {
    deviceId: devices[2]!.id,
    kind: "exit_node" as const,
    cidr: "",
    state: "approved" as const,
    source: "device_declared" as const,
  },
  {
    // A panel-requested exit node is approved the same way as a declared one.
    deviceId: devices[3]!.id,
    kind: "exit_node" as const,
    cidr: "",
    state: "approved" as const,
    source: "panel" as const,
  },
];

describe("exit node list handling", () => {
  it("keeps client priority order and removes duplicates", () => {
    expect(
      normalizeExitNodeIps(["10.0.0.2", "10.0.0.1", "10.0.0.2"]),
    ).toEqual(["10.0.0.2", "10.0.0.1"]);
  });

  it("treats reordering as a different value", () => {
    expect(sameExitNodeList(["10.0.0.2", "10.0.0.1"], ["10.0.0.1", "10.0.0.2"])).toBe(
      false,
    );
  });

  it("resolves approved targets from either source in revision order", () => {
    expect(
      resolveExitNodeIps(
        source,
        [devices[1]!.id, devices[2]!.id, devices[3]!.id, devices[0]!.id],
        devices,
        routes,
      ),
    ).toEqual(["10.88.0.11", "10.88.0.13", "10.88.0.10"]);
  });

  it("offers eligible targets in input order and excludes the source", () => {
    const targets = eligibleExitNodeTargets(
      [...devices, { ...devices[0]!, id: source.id }],
      source.id,
      source.networkId,
      routes,
    );
    expect(targets.map((entry) => entry.id)).toEqual([
      devices[0]!.id,
      devices[1]!.id,
      devices[3]!.id,
    ]);
  });

  it("treats a panel-approved exit node as eligible", () => {
    expect(isApprovedExitNode(routes, devices[3]!.id)).toBe(true);
    expect(
      isEligibleExitNodeTarget(
        devices[3],
        source.id,
        source.networkId,
        routes,
      ),
    ).toBe(true);
  });

  it("does not offer panel exit routes that are pending or rejected", () => {
    for (const state of ["pending", "rejected"] as const) {
      const panelRoutes = routes.map((route) =>
        route.deviceId === devices[3]!.id ? { ...route, state } : route,
      );
      expect(isApprovedExitNode(panelRoutes, devices[3]!.id)).toBe(false);
      expect(
        isEligibleExitNodeTarget(
          devices[3],
          source.id,
          source.networkId,
          panelRoutes,
        ),
      ).toBe(false);
    }
  });
});
