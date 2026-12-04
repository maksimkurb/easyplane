import { describe, expect, it } from "vitest"

import { diffRevisions, formatDiffValue } from "@/lib/revision-diff"

describe("revision diff", () => {
  it("reports only changed leaf fields, including compiled exit nodes", () => {
    const entries = diffRevisions(
      { hostname: "node-a", exitNodes: [], acl: "allow" },
      { hostname: "node-a", exitNodes: ["10.0.0.2"], acl: "allow" }
    )
    expect(entries).toEqual([
      { key: "exitNodes", before: [], after: ["10.0.0.2"] },
    ])
  })

  it("flattens nested compiled parts", () => {
    const entries = diffRevisions(
      { wireGuardPortal: { listenPort: 51820, clients: [] } },
      { wireGuardPortal: { listenPort: 51821, clients: [] } }
    )
    expect(entries).toEqual([
      {
        key: "wireGuardPortal.listenPort",
        before: 51820,
        after: 51821,
      },
    ])
  })

  it("formats arrays and empty values for a compact row", () => {
    expect(formatDiffValue(["a", "b"])).toBe("a, b")
    expect(formatDiffValue([])).toBe("—")
    expect(formatDiffValue(null)).toBe("—")
    expect(formatDiffValue(true)).toBe("true")
  })
})
