import { z } from "zod";

import type { Device, Network } from "../db/schema.js";
import {
  ALL_FEATURES_SUPPORTED,
  compressionAlgoSchema,
  normalizeDesiredConfig,
  type CompressionAlgo,
  type DesiredConfig,
  type ConfigFeatureSupport,
} from "./desired-config.js";

/**
 * EasyTier settings that can be set as a network default and overridden per
 * device. Everything else in `DesiredConfig` is device identity or compiled
 * state (ACL, peers, routes, exit nodes) and must not be inherited.
 */
export interface NetworkSettings {
  /** TUN MTU; EasyTier's build default is 1380. */
  mtu: number;
  /** Prefer the lowest-latency path (`latency_first`). */
  latencyFirst: boolean;
  /** Only send to peers with a direct connection, never through a relay. */
  p2pOnly: boolean;
  /** Do not build direct connections; use relays only (`disable_p2p`). */
  disableP2p: boolean;
  /** Forward other devices' overlay traffic (`disable_relay_data` inverted). */
  relayData: boolean;
  /** Compress overlay payloads (`data_compress_algo`). */
  dataCompressAlgo: CompressionAlgo;
  /** Run without a TUN interface; proxy and relay only (`no_tun`). */
  noTun: boolean;
  /**
   * Forward proxy/exit traffic through the OS stack instead of userspace
   * (`proxy_forward_by_system`). Only takes effect with a TUN device.
   */
  proxyForwardBySystem: boolean;
}

export const NETWORK_SETTING_FIELDS = [
  "mtu",
  "latencyFirst",
  "p2pOnly",
  "disableP2p",
  "relayData",
  "dataCompressAlgo",
  "noTun",
  "proxyForwardBySystem",
] as const satisfies ReadonlyArray<keyof NetworkSettings>;

export type NetworkSettingField = (typeof NETWORK_SETTING_FIELDS)[number];

/** EasyTier's own defaults, used when the network never overrode them. */
export const EASYTIER_DEFAULT_SETTINGS: NetworkSettings = {
  mtu: 1380,
  latencyFirst: false,
  p2pOnly: false,
  disableP2p: false,
  relayData: true,
  dataCompressAlgo: "none",
  noTun: false,
  proxyForwardBySystem: false,
};

/** A complete set of device settings (the request body of the device page). */
export const networkSettingsSchema = z
  .object({
    mtu: z.number().int().min(576).max(9000),
    latencyFirst: z.boolean(),
    p2pOnly: z.boolean(),
    disableP2p: z.boolean(),
    relayData: z.boolean(),
    dataCompressAlgo: compressionAlgoSchema,
    noTun: z.boolean(),
    proxyForwardBySystem: z.boolean(),
  })
  .strict()
  .refine(
    (value) => !(value.p2pOnly && value.disableP2p),
    "direct-only and relay-only cannot both be on",
  );

/**
 * What a network default may contain. Everything else in `DesiredConfig` is
 * device identity (`hostname`, `virtualIpv4`, `dhcp`, `networkLength`)
 * or compiled/requested per-device state (`proxyCidrs`,
 * `routes`, `acceptRoutes`, `exitNodes`, `portForwards`, SOCKS5) and must never
 * be inherited by another device.
 *
 * `peerUrls` is kept only because network creation/import still seeds the peer
 * list from it; pushing compiles peers from `network_peers` instead.
 */
export const NETWORK_DEFAULT_FIELDS = [
  "networkingMethod",
  "peerUrls",
  "publicServerUrl",
  "relayNetworkWhitelist",
  "listenerUrls",
  "mtu",
  "latencyFirst",
  "disableP2p",
  "relayData",
  "dataCompressAlgo",
  "noTun",
  "proxyForwardBySystem",
] as const satisfies ReadonlyArray<keyof DesiredConfig>;

export type SanitizedNetworkDefaults = Record<string, unknown> & {
  networkingMethod: NonNullable<DesiredConfig["networkingMethod"]>;
  peerUrls: string[];
  publicServerUrl: string;
  relayNetworkWhitelist: string[];
  listenerUrls: string[];
};

