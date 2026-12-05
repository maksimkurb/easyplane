import { describe, expect, it } from "vitest"
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import { DeviceHistoryCard } from "@/components/device/device-history-card"
import { detailDevice } from "../.storybook/fixtures/devices"
import { revisions } from "../.storybook/fixtures/network"
import { renderWithProviders } from "./test-utils"

const ADMIN = {
  user: {
    id: "u1",
    email: "admin@example.com",
    displayName: "Admin",
    role: "admin",
    groups: [],
    bootstrap: false,
    lastLoginAt: null,
  },
  organisation: { id: "org", name: "Acme", slug: "acme" },
  csrfToken: "csrf",
  providers: [],
}

function stubApi(posts: string[]) {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (init?.method === "POST") posts.push(url)
    const body = url.endsWith("/api/auth/me")
      ? ADMIN
      : url.includes("/rollback")
        ? { revision: revisions[0], device: detailDevice }
        : []
    return new Response(JSON.stringify(body), {
      status: url.includes("/rollback") ? 201 : 200,
      headers: { "content-type": "application/json" },
    })
  }) as typeof fetch
}

describe("DeviceHistoryCard", () => {
  it("asks before rolling back and only then calls the API", async () => {
    const posts: string[] = []
    stubApi(posts)
    const user = userEvent.setup()
    const device = { ...detailDevice, appliedRevision: 14, desiredRevision: 14 }
    renderWithProviders(
      <DeviceHistoryCard device={device} revisions={revisions} />
    )

    const [rollback] = await screen.findAllByRole("button", {
      name: "Roll back",
    })
    await user.click(rollback)

    const dialog = await screen.findByRole("dialog", {
      name: "Roll back to revision 13?",
    })
    expect(posts).toEqual([])

    await user.click(
      within(dialog).getByRole("button", { name: "Cancel" })
    )
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(posts).toEqual([])

    await user.click(
      (await screen.findAllByRole("button", { name: "Roll back" }))[0]
    )
    const again = await screen.findByRole("dialog")
    await user.click(within(again).getByRole("button", { name: "Roll back" }))
    await waitFor(() =>
      expect(posts.some((url) => url.endsWith("/revisions/13/rollback"))).toBe(
        true
      )
    )
  })
})
