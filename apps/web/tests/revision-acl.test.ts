import { describe, expect, it } from "vitest"

import i18n from "@/i18n"
import { aclDiffRows } from "@/lib/revision-acl"

const t = i18n.getFixedT("en")

function snapshot(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    chains: [
      {
        name: "inbound",
        type: 1,
        enabled: true,
        defaultAction: 2,
        rules: [
          {
            name: "rule-1-in",
            priority: 100,
            enabled: true,
            protocol: 1,
            action: 1,
            ports: ["22"],
            sourceIps: ["10.0.0.2/32"],
            destinationIps: ["10.0.0.3/32"],
            sourcePorts: [],
            sourceGroups: [],
            destinationGroups: [],
            rateLimit: 0,
            burstLimit: 0,
            stateful: true,
          },
        ],
      },
    ],
    group: null,
    ...overrides,
  })
}

describe("revision ACL compare", () => {
  it("turns ACL JSON into readable per-rule lines with the chain name", () => {
    const rows = aclDiffRows("", snapshot(), t)
    expect(rows).toEqual([
      {
        kind: "added",
        chain: "inbound",
        text: "10.0.0.2/32 can connect to 10.0.0.3/32 on port 22",
      },
    ])
  })

  it("reports removed rules in the reader's language", () => {
    const ru = i18n.getFixedT("ru")
    const rows = aclDiffRows(snapshot(), "", ru)
    expect(rows?.[0]?.kind).toBe("removed")
    expect(rows?.[0]?.chain).toBe("inbound")
    expect(rows?.[0]?.text).toContain("может подключаться к")
  })

  it("returns null for a value that is not a canonical ACL", () => {
    expect(aclDiffRows("not json", snapshot(), t)).toBeNull()
  })

  it("shows no rows when the rules did not actually change", () => {
    expect(aclDiffRows(snapshot(), snapshot(), t)).toEqual([])
  })
})
