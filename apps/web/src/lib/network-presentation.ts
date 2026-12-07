import type { TFunction } from "i18next"

import type { ListDevices200Item } from "@/api/generated/model"
import { deviceRole } from "@/lib/device-presentation"

interface DeviceRouteSummary {
  kind: "subnet" | "exit_node"
  state: "pending" | "approved" | "rejected"
}

/**
 * One line under a device name in a network list: what the device is and what
 * it does for the mesh. A description written by a person wins over the role
 * word; capabilities from approved routes follow either way.
 */
export function devicePurpose(
  t: TFunction,
  device: ListDevices200Item,
  routes: DeviceRouteSummary[]
): string {
  const subnets = routes.filter(
    (route) => route.kind === "subnet" && route.state === "approved"
  ).length
  const exit = routes.some(
    (route) => route.kind === "exit_node" && route.state === "approved"
  )

  const capabilities: string[] = []
  if (subnets > 0 && exit) {
    capabilities.push(
      t("redesign.network.shareSubnetsAndInternet", { count: subnets })
    )
  } else if (subnets > 0) {
    capabilities.push(t("redesign.network.shareSubnets", { count: subnets }))
  } else if (exit) {
    capabilities.push(t("redesign.network.internet"))
  }
  if (device.isHub) capabilities.push(t("redesign.network.accepts"))

  const role = t(`redesign.roles.${deviceRole(device.os)}`)
  const primary = device.description?.trim() || role
  return capabilities.length > 0
    ? `${primary} · ${capabilities.join(" · ")}`
    : primary
}
