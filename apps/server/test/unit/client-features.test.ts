import { describe, expect, it } from "vitest";

import { web } from "@easyplane/proto";
import {
  buildNetworkConfig,
  configMatchesDesired,
  derpIdentityProblem,
  featureStatus,
  featureSupportFor,
  networkFeatures,
  normalizeDesiredConfig,
  validateDerpUrl,
  versionAtLeast,
  type ClientFeature,
} from "@easyplane/server";

import { registerWebServerService } from "../../src/control/web-server-service.js";
import type { RpcSession } from "../../src/rpc/session.js";

const bits = { portForwardComments: true };

describe("client feature registry", () => {
  it.each<[ClientFeature, string, string]>([
    ["relayData", "2.6.3", "2.6.4"],
    ["compression", "2.6.4-8428a89d", "2.7.0"],
    ["instanceErrors", "2.6.4", "2.7.0-nightly.1"],
    ["wireguardClients", "2.6.4", "2.7.0"],
    ["dnsDomain", "2.7.0", "2.7.1"],
    ["portForwardComments", "2.7.1", "2.7.2"],
    ["derp", "2.7.1", "2.7.2-2d5d1c9e"],
  ])("%s starts exactly at its first release", (feature, before, since) => {
    expect(
      featureStatus({ easytierVersion: before, clientCapabilities: bits }, feature),
    ).toMatchObject({ status: "unsupported", reason: "version_too_old" });
    expect(
      featureStatus({ easytierVersion: since, clientCapabilities: bits }, feature),
    ).toMatchObject({ status: "supported", reason: null });
    expect(featureStatus({ easytierVersion: "3.0.0", clientCapabilities: bits }, feature).status).toBe(
      "supported",
    );
  });

  it("treats an unreported version as unknown, never as supported", () => {
    for (const easytierVersion of ["", "OpenWrt", null]) {
      expect(featureStatus({ easytierVersion }, "derp")).toEqual({
        status: "unknown",
        requiredVersion: "2.7.2",
        reason: "version_unknown",
      });
      expect(Object.values(featureSupportFor({ easytierVersion }))).not.toContain(true);
      expect(versionAtLeast(easytierVersion, "2.0.0")).toBe(false);
    }
  });

  it("needs the capability bit on top of the version", () => {
    const status = (clientCapabilities: typeof bits | null) =>
      featureStatus({ easytierVersion: "2.7.2", clientCapabilities }, "portForwardComments");
    expect(status(null)).toMatchObject({ status: "unknown", reason: "capability_unknown" });
    expect(status({ portForwardComments: false })).toMatchObject({
      status: "unsupported",
      reason: "capability_missing",
    });
  });

  it("names the devices that block a feature for a network", () => {
    const device = (id: string, easytierVersion: string) => ({
      id,
      hostname: `host-${id}`,
      dnsName: null,
      easytierVersion,
    });
    const derp = networkFeatures([
      device("a", "2.7.2"),
      device("b", "2.6.4"),
      device("c", ""),
    ]).find((entry) => entry.feature === "derp");
    expect(derp).toEqual({
      feature: "derp",
      available: false,
      requiredVersion: "2.7.2",
      blockedBy: [
        { deviceId: "b", hostname: "host-b", version: "2.6.4", status: "unsupported" },
        { deviceId: "c", hostname: "host-c", version: "", status: "unknown" },
      ],
    });
  });
});

