import { describe, expect, it } from "vitest"

import { buildEventStreamUrl } from "@/realtime/use-event-stream"

describe("shared realtime stream", () => {
  it("keeps the tab stream unfiltered until a map is open", () => {
    expect(buildEventStreamUrl()).toBe("/api/events")
    expect(buildEventStreamUrl(undefined, 12)).toBe(
      "/api/events?lastEventId=12"
    )
  })

  it("names the watched map without filtering ordinary events", () => {
    // No `networkId`: the same stream still carries the shell's events.
    expect(buildEventStreamUrl("net-1", 42)).toBe(
      "/api/events?topology=1&topologyNetworkId=net-1&lastEventId=42"
    )
  })
})
