import { formatIpv4, parseIpv4 } from "./ip.js";
import { peerUrlKey, validatePeerUrl } from "./peers.js";

/** Port EasyTier binds when a hub has no explicit listen port. */
export const DEFAULT_HUB_LISTEN_PORT = 11010;

export interface HubListenerDevice {
  isHub: boolean;
  listenPort?: number | null;
}

export interface HubEndpointDevice extends HubListenerDevice {
  externalPort?: number | null;
  advertisedEndpoints: readonly string[];
  /** Public IPv4 addresses last observed by the topology collector. */
  publicIps?: readonly string[];
}

/** A port is valid inside the full TCP/UDP range. */
export function isValidHubPort(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= 65535;
}

/** The port EasyTier actually binds: the stored value or the default. */
export function effectiveHubListenPort(
  listenPort: number | null | undefined,
): number {
  return listenPort ?? DEFAULT_HUB_LISTEN_PORT;
}

/**
 * The port other devices dial: the external port when set, otherwise the
 * listen port (Plex-style "same port inside and outside").
 */
export function effectiveHubExternalPort(
  device: Pick<HubListenerDevice, "isHub" | "listenPort"> & {
    externalPort?: number | null;
  },
): number {
  return device.externalPort ?? effectiveHubListenPort(device.listenPort);
}

/**
 * The `listener_urls` compiled for a device. A hub always binds tcp and udp on
 * its listen port (EasyTier's tunnel schemes), in addition to any listeners an
 * operator stored in the revision. Non-hubs keep the stored list unchanged.
 */
export function effectiveListenerUrls(
  stored: readonly string[],
  device: HubListenerDevice,
): string[] {
  const listeners = [...stored];
  if (!device.isHub) return listeners;
  const port = effectiveHubListenPort(device.listenPort);
  const seen = new Set(listeners.map((entry) => peerUrlKey(entry)));
  for (const scheme of ["tcp", "udp"] as const) {
    const url = `${scheme}://0.0.0.0:${port}`;
    const key = peerUrlKey(url);
    if (seen.has(key)) continue;
    seen.add(key);
    listeners.push(url);
  }
  return listeners;
}

/**
 * Public IPv4 addresses only. Private, loopback, link-local, CGNAT and
 * multicast/reserved ranges are skipped: advertising them would make peers
 * dial an address that cannot work across the internet.
 */
export function normalizePublicIpv4List(
  values: readonly string[],
): string[] {
  const addresses = new Set<number>();
  for (const value of values) {
    let address: number;
    try {
      address = parseIpv4(value);
    } catch {
      continue;
    }
    if (!isPublicIpv4(address)) continue;
    addresses.add(address);
  }
  return [...addresses].sort((left, right) => left - right).map(formatIpv4);
}

function isPublicIpv4(address: number): boolean {
  const first = (address >>> 24) & 0xff;
  const second = (address >>> 16) & 0xff;
  if (first === 0 || first === 10 || first === 127) return false;
  if (first === 169 && second === 254) return false; // link-local
  if (first === 172 && second >= 16 && second <= 31) return false;
  if (first === 192 && second === 168) return false;
  if (first === 100 && second >= 64 && second <= 127) return false; // CGNAT
  if (first >= 224) return false; // multicast, reserved, broadcast
  return true;
}

/**
 * Endpoints advertised automatically for a hub: one tcp URL per public IPv4
 * it reported through EasyTier STUN, using the external port (or the listen
 * port). These are what other devices dial after router port-forwarding.
 */
export function autoHubEndpoints(
  device: HubEndpointDevice,
  publicIps: readonly string[] = device.publicIps ?? [],
): string[] {
  if (!device.isHub) return [];
  const port = effectiveHubExternalPort(device);
  return normalizePublicIpv4List(publicIps).map(
    (address) => `tcp://${address}:${port}`,
  );
}

function addValidEndpoint(result: string[], seen: Set<string>, value: string) {
  try {
    const validated = validatePeerUrl(value);
    const key = peerUrlKey(validated);
    if (key.length === 0 || seen.has(key)) return;
    seen.add(key);
    result.push(validated);
  } catch {
    // An invalid stored endpoint is dropped here, exactly like the peer
    // compiler does; it must never break every push in the network.
  }
}

/**
 * Every endpoint other devices dial for a hub: the automatically detected
 * public addresses first, then the operator's extra addresses (DDNS names,
 * other IPs, ws/wss/quic/wg URLs). De-duplicated by URL, trailing-slash
 * insensitive.
 */
