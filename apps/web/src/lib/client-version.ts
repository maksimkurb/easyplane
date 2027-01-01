import type { GetDevice200CapabilitiesItem } from "@/api/generated/model"

type Capability = GetDevice200CapabilitiesItem
type Versioned = { capabilities?: readonly Capability[] }

/**
 * What a person would notice. The other capabilities are expert settings and
 * explain themselves next to their control.
 */
const PEOPLE_FEATURES = [
  "wireguardClients",
  "dnsDomain",
  "dnsRecords",
  "steadyConnection",
  "derp",
] as const

export type PeopleFeature = (typeof PEOPLE_FEATURES)[number]

export interface VersionSummary {
  state: "current" | "outdated" | "unknown"
  /** Version that unlocks everything; null unless outdated. */
  needed: string | null
  later: { feature: PeopleFeature; version: string }[]
}

/**
 * The server compares versions; this only groups its verdicts. A version it
 * could not read is a state of its own, never "old" and never "fine".
 */
export function versionSummary(device: Versioned): VersionSummary {
  const capabilities = device.capabilities ?? []
  const later = PEOPLE_FEATURES.flatMap((feature) => {
    const entry = capabilities.find((item) => item.feature === feature)
    return entry && entry.status !== "supported"
      ? [{ feature, version: entry.requiredVersion }]
      : []
  })
  if (
    capabilities.length === 0 ||
    capabilities.some((item) => item.reason === "version_unknown")
  ) {
    return { state: "unknown", needed: null, later }
  }
  if (later.length === 0) return { state: "current", needed: null, later }
  const needed = later
    .map((item) => item.version)
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
    .at(-1)!
  return { state: "outdated", needed, later }
}

/** "2.6.4" for "2.6.4-6d2e5a1b"; the build id only tells experts something. */
export const shortVersion = <T extends string | null | undefined>(version: T) =>
  (version && version.replace(/-[0-9a-f]{6,}$/i, "")) as T

/** The capability when it is missing or unknown, otherwise null. */
export function missingCapability(
  device: Versioned,
  feature: Capability["feature"]
): Capability | null {
  const entry = device.capabilities?.find((item) => item.feature === feature)
  return entry && entry.status !== "supported" ? entry : null
}
