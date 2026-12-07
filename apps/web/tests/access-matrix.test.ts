import { describe, expect, it } from "vitest"

import { computeAccessMatrix } from "@/lib/access-matrix"
import type { AccessRule } from "@/lib/access-policy"
import { DOCUMENT, SUBJECTS } from "./access-fixtures"

const RULE: AccessRule = {
  enabled: true,
  action: "allow",
  from: ["tag:home"],
  to: ["tag:eu"],
  protocol: "any",
  ports: [],
  sourcePorts: [],
  stateful: true,
}

describe("who can reach whom matrix", () => {
  it("evaluates tag rows and columns with first-match-wins", () => {
    const matrix = computeAccessMatrix(
      SUBJECTS,
      [
        {
          ...RULE,
          name: "home to everyone",
          to: ["*"],
        },
        {
          ...RULE,
          name: "block eu to home",
          action: "deny",
          from: ["tag:eu"],
          to: ["tag:home"],
        },
      ],
      DOCUMENT.chains
    )

    const home = matrix.rows.findIndex((row) => row.label === "home")
    const eu = matrix.rows.findIndex((row) => row.label === "eu")
    expect(home).toBeGreaterThanOrEqual(0)
    expect(eu).toBeGreaterThanOrEqual(0)

    expect(matrix.cells[home]![eu]!.status).toBe("allow")
    expect(matrix.cells[eu]![home]!.status).toBe("deny")
    expect(matrix.cells[eu]![home]!.rules).toContain("block eu to home")
    expect(matrix.cells[eu]![home]!.decisions).toEqual([
      { index: 1, label: "block eu to home", action: "deny" },
    ])
    expect(matrix.cells[home]![eu]!.pairs).toEqual({
      total: 2,
      allowed: 2,
      denied: 0,
    })
  })

  it("uses the chain defaults when no rule matches", () => {
    const matrix = computeAccessMatrix(SUBJECTS, [], DOCUMENT.chains)
    const home = matrix.rows.findIndex((row) => row.label === "home")
    const eu = matrix.rows.findIndex((row) => row.label === "eu")
    // inbound defaults to block in the fixture chains.
    expect(matrix.cells[home]![eu]!.status).toBe("deny")
    expect(matrix.cells[home]![eu]!.usesDefault).toBe(true)
    expect(matrix.cells[home]![eu]!.decisions).toEqual([])
    expect(matrix.defaultAllowed).toBe(false)
  })

  it("explains a partial pair with every rule that decided it", () => {
    const matrix = computeAccessMatrix(
      SUBJECTS,
      [
        { ...RULE, name: "deny nas", action: "deny", from: ["device:nas-01"] },
        { ...RULE, name: "allow eu", from: ["device:router-01"] },
      ],
      DOCUMENT.chains
    )
    const home = matrix.rows.findIndex((row) => row.label === "home")
    const eu = matrix.rows.findIndex((row) => row.label === "eu")
    const cell = matrix.cells[home]![eu]!
    expect(cell.status).toBe("partial")
    expect(cell.decisions).toEqual([
      { index: 0, label: "deny nas", action: "deny" },
      { index: 1, label: "allow eu", action: "allow" },
    ])
    expect(cell.pairs).toEqual({ total: 2, allowed: 1, denied: 1 })
  })

  it("names unnamed deciding rules by their position", () => {
    const matrix = computeAccessMatrix(
      SUBJECTS,
      [{ ...RULE }],
      DOCUMENT.chains
    )
    const home = matrix.rows.findIndex((row) => row.label === "home")
    const eu = matrix.rows.findIndex((row) => row.label === "eu")
    expect(matrix.cells[home]![eu]!.rules).toEqual(["#1"])
    expect(matrix.cells[home]![eu]!.decisions[0]!.index).toBe(0)
  })

  it("marks an entity with no devices as empty instead of denying it", () => {
    const matrix = computeAccessMatrix(
      {
        ...SUBJECTS,
        userGroups: [
          {
            ...SUBJECTS.userGroups[0]!,
            devices: [],
            deviceCount: 0,
            peopleCount: 1,
          },
        ],
      },
      [RULE],
      DOCUMENT.chains
    )
    const home = matrix.rows.findIndex((row) => row.label === "home")
    const admins = matrix.rows.findIndex((row) => row.label === "Admins")
    expect(matrix.cells[home]![admins]!.status).toBe("empty")
  })
})
