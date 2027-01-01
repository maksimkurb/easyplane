import type { TFunction } from "i18next"

import type { ListDeviceRevisions200Item } from "@/api/generated/model"

type Revision = Pick<
  ListDeviceRevisions200Item,
  "revision" | "snapshot" | "config" | "note" | "source"
>

/**
 * A revision that differs from the one before it only by the compiled access
 * rules. Those arrive in bursts when a policy version is saved and say nothing
 * about the device, so the history collapses the burst into one row.
 */
export function isPolicyOnlyRevision(newer: Revision): boolean {
  // Only a revision written by a policy save belongs to the collapsed burst.
  // A settings revision can also differ from its predecessor only in `acl`
  // (changing tags recompiles the rules), but that is a real change the
  // operator made, not a policy-version echo: collapsing it would hide it
  // behind "access rules changed".
  if (newer.source === "policy") return true
  if (newer.snapshot !== null) return false
  // Older policy rows carry no snapshot; the note is the only signal left.
  return /^policy\b/i.test(newer.note.trim())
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
      (older && isPolicyOnlyRevision(revision))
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

/** One revision in words; server notes are codes, not sentences. */
export function revisionLabel(
  t: TFunction,
  revision: Pick<Revision, "note" | "source"> & {
    rollbackOfRevision?: number | null
  }
): string {
  if (revision.source === "approval")
    return t("device.history.change.approval")
  if (revision.source === "rollback") {
    return t("device.history.change.rollback", {
      revision: revision.rollbackOfRevision ?? "?",
    })
  }
  const note = revision.note?.trim()
  if (revision.source === "settings" || revision.source === "system") {
    // "settings:tags|home", "system:lan_approved|nas", or the plain English
    // reason of a network-wide change: all of them are codes here.
    const [code = "", ...args] = (note ?? "")
      .replace(/^(settings|system):/, "")
      .split("|")
    const key = code.toLowerCase().replace(/[^a-z0-9]+/g, "_")
    return t(`device.history.settings.${key || "none"}`, {
      defaultValue: t(
        `device.history.change.${revision.source === "system" ? "system" : "manual"}`
      ),
      a: args[0] ?? "",
      b: args[1] ?? "",
    })
  }
  if (!note) return t("device.history.change.manual")
  // The policy compiler used to write raw "policy vN" notes; describe them.
  const policy = /^policy\b(?:\s*v?(\d+))?/i.exec(note)
  if (policy) {
    return policy[1]
      ? t("device.history.change.policy", { version: policy[1] })
      : t("device.history.change.policyShort")
  }
  return note
}
