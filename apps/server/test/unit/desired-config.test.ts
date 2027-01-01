import { describe, expect, it } from "vitest";

import {
  ALL_FEATURES_SUPPORTED,
  UnknownTokenRateLimiter,
  buildNetworkConfig,
  configMatchesDesired,
  describeConfigMismatch,
  normalizeDesiredConfig,
} from "@easyplane/server";

function desired(overrides: Record<string, unknown> = {}) {
  return buildNetworkConfig({
    networkId: "11111111-1111-4111-8111-111111111111",
    deviceId: "22222222-2222-4222-8222-222222222222",
    instanceId: "33333333-3333-4333-8333-333333333333",
    hostname: "node-a",
    networkName: "net",
    networkSecret: "secret",
    assignedIpv4: "10.144.144.2",
    ipv4Cidr: "10.144.144.0/24",
    stored: normalizeDesiredConfig({ ...overrides }),
  });
}

describe("config comparison", () => {
  it("matches the config a normalising client reports back", () => {
    const wanted = desired();
    const remote = {
      ...wanted,
      // EasyTier normalises Standalone to Manual and fills build defaults.
      networkingMethod: 1,
      instanceId: undefined,
    };
    expect(configMatchesDesired(remote, wanted)).toBe(true);
  });

  it("detects a different network name, secret or hostname", () => {
    const wanted = desired();
    expect(configMatchesDesired({ ...wanted, networkName: "other" }, wanted)).toBe(false);
    expect(configMatchesDesired({ ...wanted, networkSecret: "other" }, wanted)).toBe(false);
    expect(configMatchesDesired({ ...wanted, hostname: "other" }, wanted)).toBe(false);
  });

  // Measured: 2.6.4 leaves out a name equal to the machine's own, and both
  // 2.6.4 and 2.7.2 cut it at 32 characters. Either one repushed forever.
  it("accepts a hostname the client omits or cuts at 32 characters", () => {
    const wanted = { ...desired(), hostname: "node-a-with-a-name-over-32-characters" };
    expect(configMatchesDesired({ ...wanted, hostname: undefined }, wanted)).toBe(true);
    const cut = { ...wanted, hostname: "node-a-with-a-name-over-32-chara" };
    expect(configMatchesDesired(cut, wanted)).toBe(true);
    expect(describeConfigMismatch(cut, wanted)).toEqual([]);
    expect(
      configMatchesDesired({ ...wanted, hostname: "node-a-with-another-name" }, wanted),
    ).toBe(false);
  });

  it("compares the IPv4 address semantically", () => {
    const wanted = desired();
    expect(
      configMatchesDesired({ ...wanted, virtualIpv4: "10.144.144.99" }, wanted),
    ).toBe(false);
    expect(
      configMatchesDesired({ ...wanted, virtualIpv4: "10.144.144.2" }, wanted),
    ).toBe(true);
  });

  it("detects option and peer drift", () => {
    const wanted = desired({ peerUrls: ["tcp://peer:11010"] });
    expect(configMatchesDesired({ ...wanted, noTun: true }, wanted)).toBe(false);
    expect(configMatchesDesired({ ...wanted, peerUrls: [] }, wanted)).toBe(false);
    expect(
      configMatchesDesired({ ...wanted, peerUrls: ["tcp://peer:11010"] }, wanted),
    ).toBe(true);
  });

  it("does not compare fields the client is entitled to rewrite", () => {
    const wanted = desired({ dhcp: false });
    expect(
      configMatchesDesired(
        { ...wanted, listenerUrls: ["ring://x"], bindDevice: true },
        wanted,
      ),
    ).toBe(true);
  });

  it("compares MTU with EasyTier's 1380 build default", () => {
    const wanted = desired({ mtu: 1400 });
    expect(configMatchesDesired({ ...wanted, mtu: 1380 }, wanted)).toBe(false);
    expect(configMatchesDesired({ ...wanted, mtu: undefined }, wanted)).toBe(false);
    expect(configMatchesDesired({ ...wanted, mtu: 1400 }, wanted)).toBe(true);
  });

  it("compares the P2P mode, relaying and compression", () => {
    const wanted = desired({
      disableP2p: true,
      latencyFirst: true,
      relayData: false,
      dataCompressAlgo: "zstd",
    });
    expect(
      configMatchesDesired(
        { ...wanted, disableP2p: false, latencyFirst: false },
        wanted,
      ),
    ).toBe(false);
    expect(configMatchesDesired({ ...wanted, disableRelayData: false }, wanted)).toBe(
      false,
    );
    expect(
      configMatchesDesired(
        { ...wanted, dataCompressAlgo: undefined },
        wanted,
      ),
    ).toBe(false);
  });

  it("compares SOCKS5 and port forwards as behaviour, not order", () => {
    const forward = {
      proto: "tcp",
      bindIp: "0.0.0.0",
      bindPort: 8080,
      dstIp: "192.168.1.10",
      dstPort: 80,
    };
    const wanted = desired({
      socks5Enabled: true,
      socks5Port: 1080,
      portForwards: [forward],
    });
    expect(
      configMatchesDesired(
        { ...wanted, enableSocks5: true, socks5Port: 1080 },
        wanted,
      ),
    ).toBe(true);
    expect(
      configMatchesDesired({ ...wanted, enableSocks5: false }, wanted),
    ).toBe(false);
    expect(
      configMatchesDesired({ ...wanted, socks5Port: 1081 }, wanted),
    ).toBe(false);
    expect(
      configMatchesDesired(
        {
          ...wanted,
          portForwards: [
            { ...forward, label: "panel-only" } as unknown as typeof forward,
          ],
        },
        wanted,
      ),
    ).toBe(true);
    expect(configMatchesDesired({ ...wanted, portForwards: [] }, wanted)).toBe(false);
  });

  it("ignores a field the client cannot report back", () => {
    const wanted = desired({
      dataCompressAlgo: "zstd",
      socks5Enabled: true,
      socks5Port: 1080,
      portForwards: [
        {
          proto: "udp",
          bindIp: "0.0.0.0",
          bindPort: 5353,
          dstIp: "192.168.1.20",
          dstPort: 53,
        },
      ],
    });
    const remote = {
      ...wanted,
      dataCompressAlgo: undefined,
      enableSocks5: false,
      socks5Port: undefined,
      portForwards: [],
    };
    expect(
      configMatchesDesired(remote, wanted, {
        ...ALL_FEATURES_SUPPORTED,
        compression: false,
        portForwards: false,
        socks5: false,
      }),
    ).toBe(true);
    expect(configMatchesDesired(remote, wanted)).toBe(false);
  });

  it("pushes proxyForwardBySystem off by default and detects drift", () => {
    const off = desired();
    expect(off.proxyForwardBySystem).toBe(false);
    expect(configMatchesDesired({ ...off }, off)).toBe(true);
    // An old client that never knew field 35 reports it absent: absent
    // coerces to the default, so no repush loop and no version gate.
    const { proxyForwardBySystem: _dropped, ...withoutFlag } = off;
    expect(configMatchesDesired(withoutFlag, off)).toBe(true);
    const on = desired({ proxyForwardBySystem: true });
    expect(on.proxyForwardBySystem).toBe(true);
    expect(configMatchesDesired({ ...on }, on)).toBe(true);
    expect(configMatchesDesired({ ...off }, on)).toBe(false);
    expect(configMatchesDesired({ ...on }, off)).toBe(false);
    expect(
      describeConfigMismatch({ ...off }, on).some((reason) =>
        reason.includes("proxyForwardBySystem"),
      ),
    ).toBe(true);
  });
});

describe("unknown token rate limiter", () => {
  it("allows up to the limit per window and then cuts off", () => {
    const limiter = new UnknownTokenRateLimiter(3);
    const now = 1_000_000;
    expect(limiter.record("1.2.3.4", now)).toBe(true);
    expect(limiter.record("1.2.3.4", now + 1)).toBe(true);
    expect(limiter.record("1.2.3.4", now + 2)).toBe(true);
    expect(limiter.record("1.2.3.4", now + 3)).toBe(false);
    // Another source is unaffected.
    expect(limiter.record("5.6.7.8", now + 4)).toBe(true);
    // The window slides.
    expect(limiter.record("1.2.3.4", now + 61_000)).toBe(true);
  });
});
