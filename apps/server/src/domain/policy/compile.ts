import { acl } from "@easyplane/proto";

import {
  acceptedRoutesFor,
  approvedExitNode,
  approvedSubnetCidrs,
  cidrContains,
  cidrRange,
  cidrsOverlap,
  ipv4ToHostCidr,
  subtractCidrs,
} from "../routes.js";
import { formatIpv4 } from "../ip.js";
import type { PolicyChainConfig, PolicyDocument } from "./document.js";
import {
  destinationIpsOf,
  resolvePolicy,
  sourceIpsOf,
  type PolicyDevice,
  type PolicyRouteInput,
  type PolicyUser,
  type PolicySubnetInput,
  type PolicyUserGroupInput,
  type ResolvedStatement,
} from "./resolve.js";

/**
 * Tailscale-style policy -> EasyTier ACL compiler (v2).
 *
 * EasyTier evaluates three chains per instance
 * (easytier-core/src/peers/acl/{filter,processor}.rs):
 *
 * - `Inbound`: packet arriving at this node whose destination IP is local.
 * - `Outbound`: packet leaving this node.
 * - `Forward`: packet arriving at this node whose destination is not local,
 *   i.e. traffic through a subnet router (and the chain the userspace subnet
 *   proxy checks when it opens a connection into the proxied LAN).
 *
 * Matching is "highest priority first, first match wins" (`priority` is sorted
 * descending, `enabled` and every non-empty criterion must match).
 *
 * The translation is driven by what the pinned client was measured to do
 * (docs/POLICY.md §3, test/conformance/policy-spike.test.ts):
 *
 * - **One rule is compiled for every place the flow can be decided.** An
 *   `allow A -> B` becomes an Inbound allow on B, an Outbound allow on A when
 *   the outbound chain is not default-allow, and a Forward allow on a subnet
 *   router when the source or destination lives behind one.
 * - **Replies.** EasyTier has no established/related match. It lets a reply
 *   through its inbound path only when the *same* node previously sent a
 *   packet on the same 5-tuple and the outbound chain allowed it
 *   (`outbound_allow_records`, 30 s). With the default outbound `allow` that is
 *   enough; with a default-drop egress chain, or for a connection idle longer
 *   than the record's life, it is not. The compiler therefore emits explicit
 *   **reverse rules** for the destination's egress and for the subnet router's
 *   forward path. That is what makes `allow A -> B tcp 443` work end to end
 *   without the user thinking about return traffic.
 * - **Order.** A deny is also enforced at the source, so an allow above a later
 *   deny is written to every chain that carries the deny, and its replies rank
 *   with the allow instead of below the deny.
 * - **Internet exits.** A packet for the internet reaches the exit on Forward.
 *   An approved exit always gets a Forward chain that admits the devices which
 *   selected it, to public addresses only.
 * - **A chain's `enabled: false` is implemented by omitting the chain**, never
 *   by `Chain.enabled = false`: upstream still honours the chain's
 *   `default_action` when the chain object is present but disabled.
 * - **A missing chain means Allow** for that direction, so omitting an
 *   inbound chain disables inbound filtering entirely.
 * - The outbound chain is default-ALLOW by default and the forward chain
 *   default-BLOCK, matching the model's defaults.
 */

export const MAX_POLICY_STATEMENTS = 60_000;

/**
 * Priority bands. Explicit rules use document order in the high band; reverse
 * rules sit in a low band, below every explicit `deny`. Replies of an allow
 * that stands above a deny are added once more at the allow's own priority.
 * The implicit exit rules are last, so any explicit rule overrides them.
 * `priority` is a uint32.
 */
const EXPLICIT_PRIORITY_BASE = 65_535;
const REVERSE_PRIORITY_MAX = 1_000;
const EXIT_PRIORITY = 0;

/**
 * IPv4 space an internet exit never opens: private, shared, loopback,
 * link-local, multicast and reserved ranges.
 */
