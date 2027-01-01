/** IPv4 range helpers for the home network screens. */

function parseIp(value: string): number | null {
  const parts = value.trim().split(".")
  if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/.test(part)))
    return null
  const octets = parts.map(Number)
  if (octets.some((octet) => octet > 255)) return null
  return octets.reduce((sum, octet) => sum * 256 + octet, 0)
}

const formatIp = (value: number) =>
  [24, 16, 8, 0].map((shift) => Math.floor(value / 2 ** shift) % 256).join(".")

function range(cidr: string): { start: number; end: number; prefix: number } | null {
  const [address, prefixText, extra] = cidr.trim().split("/")
  const ip = parseIp(address ?? "")
  if (ip === null || extra !== undefined || !/^\d{1,2}$/.test(prefixText ?? ""))
    return null
  const prefix = Number(prefixText)
  if (prefix > 32) return null
  const size = 2 ** (32 - prefix)
  const start = ip - (ip % size)
  return { start, end: start + size - 1, prefix }
}

export const isCidr = (value: string) => range(value) !== null

export function cidrsOverlap(a: string, b: string): boolean {
  const left = range(a)
  const right = range(b)
  return Boolean(
    left && right && left.start <= right.end && right.start <= left.end
  )
}

/**
 * The home range behind a router address. Homes use /24 almost without
 * exception; anything else is typed in by hand.
 */
export function homeRange(routerAddress: string): string | null {
  const ip = parseIp(routerAddress)
  if (ip === null) return null
  const home =
    Math.floor(ip / 2 ** 24) === 10 ||
    Math.floor(ip / 2 ** 20) === 172 * 16 + 1 ||
    Math.floor(ip / 2 ** 16) === 192 * 256 + 168
  return home ? `${formatIp(ip - (ip % 256))}/24` : null
}

/** "192.168.50.1–254" for a home-sized range, otherwise the CIDR itself. */
export function rangeLabel(cidr: string): string {
  const value = range(cidr)
  if (!value || value.prefix < 24 || value.prefix > 30) return cidr
  return `${formatIp(value.start + 1)}–${(value.end - 1) % 256}`
}