describe("version-gated config fields", () => {
  const build = (easytierVersion: string, magicDnsZone = "home.lan.") =>
    buildNetworkConfig({
      networkId: "n",
      deviceId: "d",
      instanceId: "33333333-3333-4333-8333-333333333333",
      hostname: "node",
      networkName: "net",
      networkSecret: "secret",
      assignedIpv4: "10.0.0.2",
      ipv4Cidr: "10.0.0.0/24",
      magicDnsEnabled: true,
      magicDnsZone,
      support: featureSupportFor({ easytierVersion, clientCapabilities: bits }),
      stored: normalizeDesiredConfig({
        portForwards: [
          {
            proto: "tcp",
            bindIp: "0.0.0.0",
            bindPort: 80,
            dstIp: "10.0.0.3",
            dstPort: 80,
            label: "NAS",
          },
        ],
      }),
    });

  it("sends the DNS domain and comments only to clients that know them", () => {
    expect(build("2.7.2").dns).toEqual({ domain: "home.lan." });
    expect(build("2.7.2").portForwards[0]?.comment).toBe("NAS");
    expect(build("2.6.4").dns).toBeUndefined();
    expect(build("2.6.4").portForwards[0]).not.toHaveProperty("comment");
  });

  it("compares the DNS domain only where it was sent, and comments never", () => {
    const current = featureSupportFor({ easytierVersion: "2.7.2", clientCapabilities: bits });
    const old = featureSupportFor({ easytierVersion: "2.6.4" });
    const desired = build("2.7.2");
    const without = { ...desired, dns: undefined };
    expect(configMatchesDesired({ ...desired, dns: { domain: "HOME.lan" } }, desired, current)).toBe(true);
    expect(configMatchesDesired(without, desired, current)).toBe(false);
    expect(configMatchesDesired(without, desired, old)).toBe(true);
    // An upgraded panel must not repush everyone for the default domain.
    const standard = build("2.7.2", "et.net.");
    expect(configMatchesDesired({ ...standard, dns: undefined }, standard, current)).toBe(true);
    expect(
      configMatchesDesired(
        {
          ...desired,
          portForwards: desired.portForwards.map((entry) => ({ ...entry, comment: "x" })),
        },
        desired,
        current,
      ),
    ).toBe(true);
  });
});

describe("DERP input rules", () => {
  it("accepts only derp://host[:port]", () => {
    expect(validateDerpUrl(" derp://Relay.example.com:443/ ")).toBe("derp://relay.example.com");
    expect(validateDerpUrl("derp://[2001:db8::1]:8443")).toBe("derp://[2001:db8::1]:8443");
    for (const url of [
      "https://relay.example.com",
      "derp://",
      "derp://relay.example.com:0",
      "derp://relay.example.com/path",
      "derp://relay.example.com?region=1",
      "derp://user@relay.example.com",
      "derp://relay example.com",
    ]) {
      expect(() => validateDerpUrl(url), url).toThrow();
    }
  });

  it("follows the upstream network name and secret rules", () => {
    const secret = "abcdefgh12345678";
    expect(derpIdentityProblem("private-mesh", secret)).toBeNull();
    expect(derpIdentityProblem("private-mesh", "éééééééÉ")).toBeNull();
    for (const name of ["ab", "Mesh", " \t", "n".repeat(65)]) {
      expect(derpIdentityProblem(name, secret), name).toBe("network_name");
    }
    for (const weak of ["", "abc123", "abcdefghijklmnop", " ".repeat(20)]) {
      expect(derpIdentityProblem("private-mesh", weak), weak).toBe("network_secret");
    }
  });
});

describe("heartbeat policy", () => {
  it("is sent only to clients that support it", async () => {
    const handlers: Array<(body: Uint8Array) => Promise<Uint8Array>> = [];
    registerWebServerService(
      {
        register: (_service: unknown, _method: unknown, handler: never) => handlers.push(handler),
      } as unknown as RpcSession,
      { supportEncryption: true, heartbeatIntervalMs: 3_500, onHeartbeat: () => undefined },
    );
    const respond = async (supportHeartbeatPolicy: boolean) =>
      web.HeartbeatResponse.decode(
        await handlers[0]!(
          web.HeartbeatRequest.encode({
            ...web.HeartbeatRequest.decode(new Uint8Array()),
            supportHeartbeatPolicy,
          }).finish(),
        ),
      ).heartbeatIntervalMs;
    expect(await respond(true)).toBe(3_500);
    expect(await respond(false)).toBeUndefined();
  });
});