const NON_INTERNET_CIDRS = [
  "0.0.0.0/8",
  "10.0.0.0/8",
  "100.64.0.0/10",
  "127.0.0.0/8",
  "169.254.0.0/16",
  "172.16.0.0/12",
  "192.168.0.0/16",
  "224.0.0.0/3",
];

export interface CompileInput {
  document: PolicyDocument;
  devices: readonly PolicyDevice[];
  users: readonly PolicyUser[];
  knownTags: readonly string[];
  /**
   * Approved routes, and pending ones that the device already serves because it
   * declared them itself. A pending route opens nothing: it only gives the
   * device a Forward chain.
   */
  routes: readonly PolicyRouteInput[];
  subnets?: readonly PolicySubnetInput[];
  userGroups?: readonly PolicyUserGroupInput[];
  tagIds?: ReadonlyMap<string, string>;
  /**
   * Extra EasyTier group names a device must declare (with the derived
   * secret) even though no rule references them. Used for WireGuard portal
   * clients: upstream rejects a portal client whose `groups` are not declared
   * by the hub instance's ACL.
   */
  extraDeclaredGroups?: ReadonlyMap<string, readonly string[]>;
  /**
   * Exits the panel selected for its devices. A selection without an approved
   * exit route is ignored. A value the client set by itself does not belong
   * here: it would let any device admit itself.
   */
  exitSelections?: readonly PolicyExitSelection[];
  /** The network's own range; an exit never opens it. */
  overlayCidr?: string;
}

export interface PolicyExitSelection {
  deviceId: string;
  exitDeviceId: string;
}

export interface CompiledDeviceAcl {
  deviceId: string;
  acl: acl.Acl;
  warnings: string[];
}

export interface CompileResult {
  byDevice: Map<string, CompiledDeviceAcl>;
  warnings: string[];
  /** EasyTier group names whose secret this device's config declares. */
  declaredGroups: Map<string, string[]>;
  /** @deprecated v1 name for `declaredGroups`. */
  declaredTags: Map<string, string[]>;
}

const PROTOCOL = {
  any: acl.Protocol.Any,
  tcp: acl.Protocol.TCP,
  udp: acl.Protocol.UDP,
  icmp: acl.Protocol.ICMP,
  icmpv6: acl.Protocol.ICMPv6,
} as const;

const ACTION = {
  allow: acl.Action.Allow,
  deny: acl.Action.Drop,
} as const;

function ruleSuffix(entry: ResolvedStatement, suffix: string): string {
  return `${entry.name}-${suffix}`;
}

function describe(entry: ResolvedStatement, subjectName: string): string {
  if (entry.fromAccess) return `${entry.name} -> ${subjectName}`;
  return `${entry.action} ${entry.raw.from.join(", ")} -> ${subjectName} (${entry.raw.to.join(", ")})`;
}

function mergedPorts(ports: string[][]): string[] {
  if (ports.some((entry) => entry.length === 0)) return [];
  return [...new Set(ports.flat())];
}

interface RuleOptions {
  name: string;
  description: string;
  action: acl.Action;
  ports?: string[];
  sourceIps?: string[];
  destinationIps?: string[];
  sourcePorts?: string[];
  sourceGroups?: string[];
  destinationGroups?: string[];
  /** Reverse/convenience rule: lives in the low priority band. */
  reverse?: boolean;
}

/** Rule that no statement of the document produced. */
function implicitRule(
  options: Pick<acl.Rule, "name" | "description" | "priority" | "sourceIps" | "destinationIps">,
): acl.Rule {
  return {
    ...options,
    enabled: true,
    protocol: acl.Protocol.Any,
    ports: [],
    sourcePorts: [],
    action: acl.Action.Allow,
    rateLimit: 0,
    burstLimit: 0,
    stateful: true,
    sourceGroups: [],
    destinationGroups: [],
  };
}

