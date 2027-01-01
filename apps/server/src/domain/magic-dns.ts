import { approvedSubnetCidrs, cidrContains, ipv4ToHostCidr, type RouteRecord } from "./routes.js";

/**
 * MagicDNS naming rules.
 *
 * EasyTier's MagicDNS is per instance: `enable_magic_dns` in NetworkConfig maps
 * to the `accept_dns` flag, and the DNS server answers `<hostname>.<zone>` with
 * the peer's virtual IPv4. The zone is pushed as `dns.domain` to clients >= 2.7.1;
 * older ones have no such field and always answer in `et.net.`. See
 * docs/POLICY.md ("MagicDNS").
 */

export const DEFAULT_MAGIC_DNS_ZONE = "et.net.";

/** EasyTier cuts a hostname here (`MAX_HOSTNAME_LENGTH`), so a longer name lies. */
export const DEVICE_NAME_MAX_LENGTH = 32;

const LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** Lowercases, strips a trailing dot and validates a DNS zone. */
export function normalizeDnsZone(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  const withoutTrailing = trimmed.endsWith(".")
    ? trimmed.slice(0, -1)
    : trimmed;
  if (withoutTrailing === "") {
    throw new Error("DNS zone must not be empty");
  }
  const labels = withoutTrailing.split(".");
  if (labels.length < 2) {
    throw new Error("DNS zone must have at least two labels, e.g. et.net.");
  }
  for (const label of labels) {
    if (!LABEL_RE.test(label)) {
      throw new Error(`invalid DNS zone label: "${label}"`);
    }
  }
  if (withoutTrailing.length > 200) {
    throw new Error("DNS zone is too long");
  }
  return `${withoutTrailing}.`;
}

/**
 * Turns an arbitrary client hostname into a DNS label.
 *
 * EasyTier itself accepts almost anything and only logs an error for an
 * invalid record name, so the control plane normalises it: lowercase,
 * non-alphanumerics collapsed to "-", at most what EasyTier keeps.
 */
export function toDnsLabel(raw: string): string {
  const label = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, DEVICE_NAME_MAX_LENGTH)
    .replace(/-+$/g, "");
  return label;
}

/** The name EasyTier really uses for a stored one (older ones may be longer). */
export function effectiveDeviceName(name: string): string {
  return name.toLowerCase().slice(0, DEVICE_NAME_MAX_LENGTH);
}

export function isValidDnsLabel(value: string): boolean {
  return LABEL_RE.test(value);
}

/**
 * Allocates a unique label inside one network: the requested label when free,
 * otherwise `label`, `label-2`, `label-3`, ...
 */
export function allocateDnsLabel(
  requested: string,
  taken: Iterable<string>,
  fallback = "device",
): string {
  const base = toDnsLabel(requested) || fallback;
  const used = new Set(Array.from(taken, effectiveDeviceName));
  if (!used.has(base)) return base;
  for (let suffix = 2; suffix < 10_000; suffix += 1) {
    const candidate = `${base.slice(0, DEVICE_NAME_MAX_LENGTH - String(suffix).length - 1)}-${suffix}`;
    if (!used.has(candidate)) return candidate;
  }
  throw new Error(`cannot allocate a unique DNS name for "${requested}"`);
}

/** One A record of the network's own, ready for `dns.zone`. */
export interface CompiledDnsRecord {
  name: string;
  ipv4: string;
}

/**
 * `lan_closed`: the home network is not shared (any more), so the address is
 * out of reach. `device_inactive`: the device is blocked or has no address.
 */
export type DnsRecordState = "active" | "lan_closed" | "device_inactive";

/**
 * What a name points to right now. A second name for a device stores no
 * address, so it follows the device when that is re-addressed; this is why
 * A records are enough and CNAME is not offered.
 */
export function resolveDnsRecord(
  record: { deviceId: string; address: string | null },
  device: { state: string; virtualIpv4: string | null } | undefined,
  approvedRoutes: readonly RouteRecord[],
): { ipv4: string | null; state: DnsRecordState } {
  if (device?.state !== "approved" || !device.virtualIpv4) {
    return { ipv4: record.address, state: "device_inactive" };
  }
  if (record.address === null) return { ipv4: device.virtualIpv4, state: "active" };
  return {
    ipv4: record.address,
    state: lanContains(approvedRoutes, record.deviceId, record.address)
      ? "active"
      : "lan_closed",
  };
}

/** Whether the device shares a home network with this address in it. */
export function lanContains(
  approvedRoutes: readonly RouteRecord[],
  deviceId: string,
  address: string,
): boolean {
  return approvedSubnetCidrs(approvedRoutes, deviceId).some((cidr) => cidrContains(cidr, ipv4ToHostCidr(address)));
}

/** Names that work now, without one a device took in the meantime. */
export function compileDnsRecords(
  records: ReadonlyArray<{ name: string; deviceId: string; address: string | null }>,
  devices: ReadonlyArray<{
    id: string;
    state: string;
    dnsName: string | null;
    virtualIpv4: string | null;
  }>,
  approvedRoutes: readonly RouteRecord[],
): CompiledDnsRecord[] {
  const byId = new Map(devices.map((device) => [device.id, device]));
  const taken = new Set(devices.map((device) => device.dnsName?.toLowerCase()));
  return records.flatMap((record) => {
    const { ipv4, state } = resolveDnsRecord(record, byId.get(record.deviceId), approvedRoutes);
    return state === "active" && ipv4 !== null && !taken.has(record.name)
      ? [{ name: record.name, ipv4 }]
      : [];
  });
}

export interface ResolvedName {
  hostname: string;
  zone: string;
  fqdn: string;
  ipv4: string | null;
}

export function magicDnsName(
  hostname: string,
  zone: string,
): { hostname: string; zone: string; fqdn: string } {
  const normalizedZone = normalizeDnsZone(zone);
  return {
    hostname,
    zone: normalizedZone,
    fqdn: `${hostname}.${normalizedZone}`,
  };
}
