import { describe, expect, it } from "vitest"

import { versionSummary } from "@/lib/client-version"
import { cidrsOverlap, homeRange, rangeLabel } from "@/lib/home-network"
import { exitPhase, manualStep, type ExitNote } from "@/lib/internet-exit"

const LINUX = { type: "linux", distribution: "Ubuntu", version: "24.04" }
const ANDROID = { type: "android", distribution: "android", version: "14" }

const device = (overrides: object = {}) => ({
  state: "approved" as const,
  online: "online" as const,
  sync: "in-sync" as const,
  desiredRevision: 2,
  appliedRevision: 2,
  appliedAt: "2026-12-30T10:00:00.000Z",
  os: LINUX,
  ...overrides,
})
const phase = (
  overrides: object = {},
  rest: Partial<Parameters<typeof exitPhase>[0]> = {}
) =>
  exitPhase({
    device: device(overrides),
    exit: { id: "router", online: "online" },
    shared: true,
    noTun: false,
    note: null,
    ...rest,
  })
const note = (overrides: Partial<ExitNote> = {}): ExitNote => ({
  exitId: "router",
  appliedAt: "2026-12-30T10:00:00.000Z",
  checkedAt: null,
  ...overrides,
})

describe("exitPhase", () => {
  it("never calls a saved choice working", () => {
    expect(phase()).toBe("step")
    expect(phase({ os: ANDROID })).toBe("unchecked")
    expect(phase({}, { note: note() })).toBe("unchecked")
    expect(phase({}, { note: note({ checkedAt: "2026-12-30T11:00:00Z" }) })).toBe(
      "checked"
    )
  })

  it("forgets the command after another choice or a new delivery", () => {
    const checkedAt = "2026-12-30T11:00:00Z"
    expect(phase({}, { note: note({ exitId: "nas", checkedAt }) })).toBe("step")
    expect(
      phase({ appliedAt: "2026-12-30T12:00:00.000Z" }, { note: note({ checkedAt }) })
    ).toBe("step")
  })

  it("names what is in the way", () => {
    expect(phase({}, { exit: null })).toBe("direct")
    expect(phase({}, { shared: false })).toBe("notShared")
    expect(phase({}, { noTun: true })).toBe("unavailable")
    expect(phase({ online: "offline" })).toBe("offline")
    expect(phase({ appliedRevision: 1 })).toBe("applying")
    expect(phase({ lastPushError: "boom" })).toBe("failed")
    expect(phase({}, { exit: { id: "router", online: "offline" } })).toBe(
      "exitOffline"
    )
  })

  it("offers the command only where it was written for", () => {
    expect(manualStep(LINUX)).toBe("linux")
    expect(manualStep({ type: "linux", distribution: "OpenWrt", version: "24" })).toBe(
      "openwrt"
    )
    expect(manualStep(ANDROID)).toBeNull()
    expect(manualStep({ type: "windows", distribution: "", version: "11" })).toBeNull()
  })
})

describe("versionSummary", () => {
  const feature = (
    name: "wireguardClients" | "dnsDomain" | "derp" | "portForwardComments",
    requiredVersion: string,
    status: "supported" | "unsupported" | "unknown" = "supported",
    reason: "version_too_old" | "version_unknown" | "capability_unknown" | null = null
  ) => ({ feature: name, requiredVersion, status, reason })

  it("is outdated with the version that unlocks everything", () => {
    expect(
      versionSummary({
        capabilities: [
          feature("derp", "2.7.2", "unsupported", "version_too_old"),
          feature("dnsDomain", "2.7.1", "unsupported", "version_too_old"),
          feature("wireguardClients", "2.7.0"),
        ],
      })
    ).toEqual({
      state: "outdated",
      needed: "2.7.2",
      later: [
        { feature: "dnsDomain", version: "2.7.1" },
        { feature: "derp", version: "2.7.2" },
      ],
    })
  })

  it("keeps an unreadable version apart from old and from fine", () => {
    expect(
      versionSummary({
        capabilities: [feature("derp", "2.7.2", "unknown", "version_unknown")],
      }).state
    ).toBe("unknown")
    expect(versionSummary({ capabilities: [] }).state).toBe("unknown")
  })

  it("does not call a device old for an expert-only capability", () => {
    expect(
      versionSummary({
        capabilities: [
          feature("derp", "2.7.2"),
          feature("portForwardComments", "2.7.2", "unknown", "capability_unknown"),
        ],
      }).state
    ).toBe("current")
  })
})

describe("home network ranges", () => {
  it("derives the range from a router address", () => {
    expect(homeRange("192.168.50.1")).toBe("192.168.50.0/24")
    expect(homeRange("172.20.1.1")).toBe("172.20.1.0/24")
    expect(homeRange("8.8.8.8")).toBeNull()
    expect(homeRange("192.168.50")).toBeNull()
    expect(homeRange("192.168.50.300")).toBeNull()
  })

  it("shows home ranges as people read them", () => {
    expect(rangeLabel("192.168.50.0/24")).toBe("192.168.50.1–254")
    expect(rangeLabel("192.168.50.128/25")).toBe("192.168.50.129–254")
    expect(rangeLabel("10.0.0.0/8")).toBe("10.0.0.0/8")
  })

  it("finds the same addresses in two homes", () => {
    expect(cidrsOverlap("192.168.50.0/24", "192.168.0.0/16")).toBe(true)
    expect(cidrsOverlap("192.168.50.0/24", "192.168.51.0/24")).toBe(false)
  })
})
