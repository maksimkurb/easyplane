import type { TFunction } from "i18next"

import type { ListDevices200Item } from "@/api/generated/model"
import { deviceRole } from "@/lib/device-presentation"
import { deriveDeviceStatus } from "@/lib/device-status"
import { versionState } from "@/lib/network-health"

interface DeviceRouteSummary {
  kind: "subnet" | "exit_node"
  state: "pending" | "approved" | "rejected"
}

/**
 * The line under a device name: what the device is, what it does for the
 * others and what needs a look. A description written by a person wins over
 * the role word. Nothing here claims that traffic flows: the panel does not
 * measure it.
 */
export function devicePurpose(
  t: TFunction,
  device: ListDevices200Item,
  routes: readonly DeviceRouteSummary[],
  /** Name of the device this one should reach the internet through. */
  exitName?: string | null
): string {
  const approved = routes.filter((route) => route.state === "approved")
  const shares = [
    approved.some((route) => route.kind === "exit_node")
      ? t("networkUi.home.sharesInternet")
      : null,
    approved.some((route) => route.kind === "subnet")
      ? t("networkUi.home.sharesHome")
      : null,
  ].filter((entry): entry is string => entry !== null)
  const version = versionState(device)
  const parts = [
    device.description?.trim() || t(`redesign.roles.${deviceRole(device.os)}`),
    shares.length > 0
      ? shares.join(", ").replace(/^./, (letter) => letter.toUpperCase())
      : null,
    exitName ? t("networkUi.home.usesExit", { name: exitName }) : null,
    deriveDeviceStatus(device).kind === "push-failed"
      ? t("networkUi.home.notApplied")
      : null,
    device.configManagedLocally ? t("networkUi.home.local") : null,
    version === "outdated" ? t("networkUi.home.outdated") : null,
    version === "unknown" ? t("networkUi.home.versionUnknown") : null,
  ]
  return parts
    .filter((part): part is string => Boolean(part))
    .map((part) => part.replace(/\.$/, ""))
    .join(". ")
}
