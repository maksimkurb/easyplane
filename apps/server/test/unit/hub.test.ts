import { describe, expect, it } from "vitest";

import {
  HUB_PUBLIC_IP_ADD_STABLE_MS,
  HUB_PUBLIC_IP_REMOVE_STABLE_MS,
  HUB_PUBLIC_IP_RETAINED_REMOVE_STABLE_MS,
  buildNetworkConfig,
  configMatchesDesired,
  effectiveHubEndpoints,
  effectiveListenerUrls,
  hubPublicIpsChanged,
  normalizeDesiredConfig,
  normalizePublicIpv4List,
  observeHubPublicIps,
  type HubPublicIpObservationState,
} from "@easyplane/server";

function hub(overrides: Record<string, unknown> = {}) {
  return {
    isHub: true,
    listenPort: null,
    externalPort: null,
    advertisedEndpoints: [] as string[],
    publicIps: [] as string[],
    ...overrides,
  };
}

function desired(listenerUrls: string[], stored: Record<string, unknown> = {}) {
  return buildNetworkConfig({
    networkId: "11111111-1111-4111-8111-111111111111",
    deviceId: "22222222-2222-4222-8222-222222222222",
    instanceId: "33333333-3333-4333-8333-333333333333",
    hostname: "hub",
    networkName: "net",
    networkSecret: "secret",
    assignedIpv4: "10.144.144.2",
    ipv4Cidr: "10.144.144.0/24",
    stored: normalizeDesiredConfig(stored),
    listenerUrls,
  });
}

describe("effective hub listeners", () => {
  it("binds tcp and udp on the default port for a hub with no stored listeners", () => {
    expect(effectiveListenerUrls([], hub())).toEqual([
      "tcp://0.0.0.0:11010",
      "udp://0.0.0.0:11010",
    ]);
  });

  it("uses the custom listen port and keeps stored listeners", () => {
    expect(
      effectiveListenerUrls(["ring://abc"], hub({ listenPort: 12000 })),
    ).toEqual([
      "ring://abc",
      "tcp://0.0.0.0:12000",
      "udp://0.0.0.0:12000",
    ]);
  });

  it("does not add listeners for a non-hub", () => {
    expect(
      effectiveListenerUrls(["tcp://0.0.0.0:12000"], {
        isHub: false,
        listenPort: 12000,
      }),
    ).toEqual(["tcp://0.0.0.0:12000"]);
    expect(effectiveListenerUrls([], hub({ isHub: false }))).toEqual([]);
  });
});

describe("effective hub advertised endpoints", () => {
  it("builds the automatic endpoint from the public IP and external port", () => {
    expect(
      effectiveHubEndpoints(
        hub({ externalPort: 13000, listenPort: 12000 }),
        ["203.0.113.5"],
      ),
    ).toEqual(["tcp://203.0.113.5:13000"]);
  });

  it("falls back to the listen port, then to 11010", () => {
    expect(effectiveHubEndpoints(hub({ listenPort: 12000 }), ["203.0.113.5"]))
      .toEqual(["tcp://203.0.113.5:12000"]);
    expect(effectiveHubEndpoints(hub(), ["203.0.113.5"])).toEqual([
      "tcp://203.0.113.5:11010",
    ]);
  });

  it("skips private, loopback, CGNAT and link-local addresses", () => {
    const publicIps = [
      "10.0.0.10",
      "172.16.4.2",
      "172.31.255.1",
      "192.168.1.2",
      "100.64.0.1",
      "127.0.0.1",
      "169.254.1.1",
      "203.0.113.5",
    ];
    expect(normalizePublicIpv4List(publicIps)).toEqual(["203.0.113.5"]);
    expect(effectiveHubEndpoints(hub(), publicIps)).toEqual([
      "tcp://203.0.113.5:11010",
    ]);
  });

  it("de-duplicates the automatic endpoint against an extra address", () => {
    expect(
      effectiveHubEndpoints(
        hub({
          advertisedEndpoints: [
            "tcp://203.0.113.5:11010",
            "wss://hub.example.com:443",
          ],
        }),
        ["203.0.113.5"],
      ),
    ).toEqual(["tcp://203.0.113.5:11010", "wss://hub.example.com:443"]);
  });

  it("keeps extra addresses when the public IP is unknown", () => {
    expect(
      effectiveHubEndpoints(
        hub({
          advertisedEndpoints: [
            "tcp://hub.example.com:11010",
            "udp://203.0.113.9:11010",
          ],
        }),
        [],
      ),
    ).toEqual([
      "tcp://hub.example.com:11010",
      "udp://203.0.113.9:11010",
    ]);
  });

  it("drops invalid stored extras instead of breaking every push", () => {
    expect(
      effectiveHubEndpoints(
        hub({ advertisedEndpoints: ["ftp://nope.example", "wss://hub.example"] }),
        [],
      ),
    ).toEqual(["wss://hub.example"]);
  });

  it("reports a repush only when the automatic set actually changes", () => {
    const device = hub();
    expect(hubPublicIpsChanged(device, [], ["203.0.113.5"])).toBe(true);
    expect(hubPublicIpsChanged(device, ["203.0.113.5"], ["198.51.100.7"])).toBe(
      true,
    );
    expect(
      hubPublicIpsChanged(device, ["203.0.113.5", "198.51.100.7"], [
        "198.51.100.7",
        "203.0.113.5",
      ]),
    ).toBe(false);
    expect(hubPublicIpsChanged(device, [], [])).toBe(false);
    expect(
      hubPublicIpsChanged(device, [], ["10.0.0.4", "192.168.1.4"]),
    ).toBe(false);
    expect(
      hubPublicIpsChanged(hub({ isHub: false }), [], ["203.0.113.5"]),
    ).toBe(false);
  });
});

