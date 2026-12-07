import { describe, expect, it } from "vitest"

import type { ListDeviceRevisions200Item } from "@/api/generated/model"
import {
  groupRevisions,
  isPolicyOnlyRevision,
} from "@/lib/revision-history"

function revision(
  number: number,
  snapshot: Record<string, unknown> | null,
  note = "",
  source: ListDeviceRevisions200Item["source"] = "manual"
): ListDeviceRevisions200Item {
  return {
    id: `rev-${number}`,
    deviceId: "dev",
    revision: number,
    config: {},
    note,
    source,
    policyVersion: null,
    rollbackOfRevision: null,
    snapshot,
    createdBy: null,
    createdByEmail: null,
    createdAt: "2026-01-01T00:00:00.000Z",
  }
}

describe("revision history", () => {
  it("treats an ACL-only snapshot change as a policy revision", () => {
    const older = revision(1, { hostname: "a", acl: "allow" })
    const newer = revision(2, { hostname: "a", acl: "deny" })
    expect(isPolicyOnlyRevision(newer, older)).toBe(true)

    const real = revision(3, { hostname: "a", acl: "deny", mtu: 1400 })
    expect(isPolicyOnlyRevision(real, newer)).toBe(false)
  })

  it("collapses a consecutive run into one row", () => {
    const revisions = [
      revision(5, { hostname: "a", acl: "v5" }),
      revision(4, { hostname: "a", acl: "v4" }),
      revision(3, { hostname: "a", acl: "v3" }),
      revision(2, { hostname: "a", acl: "v2", description: "changed" }),
      revision(1, { hostname: "a", acl: "v1", description: "old" }),
    ]

    // 5→4 and 4→3 change the ACL only; 3→2 also changes the description.
    const rows = groupRevisions(revisions)
    expect(rows).toHaveLength(4)
    expect(rows[0]).toMatchObject({ kind: "policy", count: 2 })
    expect(rows[1]).toMatchObject({ kind: "single" })
    if (rows[1].kind === "single") {
      expect(rows[1].revision.revision).toBe(3)
    }
  })

  it("keeps a single policy revision as its own row", () => {
    const revisions = [
      revision(2, { hostname: "a", acl: "deny" }),
      revision(1, { hostname: "a", acl: "allow", mtu: 1500 }),
    ]
    expect(groupRevisions(revisions)).toEqual([
      { kind: "single", revision: revisions[0] },
      { kind: "single", revision: revisions[1] },
    ])
  })

  it("groups policy-saved revisions without snapshots", () => {
    const rows = groupRevisions([
      revision(5, null, "policy v29", "policy"),
      revision(4, null, "policy v28", "policy"),
      revision(3, null, "policy v27", "policy"),
      revision(2, null, "tags: kz", "manual"),
    ])
    expect(rows.map((row) => row.kind)).toEqual(["policy", "single"])
    expect(rows[0]?.kind === "policy" ? rows[0].count : 0).toBe(3)
  })
})
