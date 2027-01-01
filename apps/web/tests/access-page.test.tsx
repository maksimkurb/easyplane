import { beforeEach, describe, expect, it } from "vitest"
import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { toast } from "sonner"

import type { GetNetworkAccess200 } from "@/api/generated/model"
import { Toaster } from "@/components/ui/sonner"
import { NetworkAccessPage } from "@/pages/network-access-page"
import { ACCESS, DOCUMENT, NETWORK_ID, POLICY, SUBJECTS, USER } from "./access-fixtures"
import { makeDevice, makeNetwork } from "./network-devices-page.fixtures"
import { renderWithProviders } from "./test-utils"

const party = (id: string, name: string) => ({
  key: `device:${id}`,
  kind: "device",
  deviceId: id,
  name,
  cidr: null,
})

const LOSS = {
  source: party("d-vps", "vps-fra"),
  target: party("d-nas", "nas-01"),
  before: "full",
  after: "none",
  lost: true,
}

type Call = { method: string; url: string; body: Record<string, unknown> }

function stubApi({
  role = "admin",
  access = ACCESS,
  changes = [] as unknown[],
  saveError,
  document = DOCUMENT as unknown as Record<string, unknown>,
}: {
  role?: "admin" | "member"
  access?: GetNetworkAccess200
  changes?: unknown[]
  saveError?: { error: string; code: string }
  document?: Record<string, unknown> | null
} = {}) {
  const calls: Call[] = []
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    })
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = (init?.method ?? "GET").toUpperCase()
    if (method !== "GET") {
      calls.push({ method, url, body: JSON.parse(String(init?.body ?? "{}")) })
    }
    if (url.endsWith("/api/auth/me")) {
      return json({
        user: { ...USER, role },
        organisation: { id: "org", name: "Home", slug: "home" },
        csrfToken: "csrf",
        providers: [],
      })
    }
    if (url.endsWith("/policy/validate")) {
      return json({ warnings: [], devices: [], accessChanges: changes })
    }
    if (url.endsWith("/policy/access")) return json(access)
    if (url.endsWith("/policy/subjects")) return json(SUBJECTS)
    if (url.endsWith("/policy") && method === "PUT") {
      return saveError ? json(saveError, 409) : json({ policy: { version: 4 }, mode: "rules" })
    }
    if (url.endsWith("/policy")) {
      return json({ ...POLICY, version: access.version, mode: access.mode, document })
    }
    if (url.includes("/routes")) return json({ routes: [], reports: [] })
    if (url.startsWith("/api/devices")) {
      return json([makeDevice({ id: "d-nas", hostname: "nas-01", dnsName: "nas-01" })])
    }
    if (url.endsWith(`/api/networks/${NETWORK_ID}`)) {
      return json(makeNetwork({ id: NETWORK_ID, policyVersion: 3, policyMode: "rules" }))
    }
    return json([])
  }) as typeof fetch
  return calls
}

const saved = (calls: Call[]) => calls.filter((call) => call.method === "PUT")

beforeEach(() => void toast.dismiss())

