import type {
  ListDevices200Item,
  ListNetworkDeviations200Item,
} from "@/api/generated/model"
import { deviceName } from "@/lib/device-presentation"

/** One row of the "Needs attention" block for a client-side change. */
export interface NetworkDeviationSummary {
  deviceId: string
  deviceName: string
  clientName: string
  panelName: string | null
}

/**
 * Client deviations that wait for a decision, as the approvals block shows
 * them. The network endpoint returns addresses; names come from the same
 * device list the page already has, so no per-device request is needed.
 */
export function summarizeDeviations(
  devices: readonly ListDevices200Item[],
  deviations: readonly ListNetworkDeviations200Item[]
): NetworkDeviationSummary[] {
  const nameById = new Map(
    devices.map((device) => [device.id, deviceName(device)])
  )
  const idByIp = new Map(
    devices
      .filter((device) => device.virtualIpv4)
      .map((device) => [device.virtualIpv4 as string, device.id])
  )
  return deviations
    .filter((deviation) => deviation.field === "exit_nodes")
    .map((deviation) => {
      const values = Array.isArray(deviation.clientValue)
        ? (deviation.clientValue as unknown[]).filter(
            (value): value is string => typeof value === "string"
          )
        : []
      const clientId = values
        .map((value) => idByIp.get(value))
        .find((value): value is string => Boolean(value))
      const device = devices.find((entry) => entry.id === deviation.deviceId)
      const panelName = device?.exitNodeDeviceId
        ? (nameById.get(device.exitNodeDeviceId) ?? null)
        : null
      return {
        deviceId: deviation.deviceId,
        deviceName: nameById.get(deviation.deviceId) ?? "",
        clientName: clientId
          ? (nameById.get(clientId) ?? values[0] ?? "")
          : (values[0] ?? ""),
        panelName,
      }
    })
}

/** Device ids whose client-side exit differs from the panel. */
export function deviationDeviceIds(
  deviations: readonly ListNetworkDeviations200Item[]
): Set<string> {
  return new Set(
    deviations
      .filter((deviation) => deviation.field === "exit_nodes")
      .map((deviation) => deviation.deviceId)
  )
}