describe("hub public address hysteresis", () => {
  const A = "188.235.151.99";
  const B = "104.28.230.248";
  const C = "198.51.100.7";
  const start = Date.parse("2026-01-01T00:00:00Z");

  /** Feeds one probe at `offsetMs` and carries the state forward. */
  function step(
    confirmed: string[],
    observed: string[],
    state: HubPublicIpObservationState,
    offsetMs: number,
  ) {
    return observeHubPublicIps(
      confirmed,
      observed,
      state,
      new Date(start + offsetMs),
    );
  }

  it("adopts the first-ever address set immediately", () => {
    const result = step([], [A], {}, 0);
    expect(result.changed).toBe(true);
    expect(result.publicIps).toEqual([A]);
    expect(result.state).toEqual({});
  });

  it("adds a new address only after it has been observed for two minutes", () => {
    const first = step([A], [A, B], {}, 0);
    expect(first.changed).toBe(false);
    expect(first.publicIps).toEqual([A]);
    expect(first.state.candidates).toEqual({ [B]: new Date(start).toISOString() });

    const before = step(
      first.publicIps,
      [A, B],
      first.state,
      HUB_PUBLIC_IP_ADD_STABLE_MS - 1,
    );
    expect(before.changed).toBe(false);
    expect(before.publicIps).toEqual([A]);

    const stable = step(
      before.publicIps,
      [A, B],
      before.state,
      HUB_PUBLIC_IP_ADD_STABLE_MS,
    );
    expect(stable.changed).toBe(true);
    expect(stable.publicIps).toEqual([B, A]);
    expect(stable.state.candidates).toBeUndefined();
  });

  it("does not remove and re-add an address that keeps flapping", () => {
    // Both addresses are already advertised.
    let publicIps = [A, B];
    let state: HubPublicIpObservationState = {};
    let offset = 0;
    // Alternate "B appears / B disappears" in 5-minute blocks: never long
    // enough to pass the 30-minute removal window.
    for (let cycle = 0; cycle < 8; cycle += 1) {
      offset += 5 * 60_000;
      const withB = step(publicIps, [A, B], state, offset);
      expect(withB.changed).toBe(false);
      expect(withB.publicIps).toEqual([B, A]);
      publicIps = withB.publicIps;
      state = withB.state;

      offset += 5 * 60_000;
      const withoutB = step(publicIps, [A], state, offset);
      expect(withoutB.changed).toBe(false);
      expect(withoutB.publicIps).toEqual([B, A]);
      publicIps = withoutB.publicIps;
      state = withoutB.state;
    }
    expect(publicIps).toEqual([B, A]);
  });

  it("removes an address once it has been absent for thirty minutes", () => {
    const firstMissing = step([A, B], [A], {}, 0);
    expect(firstMissing.changed).toBe(false);
    expect(firstMissing.publicIps).toEqual([B, A]);

    const stillMissing = step(
      firstMissing.publicIps,
      [A],
      firstMissing.state,
      HUB_PUBLIC_IP_REMOVE_STABLE_MS - 1,
    );
    expect(stillMissing.changed).toBe(false);

    const removed = step(
      stillMissing.publicIps,
      [A],
      stillMissing.state,
      HUB_PUBLIC_IP_REMOVE_STABLE_MS,
    );
    expect(removed.changed).toBe(true);
    expect(removed.publicIps).toEqual([A]);
    expect(removed.state.retained).toEqual([B]);
  });

  it("propagates a real dynamic-IP move within two minutes and retires the old one", () => {
    const candidate = step([A], [C], {}, 0);
    expect(candidate.changed).toBe(false);

    const moved = step(
      candidate.publicIps,
      [C],
      candidate.state,
      HUB_PUBLIC_IP_ADD_STABLE_MS,
    );
    expect(moved.changed).toBe(true);
    expect(moved.publicIps).toEqual([A, C]);

    // The old address lingers for the removal grace period, then goes away.
    const retired = step(
      moved.publicIps,
      [C],
      moved.state,
      HUB_PUBLIC_IP_ADD_STABLE_MS + HUB_PUBLIC_IP_REMOVE_STABLE_MS,
    );
    expect(retired.changed).toBe(true);
    expect(retired.publicIps).toEqual([C]);
  });

  it("re-adds a retired address immediately and removes it only after a day", () => {
    // State after the 30-minute removal above: A is advertised, B is retired.
    const removed = { publicIps: [A], state: { retained: [B] } };

    const readded = step(removed.publicIps, [A, B], removed.state, 0);
    expect(readded.changed).toBe(true);
    // The retained branch adds it immediately, without a candidate window.
    expect(readded.publicIps).toEqual([B, A]);

    const goneAgain = step(
      readded.publicIps,
      [A],
      readded.state,
      HUB_PUBLIC_IP_REMOVE_STABLE_MS,
    );
    expect(goneAgain.changed).toBe(false);
    const stillThere = step(
      goneAgain.publicIps,
      [A],
      goneAgain.state,
      HUB_PUBLIC_IP_REMOVE_STABLE_MS * 10,
    );
    // A long-period flap does not restart the network again...
    expect(stillThere.changed).toBe(false);
    expect(stillThere.publicIps).toEqual([B, A]);
    // ...but a dead address still goes away after a day of absence.
    const dead = step(
      stillThere.publicIps,
      [A],
      stillThere.state,
      HUB_PUBLIC_IP_REMOVE_STABLE_MS + HUB_PUBLIC_IP_RETAINED_REMOVE_STABLE_MS,
    );
    expect(dead.changed).toBe(true);
    expect(dead.publicIps).toEqual([A]);
  });

  it("keeps the stored set when STUN reports nothing", () => {
    const result = step([A], [], {}, 0);
    expect(result.changed).toBe(false);
    expect(result.publicIps).toEqual([A]);
  });
});

describe("hub listeners in the compiled config", () => {
  it("adds the effective listeners to a hub config", () => {
    const config = desired(effectiveListenerUrls([], hub()));
    expect(config.listenerUrls).toEqual([
      "tcp://0.0.0.0:11010",
      "udp://0.0.0.0:11010",
    ]);
  });

  it("treats a missing hub listener as drift", () => {
    const wanted = desired([
      "tcp://0.0.0.0:11010",
      "udp://0.0.0.0:11010",
    ]);
    expect(configMatchesDesired({ ...wanted, listenerUrls: [] }, wanted)).toBe(
      false,
    );
    expect(
      configMatchesDesired(
        {
          ...wanted,
          listenerUrls: [
            "ring://instance",
            "tcp://0.0.0.0:11010/",
            "udp://0.0.0.0:11010",
          ],
        },
        wanted,
      ),
    ).toBe(true);
  });
});
