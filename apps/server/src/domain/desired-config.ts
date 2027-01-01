import { acl, common, coreConfig, manage } from "@easyplane/proto";

import { buildMinimalNetworkConfig } from "../config/network-config.js";
import { credentialPublicKey } from "../security/credential-keys.js";
import { managedCredentialsMatch } from "./credentials.js";
import { vpnPortalConfigMatches, describeVpnPortalMismatch } from "./wireguard.js";
import { cidrPrefix, parseIpv4 } from "./ip.js";
import { ALL_FEATURES_SUPPORTED, type ConfigFeatureSupport } from "./client-features.js";
import { DEFAULT_MAGIC_DNS_ZONE, type CompiledDnsRecord } from "./magic-dns.js";
import { sameExitNodeList } from "./exit-nodes.js";
import { canonicalAcl } from "./policy/canonical.js";
import { z } from "zod";

/**
 * Editable, non-secret part of a device's desired NetworkConfig. The EasyTier
 * `network_secret` never enters a revision row: it is read from the network
 * row (encrypted at rest) when the config is pushed.
 */
/** EasyTier `data_compress_algo`: off or zstd. LZO needs 2.7.0 and is not offered. */
export const compressionAlgoSchema = z.enum(["none", "zstd"]);

export type CompressionAlgo = z.infer<typeof compressionAlgoSchema>;

/**
 * One EasyTier port forward. Clients that support it get `label` as the
 * forward's `comment`; it never takes part in the drift comparison.
 */
export const portForwardSchema = z
  .object({
    proto: z.enum(["tcp", "udp"]),
    bindIp: z
      .string()
      .regex(/^\d{1,3}(\.\d{1,3}){3}$/, "must be an IPv4 address"),
    bindPort: z.number().int().min(1).max(65535),
    dstIp: z
      .string()
      .regex(/^\d{1,3}(\.\d{1,3}){3}$/, "must be an IPv4 address"),
    dstPort: z.number().int().min(1).max(65535),
    label: z.string().trim().min(1).max(80).optional(),
  })
  .strict();

export type StoredPortForward = z.infer<typeof portForwardSchema>;

export const desiredConfigSchema = z
  .object({
    /**
     * Deprecated: the device's DNS name is identity, not revision content.
     * Kept so older revisions still parse; ignored when building the config.
     */
    hostname: z.string().min(1).max(253).optional(),
    networkingMethod: z
      .enum(["publicServer", "manual", "standalone"])
      .default("standalone"),
    dhcp: z.boolean().default(false),
    virtualIpv4: z
      .string()
      .regex(/^\d{1,3}(\.\d{1,3}){3}$/, "must be an IPv4 address")
      .optional(),
    networkLength: z.number().int().min(8).max(30).optional(),
    noTun: z.boolean().default(false),
    /**
     * Forward proxy/exit traffic through the OS network stack instead of the
     * userspace proxy (`proxy_forward_by_system`). Takes effect only with a
     * TUN device; with `no_tun` the userspace proxy stays the only path.
     * Off by default; the device kernel then needs IP forwarding/NAT for the
     * overlay subnets and exit traffic.
     */
    proxyForwardBySystem: z.boolean().default(false),
    /**
     * Deprecated: MagicDNS is enabled per network (`networks.magic_dns_enabled`)
     * so one switch keeps names and records consistent.
     */
    enableMagicDns: z.boolean().default(false),
    /**
     * Deprecated as revision content: the peer list is compiled at push time
     * from the network's peer entries (see `domain/peers.ts`) so a device can
     * never receive its own advertised endpoint. Kept in the schema so older
     * revisions and imports still parse; `buildNetworkConfig` only falls back to
     * it when no compiled list is supplied.
     */
    peerUrls: z.array(z.string().min(1).max(512)).max(64).default([]),
    publicServerUrl: z.string().max(512).default(""),
    listenerUrls: z.array(z.string().min(1).max(512)).max(64).default([]),
    relayNetworkWhitelist: z.array(z.string().min(1).max(128)).max(256).default([]),
    /**
     * Deprecated/derived: proxy CIDRs come from approved subnet-route requests
     * and exit-node mode from an approved exit-node request.
     */
    proxyCidrs: z.array(z.string().min(1).max(64)).max(256).default([]),
    routes: z.array(z.string().min(1).max(64)).max(256).default([]),
    /**
     * Exit targets selected in the panel, as device ids (resolved to virtual
     * IPv4 at compile time). Empty list = no exit. Legacy revisions may contain
     * addresses; they are treated as inert.
     */
    exitNodes: z.array(z.string().min(1).max(128)).max(256).default([]),
    /**
     * Install the network's approved subnet routes towards this device
     * (EasyTier `enable_manual_routes` + `routes`).
     */
    acceptRoutes: z.boolean().default(false),
    mtu: z.number().int().min(576).max(9000).optional(),
    disableP2p: z.boolean().optional(),
    latencyFirst: z.boolean().optional(),
    /**
     * Forward other devices' overlay traffic (`disable_relay_data` inverted).
     * EasyTier relays by default; turning this off makes the device a leaf.
     */
    relayData: z.boolean().default(true),
    /** Compress overlay payloads with zstd (`data_compress_algo`). */
    dataCompressAlgo: compressionAlgoSchema.default("none"),
    /** SOCKS5 portal bound on 0.0.0.0:<port> by EasyTier. */
    socks5Enabled: z.boolean().default(false),
    socks5Port: z.number().int().min(1).max(65535).optional(),
    /** LAN <-> overlay port forwards, in panel order. */
    portForwards: z.array(portForwardSchema).max(64).default([]),
  })
  .strict();

