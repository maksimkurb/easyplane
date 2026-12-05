import { describe, expect, it, vi } from "vitest"
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { toast } from "sonner"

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

function stubApi(posts: string[], rolled: unknown = revisions[0]) {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (init?.method === "POST") posts.push(url)
    const body = url.endsWith("/api/auth/me")
      ? ADMIN
      : url.includes("/rollback")
        ? { revision: rolled, device: detailDevice }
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

  // The server appends no revision when the result equals what the device
  // already has (e.g. the two revisions differ only by access policy).
  it.each([
    {
      name: "a new rollback revision",
      rolled: {
        ...revisions[0],
        revision: 15,
        source: "rollback",
        rollbackOfRevision: 13,
      },
      expected: { success: 1, info: 0 },
    },
    {
      name: "the unchanged current revision",
      rolled: { ...revisions[0], source: "system", rollbackOfRevision: null },
      expected: { success: 0, info: 1 },
    },
  ])("reports the outcome for $name", async ({ rolled, expected }) => {
    const success = vi.spyOn(toast, "success")
    const info = vi.spyOn(toast, "info")
    stubApi([], rolled)
    const user = userEvent.setup()
    const device = { ...detailDevice, appliedRevision: 14, desiredRevision: 14 }
    renderWithProviders(
      <DeviceHistoryCard device={device} revisions={revisions} />
    )

    await user.click(
      (await screen.findAllByRole("button", { name: "Roll back" }))[0]
    )
    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Roll back",
      })
    )

    await waitFor(() =>
      expect(success.mock.calls.length + info.mock.calls.length).toBe(1)
    )
    expect(success).toHaveBeenCalledTimes(expected.success)
    expect(info).toHaveBeenCalledTimes(expected.info)
    success.mockRestore()
    info.mockRestore()
  })
})