/**
 * Keeps only the fields that are safe to inherit, dropping device identity and
 * compiled state an older build (or an imported config) may have stored.
 * Garbled input never throws: a bad network row must not break a push.
 */
export function sanitizeNetworkDefaults(
  input: Record<string, unknown> | null | undefined,
): SanitizedNetworkDefaults {
  const raw =
    input && typeof input === "object" && !Array.isArray(input) ? input : {};
  return {
    networkingMethod:
      raw.networkingMethod === "publicServer" ||
      raw.networkingMethod === "manual" ||
      raw.networkingMethod === "standalone"
        ? raw.networkingMethod
        : "standalone",
    peerUrls: stringList(raw.peerUrls),
    publicServerUrl:
      typeof raw.publicServerUrl === "string" ? raw.publicServerUrl : "",
    relayNetworkWhitelist: stringList(raw.relayNetworkWhitelist),
    listenerUrls: stringList(raw.listenerUrls),
    ...explicitNetworkSettings(raw),
  };
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

/**
 * The config a device starts from when it has no revision yet: the sanitized
 * network defaults plus caller fallbacks. Identity fields can never leak in.
 */
export function networkBaseConfig(
  network: { defaultConfig: Record<string, unknown> | null | undefined },
  fallbacks: Partial<DesiredConfig> = {},
): DesiredConfig {
  return normalizeDesiredConfig(sanitizeNetworkDefaults(network.defaultConfig), fallbacks);
}

/** `null` means "go back to the network default". */
export const networkSettingsPatchSchema = z
  .object({
    mtu: z.number().int().min(576).max(9000).nullable().optional(),
    latencyFirst: z.boolean().nullable().optional(),
    p2pOnly: z.boolean().nullable().optional(),
    disableP2p: z.boolean().nullable().optional(),
    relayData: z.boolean().nullable().optional(),
    dataCompressAlgo: compressionAlgoSchema.nullable().optional(),
    noTun: z.boolean().nullable().optional(),
    proxyForwardBySystem: z.boolean().nullable().optional(),
  })
  .strict();

/** Stored per-device overrides: only fields that differ from the default. */
export const networkOverridesSchema = z
  .object({
    mtu: z.number().int().min(576).max(9000).optional(),
    latencyFirst: z.boolean().optional(),
    p2pOnly: z.boolean().optional(),
    disableP2p: z.boolean().optional(),
    relayData: z.boolean().optional(),
    dataCompressAlgo: compressionAlgoSchema.optional(),
    noTun: z.boolean().optional(),
    proxyForwardBySystem: z.boolean().optional(),
  })
  .strict();

export type NetworkOverrides = z.infer<typeof networkOverridesSchema>;

/**
 * Reads only the settings the network actually stored. A revision or a
 * pre-existing network may legitimately lack a field; it must fall back to the
 * device's stored revision value, not to a hard-coded default, or an old raw
 * revision would be silently rewritten.
 */
export function explicitNetworkSettings(
  defaultConfig: Record<string, unknown> | null | undefined,
): NetworkOverrides {
  const raw =
    defaultConfig && typeof defaultConfig === "object" ? defaultConfig : {};
  const result: NetworkOverrides = {};
  for (const field of NETWORK_SETTING_FIELDS) {
    if (field === "p2pOnly") continue;
    const value = raw[field];
    if (field === "mtu") {
      if (typeof value === "number" && Number.isInteger(value) && value >= 576 && value <= 9000) {
        result.mtu = value;
      }
      continue;
    }
    if (field === "dataCompressAlgo") {
      const parsed = compressionAlgoSchema.safeParse(value);
      if (parsed.success) result.dataCompressAlgo = parsed.data;
      continue;
    }
    if (typeof value === "boolean") {
      result[field] = value;
    }
  }
  return result;
}

/** Effective network defaults: explicit values, otherwise EasyTier defaults. */
export function networkDefaults(network: {
  defaultConfig: Record<string, unknown> | null | undefined;
  p2pOnly: boolean;
}): NetworkSettings {
  const explicit = explicitNetworkSettings(network.defaultConfig);
  return {
    ...EASYTIER_DEFAULT_SETTINGS,
    ...explicit,
    p2pOnly: network.p2pOnly ?? explicit.p2pOnly ?? false,
  };
}

function parseOverrides(value: unknown): NetworkOverrides {
  if (!value || typeof value !== "object") return {};
  const parsed = networkOverridesSchema.safeParse(value);
  if (parsed.success) return parsed.data;
  // A row written by an older build must never break a push: keep the keys we
  // recognise and drop the rest.
  const result: NetworkOverrides = {};
  for (const field of NETWORK_SETTING_FIELDS) {
    const entry = (value as Record<string, unknown>)[field];
    if (entry === undefined || entry === null) continue;
    if (field === "mtu" && typeof entry === "number") {
      if (Number.isInteger(entry) && entry >= 576 && entry <= 9000) result.mtu = entry;
    } else if (field === "dataCompressAlgo") {
      const parsedAlgo = compressionAlgoSchema.safeParse(entry);
      if (parsedAlgo.success) result.dataCompressAlgo = parsedAlgo.data;
    } else if (typeof entry === "boolean") {
      (result as Record<string, unknown>)[field] = entry;
    }
  }
  return result;
}

/** Safely reads a stored overrides object (legacy/garbled rows never throw). */
export function readNetworkOverrides(value: unknown): NetworkOverrides {
  return parseOverrides(value);
}

/** The device's effective settings, defaults plus its overrides. */
export function resolveNetworkSettings(
  network: { defaultConfig: Record<string, unknown> | null | undefined; p2pOnly: boolean },
  overridesInput: unknown,
): NetworkSettings {
  return { ...networkDefaults(network), ...parseOverrides(overridesInput) };
}

/** Stored overrides: only the fields that differ from the network default. */
export function overridesFor(
  settings: NetworkSettings,
  defaults: NetworkSettings,
): NetworkOverrides {
  const result: NetworkOverrides = {};
  for (const field of NETWORK_SETTING_FIELDS) {
    if (settings[field] !== defaults[field]) {
      (result as Record<string, unknown>)[field] = settings[field];
    }
  }
  return result;
}

/**
 * Applies network defaults and device overrides to a stored revision.
 *
 * The priority is: device override, then an explicitly configured network
 * default, then the value already in the revision, then EasyTier's default.
 * Keeping the revision in the chain is what lets a raw revision (or a pre-
 * existing one) keep its MTU until the network actually sets a default.
 */
export function effectiveDesiredConfig(
  raw: unknown,
  network: {
    defaultConfig: Record<string, unknown> | null | undefined;
    p2pOnly: boolean;
  },
  overridesInput: unknown,
  fallbacks: Partial<DesiredConfig> = {},
): DesiredConfig {
  const base = normalizeDesiredConfig(raw, fallbacks);
  const explicit = explicitNetworkSettings(network.defaultConfig);
  const overrides = parseOverrides(overridesInput);
  return {
    ...base,
    mtu: overrides.mtu ?? explicit.mtu ?? base.mtu ?? EASYTIER_DEFAULT_SETTINGS.mtu,
    latencyFirst:
      overrides.latencyFirst ??
      explicit.latencyFirst ??
      base.latencyFirst ??
      EASYTIER_DEFAULT_SETTINGS.latencyFirst,
    disableP2p: overrides.disableP2p ?? explicit.disableP2p ?? base.disableP2p,
    relayData:
      overrides.relayData ??
      explicit.relayData ??
      base.relayData ??
      EASYTIER_DEFAULT_SETTINGS.relayData,
    dataCompressAlgo:
      overrides.dataCompressAlgo ??
      explicit.dataCompressAlgo ??
      base.dataCompressAlgo ??
      EASYTIER_DEFAULT_SETTINGS.dataCompressAlgo,
    noTun:
      overrides.noTun ??
      explicit.noTun ??
      base.noTun ??
      EASYTIER_DEFAULT_SETTINGS.noTun,
    proxyForwardBySystem:
      overrides.proxyForwardBySystem ??
      explicit.proxyForwardBySystem ??
      base.proxyForwardBySystem ??
      EASYTIER_DEFAULT_SETTINGS.proxyForwardBySystem,
  };
}

/** `p2p_only` is not revision content: it lives on the network plus overrides. */
export function effectiveP2pOnly(
  network: { p2pOnly: boolean },
  overridesInput: unknown,
): boolean {
  return parseOverrides(overridesInput).p2pOnly ?? network.p2pOnly;
}

/** Effective settings for display, derived from a resolved config. */
export function settingsFromConfig(
  config: DesiredConfig,
  network: { defaultConfig: Record<string, unknown> | null | undefined; p2pOnly: boolean },
  overridesInput: unknown,
): NetworkSettings {
  return {
    mtu: config.mtu ?? EASYTIER_DEFAULT_SETTINGS.mtu,
    latencyFirst: config.latencyFirst ?? EASYTIER_DEFAULT_SETTINGS.latencyFirst,
    p2pOnly: effectiveP2pOnly(network, overridesInput),
    disableP2p: config.disableP2p ?? EASYTIER_DEFAULT_SETTINGS.disableP2p,
    relayData: config.relayData ?? EASYTIER_DEFAULT_SETTINGS.relayData,
    dataCompressAlgo:
      config.dataCompressAlgo ?? EASYTIER_DEFAULT_SETTINGS.dataCompressAlgo,
    noTun: config.noTun ?? EASYTIER_DEFAULT_SETTINGS.noTun,
    proxyForwardBySystem:
      config.proxyForwardBySystem ??
      EASYTIER_DEFAULT_SETTINGS.proxyForwardBySystem,
  };
}

/** Writes a complete settings set into a revision config. */
export function applySettings(
  config: DesiredConfig,
  settings: NetworkSettings,
): DesiredConfig {
  return {
    ...config,
    mtu: settings.mtu,
    latencyFirst: settings.latencyFirst,
    disableP2p: settings.disableP2p,
    relayData: settings.relayData,
    dataCompressAlgo: settings.dataCompressAlgo,
    noTun: settings.noTun,
    proxyForwardBySystem: settings.proxyForwardBySystem,
  };
}

/** Settings a device page reads for one device; never includes secrets. */
export function deviceSettingsView(
  device: Pick<Device, "id" | "isHub" | "listenPort" | "networkOverrides">,
  network: Pick<Network, "defaultConfig" | "p2pOnly">,
  config: DesiredConfig,
): NetworkSettings {
  return settingsFromConfig(config, network, device.networkOverrides);
}

// ---------------------------------------------------------------------------
// Client-version gating
// ---------------------------------------------------------------------------

/**
 * Fields whose report was added over time. A field the client cannot report
 * back is neither pushed nor compared, otherwise every heartbeat would see a
 * mismatch and repush forever. Production runs 2.6.4 (no compression report)
 * and 2.7.1 clients.
 */
const FEATURE_MIN_VERSION: Record<keyof ConfigFeatureSupport, string> = {
  relayData: "2.6.4",
  compression: "2.7.0",
  portForwards: "2.6.0",
  socks5: "2.6.0",
};

function parseVersion(version: string): [number, number, number] | null {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** True when `version` is at least `minimum`; unparsable versions fail open. */
export function versionAtLeast(
  version: string | null | undefined,
  minimum: string,
): boolean {
  if (!version) return true;
  const parsed = parseVersion(version);
  const target = parseVersion(minimum);
  if (!parsed || !target) return true;
  for (let index = 0; index < 3; index += 1) {
    if (parsed[index]! > target[index]!) return true;
    if (parsed[index]! < target[index]!) return false;
  }
  return true;
}

/**
 * What a client build can round-trip. An unknown version fails open for old
 * flags, but compression is disabled: a garbled version is far more likely to
 * be an old build that never reported the field than a new one.
 */
export function featureSupportFor(
  version: string | null | undefined,
): ConfigFeatureSupport {
  if (!version || !parseVersion(version)) {
    return { ...ALL_FEATURES_SUPPORTED, compression: false };
  }
  return {
    relayData: versionAtLeast(version, FEATURE_MIN_VERSION.relayData),
    compression: versionAtLeast(version, FEATURE_MIN_VERSION.compression),
    portForwards: versionAtLeast(version, FEATURE_MIN_VERSION.portForwards),
    socks5: versionAtLeast(version, FEATURE_MIN_VERSION.socks5),
  };
}
