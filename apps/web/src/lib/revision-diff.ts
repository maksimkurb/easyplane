/** Flat diff of two secret-free revision snapshots. */

export interface RevisionDiffEntry {
  key: string
  before: unknown
  after: unknown
}

function flatten(
  value: Record<string, unknown>,
  prefix = ""
): Map<string, unknown> {
  const result = new Map<string, unknown>()
  for (const [key, entry] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (
      entry &&
      typeof entry === "object" &&
      !Array.isArray(entry) &&
      Object.keys(entry).length > 0
    ) {
      for (const [child, childEntry] of flatten(
        entry as Record<string, unknown>,
        path
      )) {
        result.set(child, childEntry)
      }
    } else {
      result.set(path, entry)
    }
  }
  return result
}

export function diffRevisions(
  before: Record<string, unknown> | null | undefined,
  after: Record<string, unknown> | null | undefined
): RevisionDiffEntry[] {
  if (!before || !after) return []
  const left = flatten(before)
  const right = flatten(after)
  const keys = [...new Set([...left.keys(), ...right.keys()])].sort()
  const entries: RevisionDiffEntry[] = []
  for (const key of keys) {
    const previous = left.get(key)
    const next = right.get(key)
    if (JSON.stringify(previous) === JSON.stringify(next)) continue
    entries.push({ key, before: previous, after: next })
  }
  return entries
}

export function formatDiffValue(value: unknown): string {
  if (value === null || value === undefined) return "—"
  if (Array.isArray(value)) {
    if (value.length === 0) return "—"
    return value
      .map((entry) =>
        typeof entry === "object" ? JSON.stringify(entry) : String(entry)
      )
      .join(", ")
  }
  if (typeof value === "object") return JSON.stringify(value)
  if (typeof value === "boolean") return value ? "true" : "false"
  return String(value)
}
