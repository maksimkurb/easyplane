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
  it("collapses an ACL-only change only when a policy save caused it", () => {
    const policy = revision(2, { hostname: "a", acl: "deny" }, "policy v3", "policy")
    expect(isPolicyOnlyRevision(policy)).toBe(true)

    // Changing tags recompiles the ACL, but that is a settings change a person
    // made, not a policy-version echo.
    const tags = revision(
      3,
      { hostname: "a", acl: "deny" },
      "settings:tags|kz",
      "settings"
    )
    expect(isPolicyOnlyRevision(tags)).toBe(false)

    const real = revision(4, { hostname: "a", acl: "deny", mtu: 1400 }, "", "settings")
    expect(isPolicyOnlyRevision(real)).toBe(false)
  })

  it("collapses a consecutive run into one row", () => {
    const revisions = [
      revision(5, { hostname: "a", acl: "v5" }, "", "policy"),
      revision(4, { hostname: "a", acl: "v4" }, "", "policy"),
      revision(3, { hostname: "a", acl: "v3" }, "settings:tags|kz", "settings"),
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

  it("keeps a lone policy revision in a count-one row", () => {
    const revisions = [
      revision(2, { hostname: "a", acl: "deny" }, "", "policy"),
      revision(1, { hostname: "a", acl: "allow", mtu: 1500 }),
    ]
    expect(groupRevisions(revisions)).toEqual([
      {
        kind: "policy",
        revisions: [revisions[0]],
        count: 1,
      },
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
