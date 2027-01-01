import type { Device, Network } from "../db/schema.js";
import { featureStatus } from "./client-features.js";
import { isConfigReadOnly } from "./desired-config.js";
import { PEER_URL_MAX_LENGTH, peerUrlKey } from "./peers.js";

/**
 * DERP: a Tailscale-compatible relay that lets devices find each other and talk
 * when none of them has a public address. Rules from EasyTier v2.7.2
 * (`config/mod.rs::validate_derp_settings`, `connectivity/derp/mod.rs`,
 * `docs/overlay-peers.md`):
 *
 * - every peer of the network must be >= 2.7.2, because older peers mis-elect
 *   the overlay peers DERP adds and mis-weigh their routes;
 * - secure mode, a shared secret (no credentials) and a strong name/secret.
 */
export const MAX_DERP_URLS = 8;

/** Accepts exactly what the client accepts: `derp://host[:port]`. */
export function validateDerpUrl(value: string): string {
  const url = value.trim();
  const fail = (): never => {
    throw new Error(`DERP server "${url}" must look like derp://host or derp://host:port`);
  };
  if (url.length > PEER_URL_MAX_LENGTH || /\s/.test(url)) fail();
  const match = /^derp:\/\/([^/?#@]+)\/?$/i.exec(url);
  if (!match) return fail();
  let parsed: URL | undefined;
  try {
    // The client dials `https://<authority>/derp`, so that must parse too.
    parsed = new URL(`https://${match[1]}/derp`);
  } catch {
    return fail();
  }
  if (parsed.hostname === "" || parsed.port === "0") fail();
  return `derp://${parsed.host}`;
}

export function normalizeDerpUrls(values: readonly string[]): string[] {
  return [...new Map(values.map(validateDerpUrl).map((url) => [peerUrlKey(url), url])).values()];
}

const COMMON_NAMES = new Set(["default", "easytier", "mesh", "network", "test", "vpn"]);

/** Discovery addresses are derived from name + secret, so both must be strong. */
export function derpIdentityProblem(
  networkName: string,
  secret: string,
): "network_name" | "network_secret" | null {
  const name = networkName.trim();
  const length = [...name].length;
  if (length < 3 || length > 64 || COMMON_NAMES.has(name.toLowerCase())) {
    return "network_name";
  }
  const classes = [/\p{Lowercase}/u, /\p{Uppercase}/u, /\p{N}/u, /[^\p{Lowercase}\p{Uppercase}\p{N}]/u];
  if (
    secret.trim() === "" ||
    Buffer.byteLength(secret, "utf8") < 16 ||
    classes.filter((pattern) => pattern.test(secret)).length < 2
  ) {
    return "network_secret";
  }
  return null;
}

/**
 * Secure mode of a network. Peers with different secure modes refuse each
 * other, so it is always a property of the whole network. `secureMode` stays on
 * after DERP is switched off: switching back would split the network for no gain.
 */
export function usesSecureMode(
  network: Pick<Network, "secureMode" | "useRendezvous"> & { accessMode: string },
): boolean {
  return (
    network.secureMode || network.useRendezvous || network.accessMode === "credentials"
  );
}

export const DERP_BLOCKER_CODES = [
  "credentials_mode",
  "network_name",
  "network_secret",
  "rendezvous",
  "external_peer",
  "public_server",
  "device_version",
  "device_offline",
  "device_locally_managed",
] as const;

export interface DerpBlocker {
  code: (typeof DERP_BLOCKER_CODES)[number];
  /** Set for the `device_*` codes. */
  deviceId: string | null;
  /** Device name or peer URL the blocker is about. */
  subject: string | null;
  /** Reported version for `device_version`; empty when unknown. */
  version: string | null;
}

/** Everything that forbids DERP in this network right now. */
export function derpBlockers(input: {
  network: Network;
  secret: string;
  /** All devices of the network; only approved ones are in the mesh. */
  devices: readonly Device[];
  /** External URLs not linked to a device: EasyTier nodes of unknown version. */
  externalPeers: readonly string[];
  isOnline: (deviceId: string) => boolean;
}): DerpBlocker[] {
  const { network } = input;
  const blockers: DerpBlocker[] = [];
  const add = (
    code: DerpBlocker["code"],
    subject: string | null = null,
    device?: Device,
  ) =>
    blockers.push({
      code,
      subject: device ? (device.dnsName ?? device.hostname) : subject,
      deviceId: device?.id ?? null,
      version: code === "device_version" ? (device?.easytierVersion ?? "") : null,
    });

  if (network.accessMode === "credentials") add("credentials_mode");
  const identity = derpIdentityProblem(network.networkName, input.secret);
  if (identity) add(identity);
  // The panel cannot tell which version the rendezvous node runs.
  if (network.useRendezvous) add("rendezvous");
  for (const url of input.externalPeers) add("external_peer", url);
  if (network.defaultConfig?.networkingMethod === "publicServer") add("public_server");

  const switchesSecureMode = !usesSecureMode(network);
  for (const device of input.devices) {
    if (device.state !== "approved") continue;
    if (featureStatus(device, "derp").status !== "supported") {
      add("device_version", null, device);
    }
    // Peers with different secure modes refuse each other, so the switch may
    // only start when every device can receive it now.
    if (switchesSecureMode && isConfigReadOnly(device.reportedState)) {
      add("device_locally_managed", null, device);
    } else if (switchesSecureMode && !input.isOnline(device.id)) {
      add("device_offline", null, device);
    }
  }
  return blockers;
}

/** Why a device must stay out of a DERP network, or null when it may join. */
export function derpHoldReason(
  network: Pick<Network, "derpEnabled">,
  device: Pick<Device, "easytierVersion" | "clientCapabilities">,
): string | null {
  if (!network.derpEnabled) return null;
  const { status, requiredVersion } = featureStatus(device, "derp");
  if (status === "supported") return null;
  return (
    `this network uses a DERP server, which needs EasyTier ${requiredVersion} on every device; ` +
    `this device reports ${device.easytierVersion || "no version"}. ` +
    "It stays out of the network until it is upgraded or DERP is switched off"
  );
}
