import { MonitorIcon, SmartphoneIcon } from "lucide-react"

import { DeviceIcon } from "@/components/device/device-icon"
import type { AccessDevice } from "@/lib/access-policy"

/** The same icon a device has everywhere else, for lists of access subjects. */
export function SubjectDeviceIcon({
  device,
  className,
}: {
  device?: Pick<AccessDevice, "kind" | "os" | "hostname">
  className?: string
}) {
  if (device?.kind === "wireguard")
    return <SmartphoneIcon aria-hidden="true" className={className} />
  return device?.os ? (
    <DeviceIcon className={className} hostname={device.hostname} os={device.os} />
  ) : (
    <MonitorIcon aria-hidden="true" className={className} />
  )
}