export function effectiveHubEndpoints(
  device: HubEndpointDevice,
  publicIps: readonly string[] = device.publicIps ?? [],
): string[] {
  const endpoints: string[] = [];
  const seen = new Set<string>();
  for (const endpoint of autoHubEndpoints(device, publicIps)) {
    addValidEndpoint(endpoints, seen, endpoint);
  }
  for (const endpoint of device.advertisedEndpoints) {
    addValidEndpoint(endpoints, seen, endpoint);
  }
  return endpoints;
}

/**
 * Hysteresis for the automatic public IPv4 endpoints of a hub. `public_ips` is
 * what other devices dial, so changing it restarts the whole network (every
 * peer list changes and each client runs a new config). EasyTier's STUN answer
 * can briefly gain an address when the hub's traffic egresses through another
 * uplink (a WARP-style tunnel), and adding a fresh address is harmless while
 * removing/re-adding restarts everyone. Therefore:
 *
 * - a new address is adopted after `HUB_PUBLIC_IP_ADD_STABLE_MS` of continuous
 *   observation (2 minutes, so a real dynamic-IP move still propagates fast);
 * - a confirmed address is dropped only after `HUB_PUBLIC_IP_REMOVE_STABLE_MS`
 *   of continuous absence (30 minutes, longer than the observed flap period),
 *   so a flapping address is not removed and re-added in a loop;
 * - an address that was removed and later observed again is re-added at once and
 *   from then on needs `HUB_PUBLIC_IP_RETAINED_REMOVE_STABLE_MS` of absence (24
 *   hours) to be removed, so a long-period flap cannot keep restarting peers
 *   while a dead address still goes away eventually.
 *
 * The first-ever address set of a hub is adopted immediately (no reason to
 * delay a new hub), and a probe with no STUN answer keeps the stored set.
 */
export const HUB_PUBLIC_IP_ADD_STABLE_MS = 2 * 60_000;
export const HUB_PUBLIC_IP_REMOVE_STABLE_MS = 30 * 60_000;
export const HUB_PUBLIC_IP_RETAINED_REMOVE_STABLE_MS = 24 * 60 * 60_000;
/** Key of the observation state inside `devices.reported_state`. */
export const HUB_PUBLIC_IP_OBSERVATION_KEY = "hubPublicIpObservation";
/** Bound on the retained-address list (one entry per retired address). */
const HUB_PUBLIC_IP_RETAINED_LIMIT = 16;

export interface HubPublicIpObservationState {
  /** Addresses observed but not stable yet: address -> first observation. */
  candidates?: Record<string, string>;
  /** Confirmed addresses missing from probes: address -> first absence. */
  missingSince?: Record<string, string>;
  /** Addresses removed once before; they get the longer removal window. */
  retained?: string[];
}

export interface HubPublicIpObservationOptions {
  addStableMs?: number;
  removeStableMs?: number;
}

export interface HubPublicIpObservationResult {
  publicIps: string[];
  state: HubPublicIpObservationState;
  /** True when the endpoint set used by peers actually changed. */
  changed: boolean;
}

function validIso(value: unknown): string | null {
  return typeof value === "string" && !Number.isNaN(Date.parse(value))
    ? value
    : null;
}

/** Reads the persisted observation state from a device's `reported_state`. */
export function readHubPublicIpObservationState(
  reportedState: unknown,
): HubPublicIpObservationState {
  const state =
    reportedState && typeof reportedState === "object"
      ? ((reportedState as Record<string, unknown>)[
          HUB_PUBLIC_IP_OBSERVATION_KEY
        ] as Record<string, unknown> | undefined)
      : undefined;
  if (!state || typeof state !== "object") return {};
  const candidates: Record<string, string> = {};
  const missingSince: Record<string, string> = {};
  const retained: string[] = [];
  const collectTimes = (source: unknown, target: Record<string, string>) => {
    if (!source || typeof source !== "object") return;
    for (const [address, at] of Object.entries(
      source as Record<string, unknown>,
    )) {
      const iso = validIso(at);
      if (iso) target[address] = iso;
    }
  };
  collectTimes(state.candidates, candidates);
  collectTimes(state.missingSince, missingSince);
  if (Array.isArray(state.retained)) {
    for (const address of state.retained) {
      if (typeof address === "string" && !retained.includes(address)) {
        retained.push(address);
      }
    }
  }
  return {
    ...(Object.keys(candidates).length > 0 ? { candidates } : {}),
    ...(Object.keys(missingSince).length > 0 ? { missingSince } : {}),
    ...(retained.length > 0 ? { retained } : {}),
  };
}

