import type { acl } from "@easyplane/proto";

import type { DesiredConfig } from "./desired-config.js";
import { canonicalAcl } from "./policy/canonical.js";
import {
  acceptedRoutesFor,
  approvedExitNode,
  approvedSubnetCidrs,
  declaredExitNode,
  declaredSubnetCidrs,
  ownLanCidrs,
  type RouteRecord,
} from "./routes.js";
import { effectiveListenerUrls } from "./hub.js";

/**
 * Secret-free effective view of one device at one revision. Two snapshots are
 * what the history UI diffs; they deliberately include the compiled parts
 * (ACL, peers, routes, exit nodes) that are not stored in the raw revision, so
 * a network-level change shows up as a readable difference on every device it
 * actually affected.
 *
 * Never put `network_secret`, credential private keys, WireGuard private keys
 * or managed-credential secrets in here.
 */
export interface RevisionSnapshot {
  schema: 1;
  networkName: string;
  networkSecretRotatedAt: string | null;
  hostname: string;
  virtualIpv4: string | null;
  networkLength: number | null;
  accessMode: string;
  networkingMethod: string;
  publicServerUrl: string;
  dhcp: boolean;
  noTun: boolean;
  mtu: number | null;
  disableP2p: boolean | null;
  latencyFirst: boolean | null;
  /** Forward proxy/exit traffic via the OS stack (`proxy_forward_by_system`). */
  proxyForwardBySystem: boolean;
  /** Forward other devices' traffic (`disable_relay_data` inverted). */
  relayData: boolean;
  /** `none` or `zstd`. */
  dataCompressAlgo: string;
  socks5: { enabled: boolean; port: number | null } | null;
  portForwards: Array<{
    proto: string;
    bindIp: string;
    bindPort: number;
    dstIp: string;
    dstPort: number;
    label: string | null;
  }>;
  acceptRoutes: boolean;
  listeners: string[];
  peers: string[];
  relayNetworkWhitelist: string[];
  proxyCidrs: string[];
  routes: string[];
  exitNodes: string[];
  exitNodeEnabled: boolean;
  magicDns: boolean;
  p2pOnly: boolean;
  secureMode: boolean;
  /** Canonical ACL string; null means "no filter". */
  acl: string | null;
  /** Portal shape without the private key. */
  wireGuardPortal: {
    listenPort: number;
    clients: Array<{ name: string; virtualIpv4: string; groups: string[] }>;
  } | null;
}

export interface RevisionSnapshotInput {
  network: {
    networkName: string;
    ipv4Cidr: string;
    accessMode: string;
    magicDnsEnabled: boolean;
    p2pOnly: boolean;
    useRendezvous: boolean;
    secureMode?: boolean;
    secretRotatedAt?: Date | string | null;
  };
  device: {
    id: string;
    hostname: string;
    dnsName: string | null;
    virtualIpv4: string | null;
    isHub: boolean;
    listenPort: number | null;
    lanIpv4s: readonly string[];
  };
  config: DesiredConfig;
  policyVersion: number | null;
  /** Effective `p2p_only` (network switch plus a device override). */
  p2pOnly?: boolean;
  peerUrls: readonly string[];
  acl: acl.Acl | undefined;
  approvedRoutes: readonly RouteRecord[];
  deviceRoutes: readonly RouteRecord[];
  /** Resolved virtual IPv4 addresses, in priority order. */
  exitNodes: readonly string[];
  wireGuardPortal?: {
    listenPort: number;
    clients: ReadonlyArray<{
      name: string;
      virtualIpv4: string;
      groups: readonly string[];
    }>;
  };
}

export function buildRevisionSnapshot(
  input: RevisionSnapshotInput,
): RevisionSnapshot {
  return {
    schema: 1,
    networkName: input.network.networkName,
    networkSecretRotatedAt: input.network.secretRotatedAt
      ? new Date(input.network.secretRotatedAt).toISOString()
      : null,
    hostname: input.device.dnsName ?? input.device.hostname,
    virtualIpv4: input.device.virtualIpv4,
    networkLength: input.config.networkLength ?? null,
    accessMode: input.network.accessMode,
    networkingMethod: input.config.networkingMethod,
    publicServerUrl: input.config.publicServerUrl,
    dhcp: input.config.dhcp,
    noTun: input.config.noTun,
    proxyForwardBySystem: input.config.proxyForwardBySystem ?? false,
    mtu: input.config.mtu ?? null,
    disableP2p: input.config.disableP2p ?? null,
    latencyFirst: input.config.latencyFirst ?? null,
    relayData: input.config.relayData,
    dataCompressAlgo: input.config.dataCompressAlgo,
    socks5:
      input.config.socks5Enabled && input.config.socks5Port !== undefined
        ? { enabled: true, port: input.config.socks5Port }
        : null,
    portForwards: input.config.portForwards.map((forward) => ({
      proto: forward.proto,
      bindIp: forward.bindIp,
      bindPort: forward.bindPort,
      dstIp: forward.dstIp,
      dstPort: forward.dstPort,
      label: forward.label ?? null,
    })),
    acceptRoutes: input.config.acceptRoutes,
    listeners: effectiveListenerUrls(input.config.listenerUrls, input.device),
    peers: [...new Set(input.peerUrls)],
    relayNetworkWhitelist: [...input.config.relayNetworkWhitelist],
    proxyCidrs: [
      ...new Set([
        ...approvedSubnetCidrs(input.approvedRoutes, input.device.id),
        ...declaredSubnetCidrs(input.deviceRoutes, input.device.id),
      ]),
    ].sort(),
    routes: input.config.acceptRoutes
      ? acceptedRoutesFor(
          input.approvedRoutes,
          input.device.id,
          ownLanCidrs(input.device, input.network.ipv4Cidr),
        )
      : [],
    exitNodes: [...input.exitNodes],
    exitNodeEnabled:
      approvedExitNode(input.approvedRoutes, input.device.id) ||
      declaredExitNode(input.deviceRoutes, input.device.id),
    magicDns: input.network.magicDnsEnabled,
    p2pOnly: input.p2pOnly ?? input.network.p2pOnly,
    secureMode:
      input.network.secureMode === true ||
      input.network.useRendezvous ||
      input.network.accessMode === "credentials",
    acl: canonicalAcl(input.acl) || null,
    wireGuardPortal: input.wireGuardPortal
      ? {
          listenPort: input.wireGuardPortal.listenPort,
          clients: input.wireGuardPortal.clients.map((client) => ({
            name: client.name,
            virtualIpv4: client.virtualIpv4,
            groups: [...client.groups],
          })),
        }
      : null,
  };
}

/**
 * Fills fields added after a snapshot was written. Comparing a pre-upgrade
 * snapshot with a fresh one must not create a revision for every device just
 * because the shape grew.
 */
export function withSnapshotDefaults(snapshot: RevisionSnapshot): RevisionSnapshot {
  return {
    ...snapshot,
    relayData: snapshot.relayData ?? true,
    dataCompressAlgo: snapshot.dataCompressAlgo ?? "none",
    proxyForwardBySystem: snapshot.proxyForwardBySystem ?? false,
    socks5: snapshot.socks5 ?? null,
    portForwards: snapshot.portForwards ?? [],
  };
}

/** Deterministic JSON for equality checks and stable UI rendering. */
export function snapshotJson(snapshot: RevisionSnapshot): string {
  return JSON.stringify(sortKeys(snapshot));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, entry]) => [key, sortKeys(entry)]),
    );
  }
  return value;
}