/** The common part of two address sets (CIDRs are nested or disjoint). */
function intersectCidrs(left: readonly string[], right: readonly string[]): string[] {
  const result = new Set<string>();
  for (const a of left) {
    for (const b of right) {
      try {
        if (cidrContains(a, b)) result.add(b);
        else if (cidrContains(b, a)) result.add(a);
      } catch {
        // IPv6: exits are IPv4 only.
      }
    }
  }
  return [...result].sort();
}

function baseRule(entry: ResolvedStatement, options: RuleOptions): acl.Rule {
  const priority = options.reverse
    ? REVERSE_PRIORITY_MAX - (entry.index % REVERSE_PRIORITY_MAX)
    : EXPLICIT_PRIORITY_BASE - entry.index;
  return {
    name: options.name,
    description: options.description,
    priority,
    enabled: true,
    protocol: PROTOCOL[entry.protocol],
    ports: options.ports ?? [],
    sourceIps: options.sourceIps ?? [],
    destinationIps: options.destinationIps ?? [],
    sourcePorts: options.sourcePorts ?? [],
    action: options.action,
    rateLimit: entry.rateLimit,
    burstLimit: entry.burst,
    stateful: entry.stateful,
    sourceGroups: options.sourceGroups ?? [],
    destinationGroups: options.destinationGroups ?? [],
  };
}

function chainAction(config: PolicyChainConfig): acl.Action {
  return config.default === "allow" ? acl.Action.Allow : acl.Action.Drop;
}

/**
 * Compiles the policy document into one ACL per device.
 *
 * `groupSecret` derives the EasyTier group secret for a group name (`tag:x` or
 * `group:y`). It is a function so the compiler stays pure and golden-testable;
 * the service passes HMAC(master key, networkId, group) and secrets never touch
 * the database.
 */
