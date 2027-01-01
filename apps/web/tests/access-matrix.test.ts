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

/** Two routers under one tag, the pair the port/protocol bug is about. */
const ROUTER_SUBJECTS = {
  ...SUBJECTS,
  tags: [
    {
      ...SUBJECTS.tags[0]!,
      id: "t-router",
      name: "router",
      subject: "tag:router",
      deviceCount: 2,
      devices: [
        { id: "d-nas", name: "nas-01", hostname: "nas-01" },
        { id: "d-router", name: "router-01", hostname: "router-01" },
      ],
    },
  ],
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
    expect(matrix.cells[home]![eu]!.flows).toEqual({
      total: 8,
      allowed: 8,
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
    expect(cell.flows).toEqual({ total: 8, allowed: 4, denied: 4 })
  })

  it("names unnamed deciding rules by their position", () => {
    const matrix = computeAccessMatrix(SUBJECTS, [{ ...RULE }], DOCUMENT.chains)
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

  it("says partly, not all, when a rule allows only some protocols and ports", () => {
    const matrix = computeAccessMatrix(
      ROUTER_SUBJECTS,
      [
        {
          ...RULE,
          name: "web",
          from: ["*"],
          to: ["tag:router"],
          protocol: "tcp",
          ports: ["22", "80"],
        },
        {
          ...RULE,
          name: "ping",
          from: ["*"],
          to: ["tag:router"],
          protocol: "icmp",
        },
      ],
      DOCUMENT.chains
    )
    const router = matrix.rows.findIndex((row) => row.label === "router")
    const cell = matrix.cells[router]![router]!
    expect(cell.status).toBe("partial")
    expect(cell.decisions).toEqual([
      { index: 0, label: "web", action: "allow" },
      { index: 1, label: "ping", action: "allow" },
    ])
    expect(cell.usesDefault).toBe(true)
    expect(cell.flows.allowed).toBeGreaterThan(0)
    expect(cell.flows.denied).toBeGreaterThan(0)
  })

  it("allows a cell only when every protocol and port is covered", () => {
    const matrix = computeAccessMatrix(
      ROUTER_SUBJECTS,
      [
        {
          ...RULE,
          name: "tcp only",
          from: ["*"],
          to: ["tag:router"],
          protocol: "tcp",
        },
      ],
      DOCUMENT.chains
    )
    const router = matrix.rows.findIndex((row) => row.label === "router")
    // inbound defaults to block, so UDP and ICMP stay denied.
    expect(matrix.cells[router]![router]!.status).toBe("partial")

    const open = computeAccessMatrix(
      ROUTER_SUBJECTS,
      [{ ...RULE, name: "everything", from: ["*"], to: ["tag:router"] }],
      DOCUMENT.chains
    )
    const cell = open.cells[router]![router]!
    expect(cell.status).toBe("allow")
    expect(cell.flows).toEqual({
      total: 8,
      allowed: 8,
      denied: 0,
    })
  })

  it("denies a cell only when every flow is denied", () => {
    const matrix = computeAccessMatrix(
      ROUTER_SUBJECTS,
      [
        {
          ...RULE,
          name: "no traffic",
          action: "deny",
          from: ["*"],
          to: ["tag:router"],
        },
      ],
      DOCUMENT.chains
    )
    const router = matrix.rows.findIndex((row) => row.label === "router")
    const cell = matrix.cells[router]![router]!
    expect(cell.status).toBe("deny")
    expect(cell.flows.denied).toBe(cell.flows.total)
    expect(cell.usesDefault).toBe(false)
  })

  it("lets the first matching rule win for each protocol and port", () => {
    // Egress is not filtered here: the point is the Inbound chain's order.
    const chains = {
      ...DOCUMENT.chains,
      outbound: { default: "allow" as const, enabled: false },
    }
    const ordered = computeAccessMatrix(
      ROUTER_SUBJECTS,
      [
        {
          ...RULE,
          name: "block ssh",
          action: "deny",
          from: ["*"],
          to: ["tag:router"],
          protocol: "tcp",
          ports: ["22"],
        },
        {
          ...RULE,
          name: "allow web",
          from: ["*"],
          to: ["tag:router"],
          protocol: "tcp",
          ports: ["22", "80"],
        },
      ],
      chains
    )
    const router = ordered.rows.findIndex((row) => row.label === "router")
    expect(ordered.cells[router]![router]!.status).toBe("partial")
    expect(ordered.cells[router]![router]!.decisions).toEqual([
      { index: 0, label: "block ssh", action: "deny" },
      { index: 1, label: "allow web", action: "allow" },
    ])

    // The same two rules reversed: the allow now decides TCP 22 first and the
    // deny matches no remaining flow.
    const reversed = computeAccessMatrix(
      ROUTER_SUBJECTS,
      [
        {
          ...RULE,
          name: "allow web",
          from: ["*"],
          to: ["tag:router"],
          protocol: "tcp",
          ports: ["22", "80"],
        },
        {
          ...RULE,
          name: "block ssh",
          action: "deny",
          from: ["*"],
          to: ["tag:router"],
          protocol: "tcp",
          ports: ["22"],
        },
      ],
      chains
    )
    expect(reversed.cells[router]![router]!.decisions).toEqual([
      { index: 0, label: "allow web", action: "allow" },
    ])
  })

  it("remembers an explicit allow on a default-block egress chain", () => {
    const matrix = computeAccessMatrix(
      ROUTER_SUBJECTS,
      [{ ...RULE, name: "everything", from: ["*"], to: ["tag:router"] }],
      {
        ...DOCUMENT.chains,
        outbound: { default: "block", enabled: true },
      }
    )
    const router = matrix.rows.findIndex((row) => row.label === "router")
    const cell = matrix.cells[router]![router]!
    // The compiler emits an outbound allow too, so the pair stays allowed.
    expect(cell.status).toBe("allow")
    expect(cell.decisions).toEqual([
      { index: 0, label: "everything", action: "allow" },
    ])
  })

  it("honours an allow above a wider deny, replies included", () => {
    const allow = { ...RULE, name: "home to eu", from: ["tag:home"], to: ["tag:eu"] }
    const deny = {
      ...RULE,
      name: "block all",
      action: "deny" as const,
      from: ["*"],
      to: ["*"],
    }
    const cell = (rules: AccessRule[], from: string, to: string) => {
      const matrix = computeAccessMatrix(SUBJECTS, rules, DOCUMENT.chains)
      const at = (label: string) =>
        matrix.rows.findIndex((row) => row.label === label)
      return matrix.cells[at(from)]![at(to)]!.status
    }
    expect(cell([allow, deny], "home", "eu")).toBe("allow")
    expect(cell([allow, deny], "eu", "home")).toBe("deny")
    expect(cell([deny, allow], "home", "eu")).toBe("deny")
  })
})
