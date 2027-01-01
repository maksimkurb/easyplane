import type { ListDevices200Item } from "@/api/generated/model"
import { deviceKind } from "@/lib/device-presentation"
import { deriveDeviceStatus, type DeviceStatusInput } from "@/lib/device-status"
import { isPublicIpv4 } from "@/lib/exit-command"

/**
 * What the panel can honestly say about one device's way to the internet.
 * There is no "works": nothing measures it, so the best state is the one a
 * person confirmed.
 */
export type ExitPhase =
  | "direct"
  | "notShared"
  | "unavailable"
  | "offline"
  | "failed"
  | "applying"
  | "exitOffline"
  | "step"
  | "unchecked"
  | "checked"

type Os = ListDevices200Item["os"]

export type ManualStep = "linux" | "openwrt" | null

/** Linux needs a command on the device itself; the panel cannot run it. */
export function manualStep(os: Os): ManualStep {
  const text = `${os.distribution ?? ""} ${os.type ?? ""}`.toLowerCase()
  const kind = deviceKind(os)
  if (kind === "phone" || kind === "windows" || kind === "laptop") return null
  if (/(openwrt|lede|immortalwrt)/.test(text)) return "openwrt"
  return "linux"
}

/** What the person said they did, for one delivery of the settings. */
export interface ExitNote {
  exitId: string
  appliedAt: string | null
  checkedAt: string | null
}

const noteKey = (deviceId: string) => `easyplane.exit-note.${deviceId}`

// ponytail: kept in this browser only; a server field if several admins need it.
export function readExitNote(deviceId: string): ExitNote | null {
  try {
    const value: unknown = JSON.parse(
      localStorage.getItem(noteKey(deviceId)) ?? "null"
    )
    return value && typeof value === "object" && "exitId" in value
      ? (value as ExitNote)
      : null
  } catch {
    return null
  }
}

export function writeExitNote(deviceId: string, note: ExitNote): void {
  try {
    localStorage.setItem(noteKey(deviceId), JSON.stringify(note))
  } catch {
    // Private mode: the state simply stays "one step left".
  }
}

export function exitPhase(input: {
  device: DeviceStatusInput & { os: Os; appliedAt: string | null }
  exit: { id: string; online: ListDevices200Item["online"] } | null
  /** The chosen device still shares its internet. */
  shared: boolean
  noTun: boolean
  note: ExitNote | null
}): ExitPhase {
  const { device, exit, note } = input
  if (!exit) return "direct"
  if (!input.shared) return "notShared"
  if (input.noTun) return "unavailable"
  const status = deriveDeviceStatus(device)
  if (!status.connected) return "offline"
  if (status.kind === "push-failed") return "failed"
  if (status.kind === "updating") return "applying"
  if (exit.online !== "online") return "exitOffline"
  // Every delivery restarts EasyTier, and that undoes the command.
  const valid =
    note?.exitId === exit.id && note.appliedAt === device.appliedAt ? note : null
  if (valid?.checkedAt) return "checked"
  return manualStep(device.os) !== null && !valid ? "step" : "unchecked"
}

/** Public addresses a website would see when the exit is used. */
export function exitPublicIps(device: {
  publicIps?: readonly string[]
  sourceIp: string
}): string[] {
  const reported = (device.publicIps ?? []).filter(isPublicIpv4)
  if (reported.length > 0) return [...new Set(reported)]
  return isPublicIpv4(device.sourceIp) ? [device.sourceIp] : []
}