export function compilePolicy(
  input: CompileInput,
  groupSecret: (group: string) => string,
): CompileResult {
  const resolved = resolvePolicy(input, { strict: false });
  const warnings = [...resolved.warnings];
  if (input.document.mode === "open") {
    // Open mode: no ACL is pushed at all. The document is still stored so
    // switching back to rules does not lose it.
    return {
      byDevice: new Map(),
      warnings,
      declaredGroups: new Map(),
      declaredTags: new Map(),
    };
  }
  const approved = input.devices.filter((device) => device.virtualIpv4 !== "");
  const deviceById = new Map(input.devices.map((device) => [device.id, device]));
  const chainsConfig = input.document.chains;
  const strictGroups = input.document.options.strictTags
    ? [...resolved.statements.flatMap((entry) => entry.srcTags)]
    : [];
  const strictUserGroups = input.document.options.strictGroups
    ? [...resolved.statements.flatMap((entry) => entry.srcGroups)]
    : [];
  const byDevice = new Map<string, CompiledDeviceAcl>();
  const declaredGroups = new Map<string, string[]>();
  const outboundDefaultBlock =
    chainsConfig.outbound.enabled && chainsConfig.outbound.default === "block";
  const forwardDefaultBlock =
    chainsConfig.forward.enabled && chainsConfig.forward.default === "block";

  // An allow above a later deny must be explicit in every chain that carries
  // the deny, even when the chain's default would let the allow through.
  const lastDenyIndex = Math.max(
    -1,
    ...resolved.statements
      .filter((entry) => entry.enabled && entry.action === "deny")
      .map((entry) => entry.index),
  );
  // True when every managed device filters what it receives. Only then may a
  // reply rule without a port criterion outrank a deny on the sender: the
  // receiver still drops a connection opened in the denied direction.
  const receiversFilter = chainsConfig.inbound.enabled && chainsConfig.forward.enabled;

  const nonInternet = [
    ...NON_INTERNET_CIDRS,
    ...(input.overlayCidr ? [input.overlayCidr] : []),
    ...input.routes.filter((route) => route.kind === "subnet").map((route) => route.cidr),
  ];

  /** The public part of a destination; IPv6 never goes through an exit. */
  function internetPartOf(cidr: string): string[] {
    try {
      return subtractCidrs(cidr, nonInternet);
    } catch {
      return [];
    }
  }

  /** Addresses a device sends from: its own and its approved LANs. */
  function ownAddresses(device: PolicyDevice): string[] {
    return [ipv4ToHostCidr(device.virtualIpv4), ...approvedSubnetCidrs(input.routes, device.id)];
  }

  const exitUsers = new Map<string, PolicyDevice[]>();
  for (const { deviceId, exitDeviceId } of input.exitSelections ?? []) {
    const user = approved.find((device) => device.id === deviceId);
    if (!user || deviceId === exitDeviceId) continue;
    if (!approvedExitNode(input.routes, exitDeviceId)) continue;
    exitUsers.set(exitDeviceId, [...(exitUsers.get(exitDeviceId) ?? []), user]);
  }

  /** Routers that serve an approved subnet covering `cidr`. */
  function routersFor(cidr: string): string[] {
    const routers = new Set<string>();
    for (const route of input.routes) {
      if (route.kind !== "subnet" || route.state !== "approved") continue;
      try {
        if (cidrContains(route.cidr, cidr)) routers.add(route.deviceId);
      } catch {
        // IPv6 or malformed; no router inference.
      }
    }
    return [...routers];
  }

  /** True when `cidr` and an approved subnet of `deviceId` have addresses in common. */
  function overlapsOwnSubnet(cidr: string, deviceId: string): boolean {
    try {
      return approvedSubnetCidrs(input.routes, deviceId).some((own) => cidrsOverlap(own, cidr));
    } catch {
      return false;
    }
  }

  function groupCriteria(entry: ResolvedStatement): string[] {
    return [...new Set([...strictGroups, ...strictUserGroups])].filter((group) =>
      entry.srcTags.includes(group) || entry.srcGroups.includes(group),
    );
  }

  /**
   * Destination group criteria (EasyTier `destination_groups`) for a rule whose
   * destination is this device. The destination's own advertised groups are
   * what a peer sees, so only memberships this device really has are emitted.
   */
  function destinationCriteria(
    entry: ResolvedStatement,
    device: (typeof approved)[number],
  ): string[] {
    const memberships = resolved.groupsByDevice.get(device.id) ?? [];
    const wanted = new Set<string>();
    if (input.document.options.strictTags) {
      for (const group of entry.dstGroups) if (group.startsWith("tag:")) wanted.add(group);
    }
    if (input.document.options.strictGroups) {
      for (const group of entry.dstGroups) if (group.startsWith("group:")) wanted.add(group);
    }
    return [...wanted].filter((group) => memberships.includes(group)).sort();
  }

  for (const device of approved) {
    const ownRoutes = approvedSubnetCidrs(input.routes, device.id);
    const inboundRules: acl.Rule[] = [];
    const outboundRules: acl.Rule[] = [];
    const forwardRules: acl.Rule[] = [];
    // Group secrets this device must verify in addition to advertising its own
    // memberships. Populated while rules are emitted.
    const verifiedGroups = new Set<string>();
    const isExit = approvedExitNode(input.routes, device.id);
    const exitSources = (exitUsers.get(device.id) ?? []).flatMap(ownAddresses);

    for (const entry of resolved.statements) {
      if (!entry.enabled) continue;
      const sources = sourceIpsOf(entry);
      const criteria = groupCriteria(entry);
      const isAllow = entry.action === "allow";
      const beforeDeny = entry.index < lastDenyIndex;

      /**
       * Replies of an allow that stands above a deny, at the allow's priority.
       * `servicePorts` is empty when the sender's port is not known.
       */
      const raiseReplies = (suffix: string, sourceIps: string[], servicePorts: string[]) => {
        if (!beforeDeny) return;
        const destinationIps =
          servicePorts.length > 0
            ? sources
            : receiversFilter
              ? sourceIpsOf({
                  ...entry,
                  srcDevices: entry.srcDevices.filter((source) => source.kind !== "wireguard"),
                  srcCidrs: [],
                  srcSubnets: entry.srcSubnets.filter(
                    (subnet) => subnet.viaDeviceId ?? routersFor(subnet.cidr)[0],
                  ),
                })
              : [];
        if (destinationIps.length === 0) return;
        outboundRules.push(
          baseRule(entry, {
            name: ruleSuffix(entry, suffix),
            description: `replies for ${entry.name}, above later denies`,
            action: acl.Action.Allow,
            sourceIps,
            destinationIps,
            sourcePorts: servicePorts,
            ports: entry.sourcePorts,
          }),
        );
      };

      // (1) The destination device's Inbound chain: the primary receive-side
      // rule for both allow and deny.
      const destinationDevices = entry.dst.filter(
        (target) => target.kind === "device" && target.device.id === device.id,
      );
      if (destinationDevices.length > 0) {
        const ports = mergedPorts(
          destinationDevices.map((target) => (target.kind === "device" ? target.ports : [])),
        );
        const destinationsGroups = destinationCriteria(entry, device);
        if (sources.length > 0 || criteria.length > 0) {
          if (criteria.length > 0) for (const group of criteria) verifiedGroups.add(group);
          inboundRules.push(
            baseRule(entry, {
              name: ruleSuffix(entry, "in"),
              description: describe(entry, `${device.hostname} (inbound)`),
              action: ACTION[entry.action],
              ports,
              sourcePorts: entry.sourcePorts,
              sourceIps: sources,
              sourceGroups: criteria,
              destinationGroups: destinationsGroups,
            }),
          );
        }
      }

      // (2) The source device's Outbound chain: egress is only restricted when
      // its default is block or a later deny would match the same flow.
      // Emitting the allow also creates the outbound record the reply path
      // relies on.
      const sourceDevices = entry.srcDevices;
      const needsEgressRule = !isAllow || outboundDefaultBlock || beforeDeny;
      if (sourceDevices.some((source) => source.id === device.id) && needsEgressRule) {
        const destinationIps = destinationIpsOf(entry, {
          includeSelf: (id) => id !== device.id,
        });
        if (destinationIps.length > 0) {
          outboundRules.push(
            baseRule(entry, {
              name: ruleSuffix(entry, isAllow ? "out" : "deny-out"),
              description: describe(entry, "egress"),
              action: ACTION[entry.action],
              ports: mergedPorts(entry.dst.map((target) => target.ports)),
              sourcePorts: entry.sourcePorts,
              destinationIps,
            }),
          );
        }
      }

      // (3) A source subnet: the LAN host's packets leave the router through
      // its Outbound chain, so an allow/deny is needed there when egress is
      // filtered.
      for (const subnet of entry.srcSubnets) {
        const routerId =
          subnet.viaDeviceId ??
          routersFor(subnet.cidr).find((candidate) => candidate === device.id) ??
          null;
        if (routerId !== device.id) continue;
        if (isAllow && !outboundDefaultBlock && !beforeDeny) continue;
        const destinationIps = destinationIpsOf(entry);
        if (destinationIps.length === 0) continue;
        outboundRules.push(
          baseRule(entry, {
            name: ruleSuffix(entry, isAllow ? "lan-out" : "lan-deny-out"),
            description: describe(entry, `${subnet.alias} egress`),
            action: ACTION[entry.action],
            ports: mergedPorts(entry.dst.map((target) => target.ports)),
            sourcePorts: entry.sourcePorts,
            // The router's userspace subnet proxy may present its own overlay
            // address as the source for traffic it terminates on behalf of the
            // LAN (measured: the egress chain sees the router's IP). Admit it
            // alongside the LAN range so a default-drop egress works.
            sourceIps: [subnet.cidr, ipv4ToHostCidr(device.virtualIpv4)],
            destinationIps,
          }),
        );
      }

      // (4) A destination subnet (or a CIDR covered by an approved route): the
      // router's Forward chain decides the connection.
      for (const target of entry.dst) {
        const cidr = target.kind === "cidr" || target.kind === "subnet" ? target.cidr : null;
        if (!cidr) continue;
        const routers =
          target.kind === "subnet" && target.viaDeviceId
            ? [target.viaDeviceId]
            : routersFor(cidr);
        // A deny for a range wider than the subnet still covers the subnet.
        if (
          !routers.includes(device.id) &&
          (isAllow || target.kind !== "cidr" || !overlapsOwnSubnet(cidr, device.id))
        ) {
          continue;
        }
        // Forward default allow means the router already passes an allow,
        // unless a later deny would catch it.
        if (isAllow && !forwardDefaultBlock && !beforeDeny) continue;
        if (sources.length === 0 && criteria.length === 0) continue;
        if (criteria.length > 0) for (const group of criteria) verifiedGroups.add(group);
        forwardRules.push(
          baseRule(entry, {
            name: ruleSuffix(entry, target.kind === "subnet" ? "subnet-fwd" : "fwd"),
            description: describe(entry, `${device.hostname} subnet forward`),
            action: ACTION[entry.action],
            ports: target.ports,
            sourcePorts: entry.sourcePorts,
            sourceIps: sources,
            sourceGroups: criteria,
            destinationIps: [cidr],
          }),
        );
      }

      // (5) An address that is not behind a router, on an internet exit. An
      // allow never admits more than the devices that selected the exit, and
      // never more than public addresses; a deny is taken as written.
      for (const target of isExit ? entry.dst : []) {
        if (target.kind !== "cidr" || routersFor(target.cidr).length > 0) continue;
        if (!isAllow && overlapsOwnSubnet(target.cidr, device.id)) continue; // done in (4)
        if (isAllow && !forwardDefaultBlock && !beforeDeny) continue;
        const sourceIps = isAllow ? intersectCidrs(exitSources, sources) : sources;
        const destinationIps = isAllow ? internetPartOf(target.cidr) : [target.cidr];
        if (sourceIps.length === 0 || destinationIps.length === 0) continue;
        for (const group of criteria) verifiedGroups.add(group);
        forwardRules.push(
          baseRule(entry, {
            name: ruleSuffix(entry, "exit-fwd"),
            description: describe(entry, `${device.hostname} internet exit`),
            action: ACTION[entry.action],
            ports: target.ports,
            sourcePorts: entry.sourcePorts,
            sourceIps,
            sourceGroups: criteria,
            destinationIps,
          }),
        );
      }

      // Reverse rules (allow only): replies of the flow, at the place they are
      // decided. Lower priority than every explicit rule, except above a deny
      // that follows the allow.
      if (isAllow) {
        // The destination device's egress (replies). The device's own egress
        // rule does not cover them, even when it is also a source: the service
        // port is the source port here.
        if (destinationDevices.length > 0 && sources.length > 0) {
          const ports = mergedPorts(
            destinationDevices.map((target) =>
              target.kind === "device" ? target.ports : [],
            ),
          );
          raiseReplies("reply-out", [], ports);
          if (outboundDefaultBlock) {
            outboundRules.push(
              baseRule(entry, {
                name: ruleSuffix(entry, "reply-out"),
                description: `replies for ${entry.name} (egress)`,
                action: acl.Action.Allow,
                destinationIps: sources,
                sourcePorts: entry.protocol === "tcp" || entry.protocol === "udp" ? ports : [],
                reverse: true,
              }),
            );
          }
        }
        // A source subnet's replies arrive at its router on Forward.
        for (const subnet of entry.srcSubnets) {
          const routerId =
            subnet.viaDeviceId ??
            routersFor(subnet.cidr).find((candidate) => candidate === device.id) ??
            null;
          if (routerId !== device.id || !forwardDefaultBlock) continue;
          // LANs that only `*` brought in stay out: this rule has no port
          // criterion for an any-port allow, so it would open this LAN to
          // them. Their replies pass on the outbound record.
          const destinationIps = destinationIpsOf({
            ...entry,
            dst: entry.dst.filter((target) => target.kind !== "subnet" || !target.fromAll),
          });
          if (destinationIps.length === 0) continue;
          forwardRules.push(
            baseRule(entry, {
              name: ruleSuffix(entry, "reply-fwd"),
              description: `replies for ${entry.name} into ${subnet.alias}`,
              action: acl.Action.Allow,
              sourceIps: destinationIps,
              destinationIps: [subnet.cidr],
              sourcePorts:
                entry.protocol === "tcp" || entry.protocol === "udp"
                  ? mergedPorts(entry.dst.map((target) => target.ports))
                  : [],
              reverse: true,
            }),
          );
        }
        // A destination subnet's replies leave its router through Outbound.
        for (const target of entry.dst) {
          const cidr = target.kind === "cidr" || target.kind === "subnet" ? target.cidr : null;
          if (!cidr) continue;
          const routers =
            target.kind === "subnet" && target.viaDeviceId
              ? [target.viaDeviceId]
              : routersFor(cidr);
          if (!routers.includes(device.id) || sources.length === 0) continue;
          raiseReplies("reply-lan-out", [cidr], target.ports);
          // The proxy answers from an ephemeral port, so there is none to match.
          raiseReplies("proxy-out", [ipv4ToHostCidr(device.virtualIpv4)], []);
          if (!outboundDefaultBlock) continue;
          outboundRules.push(
            baseRule(entry, {
              name: ruleSuffix(entry, "reply-lan-out"),
              description: `replies for ${entry.name} from the subnet`,
              action: acl.Action.Allow,
              sourceIps: [cidr, ipv4ToHostCidr(device.virtualIpv4)],
              destinationIps: sources,
              sourcePorts:
                entry.protocol === "tcp" || entry.protocol === "udp" ? target.ports : [],
              reverse: true,
            }),
          );
          // EasyTier's subnet proxy terminates the connection and sends the
          // return traffic itself, addressed from the router's overlay IP to
          // the original client with the proxy's own ephemeral source port.
          // There is no port criterion to match, only the peer pair.
          outboundRules.push(
            baseRule(entry, {
              name: ruleSuffix(entry, "proxy-out"),
              description: `subnet proxy replies for ${entry.name}`,
              action: acl.Action.Allow,
              sourceIps: [ipv4ToHostCidr(device.virtualIpv4)],
              destinationIps: sources,
              reverse: true,
            }),
          );
        }
      }
    }

    // The internet through this device, for the devices that selected it.
    if (exitSources.length > 0) {
      if (forwardDefaultBlock) {
        forwardRules.push(
          implicitRule({
            name: "internet-exit-fwd",
            description: "internet for the devices that selected this exit",
            priority: EXIT_PRIORITY,
            sourceIps: exitSources,
            destinationIps: internetPartOf("0.0.0.0/0"),
          }),
        );
      }
      // EasyTier's TCP proxy answers from the exit's own overlay address. A
      // device-to-device deny must not cut that, and cannot be bypassed with
      // it while the receivers filter.
      if (outboundDefaultBlock || (receiversFilter && lastDenyIndex >= 0)) {
        outboundRules.push(
          implicitRule({
            name: "internet-exit-proxy-out",
            description: "exit proxy replies",
            priority: receiversFilter ? EXPLICIT_PRIORITY_BASE + 1 : EXIT_PRIORITY,
            sourceIps: [ipv4ToHostCidr(device.virtualIpv4)],
            destinationIps: exitSources,
          }),
        );
      }
    }
    // The internet from this device, when its egress is filtered.
    const usesExit = [...exitUsers.values()].some((list) => list.includes(device));
    if (usesExit && outboundDefaultBlock) {
      outboundRules.push(
        implicitRule({
          name: "internet-exit-out",
          description: "internet through the selected exit",
          priority: EXIT_PRIORITY,
          sourceIps: ownAddresses(device),
          destinationIps: internetPartOf("0.0.0.0/0"),
        }),
      );
    }
    // A device that offers transit without an approved LAN: an exit, or a route
    // it declared that nobody approved yet. It needs a Forward chain, because a
    // missing one lets everybody through. EasyTier also classifies broadcast and
    // multicast as Forward on every receiver, so keep those arriving.
    const offersTransit = input.routes.some(
      (route) => route.deviceId === device.id && route.state !== "rejected",
    );
    if (offersTransit && forwardDefaultBlock && ownRoutes.length === 0) {
      forwardRules.push(
        implicitRule({
          name: "broadcast-fwd",
          description: "broadcast and multicast",
          priority: EXIT_PRIORITY,
          sourceIps: [],
          destinationIps: [
            "224.0.0.0/4",
            "255.255.255.255/32",
            ...(input.overlayCidr
              ? [`${formatIpv4(cidrRange(input.overlayCidr).end)}/32`]
              : []),
          ],
        }),
      );
    }

    const aclChains: acl.Chain[] = [];
    if (chainsConfig.inbound.enabled) {
      aclChains.push({
        name: chainsConfig.inbound.name ?? "easyplane-inbound",
        chainType: acl.ChainType.Inbound,
        description: "Destination-side policy enforcement",
        enabled: true,
        rules: inboundRules,
        defaultAction: chainAction(chainsConfig.inbound),
      });
    }
    if (chainsConfig.outbound.enabled) {
      aclChains.push({
        name: chainsConfig.outbound.name ?? "easyplane-outbound",
        chainType: acl.ChainType.Outbound,
        description: "Source-side policy enforcement and reply records",
        enabled: true,
        rules: outboundRules,
        defaultAction: chainAction(chainsConfig.outbound),
      });
    }
    const needsForward = ownRoutes.length > 0 || forwardRules.length > 0;
    if (chainsConfig.forward.enabled && needsForward) {
      aclChains.push({
        name: chainsConfig.forward.name ?? "easyplane-forward",
        chainType: acl.ChainType.Forward,
        description: "Subnet-router forwarding",
        enabled: true,
        rules: forwardRules,
        defaultAction: chainAction(chainsConfig.forward),
      });
    }

    // Group declarations: this device advertises its own memberships (tags and
    // user groups of its owner) and holds the secrets it must verify.
    const memberships = resolved.groupsByDevice.get(device.id) ?? [];
    const declared = new Set<string>(memberships);
    for (const group of verifiedGroups) declared.add(group);
    for (const group of input.extraDeclaredGroups?.get(device.id) ?? []) {
      declared.add(group);
    }
    const declaredList = [...declared].sort();
    declaredGroups.set(device.id, declaredList);
    const group: acl.GroupInfo = {
      declares: declaredList.map((name) => ({
        groupName: name,
        groupSecret: groupSecret(name),
      })),
      members: memberships,
    };

    byDevice.set(device.id, {
      deviceId: device.id,
      acl: { aclV1: { chains: aclChains, group } },
      warnings: [],
    });
  }

  if (warnings.length > 0) {
    for (const entry of byDevice.values()) entry.warnings = [...warnings];
  }
  return { byDevice, warnings, declaredGroups, declaredTags: declaredGroups };
}

/**
 * "Accept routes" list for a device: approved subnet routes of other devices
 * when the device asked to accept routes.
 */
export function manualRoutesFor(
  routes: readonly PolicyRouteInput[],
  deviceId: string,
  acceptRoutes: boolean,
): string[] {
  return acceptRoutes ? acceptedRoutesFor(routes, deviceId) : [];
}

// Keep the helper exported for callers that used the v1 convention.
export { ipv4ToHostCidr };
