import type { ListDevices200Item } from "@/api/generated/model"

export type DeviceKind =
  | "phone"
  | "router"
  | "server"
  | "windows"
  | "laptop"
  | "terminal"
/**
 * EasyTier reports the OS, not a device class, so the icon is a best-effort
 * hint (a Debian box is drawn as a server). The hostname is always next to it.
 */
export function deviceKind(os: {
  type?: string | null
  distribution?: string | null
}): DeviceKind {
  const haystack = `${os.distribution ?? ""} ${os.type ?? ""}`.toLowerCase()
  if (/(android|ios|iphone|ipad)/.test(haystack)) return "phone"
  if (/(rasp|openwrt|router|lede)/.test(haystack)) return "router"
  if (/(debian|ubuntu|centos|fedora|alpine|linux)/.test(haystack)) return "server"
  if (/windows/.test(haystack)) return "windows"
  if (/(macos|darwin|os x)/.test(haystack)) return "laptop"
  return "terminal"
}

export function osLabel(os: {
  type?: string | null
  distribution?: string | null
  version?: string | null
}): string {
  const name = os.distribution || os.type
  if (!name) return "—"
  return os.version ? `${name} ${os.version}` : name
}

/** A row needs attention when something is blocked, stale or failed. */
export function deviceHasIssue(device: ListDevices200Item): boolean {
  return (
    device.state === "blocked" ||
    device.sync === "stale" ||
    device.sync === "error" ||
    Boolean(device.lastPushError)
  )
}

export function deviceName(device: ListDevices200Item): string {
  return device.dnsName || device.hostname || device.machineId.slice(0, 8)
}

/**
 * A DNS name without doubled or trailing dots. Zones are sometimes stored with
 * a trailing dot ("et.net."), which used to render "nas-01.et.net..".
 */
export function normalizeDnsName(value: string): string {
  return value.replace(/\.{2,}/g, ".").replace(/\.+$/, "")
}

/** "name" + "zone" as one FQDN, tolerant of either part already having dots. */
export function dnsFqdn(
  name: string | null | undefined,
  zone: string | null | undefined
): string {
  const host = normalizeDnsName(name ?? "")
  const suffix = normalizeDnsName(zone ?? "").replace(/^\.+/, "")
  if (!host) return suffix
  if (!suffix) return host
  return normalizeDnsName(`${host}.${suffix}`)
}

/**
 * A system label people recognise. Android clients report a kernel build as
 * the version, so "6.1.75-android14-11" must read "Android 14"; the raw string
 * stays available under Details.
 */
export function deviceOsSummary(os: {
  type?: string | null
  distribution?: string | null
  version?: string | null
}): string {
  const haystack = `${os.distribution ?? ""} ${os.type ?? ""} ${os.version ?? ""}`
  if (/android/i.test(haystack)) {
    const token = /android[-_]?(\d{1,2}(?:\.\d+)?)/i.exec(haystack)?.[1]
    const spaced = /android\s+(\d{1,2}(?:\.\d+)?)/i.exec(haystack)?.[1]
    const bare = /^\s*(\d{1,2})(?:$|\.\d+\s*$)/.exec((os.version ?? "").trim())?.[1]
    const release = token ?? spaced ?? bare
    return release ? `Android ${release}` : "Android"
  }
  if (/(ios|iphone|ipad)/i.test(haystack)) {
    const release = /(\d+(?:\.\d+)?)/.exec(os.version ?? "")?.[1]
    return release ? `iOS ${release}` : "iOS"
  }
  return osLabel(os)
}

/** Every reported OS field, for the Details block. */
export function deviceRawOs(os: {
  type?: string | null
  distribution?: string | null
  version?: string | null
}): string {
  return [os.distribution, os.version, os.type]
    .map((entry) => entry?.trim() ?? "")
    .filter(Boolean)
    .join(" · ")
}

export type PresentationRole = "router" | "phone" | "computer"

/**
 * The role word a person uses, from the same OS hint as the icon. Linux does not
 * say whether it runs on a laptop or a server, so it is just a computer.
 */
export function deviceRole(os: {
  type?: string | null
  distribution?: string | null
}): PresentationRole {
  const kind = deviceKind(os)
  if (kind === "router") return "router"
  if (kind === "phone") return "phone"
  return "computer"
}

/**
 * Grouping for a network's device list: infrastructure (routers, servers and
 * anything that reports Linux) versus personal machines. Phones and desktops
 * share one group because they are managed the same way.
 */
export type DeviceGroup = "infrastructure" | "personal"

export function deviceGroup(os: {
  type?: string | null
  distribution?: string | null
}): DeviceGroup {
  const kind = deviceKind(os)
  if (kind === "phone" || kind === "windows" || kind === "laptop") {
    return "personal"
  }
  return "infrastructure"
}