describe("access page", () => {
  it("says who can open what, and keeps ordinary devices in one row", async () => {
    stubApi()
    const user = userEvent.setup({ document })
    renderWithProviders(<NetworkAccessPage networkId={NETWORK_ID} />)

    expect(
      await screen.findByText(
        "Except for guests and 1 place, everything is open to everyone"
      )
    ).toBeInTheDocument()
    const rows = screen.getByTestId("access-rows")
    const nas = within(rows).getByRole("button", { name: /^nas-01/ })
    expect(nas).toHaveTextContent("vps-fra")
    expect(
      within(rows).getByRole("button", { name: /^Home network router-01/ })
    ).toHaveTextContent("Everyone except guests")
    // A few are shown at once; the row folds them away.
    expect(
      within(screen.getByTestId("access-rest")).getByRole("button", { name: /^router-01/ })
    ).toBeInTheDocument()
    await user.click(within(rows).getByRole("button", { name: /^2 other devices/ }))
    expect(screen.queryByTestId("access-rest")).not.toBeInTheDocument()
    expect(screen.getByText("Sees only: nas-01")).toBeInTheDocument()
  })

  it("previews the exact draft, names who loses access and then saves it", async () => {
    const calls = stubApi({ changes: [LOSS] })
    const user = userEvent.setup({ document })
    renderWithProviders(<NetworkAccessPage networkId={NETWORK_ID} />)
    await user.click(await screen.findByRole("button", { name: /^nas-01/ }))

    const dialog = screen.getByRole("dialog", { name: "Who can open nas-01?" })
    // Nothing changed yet, so there is nothing to save.
    expect(within(dialog).getByRole("button", { name: "Open only to selected" })).toBeDisabled()
    await user.click(within(dialog).getByRole("button", { name: "Remove: vps-fra" }))
    await user.click(within(dialog).getByRole("checkbox", { name: /^router-01/ }))
    await user.click(within(dialog).getByRole("button", { name: "Control over SSH" }))
    await waitFor(() =>
      expect(within(dialog).getByTestId("access-losses")).toHaveTextContent(
        "Will lose access to nas-01: vps-fra"
      )
    )
    await user.click(within(dialog).getByRole("button", { name: "Open only to selected" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())

    const [put] = saved(calls)
    const body = put!.body as { document: Record<string, unknown> }
    expect(put!.body).toMatchObject({ mode: "rules", expectedVersion: 3 })
    expect(body.document.access).toEqual({
      guests: ["device:d-vps"],
      default: "members",
      resources: {
        "device:d-nas": {
          who: ["device:d-router"],
          services: [{ protocol: "tcp", ports: ["22"] }],
        },
      },
    })
    // Explicit rules stay; group membership is not sent back.
    expect(body.document.rules).toEqual(DOCUMENT.rules)
    expect(body.document).not.toHaveProperty("tags")
    expect(body.document).not.toHaveProperty("userGroups")
    const previews = calls.filter((call) => call.url.endsWith("/validate"))
    expect(previews.at(-1)!.body.document).toEqual(body.document)
  })

  it("takes a saved change back exactly: the old document, mode and version", async () => {
    const calls = stubApi()
    const user = userEvent.setup({ document })
    renderWithProviders(
      <>
        <NetworkAccessPage networkId={NETWORK_ID} />
        <Toaster />
      </>
    )
    await user.click(await screen.findByRole("button", { name: "Remove from guests: vps-fra" }))
    const dialog = screen.getByRole("dialog")
    await within(dialog).findByText("Nobody loses access.")
    await user.click(within(dialog).getByRole("button", { name: "Remove from guests" }))
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }))
    await waitFor(() => expect(saved(calls)).toHaveLength(2))
    const body = saved(calls)[1]!.body as { document: Record<string, unknown> }
    expect(body).toMatchObject({ mode: "rules", expectedVersion: 4 })
    expect(body.document.rules).toEqual(DOCUMENT.rules)
    expect(body.document.access).toEqual(DOCUMENT.access)
  })

  it("replaces the automatic rule only after saying so", async () => {
    const automatic = {
      ...ACCESS,
      configured: false,
      automaticRule: true,
      access: { guests: [], default: "members" as const, resources: {} },
      guestDeviceIds: [],
    }
    const calls = stubApi({
      access: automatic,
      document: { ...DOCUMENT, rules: [{ action: "allow", from: ["*"], to: ["*"] }] },
    })
    const user = userEvent.setup({ document })
    renderWithProviders(<NetworkAccessPage networkId={NETWORK_ID} />)
    await user.click(await screen.findByRole("button", { name: "Replace with the list" }))
    const dialog = screen.getByRole("dialog")
    expect(await within(dialog).findByText("Nobody loses access.")).toBeInTheDocument()
    expect(saved(calls)).toEqual([])
    await user.click(within(dialog).getByRole("button", { name: "Replace with the list" }))
    await waitFor(() => expect(saved(calls)).toHaveLength(1))
    expect(saved(calls)[0]!.body.document).toMatchObject({
      rules: [],
      access: { default: "members" },
    })
  })

  it("keeps the dialog open and explains a conflict", async () => {
    stubApi({ saveError: { error: "changed", code: "policy_conflict" } })
    const user = userEvent.setup({ document })
    renderWithProviders(<NetworkAccessPage networkId={NETWORK_ID} />)
    await user.click(await screen.findByRole("button", { name: "Remove from guests: vps-fra" }))
    const dialog = screen.getByRole("dialog")
    await within(dialog).findByText("Nobody loses access.")
    await user.click(within(dialog).getByRole("button", { name: "Remove from guests" }))
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Somebody else changed access"
    )
  })

  it("shows the same answers as a table", async () => {
    stubApi()
    const user = userEvent.setup({ document })
    renderWithProviders(<NetworkAccessPage networkId={NETWORK_ID} />)
    await user.click(await screen.findByRole("radio", { name: "Table" }))
    const row = within(screen.getByTestId("access-table")).getByRole("row", { name: /^vps-fra/ })
    expect(within(row).getAllByRole("cell").map((cell) => cell.textContent)).toEqual([
      "Yes",
      "—",
      "No",
      "No",
    ])
  })

  it("shows where a group is used and what its deletion takes away", async () => {
    const calls = stubApi()
    const user = userEvent.setup({ document })
    renderWithProviders(<NetworkAccessPage networkId={NETWORK_ID} />)
    await user.click(await screen.findByRole("button", { name: /^Groups/ }))
    await user.click(screen.getByRole("button", { name: /^eu/ }))
    // A rule needs it: say which, do not offer the deletion.
    expect(screen.getByRole("button", { name: "Delete group" })).toBeDisabled()
    expect(screen.getByText(/the group is needed here: Rule “LAN to VPS”/)).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "Back to groups" }))
    await user.click(screen.getByRole("button", { name: /^home/ }))
    expect(screen.getByText("Home network router-01", { selector: "[role=dialog] *" })).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Delete group" }))
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "But nas-01 and router-01 will lose the access this group gives: Home network router-01."
    )
    expect(calls).toEqual([])
    await user.click(screen.getByRole("button", { name: "Delete" }))
    await waitFor(() =>
      expect(calls).toEqual([expect.objectContaining({ method: "DELETE", url: "/api/tags/t-home" })])
    )
  })

  it("is read-only for a member", async () => {
    stubApi({ role: "member" })
    renderWithProviders(<NetworkAccessPage networkId={NETWORK_ID} />)
    const rows = await screen.findByTestId("access-rows")
    await waitFor(() =>
      expect(screen.getByText("An admin can change access.")).toBeInTheDocument()
    )
    expect(within(rows).queryByRole("button", { name: /^nas-01/ })).not.toBeInTheDocument()
    expect(screen.queryByText("Make a device a guest")).not.toBeInTheDocument()
  })
})
