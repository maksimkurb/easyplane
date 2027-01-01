import { acl } from "@easyplane/proto";

import { formatIpv4 } from "../ip.js";
import { cidrContains, cidrRange, cidrsOverlap } from "../routes.js";
import type { AccessTarget } from "./access.js";
import { evaluateCidrReachability, evaluateReachability, ipMatches } from "./evaluate.js";

/**
 * "What can this device open", answered by running packets through the compiled
 * ACLs. One packet per class the rules can tell apart is enough: the edges of
 * every port range, one port no rule names, and the edges of every address
 * range inside a LAN.
 */

export type AccessLevel = "full" | "partly" | "none";

/** A sender: a device, or the hosts of a home LAN behind a router. */
export interface AccessSource {
  key: string;
  kind: "device" | "lan";
  /** The device itself, or the router the LAN's packets leave through. */
  deviceId: string;
  ip: string;
  cidr: string | null;
}

/** Compiled ACLs by device id. An empty map is an open network. */
export type AclSnapshot = ReadonlyMap<string, { acl: acl.Acl }>;

interface PortRange {
  start: number;
  end: number;
}

const NO_ACL: acl.Acl = { aclV1: undefined };

/** Only the rules whose addresses match this packet or its answer. */
function narrow(value: acl.Acl, srcIp: string, dstIp: string, answerIp: string): acl.Acl {
  if (!value.aclV1) return value;
  const hit = (rule: acl.Rule, from: string, to: string) =>
    (rule.sourceIps.length === 0 || ipMatches(rule.sourceIps, from)) &&
    (rule.destinationIps.length === 0 || ipMatches(rule.destinationIps, to));
  return {
    aclV1: {
      ...value.aclV1,
      chains: value.aclV1.chains.map((chain) => ({
        ...chain,
        rules: chain.rules.filter(
          (rule) =>
            hit(rule, srcIp, dstIp) ||
            (chain.chainType === acl.ChainType.Outbound && hit(rule, answerIp, srcIp)),
        ),
      })),
    },
  };
}

function portSamples(acls: readonly acl.Acl[]): number[] {
  const ranges: PortRange[] = [];
  for (const value of acls) {
    for (const chain of value.aclV1?.chains ?? []) {
      for (const rule of chain.rules) {
        // A reply rule names the service as its source port.
        for (const spec of [...rule.ports, ...rule.sourcePorts]) {
          const [start, end] = spec.split("-").map(Number);
          ranges.push({ start: start!, end: end ?? start! });
        }
      }
    }
  }
  const ports = new Set(ranges.flatMap((range) => [range.start, range.end]));
  let other = 1;
  for (const range of ranges.sort((left, right) => left.start - right.start)) {
    if (range.start > other) break;
    other = Math.max(other, range.end + 1);
  }
  if (other <= 65_535) ports.add(other);
  return [...ports];
}

/** One address per part of `ranges` the rules treat differently. */
function addressSamples(ranges: readonly string[], acls: readonly acl.Acl[]): string[] {
  const edges = new Set(ranges.map((range) => cidrRange(range).start));
  for (const value of acls) {
    for (const chain of value.aclV1?.chains ?? []) {
      for (const rule of chain.rules) {
        for (const cidr of [...rule.sourceIps, ...rule.destinationIps]) {
          if (cidr.includes(":")) continue;
          for (const range of ranges) {
            if (!cidrsOverlap(range, cidr) || cidrContains(cidr, range)) continue;
            const { start, end } = cidrRange(cidr);
            edges.add(start);
            if (end < cidrRange(range).end) edges.add(end + 1);
          }
        }
      }
    }
  }
  return [...edges]
    .filter((edge) =>
      ranges.some((range) => edge >= cidrRange(range).start && edge <= cidrRange(range).end),
    )
    .map(formatIpv4);
}

/**
 * Whether `source` may open `target`, once per snapshot. The snapshots are
 * judged by the same packets, so the results can be compared entry by entry.
 * Null when the pair never meets a filter (a device and itself, or the LAN
 * behind it).
 *
 * ponytail: every pair is evaluated, O(devices²). Fine for a home network;
 * evaluate per setting instead of per device if networks grow to hundreds.
 */
export function reachFlows(
  snapshots: readonly AclSnapshot[],
  source: AccessSource,
  target: AccessTarget,
  ipOf: (deviceId: string) => string,
): boolean[][] | null {
  if (source.deviceId === target.deviceId) return null;
  const routerIp = ipOf(target.deviceId);
  const sender = snapshots.map((snapshot) => snapshot.get(source.deviceId)?.acl ?? NO_ACL);
  const receiver = snapshots.map((snapshot) => snapshot.get(target.deviceId)?.acl ?? NO_ACL);
  const srcIps = source.cidr ? addressSamples([source.cidr], [...sender, ...receiver]) : [source.ip];
  const dstIps = target.cidr
    ? addressSamples(target.ranges, [...sender, ...receiver])
    : [routerIp];

  const results = snapshots.map((): boolean[] => []);
  for (const srcIp of srcIps) {
    for (const dstIp of dstIps) {
      const srcAcls = sender.map((value) => narrow(value, srcIp, dstIp, dstIp));
      const dstAcls = receiver.map((value) => narrow(value, srcIp, dstIp, routerIp));
      const packets = [
        { protocol: "icmp" as const },
        ...portSamples([...srcAcls, ...dstAcls]).flatMap((port) => [
          { protocol: "tcp" as const, port },
          { protocol: "udp" as const, port },
        ]),
      ];
      snapshots.forEach((_, index) => {
        const srcAcl = srcAcls[index]!;
        const dstAcl = dstAcls[index]!;
        const srcTags = srcAcl.aclV1?.group?.members ?? [];
        for (const packet of packets) {
          const result = target.cidr
            ? evaluateCidrReachability({
                srcAcl,
                routerAcl: dstAcl,
                routerIp,
                srcIp,
                cidr: `${dstIp}/32`,
                srcTags,
                ...packet,
              })
            : evaluateReachability({
                srcAcl,
                dstAcl,
                srcIp,
                dstIp,
                srcTags,
                dstTags: dstAcl.aclV1?.group?.members ?? [],
                ...packet,
              });
          results[index]!.push(result.allowed);
        }
      });
    }
  }
  return results;
}

export function levelOf(flows: readonly boolean[]): AccessLevel {
  if (flows.every(Boolean)) return "full";
  return flows.some(Boolean) ? "partly" : "none";
}
