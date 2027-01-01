import { deviceRole } from "@/lib/device-presentation"
import type {
  GetNetwork200,
  ListDevices200Item,
} from "@/api/generated/model"

/**
 * Several devices are connected to the panel, but the network gives them
 * nowhere to meet: no device to dial, no external address, no EasyPlane server
 * and no backup path. Derived from the settings; nothing is measured.
 */
export function hasNoMeetingPoint(
  network: Pick<GetNetwork200, "peerPlan" | "rendezvous" | "derp">,
  devices: readonly Pick<ListDevices200Item, "state" | "online">[]
): boolean {
  const online = devices.filter(
    (device) => device.state === "approved" && device.online === "online"
  ).length
  return (
    online >= 2 &&
    !network.peerPlan.hasPeerEndpoint &&
    !network.rendezvous.useBundled &&
    !network.derp.enabled
  )
}

export type VersionState = "current" | "outdated" | "unknown"

/** The server's verdict on the client version; nothing is compared here. */
export function versionState(
  device: Pick<ListDevices200Item, "capabilities">
): VersionState {
  const reasons = device.capabilities.map((entry) => entry.reason)
  if (reasons.includes("version_unknown")) return "unknown"
  return reasons.includes("version_too_old") ? "outdated" : "current"
}

/**
 * The devices a phone can connect through, best first: already a meeting
 * point, then online, then a router or a server that is usually always on.
 */
export function phoneHosts(devices: readonly ListDevices200Item[]) {
  const score = (device: ListDevices200Item) =>
    (device.isHub ? 4 : 0) +
    (device.online === "online" ? 2 : 0) +
    (["router", "server"].includes(deviceRole(device.os)) ? 1 : 0)
  return devices
    .filter((device) => device.state === "approved")
    .sort((left, right) => score(right) - score(left))
}