/**
 * Advances the stable automatic-address set of a hub by one observation.
 * `confirmed` is the set currently stored in `devices.public_ips`, `observed`
 * the normalised STUN answer of this probe. A state produced here is persisted
 * by the topology collector; only `changed` warrants repushing peer lists.
 */
export function observeHubPublicIps(
  confirmedInput: readonly string[],
  observedInput: readonly string[],
  previous: HubPublicIpObservationState | undefined,
  now: Date,
  options: HubPublicIpObservationOptions = {},
): HubPublicIpObservationResult {
  const confirmed = normalizePublicIpv4List(confirmedInput);
  const observed = normalizePublicIpv4List(observedInput);
  const addStableMs = Math.max(0, options.addStableMs ?? HUB_PUBLIC_IP_ADD_STABLE_MS);
  const removeStableMs = Math.max(
    0,
    options.removeStableMs ?? HUB_PUBLIC_IP_REMOVE_STABLE_MS,
  );
  // No STUN answer is not evidence that the address disappeared: keep the
  // stored set (the device may be behind a temporarily silent STUN server).
  if (observed.length === 0) {
    return { publicIps: confirmed, state: previous ?? {}, changed: false };
  }

  const retainedRemoveStableMs = HUB_PUBLIC_IP_RETAINED_REMOVE_STABLE_MS;
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const retained = [...(previous?.retained ?? [])];
  const previousCandidates = previous?.candidates ?? {};
  const previousMissing = previous?.missingSince ?? {};

  // First-ever address of a hub: adopt it at once, do not delay the hub.
  if (confirmed.length === 0) {
    return {
      publicIps: observed,
      state: {
        ...(retained.length > 0 ? { retained } : {}),
      },
      changed: observed.length > 0,
    };
  }

  const observedSet = new Set(observed);
  const next = [...confirmed];
  const candidates: Record<string, string> = {};
  const missingSince: Record<string, string> = {};

  for (const address of confirmed) {
    if (observedSet.has(address)) continue;
    const since = validIso(previousMissing[address]) ?? nowIso;
    const window = retained.includes(address)
      ? Math.max(removeStableMs, retainedRemoveStableMs)
      : removeStableMs;
    if (nowMs - Date.parse(since) >= window) {
      next.splice(next.indexOf(address), 1);
      // Remember it: if it comes back, removing it again takes much longer.
      if (!retained.includes(address)) retained.push(address);
      continue;
    }
    missingSince[address] = since;
  }

  for (const address of observed) {
    if (next.includes(address)) continue;
    if (retained.includes(address)) {
      // It was here before and came back: no candidate window.
      if (!next.includes(address)) next.push(address);
      continue;
    }
    const firstSeen = validIso(previousCandidates[address]) ?? nowIso;
    if (nowMs - Date.parse(firstSeen) >= addStableMs) {
      if (!next.includes(address)) next.push(address);
      continue;
    }
    candidates[address] = firstSeen;
  }

  const publicIps = normalizePublicIpv4List(next);
  const changed = !sameAddressSet(confirmed, publicIps);
  const trimmedRetained = retained.slice(-HUB_PUBLIC_IP_RETAINED_LIMIT);
  return {
    publicIps,
    state: {
      ...(Object.keys(candidates).length > 0 ? { candidates } : {}),
      ...(Object.keys(missingSince).length > 0 ? { missingSince } : {}),
      ...(trimmedRetained.length > 0 ? { retained: trimmedRetained } : {}),
    },
    changed,
  };
}

function sameAddressSet(
  left: readonly string[],
  right: readonly string[],
): boolean {
  if (left.length !== right.length) return false;
  const set = new Set(left);
  return right.every((address) => set.has(address));
}

function sameUrlSet(left: readonly string[], right: readonly string[]): boolean {
  const leftKeys = new Set(left.map(peerUrlKey));
  const rightKeys = new Set(right.map(peerUrlKey));
  if (leftKeys.size !== rightKeys.size) return false;
  for (const key of leftKeys) if (!rightKeys.has(key)) return false;
  return true;
}

/**
 * Whether new public addresses actually change what peers dial. Used by the
 * topology collector to repush peer lists only when the effective set changes,
 * not on every probe.
 */
export function hubPublicIpsChanged(
  device: HubEndpointDevice,
  previous: readonly string[],
  next: readonly string[],
): boolean {
  if (!device.isHub) return false;
  return !sameUrlSet(
    autoHubEndpoints(device, previous),
    autoHubEndpoints(device, next),
  );
}
