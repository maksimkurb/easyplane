import type {
  GetNetworkAccess200,
  GetNetworkAccess200Access,
  GetNetworkAccess200ResourcesItem,
  GetNetworkAccess200ResourcesItemSetting,
  GetNetworkPolicy200,
  SaveNetworkPolicyBody,
  ValidateNetworkPolicy200AccessChangesItem,
} from "@/api/generated/model"

/**
 * The access list: who may open which device or home network. The server
 * resolves and evaluates it; this file only edits the document and groups the
 * answers for display.
 */

export type NetworkAccess = GetNetworkAccess200
export type AccessListSettings = GetNetworkAccess200Access
export type AccessResource = GetNetworkAccess200ResourcesItem
export type AccessSetting = GetNetworkAccess200ResourcesItemSetting
export type AccessChange = ValidateNetworkPolicy200AccessChangesItem

type Service = NonNullable<AccessSetting["services"]>[number]

export const ACCESS_SERVICES = [
  { id: "files", protocol: "tcp", ports: ["445"] },
  { id: "web", protocol: "tcp", ports: ["80", "443"] },
  { id: "desktop", protocol: "tcp", ports: ["3389"] },
  { id: "ssh", protocol: "tcp", ports: ["22"] },
  { id: "print", protocol: "tcp", ports: ["631", "9100"] },
] as const satisfies ReadonlyArray<Service & { id: string }>

export type AccessServiceId = (typeof ACCESS_SERVICES)[number]["id"]

/** The preset a stored service is, or null for one written by hand. */
export function serviceId(service: Service): AccessServiceId | null {
  const same = (preset: (typeof ACCESS_SERVICES)[number]) =>
    preset.protocol === service.protocol &&
    [...preset.ports].sort().join() === [...service.ports].sort().join()
  return ACCESS_SERVICES.find(same)?.id ?? null
}

/** Adds or removes a service; removing the last one allows everything again. */
export function toggleService(
  services: Service[] | undefined,
  id: AccessServiceId
): Service[] | undefined {
  const { protocol, ports } = ACCESS_SERVICES.find((entry) => entry.id === id)!
  const current = services ?? []
  const next = current.some((service) => serviceId(service) === id)
    ? current.filter((service) => serviceId(service) !== id)
    : [...current, { protocol, ports: [...ports] }]
  return next.length > 0 ? next : undefined
}

function isDefault(access: AccessListSettings, setting: AccessSetting) {
  if (setting.services) return false
  return access.default === "members"
    ? setting.who === "members"
    : Array.isArray(setting.who) && setting.who.length === 0
}

/** Stores a setting; one that equals the default needs no entry. */
export function withSetting(
  access: AccessListSettings,
  key: string,
  setting: AccessSetting
): AccessListSettings {
  const resources = { ...access.resources }
  if (isDefault(access, setting)) delete resources[key]
  else resources[key] = setting
  return { ...access, resources }
}

/**
 * The stored document as it may be sent back. Tags and people groups are left
 * out: they are edited on their own, and a copy could undo somebody else's
 * change.
 */
export function editableDocument(
  policy: GetNetworkPolicy200
): Record<string, unknown> {
  const document: Record<string, unknown> = { version: 2, ...policy.document }
  delete document.tags
  delete document.userGroups
  return document
}

/**
 * The document to validate and save. The automatic "everyone may open everything" rule would make the
 * list meaningless, so the list takes its place; the caller says so.
 */
export function accessPolicyBody(
  view: NetworkAccess,
  policy: GetNetworkPolicy200,
  access: AccessListSettings
): SaveNetworkPolicyBody {
  const document = { ...editableDocument(policy), access } as Record<
    string,
    unknown
  >
  if (view.automaticRule) document.rules = []
  return {
    document,
    mode: view.mode === "json" ? "json" : "rules",
    expectedVersion: view.version,
  }
}

export type ChangeGroup = {
  sources: AccessChange["source"][]
  targets: AccessChange["target"][]
  /** Some of it keeps working. */
  partly: boolean
}

/** Joins changes that affect the same senders, so ten devices are one line. */
export function groupChanges(changes: readonly AccessChange[]): ChangeGroup[] {
  const byTarget = new Map<string, ChangeGroup>()
  for (const change of changes) {
    const partly = change.after !== "none"
    const key = `${change.target.key}|${partly}`
    const group = byTarget.get(key) ?? {
      sources: [],
      targets: [change.target],
      partly,
    }
    group.sources.push(change.source)
    byTarget.set(key, group)
  }
  const bySources = new Map<string, ChangeGroup>()
  for (const group of byTarget.values()) {
    const key = `${group.partly}|${group.sources
      .map((source) => source.key)
      .sort()
      .join()}`
    const same = bySources.get(key)
    if (same) same.targets.push(...group.targets)
    else bySources.set(key, group)
  }
  return [...bySources.values()]
}

/** A resource gets its own row when something about it is special. */
export function hasOwnRow(resource: AccessResource): boolean {
  return (
    resource.explicit || resource.rules.length > 0 || resource.kind === "lan"
  )
}

export function levelFor(
  view: NetworkAccess,
  deviceId: string,
  key: string
): "full" | "partly" | "none" {
  const reach = view.reach.find((entry) => entry.deviceId === deviceId)
  if (reach?.full.includes(key)) return "full"
  return reach?.partly.includes(key) ? "partly" : "none"
}
