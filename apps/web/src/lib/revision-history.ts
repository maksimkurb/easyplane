import type { ListDeviceRevisions200Item } from "@/api/generated/model"
import { diffRevisions } from "@/lib/revision-diff"

type Revision = Pick<
  ListDeviceRevisions200Item,
  "revision" | "snapshot" | "config" | "note" | "source"
>

/**
 * A revision that differs from the one before it only by the compiled access
 * rules. Those arrive in bursts when a policy version is saved and say nothing
 * about the device, so the history collapses the burst into one row.
 */
export function isPolicyOnlyRevision(
  newer: Revision,
  older: Revision
): boolean {
  // A revision written by a policy save is policy-only by definition; older
  // rows of this kind carry no snapshot and an unchanged config.
  if (newer.source === "policy") return true
  const newerSnapshot = newer.snapshot as Record<string, unknown> | null
  const olderSnapshot = older.snapshot as Record<string, unknown> | null
  const left = newerSnapshot ?? (newer.config as Record<string, unknown>)
  const right = olderSnapshot ?? (older.config as Record<string, unknown>)
  if (!left || !right) {
    return /^policy\b/i.test(newer.note.trim())
  }
  const changed = diffRevisions(right, left)
  return changed.length === 1 && changed[0]?.key === "acl"
}

export type RevisionRow =
  | { kind: "single"; revision: ListDeviceRevisions200Item }
  | {
      kind: "policy"
      revisions: ListDeviceRevisions200Item[]
      count: number
    }

/**
 * Revisions arrive newest first. Consecutive policy-only changes become one
 * row; every other revision keeps its own row.
 */
export function groupRevisions(
  revisions: ListDeviceRevisions200Item[]
): RevisionRow[] {
  const rows: RevisionRow[] = []
  let policyRun: ListDeviceRevisions200Item[] = []

  const flush = () => {
    if (policyRun.length === 0) return
    rows.push({ kind: "policy", revisions: policyRun, count: policyRun.length })
    policyRun = []
  }

  revisions.forEach((revision, index) => {
    const older = revisions[index + 1]
    if (
      revision.source === "policy" ||
      (older && isPolicyOnlyRevision(revision, older))
    ) {
      policyRun.push(revision)
      return
    }
    flush()
    rows.push({ kind: "single", revision })
  })
  flush()
  return rows
}
