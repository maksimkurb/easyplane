/**
 * Form state for "Network and connection" (device page and network defaults).
 *
 * Kept as plain functions so the dirty count and the "same as the network"
 * reset are covered by unit tests without rendering.
 */

export type CompressionAlgo = "none" | "zstd"

export const COMPRESSION_LABELS: Record<CompressionAlgo, string> = {
  none: "none",
  zstd: "zstd",
}

export interface SettingsValues {
  mtu: number
  latencyFirst: boolean
  p2pOnly: boolean
  disableP2p: boolean
  relayData: boolean
  dataCompressAlgo: CompressionAlgo
  noTun: boolean
  proxyForwardBySystem: boolean
}

export type SettingField = keyof SettingsValues

export const SETTING_FIELDS: SettingField[] = [
  "mtu",
  "latencyFirst",
  "p2pOnly",
  "disableP2p",
  "relayData",
  "dataCompressAlgo",
  "noTun",
  "proxyForwardBySystem",
]

export interface PortForwardValue {
  proto: "tcp" | "udp"
  bindIp: string
  bindPort: number
  dstIp: string
  dstPort: number
  label: string | null
}

export interface Socks5Value {
  enabled: boolean
  port: number | null
}

export interface FormValues {
  settings: SettingsValues
  portForwards: PortForwardValue[]
  socks5: Socks5Value
}

/** Network defaults used to answer "what does 'same as the network' mean". */
export type NetworkSettingsValues = SettingsValues

export function toFormValues(input: {
  effective: SettingsValues
  portForwards: PortForwardValue[]
  socks5: Socks5Value
}): FormValues {
  return {
    settings: { ...input.effective },
    portForwards: input.portForwards.map((forward) => ({ ...forward })),
    socks5: { enabled: input.socks5.enabled, port: input.socks5.port },
  }
}

export function settingsEqual(
  left: SettingsValues,
  right: SettingsValues,
): boolean {
  return SETTING_FIELDS.every((field) => left[field] === right[field])
}

function portForwardsEqual(
  left: readonly PortForwardValue[],
  right: readonly PortForwardValue[],
): boolean {
  if (left.length !== right.length) return false
  return left.every((entry, index) => {
    const other = right[index]
    return (
      other !== undefined &&
      entry.proto === other.proto &&
      entry.bindIp === other.bindIp &&
      entry.bindPort === other.bindPort &&
      entry.dstIp === other.dstIp &&
      entry.dstPort === other.dstPort &&
      (entry.label ?? "") === (other.label ?? "")
    )
  })
}

/**
 * 1 per changed setting, plus one for the forward list and one for SOCKS5.
 * A whole list counts once so a long table does not drown the save bar.
 */
export function countChanges(current: FormValues, saved: FormValues): number {
  let count = SETTING_FIELDS.filter(
    (field) => current.settings[field] !== saved.settings[field],
  ).length
  if (!portForwardsEqual(current.portForwards, saved.portForwards)) count += 1
  if (
    current.socks5.enabled !== saved.socks5.enabled ||
    current.socks5.port !== saved.socks5.port
  ) {
    count += 1
  }
  return count
}

export function changedSettings(
  current: SettingsValues,
  network: NetworkSettingsValues,
): SettingField[] {
  return SETTING_FIELDS.filter((field) => current[field] !== network[field])
}

/** Dirty count for the network defaults form. */
export function countSettingsChanges(
  current: SettingsValues,
  saved: SettingsValues,
): number {
  return SETTING_FIELDS.filter((field) => current[field] !== saved[field]).length
}

/** "Same as the network" for one field. */
export function resetSetting(
  current: FormValues,
  field: SettingField,
  network: NetworkSettingsValues,
): FormValues {
  return {
    ...current,
    settings: { ...current.settings, [field]: network[field] },
  }
}

/** Null when the draft is valid, otherwise a short field-level message. */
export function validateDraft(current: FormValues): string | null {
  if (
    !Number.isInteger(current.settings.mtu) ||
    current.settings.mtu < 576 ||
    current.settings.mtu > 9000
  ) {
    return "mtu"
  }
  if (current.settings.p2pOnly && current.settings.disableP2p) {
    return "p2p"
  }
  if (
    current.socks5.enabled &&
    (current.socks5.port === null ||
      !Number.isInteger(current.socks5.port) ||
      current.socks5.port < 1 ||
      current.socks5.port > 65535)
  ) {
    return "socks5"
  }
  const seen = new Set<string>()
  for (const forward of current.portForwards) {
    if (
      !Number.isInteger(forward.bindPort) ||
      forward.bindPort < 1 ||
      forward.bindPort > 65535 ||
      !Number.isInteger(forward.dstPort) ||
      forward.dstPort < 1 ||
      forward.dstPort > 65535
    ) {
      return "forwardPort"
    }
    const key = `${forward.proto}|${forward.bindPort}`
    if (seen.has(key)) return "forwardDuplicate"
    seen.add(key)
  }
  return null
}

/** Display string for one forward row: `TCP 8080 → 192.168.40.10:80`. */
export function formatPortForward(forward: PortForwardValue): string {
  return `${forward.proto.toUpperCase()} ${forward.bindPort} → ${forward.dstIp}:${forward.dstPort}`
}
