import { describe, expect, it } from "vitest"

import { formatDurationAmount } from "@/lib/format"

const NOW = Date.parse("2026-12-08T12:00:00.000Z")

describe("formatDurationAmount", () => {
  it("describes the time away without the word ago", () => {
    expect(
      formatDurationAmount("2026-12-02T12:00:00.000Z", "en", NOW)
    ).toBe("6 days")
    expect(
      formatDurationAmount("2026-12-08T08:00:00.000Z", "en", NOW)
    ).toBe("4 hours")
    expect(
      formatDurationAmount("2026-12-08T11:50:00.000Z", "en", NOW)
    ).toBe("10 minutes")
  })

  it("uses the Russian plural forms", () => {
    expect(
      formatDurationAmount("2026-12-06T12:00:00.000Z", "ru", NOW)
    ).toBe("2 дня")
    expect(
      formatDurationAmount("2026-12-02T12:00:00.000Z", "ru", NOW)
    ).toBe("6 дней")
  })

  it("returns null without a timestamp", () => {
    expect(formatDurationAmount(null, "en", NOW)).toBeNull()
  })
})
