/**
 * Imported/auto subnet names encode the route: `owrt-h1-192-168-40-0-23` is
 * 192.168.40.0/23 behind owrt-h1. Nobody should read that as a name, so the UI
 * shows the address and the exit device instead.
 */
export function parseAutoSubnetName(
  name: string
): { cidr: string; via: string } | null {
  const match =
    /^(.+?)-(\d{1,3})-(\d{1,3})-(\d{1,3})-(\d{1,3})-(\d{1,2})$/.exec(name)
  if (!match) return null
  const octets = match.slice(2, 6).map(Number)
  const prefix = Number(match[6])
  if (octets.some((octet) => octet > 255) || prefix > 32) return null
  return { cidr: `${octets.join(".")}/${prefix}`, via: match[1]! }
}

export type PrettySubnet = {
  /** Human name, or the CIDR when the stored name is machine-made. */
  label: string
  via?: string
  /** True when the stored name was replaced by an address. */
  auto: boolean
}

export function prettySubnetName(
  name: string,
  cidr?: string,
  via?: string
): PrettySubnet {
  const parsed = parseAutoSubnetName(name)
  if (!parsed) {
    return { label: name, ...(via ? { via } : {}), auto: false }
  }
  return {
    label: cidr ?? parsed.cidr,
    via: via ?? parsed.via,
    auto: true,
  }
}