export type DesiredConfig = z.infer<typeof desiredConfigSchema>;

/** `ConfigFilePermission` bits reported by `ListNetworkInstanceMeta`. */
export const CONFIG_PERMISSION_READ_ONLY = 1 << 0;
export const CONFIG_PERMISSION_NO_DELETE = 1 << 1;

/**
 * `config_permission` from the last `ListNetworkInstanceMeta` report. Absent
 * until the first report, which means "not known yet", not read-only.
 */
export function configPermissionOf(reportedState: unknown): number {
  if (!reportedState || typeof reportedState !== "object") return 0;
  const value = (reportedState as Record<string, unknown>).managedConfigPermission;
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/**
 * A read-only instance file (`-c` outside the config dir, or mode 0444) cannot
 * be overwritten *and* its config cannot be read back by
 * `GetNetworkInstanceConfig`. Pushing it is not an error to retry: it is a
 * state (docs/SPIKE-DECLARED-ROUTES.md §4.2).
 */
export function isConfigReadOnly(reportedState: unknown): boolean {
  return (configPermissionOf(reportedState) & CONFIG_PERMISSION_READ_ONLY) !== 0;
}

/**
 * Merge arbitrary stored JSON (possibly from an older revision) with
 * fallbacks. Explicit values in `input` always win over the fallbacks.
 */
export function normalizeDesiredConfig(
  input: unknown,
  fallbacks: Partial<DesiredConfig> = {},
): DesiredConfig {
  const merged = {
    ...fallbacks,
    ...(typeof input === "object" && input !== null ? input : {}),
  };
  return desiredConfigSchema.parse(merged);
}

export interface BuildNetworkConfigOptions {
  networkId: string;
  deviceId: string;
  instanceId: string;
  networkName: string;
  /** Absent for a credential member (mode B): it never sees the secret. */
  networkSecret?: string;
  /** Unique DNS name of the device; becomes the EasyTier hostname. */
  hostname: string;
  stored: DesiredConfig;
  /**
   * Fields this client build can both apply and report back. A field it cannot
   * report is neither sent nor compared, otherwise drift would repush forever.
   */
  support?: ConfigFeatureSupport;
  /**
   * Peer URLs resolved for this device at compile time from the network's peer
   * list. When omitted, the legacy `stored.peerUrls` value is used (kept for
   * conformance/unit callers and for configs compiled outside a network).
   */
  peerUrls?: string[];
  /**
   * Listeners resolved at compile time. A hub always binds tcp+udp on its
   * listen port (see `domain/hub.ts`), so this overrides the stored list;
   * non-hubs pass the stored list unchanged.
   */
  listenerUrls?: string[];
  assignedIpv4: string | null;
  ipv4Cidr: string;
  /** Network-level MagicDNS switch (authoritative). */
  magicDnsEnabled?: boolean;
  /** Domain MagicDNS answers in (`dns.domain`); older clients use `et.net.`. */
  magicDnsZone?: string;
  /** The network's own names, served in `magicDnsZone`. */
  dnsRecords?: readonly CompiledDnsRecord[];
  /** Network switch: KCP for TCP connections plus UDP FEC. */
  steadyConnection?: boolean;
  /** Device switch: relay local UDP broadcasts (Windows). */
  lanGames?: boolean;
  /** Approved subnet CIDRs this device proxies. */
  proxyCidrs?: string[];
  /** Approved exit-node mode. */
  enableExitNode?: boolean;
  /** Routes installed towards the overlay (accept routes). */
  manualRoutes?: string[];
  /**
   * Effective internet exits (virtual IPv4) after applying an accepted client
   * deviation. Omitted means "no exit".
   */
  exitNodes?: string[];
  /** Compiled ACL for this device, if a policy exists. */
  acl?: acl.Acl;
  /**
   * Push `p2p_only`. Advanced network-wide switch: the device only sends to
   * peers it has a direct connection with, so a relay cannot be used.
   */
  p2pOnly?: boolean;
  /**
   * Enable EasyTier secure mode on the device. Required when the network uses
   * the bundled rendezvous node (private mode authenticates a foreign network
   * with the Noise secret proof, which is only exchanged in secure mode) and
   * for every credential-mode device (the Noise key is the credential).
   */
  secureMode?: boolean;
  /**
   * Credential-mode member identity: the X25519 private key that becomes
   * `secure_mode.local_private_key`. Presence also means "no network secret".
   */
  memberCredentialSecret?: string;
  /**
   * Credential-mode anchor trust root: every active member credential. The
   * anchor publishes the derived public keys over OSPF (HMAC-signed with the
   * network secret), which is what lets members join through a rendezvous
   * node.
   */
  managedCredentials?: manage.ManagedCredentialConfig[];
  /**
   * WireGuard portal settings for a hub (network state, not revision
   * content). Absent means the portal is disabled.
   */
  vpnPortalConfig?: manage.VpnPortalConfig;
}

/** Turns a stored revision into the protobuf config pushed to the client. */
export function buildNetworkConfig(
  options: BuildNetworkConfigOptions,
): manage.NetworkConfig {
  // `gen_config` (api_input.rs) only applies peer URLs for PublicServer and
  // Manual; a Standalone instance silently ignores them. Ask for Manual when
  // the config lists peers, otherwise the mesh would never form.
  const peerUrls = options.peerUrls ?? options.stored.peerUrls;
  const networkingMethod =
    options.stored.networkingMethod === "standalone" && peerUrls.length > 0
      ? "manual"
      : options.stored.networkingMethod;
  const base = buildMinimalNetworkConfig({
    instanceId: options.instanceId,
    networkName: options.networkName,
    networkSecret: options.networkSecret,
    hostname: options.hostname,
    networkingMethod,
    dhcp: options.stored.dhcp,
    virtualIpv4: options.assignedIpv4 ?? options.stored.virtualIpv4 ?? "10.144.144.1",
    networkLength:
      options.stored.networkLength ?? cidrPrefix(options.ipv4Cidr),
    publicServerUrl: options.stored.publicServerUrl,
    peerUrls,
    listenerUrls: options.listenerUrls ?? options.stored.listenerUrls,
    noTun: options.stored.noTun,
    proxyForwardBySystem: options.stored.proxyForwardBySystem ?? false,
    enableMagicDns: options.magicDnsEnabled ?? false,
    enableRelayNetworkWhitelist:
      options.stored.relayNetworkWhitelist.length > 0 ? true : undefined,
    relayNetworkWhitelist: options.stored.relayNetworkWhitelist,
    proxyCidrs: options.proxyCidrs ?? [],
    enableExitNode: options.enableExitNode,
    exitNodes: options.exitNodes ?? [],
    routes: options.manualRoutes ?? [],
    // Always constrain route installation: EasyTier otherwise installs every
    // proxy CIDR a peer advertises. An empty list means "install nothing",
    // which is what a device that does not accept routes must get
    // (docs/POLICY.md §7.1, SPIKE-DECLARED-ROUTES.md §5).
    enableManualRoutes: true,
    acl: options.acl,
  });

  const support = options.support ?? ALL_FEATURES_SUPPORTED;
  return {
    ...base,
    ...(support.dnsDomain && options.magicDnsEnabled && options.magicDnsZone
      ? {
          dns: {
            domain: options.magicDnsZone,
            ...(support.dnsRecords && options.dnsRecords?.length
              ? { zone: dnsZone(options.magicDnsZone, options.dnsRecords) }
              : {}),
          },
        }
      : {}),
    // The KCP half stays on for devices with an internet exit: EasyTier wraps
    // only connections to a peer's address or its home network, never those
    // that leave through an exit. #3096 (fixed after 2.7.2) is about what a
    // receiver accepts, and receiving is on with or without this switch.
    ...(options.steadyConnection
      ? support.steadyConnection
        ? { enableKcpProxy: true, enableUdpFec: true, enableUdpFecKcp: true }
        : support.kcpOptOut
          ? // Others would wrap connections to this old client in a KCP that
            // hangs when a handshake packet is lost; keep them plain TCP.
            { disableKcpInput: true }
          : {}
      : {}),
    ...(support.lanGames && options.lanGames ? { enableUdpBroadcastRelay: true } : {}),
    ...(options.managedCredentials !== undefined
      ? { managedCredentials: options.managedCredentials }
      : {}),
    ...(options.vpnPortalConfig !== undefined
      ? { vpnPortalConfig: options.vpnPortalConfig }
      : {}),
    ...(options.stored.mtu !== undefined ? { mtu: options.stored.mtu } : {}),
    ...(options.stored.disableP2p !== undefined
      ? { disableP2p: options.stored.disableP2p }
      : {}),
    ...(options.stored.latencyFirst !== undefined
      ? { latencyFirst: options.stored.latencyFirst }
      : {}),
    ...(options.p2pOnly !== undefined ? { p2pOnly: options.p2pOnly } : {}),
    // EasyTier defaults relaying to on, so `false` is the explicit signal.
    ...(support.relayData
      ? { disableRelayData: !options.stored.relayData }
      : {}),
    ...(support.compression
      ? {
          dataCompressAlgo:
            options.stored.dataCompressAlgo === "zstd"
              ? common.CompressionAlgoPb.Zstd
              : common.CompressionAlgoPb.None,
        }
      : {}),
    ...(support.socks5
      ? options.stored.socks5Enabled && options.stored.socks5Port !== undefined
        ? { enableSocks5: true, socks5Port: options.stored.socks5Port }
        : { enableSocks5: false }
      : {}),
    ...(support.portForwards
      ? {
          portForwards: options.stored.portForwards.map((forward) => ({
            proto: forward.proto,
            bindIp: forward.bindIp,
            bindPort: forward.bindPort,
            dstIp: forward.dstIp,
            dstPort: forward.dstPort,
            ...(support.portForwardComments && forward.label
              ? { comment: forward.label }
              : {}),
          })),
        }
      : {}),
    ...(options.memberCredentialSecret
      ? {
          secureMode: {
            enabled: true,
            localPrivateKey: options.memberCredentialSecret,
          },
        }
      : options.secureMode
        ? { secureMode: { enabled: true } }
        : {}),
  };
}

/**
 * Compares port forwards as a set: the client may reorder them. Comments are
 * cosmetic and deliberately ignored.
 */
function portForwardKey(forward: manage.PortForwardConfig): string {
  return [
    forward.proto.toLowerCase(),
    forward.bindIp,
    forward.bindPort,
    forward.dstIp,
    forward.dstPort,
  ].join("|");
}

export function samePortForwards(
  left: readonly manage.PortForwardConfig[] | undefined,
  right: readonly manage.PortForwardConfig[] | undefined,
): boolean {
  const leftKeys = (left ?? []).map(portForwardKey).sort();
  const rightKeys = (right ?? []).map(portForwardKey).sort();
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every((key, index) => key === rightKeys[index]);
}

function dnsDomain(config: manage.NetworkConfig): string {
  return (config.dns?.domain ?? DEFAULT_MAGIC_DNS_ZONE).toLowerCase().replace(/\.$/, "");
}

const DNS_RECORD_TTL = 60;

function dnsZone(
  origin: string,
  records: readonly CompiledDnsRecord[],
): coreConfig.RepeatedDnsZoneConfigRaw {
  return {
    items: [
      {
        origin,
        ttl: DNS_RECORD_TTL,
        records: {
          items: records.map((record) => ({
            name: record.name,
            type: coreConfig.DnsRecordType.A,
            value: record.ipv4,
          })),
        },
      },
    ],
  };
}

/** Order-free view of the static records; no zone equals an empty one. */
function dnsRecordKeys(config: manage.NetworkConfig): string[] {
  return (config.dns?.zone?.items ?? [])
    .flatMap((zone) =>
      (zone.records?.items ?? []).map((record) =>
        [zone.origin.toLowerCase().replace(/\.$/, ""), record.name, record.type, record.value].join("|"),
      ),
    )
    .sort();
}

/** Switches compared as booleans: clients leave an unset one out. */
function connectionSwitches(
  config: manage.NetworkConfig,
  support: ConfigFeatureSupport,
): Record<string, boolean> {
  return {
    ...(support.steadyConnection
      ? {
          enableKcpProxy: Boolean(config.enableKcpProxy),
          enableUdpFec: Boolean(config.enableUdpFec),
          enableUdpFecKcp: Boolean(config.enableUdpFecKcp),
        }
      : {}),
    ...(support.kcpOptOut ? { disableKcpInput: Boolean(config.disableKcpInput) } : {}),
    ...(support.lanGames
      ? { enableUdpBroadcastRelay: Boolean(config.enableUdpBroadcastRelay) }
      : {}),
  };
}

/**
 * EasyTier keeps the first 32 characters of a hostname, and 2.6.x leaves the
 * field out when it equals the machine's own hostname. Neither is drift.
 */
function sameHostname(remote: string | undefined, desired: string | undefined): boolean {
  const kept = (name: string) => [...name].slice(0, 32).join("");
  return remote === undefined || kept(remote) === kept(desired ?? "");
}

/**
 * Semantic comparison of the config the client reports
 * (GetNetworkInstanceConfig) against what we pushed.
 *
 * EasyTier normalises `networkingMethod` (Standalone comes back as Manual) and
 * fills build defaults, so a byte-for-byte or hash comparison would always
 * report drift. These are the fields that decide whether the instance is the
 * one we want; everything else is either derived or cosmetic.
 */
export function configMatchesDesired(
  remote: manage.NetworkConfig | undefined,
  desired: manage.NetworkConfig,
  support: ConfigFeatureSupport = ALL_FEATURES_SUPPORTED,
): boolean {
  if (!remote) return false;
  if (remote.networkName !== desired.networkName) return false;
  // A credential member has no secret (`undefined`/"" depending on the client
  // path), so compare the normalised value: this also detects a device that
  // still runs a shared-secret config after the network switched modes.
  if ((remote.networkSecret ?? "") !== (desired.networkSecret ?? "")) return false;
  if (!sameHostname(remote.hostname, desired.hostname)) return false;
  if (Boolean(remote.dhcp) !== Boolean(desired.dhcp)) return false;
  if (Boolean(remote.noTun) !== Boolean(desired.noTun)) return false;
  // `proxy_forward_by_system` is an `optional bool` the client echoes back in
  // `GetNetworkInstanceConfig`; an old client that never knew field 35 reports
  // it absent, which coerces to the default `false`, so no version gating is
  // needed (same shape as `noTun`).
  if (
    Boolean(remote.proxyForwardBySystem) !== Boolean(desired.proxyForwardBySystem)
  ) {
    return false;
  }
  if (Boolean(remote.enableMagicDns) !== Boolean(desired.enableMagicDns)) {
    return false;
  }
  // Only meaningful while MagicDNS is on; without a domain the client answers
  // in EasyTier's default one, so an unset value is not drift.
  if (support.dnsDomain && desired.enableMagicDns && dnsDomain(remote) !== dnsDomain(desired)) {
    return false;
  }
  if (
    support.dnsRecords &&
    desired.enableMagicDns &&
    JSON.stringify(dnsRecordKeys(remote)) !== JSON.stringify(dnsRecordKeys(desired))
  ) {
    return false;
  }
  if (
    JSON.stringify(connectionSwitches(remote, support)) !==
    JSON.stringify(connectionSwitches(desired, support))
  ) {
    return false;
  }
  if (Boolean(remote.enableExitNode) !== Boolean(desired.enableExitNode)) {
    return false;
  }
  // EasyTier reports its build default (1380) even when no MTU was pushed, so
  // compare against that fallback instead of treating an absent value as drift.
  if (desired.mtu !== undefined && (remote.mtu ?? 1380) !== desired.mtu) return false;
  if (
    desired.disableP2p !== undefined &&
    Boolean(remote.disableP2p) !== Boolean(desired.disableP2p)
  ) {
    return false;
  }
  if (
    desired.latencyFirst !== undefined &&
    Boolean(remote.latencyFirst) !== Boolean(desired.latencyFirst)
  ) {
    return false;
  }
  if (support.relayData && Boolean(remote.disableRelayData) !== Boolean(desired.disableRelayData)) {
    return false;
  }
  if (support.compression) {
    const remoteAlgo = remote.dataCompressAlgo ?? common.CompressionAlgoPb.None;
    const desiredAlgo = desired.dataCompressAlgo ?? common.CompressionAlgoPb.None;
    if (remoteAlgo !== desiredAlgo) return false;
  }
  if (support.socks5) {
    const desiredSocks =
      desired.enableSocks5 === true && desired.socks5Port
        ? desired.socks5Port
        : null;
    const remoteSocks =
      remote.enableSocks5 === true && remote.socks5Port ? remote.socks5Port : null;
    if (desiredSocks !== remoteSocks) return false;
  }
  if (support.portForwards && !samePortForwards(remote.portForwards, desired.portForwards)) {
    return false;
  }
  // The pinned client reports `enable_manual_routes` only when the list is
  // non-empty (`network_config_from_toml` in api.rs), so an empty manual list is
  // represented as "flag absent + routes []". Compare the flag only when the
  // list carries something; `routes` is compared as a set below.
  if (
    (desired.routes ?? []).length > 0 &&
    Boolean(remote.enableManualRoutes) !== Boolean(desired.enableManualRoutes)
  ) {
    return false;
  }
  if (Boolean(remote.p2pOnly) !== Boolean(desired.p2pOnly)) return false;
  if (Boolean(remote.secureMode?.enabled) !== Boolean(desired.secureMode?.enabled)) {
    return false;
  }
  // Credential identity: the client reports the derived public key, so compare
  // that instead of the private key (which we do not want to read back).
  if (desired.secureMode?.localPrivateKey) {
    const expected = credentialPublicKey(desired.secureMode.localPrivateKey);
    if (remote.secureMode?.localPublicKey !== undefined) {
      if (remote.secureMode.localPublicKey !== expected) return false;
    } else if (remote.secureMode?.localPrivateKey !== desired.secureMode.localPrivateKey) {
      return false;
    }
  }
  // Anchor trust root: a stale managed-credential list must be repushed (this
  // is how revoke/renew reach an anchor whose instance is still running).
  if (
    (desired.managedCredentials?.length ?? 0) > 0 ||
    (remote.managedCredentials?.length ?? 0) > 0
  ) {
    if (!managedCredentialsMatch(remote.managedCredentials, desired.managedCredentials ?? [])) {
      return false;
    }
  }
  // WireGuard portal: enabling/disabling or changing the client list must
  // converge on the hub even when the revision number did not change.
  if (!vpnPortalConfigMatches(remote.vpnPortalConfig, desired.vpnPortalConfig)) {
    return false;
  }

  const sameSet = (left: readonly string[], right: readonly string[]) => {
    if (left.length !== right.length) return false;
    const set = new Set(left);
    return right.every((entry) => set.has(entry));
  };
  if (!sameSet(remote.proxyCidrs ?? [], desired.proxyCidrs ?? [])) return false;
  if (!sameSet(remote.routes ?? [], desired.routes ?? [])) return false;

  // `exit_nodes` is an ordered priority list; the first reachable exit wins,
  // so a reordering is a real change and must not be normalised away.
  if (!sameExitNodeList(remote.exitNodes, desired.exitNodes)) return false;

  if (canonicalAcl(remote.acl) !== canonicalAcl(desired.acl)) return false;

  if (!desired.dhcp) {
    const desiredIp = desired.virtualIpv4
      ? parseIpv4(desired.virtualIpv4)
      : null;
    let remoteIp: number | null = null;
    try {
      remoteIp = remote.virtualIpv4 ? parseIpv4(remote.virtualIpv4) : null;
    } catch {
      remoteIp = null;
    }
    if (desiredIp === null || remoteIp === null || desiredIp !== remoteIp) {
      return false;
    }
    if (
      desired.networkLength !== undefined &&
      remote.networkLength !== undefined &&
      remote.networkLength !== desired.networkLength
    ) {
      return false;
    }
  }

  // Url::to_string in the client appends a trailing "/" to
  // "tcp://host:port", so compare normalised forms.
  const normalizeUrl = (value: string) => value.replace(/\/+$/, "");
  // The desired listeners must be present. Extra listeners the client adds
  // (its default `ring://<instance-id>`) are fine; a hub listener that is
  // missing means the port is closed, which is exactly the failure this field
  // exists to prevent.
  const remoteListeners = new Set((remote.listenerUrls ?? []).map(normalizeUrl));
  for (const listener of desired.listenerUrls ?? []) {
    if (!remoteListeners.has(normalizeUrl(listener))) return false;
  }
  const remotePeers = new Set(remote.peerUrls.map(normalizeUrl));
  if (remotePeers.size !== desired.peerUrls.length) return false;
  for (const peer of desired.peerUrls) {
    if (!remotePeers.has(normalizeUrl(peer))) return false;
  }

  return true;
}

/**
 * Explains why a reported config does not match the desired one. Used by the
 * push path's debug log (and useful when a client normalises something new).
 */
export function describeConfigMismatch(
  remote: manage.NetworkConfig | undefined,
  desired: manage.NetworkConfig,
  support: ConfigFeatureSupport = ALL_FEATURES_SUPPORTED,
): string[] {
  if (!remote) return ["client reports no config"];
  const reasons: string[] = [];
  const check = (name: string, left: unknown, right: unknown) => {
    if (JSON.stringify(left) !== JSON.stringify(right)) {
      reasons.push(`${name}: client=${JSON.stringify(left)} desired=${JSON.stringify(right)}`);
    }
  };
  check("networkName", remote.networkName, desired.networkName);
  if ((remote.networkSecret ?? "") !== (desired.networkSecret ?? "")) {
    reasons.push("networkSecret differs");
  }
  if (!sameHostname(remote.hostname, desired.hostname)) {
    check("hostname", remote.hostname, desired.hostname);
  }
  check("dhcp", Boolean(remote.dhcp), Boolean(desired.dhcp));
  check("noTun", Boolean(remote.noTun), Boolean(desired.noTun));
  check(
    "proxyForwardBySystem",
    Boolean(remote.proxyForwardBySystem),
    Boolean(desired.proxyForwardBySystem),
  );
  check("enableMagicDns", Boolean(remote.enableMagicDns), Boolean(desired.enableMagicDns));
  if (support.dnsDomain && desired.enableMagicDns) {
    check("dns.domain", dnsDomain(remote), dnsDomain(desired));
  }
  if (support.dnsRecords && desired.enableMagicDns) {
    check("dns.zone", dnsRecordKeys(remote), dnsRecordKeys(desired));
  }
  check(
    "connectionSwitches",
    connectionSwitches(remote, support),
    connectionSwitches(desired, support),
  );
  check("enableExitNode", Boolean(remote.enableExitNode), Boolean(desired.enableExitNode));
  if (desired.mtu !== undefined) {
    check("mtu", remote.mtu ?? 1380, desired.mtu);
  }
  if (desired.disableP2p !== undefined) {
    check("disableP2p", Boolean(remote.disableP2p), Boolean(desired.disableP2p));
  }
  if (desired.latencyFirst !== undefined) {
    check("latencyFirst", Boolean(remote.latencyFirst), Boolean(desired.latencyFirst));
  }
  if (support.relayData) {
    check(
      "disableRelayData",
      Boolean(remote.disableRelayData),
      Boolean(desired.disableRelayData),
    );
  }
  if (support.compression) {
    check(
      "dataCompressAlgo",
      remote.dataCompressAlgo ?? common.CompressionAlgoPb.None,
      desired.dataCompressAlgo ?? common.CompressionAlgoPb.None,
    );
  }
  if (support.socks5) {
    check(
      "socks5",
      remote.enableSocks5 === true ? (remote.socks5Port ?? null) : null,
      desired.enableSocks5 === true ? (desired.socks5Port ?? null) : null,
    );
  }
  if (support.portForwards) {
    check(
      "portForwards",
      (remote.portForwards ?? []).map(portForwardKey).sort(),
      (desired.portForwards ?? []).map(portForwardKey).sort(),
    );
  }
  if ((desired.routes ?? []).length > 0) {
    check(
      "enableManualRoutes",
      Boolean(remote.enableManualRoutes),
      Boolean(desired.enableManualRoutes),
    );
  }
  check("p2pOnly", Boolean(remote.p2pOnly), Boolean(desired.p2pOnly));
  check(
    "secureMode.enabled",
    Boolean(remote.secureMode?.enabled),
    Boolean(desired.secureMode?.enabled),
  );
  if (desired.secureMode?.localPrivateKey) {
    check(
      "secureMode.localPublicKey",
      remote.secureMode?.localPublicKey,
      credentialPublicKey(desired.secureMode.localPrivateKey),
    );
  }
  if (
    (desired.managedCredentials?.length ?? 0) > 0 ||
    (remote.managedCredentials?.length ?? 0) > 0
  ) {
    check(
      "managedCredentials",
      (remote.managedCredentials ?? []).map((entry) => ({
        id: entry.credentialId,
        expiry: String(entry.expiryUnix ?? ""),
        groups: entry.groups,
      })),
      (desired.managedCredentials ?? []).map((entry) => ({
        id: entry.credentialId,
        expiry: String(entry.expiryUnix ?? ""),
        groups: entry.groups,
      })),
    );
  }
  check("proxyCidrs", [...(remote.proxyCidrs ?? [])].sort(), [...(desired.proxyCidrs ?? [])].sort());
  check("routes", [...(remote.routes ?? [])].sort(), [...(desired.routes ?? [])].sort());
  check("exitNodes", remote.exitNodes ?? [], desired.exitNodes ?? []);
  check(
    "listenerUrls",
    [...(remote.listenerUrls ?? [])].map((u) => u.replace(/\/+$/, "")).sort(),
    [...(desired.listenerUrls ?? [])].map((u) => u.replace(/\/+$/, "")).sort(),
  );
  check("peerUrls", [...remote.peerUrls].map((u) => u.replace(/\/+$/, "")).sort(), [...desired.peerUrls].map((u) => u.replace(/\/+$/, "")).sort());
  check("virtualIpv4", remote.virtualIpv4, desired.virtualIpv4);
  check("networkLength", remote.networkLength, desired.networkLength);
  reasons.push(...describeVpnPortalMismatch(remote.vpnPortalConfig, desired.vpnPortalConfig));
  if (canonicalAcl(remote.acl) !== canonicalAcl(desired.acl)) {
    reasons.push("acl differs");
  }
  return reasons;
}
