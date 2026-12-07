import { describe, expect, it } from "vitest";

import {
  EASYTIER_DEFAULT_SETTINGS,
  effectiveDesiredConfig,
  effectiveP2pOnly,
  featureSupportFor,
  networkDefaults,
  normalizeDesiredConfig,
  overridesFor,
  readNetworkOverrides,
  resolveNetworkSettings,
  settingsFromConfig,
  versionAtLeast,
} from "@easyplane/server";

const network = (defaultConfig: Record<string, unknown> = {}, p2pOnly = false) => ({
  defaultConfig,
  p2pOnly,
});

describe("network settings resolution", () => {
  it("uses EasyTier defaults when the network has none", () => {
    expect(networkDefaults(network())).toEqual(EASYTIER_DEFAULT_SETTINGS);
  });

  it("applies explicit network values over the defaults", () => {
    expect(
      networkDefaults(network({ mtu: 1400, relayData: false, noTun: true }, true)),
    ).toMatchObject({ mtu: 1400, relayData: false, noTun: true, p2pOnly: true });
  });

  it("only stores overrides that differ from the network default", () => {
    const defaults = networkDefaults(network({ mtu: 1400 }));
    expect(
      overridesFor({ ...defaults, mtu: 1400, latencyFirst: true }, defaults),
    ).toEqual({ latencyFirst: true });
  });

  it("prefers a device override over an explicit network default", () => {
    const resolved = resolveNetworkSettings(network({ mtu: 1400 }), { mtu: 1280 });
    expect(resolved.mtu).toBe(1280);
  });

  it("keeps a revision value until the network sets that default", () => {
    const stored = normalizeDesiredConfig({ mtu: 1300 });
    expect(effectiveDesiredConfig(stored, network(), {}).mtu).toBe(1300);
    expect(
      effectiveDesiredConfig(stored, network({ mtu: 1400 }), {}).mtu,
    ).toBe(1400);
  });

  it("applies each new field from the network and the override", () => {
    const stored = normalizeDesiredConfig({});
    const resolved = effectiveDesiredConfig(
      stored,
      network({
        latencyFirst: true,
        disableP2p: true,
        relayData: false,
        dataCompressAlgo: "zstd",
        noTun: true,
      }),
      {},
    );
    expect(resolved).toMatchObject({
      latencyFirst: true,
      disableP2p: true,
      relayData: false,
      dataCompressAlgo: "zstd",
      noTun: true,
    });
    const overridden = effectiveDesiredConfig(
      stored,
      network({ relayData: false }),
      { relayData: true, latencyFirst: true },
    );
    expect(overridden.relayData).toBe(true);
    expect(overridden.latencyFirst).toBe(true);
  });

  it("resolves p2p-only from the network column plus the device override", () => {
    expect(effectiveP2pOnly(network({}, true), {})).toBe(true);
    expect(effectiveP2pOnly(network({}, true), { p2pOnly: false })).toBe(false);
    expect(effectiveP2pOnly(network({}, false), { p2pOnly: true })).toBe(true);
  });

  it("never throws on a garbled stored overrides row", () => {
    expect(readNetworkOverrides({ mtu: "huge", relayData: true, junk: 1 })).toEqual({
      relayData: true,
    });
  });

  it("derives display settings from the effective config", () => {
    const config = normalizeDesiredConfig({ mtu: 1200, relayData: false });
    expect(settingsFromConfig(config, network({}, true), {})).toMatchObject({
      mtu: 1200,
      relayData: false,
      p2pOnly: true,
    });
  });
});

describe("client version gating", () => {
  it("compares semantic versions, including build suffixes", () => {
    expect(versionAtLeast("2.6.4-8428a89d", "2.6.4")).toBe(true);
    expect(versionAtLeast("2.6.3", "2.6.4")).toBe(false);
    expect(versionAtLeast("2.7.1", "2.7.0")).toBe(true);
    expect(versionAtLeast("garbage", "2.7.0")).toBe(true);
  });

  it("only enables compression for 2.7+ clients", () => {
    expect(featureSupportFor("2.6.4-8428a89d").compression).toBe(false);
    expect(featureSupportFor("2.7.1").compression).toBe(true);
    // An unknown version is more likely an old build than a new one.
    expect(featureSupportFor("").compression).toBe(false);
    expect(featureSupportFor("2.6.4").relayData).toBe(true);
  });
});
