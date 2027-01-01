import type { TFunction } from "i18next"

import type { GetNetwork200, ListDevices200Item } from "@/api/generated/model"
import { shortVersion } from "@/lib/client-version"

type Blocker = GetNetwork200["derp"]["blockers"][number]

/** Where the thing that is in the way can be changed. */
export type DerpBlockerPlace = "security" | "connection" | "device" | null

export interface DerpBlockerGroup {
  key: string
  title: string
  text: string
  place: DerpBlockerPlace
  /** Devices to open, each with the version it reported (when that matters). */
  devices: Array<{ id: string; name: string; version: string | null }>
}

/**
 * Everything that keeps the backup path off, in plain words: what is in the
 * way, which devices, and what to do. One entry per reason.
 *
 * `rendezvous` is left out: turning the backup path on switches the EasyPlane
 * server off in the same request, so it is a consequence, not an obstacle.
 */
export function describeDerpBlockers(
  t: TFunction,
  network: Pick<GetNetwork200, "derp" | "capabilities" | "networkName">
): DerpBlockerGroup[] {
  const capability = network.capabilities.find(
    (entry) => entry.feature === "derp"
  )
  const version = capability?.requiredVersion ?? ""
  const unknown = new Set(
    capability?.blockedBy
      .filter((entry) => entry.status === "unknown")
      .map((entry) => entry.deviceId)
  )
  const groups = new Map<string, Blocker[]>()
  for (const blocker of network.derp.blockers) {
    if (blocker.code === "rendezvous") continue
    // An unreadable version is its own state, not "too old".
    const key =
      blocker.code === "device_version" && unknown.has(blocker.deviceId ?? "")
        ? "device_version_unknown"
        : blocker.code
    groups.set(key, [...(groups.get(key) ?? []), blocker])
  }
  return [...groups].map(([key, blockers]) => {
    const names = blockers.flatMap((entry) => entry.subject ?? [])
    const params = {
      version,
      count: blockers.length,
      list: names.join(", "),
      name: network.networkName,
    }
    return {
      key,
      title: t(`networkUi.derp.blockers.${key}.title`, params),
      text: t(`networkUi.derp.blockers.${key}.text`, params),
      place: key.startsWith("device_")
        ? "device"
        : key === "credentials_mode" || key === "network_secret"
          ? "security"
          : key === "external_peer"
            ? "connection"
            : null,
      devices: blockers.flatMap((entry) =>
        entry.deviceId
          ? [
              {
                id: entry.deviceId,
                name: entry.subject ?? "",
                version:
                  key === "device_version" ? shortVersion(entry.version) : null,
              },
            ]
          : []
      ),
    }
  })
}

/** How far the settings have got, from what the devices last confirmed. */
export function settingsDelivery(
  devices: readonly Pick<ListDevices200Item, "state" | "sync" | "online" | "keptOut" | "dnsName" | "hostname">[]
) {
  const approved = devices.filter((device) => device.state === "approved")
  // A refused device gets nothing until it is updated; waiting for it never ends.
  const expected = approved.filter((device) => !device.keptOut)
  const late = expected.filter((device) => device.sync !== "in-sync")
  return {
    total: approved.length,
    expected: expected.length,
    applied: expected.length - late.length,
    offline: late
      .filter((device) => device.online !== "online")
      .map((device) => device.dnsName ?? device.hostname),
  }
}

/** "derp.example.com", with or without the scheme, as the API wants it. */
export function derpUrl(value: string): string {
  const host = value.trim()
  return /^derp:\/\//i.test(host) ? host : `derp://${host}`
}
