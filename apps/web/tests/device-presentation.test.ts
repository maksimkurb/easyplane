import { describe, expect, it } from "vitest"

import {
  deviceGroup,
  deviceOsSummary,
  deviceRawOs,
  deviceRole,
} from "@/lib/device-presentation"

describe("device OS presentation", () => {
  it("reads an Android release from a kernel version", () => {
    expect(
      deviceOsSummary({
        type: "android",
        version: "6.1.75-android14-11-gc7c0f1",
        distribution: "Android",
      })
    ).toBe("Android 14")
  })

  it("keeps an Android release already in the distribution", () => {
    expect(
      deviceOsSummary({ type: "android", distribution: "Android 13", version: "" })
    ).toBe("Android 13")
  })

  it("reads an iOS version and falls back to plain names", () => {
    expect(
      deviceOsSummary({ type: "ios", distribution: "iOS", version: "17.2" })
    ).toBe("iOS 17.2")
    expect(deviceOsSummary({ type: "android" })).toBe("Android")
    expect(
      deviceOsSummary({
        type: "linux",
        distribution: "OpenWrt",
        version: "25.12.5",
      })
    ).toBe("OpenWrt 25.12.5")
  })

  it("keeps every reported field for the details block", () => {
    expect(
      deviceRawOs({
        type: "android",
        distribution: "Android",
        version: "6.1.75-android14",
      })
    ).toBe("Android · 6.1.75-android14 · android")
  })
})

describe("device roles and groups", () => {
  it("maps OS hints to the words people use", () => {
    expect(deviceRole({ type: "android" })).toBe("phone")
    expect(deviceRole({ type: "linux", distribution: "OpenWrt" })).toBe("router")
    expect(deviceRole({ type: "linux", distribution: "Debian" })).toBe("computer")
    expect(deviceRole({ type: "windows" })).toBe("computer")
    expect(deviceRole({ type: "darwin", distribution: "macOS" })).toBe("computer")
  })

  it("puts phones and desktops apart from routers and servers", () => {
    expect(deviceGroup({ type: "android" })).toBe("personal")
    expect(deviceGroup({ type: "ios" })).toBe("personal")
    expect(deviceGroup({ type: "windows" })).toBe("personal")
    expect(deviceGroup({ type: "macos" })).toBe("personal")
    expect(deviceGroup({ type: "linux", distribution: "Debian" })).toBe(
      "infrastructure"
    )
    expect(deviceGroup({ type: "linux", distribution: "OpenWrt" })).toBe(
      "infrastructure"
    )
  })
})
