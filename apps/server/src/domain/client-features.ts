/**
 * The one registry of EasyTier features that depend on the client build.
 *
 * Everything version-dependent asks here: the push path (what may be sent and
 * compared), the API (what the UI can offer) and the DERP guard. A field the
 * client cannot handle is neither pushed nor compared, otherwise every
 * heartbeat would see a mismatch and repush forever.
 */
import { parseEasyTierVersion, compareEasyTierVersions } from "./wireguard.js";

export const CLIENT_FEATURES = [
  /** `disable_relay_data` is applied and reported back. */
  "relayData",
  /** `data_compress_algo` is reported back. */
  "compression",
  "portForwards",
  "socks5",
  /** `dns.domain`: the network's own suffix for device names. */
  "dnsDomain",
  /** `port_forwards[].comment`. */
  "portForwardComments",
  /** `failed_network_instances` in the heartbeat. */
  "instanceErrors",
  /** Named WireGuard portal clients: phones that join with a QR code. */
  "wireguardClients",
  /** `derp://` peers and the overlay peers they create. */
  "derp",
  /** `dns.zone`: names of the network's own, next to the device names. */
  "dnsRecords",
  /** UDP FEC and a KCP proxy that recovers lost control packets. */
  "steadyConnection",
  /** `disable_kcp_input`: refuse connections wrapped in KCP. */
  "kcpOptOut",
  /** `enable_udp_broadcast_relay`, which exists on Windows only. */
  "lanGames",
] as const;

export type ClientFeature = (typeof CLIENT_FEATURES)[number];

/** Features a client build can both apply and report back. */
export type ConfigFeatureSupport = Record<ClientFeature, boolean>;

/** Capability bits of the last heartbeat, as stored on the device. */
export interface ClientCapabilities {
  portForwardComments: boolean;
}

/**
 * First release with the feature, checked against the upstream sources at each
 * tag. `bit` means the client must also advertise it in its heartbeat, `os`
 * that the feature exists on that system only.
 */
const REGISTRY: Record<
  ClientFeature,
  { since: string; bit?: keyof ClientCapabilities; os?: "windows" }
> = {
  // Present since 2.6.3; the panel has only ever sent it from 2.6.4 on.
  relayData: { since: "2.6.4" },
  compression: { since: "2.7.0" },
  portForwards: { since: "2.6.0" },
  socks5: { since: "2.6.0" },
  dnsDomain: { since: "2.7.1" },
  portForwardComments: { since: "2.7.2", bit: "portForwardComments" },
  instanceErrors: { since: "2.7.0" },
  wireguardClients: { since: "2.7.0" },
  derp: { since: "2.7.2" },
  dnsRecords: { since: "2.7.1" },
  // KCP is older, but before 2.7.0 a lost handshake packet hangs the connection
  // (upstream #2569); FEC came in 2.7.1. One switch, one version.
  steadyConnection: { since: "2.7.1" },
  kcpOptOut: { since: "2.6.0" },
  lanGames: { since: "2.6.4", os: "windows" },
};

export const ALL_FEATURES_SUPPORTED = Object.fromEntries(
  CLIENT_FEATURES.map((feature) => [feature, true]),
) as ConfigFeatureSupport;

/** What the client reported about itself. */
export interface ReportedClient {
  easytierVersion: string | null | undefined;
  clientCapabilities?: ClientCapabilities | null;
  /** As the client sends it: `linux`, `windows`, `macos`, ... */
  osType?: string;
}

export interface FeatureStatus {
  /** `unknown` is never treated as supported. */
  status: "supported" | "unsupported" | "unknown";
  requiredVersion: string;
  /** Null when supported. */
  reason:
    | "version_too_old"
    | "version_unknown"
    | "capability_missing"
    | "capability_unknown"
    | "os_unsupported"
    | null;
}

export interface DeviceFeature extends FeatureStatus {
  feature: ClientFeature;
}

/** False for an unreported or unparsable version: unknown is not supported. */
export function versionAtLeast(
  version: string | null | undefined,
  minimum: string,
): boolean {
  return (compareEasyTierVersions(version ?? "", minimum) ?? -1) >= 0;
}

export function featureStatus(
  client: ReportedClient,
  feature: ClientFeature,
): FeatureStatus {
  const { since, bit, os } = REGISTRY[feature];
  if (os && !(client.osType ?? "").toLowerCase().startsWith(os)) {
    return { status: "unsupported", requiredVersion: since, reason: "os_unsupported" };
  }
  if (parseEasyTierVersion(client.easytierVersion) === null) {
    return { status: "unknown", requiredVersion: since, reason: "version_unknown" };
  }
  if (!versionAtLeast(client.easytierVersion, since)) {
    return { status: "unsupported", requiredVersion: since, reason: "version_too_old" };
  }
  if (bit && !client.clientCapabilities) {
    return { status: "unknown", requiredVersion: since, reason: "capability_unknown" };
  }
  if (bit && !client.clientCapabilities?.[bit]) {
    return { status: "unsupported", requiredVersion: since, reason: "capability_missing" };
  }
  return { status: "supported", requiredVersion: since, reason: null };
}

/** Every feature of one device, for the API. */
export function deviceFeatures(client: ReportedClient): DeviceFeature[] {
  return CLIENT_FEATURES.map((feature) => ({
    feature,
    ...featureStatus(client, feature),
  }));
}

/** What a client build can round-trip, for the push path. */
export function featureSupportFor(client: ReportedClient): ConfigFeatureSupport {
  return Object.fromEntries(
    CLIENT_FEATURES.map((feature) => [
      feature,
      featureStatus(client, feature).status === "supported",
    ]),
  ) as ConfigFeatureSupport;
}

export interface FeatureBlocker {
  deviceId: string;
  hostname: string;
  version: string;
  status: "unsupported" | "unknown";
}

export interface NetworkFeature {
  feature: ClientFeature;
  /** True when no approved device of the network blocks the feature. */
  available: boolean;
  requiredVersion: string;
  blockedBy: FeatureBlocker[];
}

/** Features of a whole network; pass its approved devices only. */
export function networkFeatures(
  devices: ReadonlyArray<
    ReportedClient & { id: string; hostname: string; dnsName: string | null }
  >,
): NetworkFeature[] {
  return CLIENT_FEATURES.map((feature) => {
    const blockedBy = devices.flatMap((device): FeatureBlocker[] => {
      const { status, reason } = featureStatus(device, feature);
      // A system that can never have the feature is not something to update.
      return status === "supported" || reason === "os_unsupported"
        ? []
        : [
            {
              deviceId: device.id,
              hostname: device.dnsName ?? device.hostname,
              version: device.easytierVersion ?? "",
              status,
            },
          ];
    });
    return {
      feature,
      available: blockedBy.length === 0,
      requiredVersion: REGISTRY[feature].since,
      blockedBy,
    };
  });
}
