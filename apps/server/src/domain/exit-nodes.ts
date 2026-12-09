import { formatIpv4, parseIpv4 } from "./ip.js";
import type { RouteRecord } from "./routes.js";

/**
 * Internet-exit selection (`NetworkConfig.exit_nodes`).
 *
 * A revision stores the target *device id* (or one id per selected exit), so a
 * later re-addressing of the target cannot leave a stale address in history;
 * the virtual IPv4 is resolved from the target every time a config is compiled.
 * A client, however, reports a list of addresses, so deviations and the
 * compiled config use canonical IPv4 strings.
 *
 * Eligibility is the existing approved-routes consent model, not a new one: the
 * target must be an approved device in the same network, have a virtual IPv4,
 * and carry an **approved** `exit_node` route. The route may come from the
 * panel or from the device itself; both are an admin-approved offer. A
 * pending/rejected route is not offered as an exit target.
 */

export const EXIT_NODES_FIELD = "exit_nodes";

export interface ExitNodeRouteRecord extends RouteRecord {
  source?: "panel" | "device_declared";
}

export interface ExitNodeTargetDevice {
  id: string;
  networkId: string;
  state: "pending" | "approved" | "blocked";
  virtualIpv4: string | null;
}

export interface ExitNodeSourceDevice {
  id: string;
  networkId: string;
}

/**
 * True when `deviceId` has an approved exit-node route, whether the panel
 * requested it or the device declared it.
 */
export function isApprovedExitNode(
  routes: readonly ExitNodeRouteRecord[],
  deviceId: string,
): boolean {
  return routes.some(
    (route) =>
      route.deviceId === deviceId &&
      route.kind === "exit_node" &&
      route.state === "approved",
  );
}

/**
 * Whether `target` may be selected as an exit by a device in `networkId`.
 * `sourceDeviceId` is excluded so a device can never exit through itself.
 */
export function isEligibleExitNodeTarget(
  target: ExitNodeTargetDevice | undefined,
  sourceDeviceId: string,
  networkId: string,
  routes: readonly ExitNodeRouteRecord[],
): target is ExitNodeTargetDevice {
  if (!target) return false;
  if (target.id === sourceDeviceId) return false;
  if (target.networkId !== networkId) return false;
  if (target.state !== "approved") return false;
  if (!target.virtualIpv4 || target.virtualIpv4.trim() === "") return false;
  return isApprovedExitNode(routes, target.id);
}

/**
 * The virtual IPv4 to push for one selected target. Null while the target is
 * absent, stale (deleted), or no longer eligible.
 */
export function exitNodeIpv4For(
  source: ExitNodeSourceDevice,
  target: ExitNodeTargetDevice | undefined,
  routes: readonly ExitNodeRouteRecord[],
): string | null {
  if (!target) return null;
  if (!isEligibleExitNodeTarget(target, source.id, source.networkId, routes)) {
    return null;
  }
  try {
    // Canonicalise so drift comparison and the client's echo use one spelling.
    return formatIpv4(parseIpv4(target.virtualIpv4!));
  } catch {
    return null;
  }
}

/** Eligible targets for a device, in the input order. */
export function eligibleExitNodeTargets<T extends ExitNodeTargetDevice>(
  devices: readonly T[],
  sourceDeviceId: string,
  networkId: string,
  routes: readonly ExitNodeRouteRecord[],
): T[] {
  return devices.filter((device) =>
    isEligibleExitNodeTarget(device, sourceDeviceId, networkId, routes),
  );
}

/**
 * Resolves the device ids stored in a revision to the ordered list of virtual
 * IPv4 addresses the client must receive. Ineligible or missing targets drop
 * out, exactly like the single-target case. Order is preserved because EasyTier
 * picks the first reachable exit.
 */
export function resolveExitNodeIps(
  source: ExitNodeSourceDevice,
  targetIds: readonly string[],
  devices: readonly ExitNodeTargetDevice[],
  routes: readonly ExitNodeRouteRecord[],
): string[] {
  const byId = new Map(devices.map((device) => [device.id, device]));
  const result: string[] = [];
  const seen = new Set<string>();
  for (const targetId of targetIds) {
    if (seen.has(targetId)) continue;
    seen.add(targetId);
    const ip = exitNodeIpv4For(source, byId.get(targetId), routes);
    if (ip && !result.includes(ip)) result.push(ip);
  }
  return result;
}

/**
 * Canonical spelling of client-reported `exit_nodes`. Order is significant
 * (priority), duplicates are meaningless. Invalid entries are kept as trimmed
 * strings so a malformed report still produces a readable deviation instead of
 * being silently dropped.
 */
export function normalizeExitNodeIps(
  values: readonly string[] | undefined,
): string[] {
  const result: string[] = [];
  for (const value of values ?? []) {
    const trimmed = value.trim();
    if (trimmed === "") continue;
    let canonical = trimmed;
    try {
      canonical = formatIpv4(parseIpv4(trimmed));
    } catch {
      // Keep the raw value; it can still be compared and displayed.
    }
    if (!result.includes(canonical)) result.push(canonical);
  }
  return result;
}

export function sameExitNodeList(
  a: readonly string[] | undefined,
  b: readonly string[] | undefined,
): boolean {
  const left = normalizeExitNodeIps(a);
  const right = normalizeExitNodeIps(b);
  return (
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  );
}
