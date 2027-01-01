import { useState } from "react"
import { describe, expect, it } from "vitest"
import { act, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import type { GetNetwork200, ListDevices200Item } from "@/api/generated/model"
import { AddDeviceDialog } from "@/components/invites/add-device-dialog"
import { renderWithProviders } from "./test-utils"

const NETWORK_ID = "8a2f1b0e-0000-4000-8000-000000000010"

const ADMIN = {
  user: {
    id: "8a2f1b0e-0000-4000-8000-000000000001",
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

const NETWORK = {
  id: NETWORK_ID,
  name: "Home lab",
  networkName: "homelab-7f3a91",
  ipv4Cidr: "10.144.144.0/24",
  defaultConfig: {},
  magicDnsEnabled: true,
  magicDnsZone: "et.net",
  policyVersion: 0,
  useRendezvous: false,
  p2pOnly: false,
  access: {
    mode: "shared_secret",
    anchors: 0,
    onlineAnchors: 0,
    members: 0,
    activeCredentials: 0,
    expiringCredentials: 0,
    warnings: [],
  },
  rendezvous: {
    configured: false,
    useBundled: false,
    secretMatches: null,
    endpoints: [],
    relayData: false,
    privateMode: false,
    networkName: null,
  },
  derp: { enabled: false, urls: [], suggestedUrls: [], blockers: [] },
  capabilities: [],
  peerPlan: {
    hubEndpoints: 0,
    rawPeers: 0,
    rendezvousEndpoints: 0,
    hasPeerEndpoint: false,
  },
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  deviceCounts: { approved: 0, pending: 0, blocked: 0, pendingRoutes: 0, deviations: 0 },
} as unknown as GetNetwork200

const PENDING_DEVICE = {
  id: "device-pending",
  networkId: NETWORK_ID,
  state: "pending",
  online: "online",
  hostname: "pixel-8",
  dnsName: "pixel-8",
  machineId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  advertisedEndpoints: [],
  isHub: false,
  inviteId: "invite-1",
  os: { type: "android", distribution: "Android", version: "15" },
  easytierVersion: "2.7.2",
  sourceIp: "198.51.100.7",
  ownerUserId: null,
  effectiveRole: "member",
  tags: [],
  capabilities: [],
  createdAt: new Date().toISOString(),
}

/** Pending from an older invite: must never be offered for approval. */
const UNRELATED_PENDING = {
  ...PENDING_DEVICE,
  id: "device-unrelated",
  hostname: "old-router",
  dnsName: "old-router",
  machineId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  inviteId: "invite-old",
}

function stubApi() {
  let maxUses: number | null = 1
  const calls: { url: string; init?: RequestInit }[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    calls.push({ url, init })
    if (url.endsWith("/invites") && init?.method === "POST") {
      maxUses = (JSON.parse(String(init.body)) as { maxUses: number | null })
        .maxUses
    }
    const body = url.endsWith("/api/auth/me")
      ? ADMIN
      : url.endsWith("/api/config")
        ? {
            orgName: "Acme",
            publicUrl: null,
            publicConfigServerUrl: "https://plane.acme.test",
            bootstrapAvailable: false,
            providers: [],
          }
        : url.includes("/api/devices/") && /\/(approve|block)$/.test(url)
          ? {}
          : url.startsWith("/api/devices")
            ? []
            : url.endsWith(`/api/networks/${NETWORK_ID}/invites`)
              ? {
                  invite: {
                    id: "invite-1",
                    networkId: NETWORK_ID,
                    label: "",
                    role: "member",
                    createdAt: "2026-01-01T00:00:00.000Z",
                    expiresAt: null,
                    maxUses,
                    uses: 0,
                    reusable: true,
                    remainingUses: 25,
                    status: "active",
                    revokedAt: null,
                    lastUsedAt: null,
                  },
                  token: "ep_inv_test",
                }
              : []
    return new Response(JSON.stringify(body), {
      status: url.endsWith("/invites") && init?.method === "POST" ? 201 : 200,
      headers: { "content-type": "application/json" },
    })
  }) as typeof fetch
  return calls
}

const device = (overrides: object = {}) =>
  ({ ...PENDING_DEVICE, ...overrides }) as unknown as ListDevices200Item

/** The dialog inside a parent whose device list a test can change. */
function open(network = NETWORK) {
  let setDevices: (devices: ListDevices200Item[]) => void = () => undefined
  function Parent() {
    const [devices, set] = useState<ListDevices200Item[]>([])
    setDevices = set
    return (
      <AddDeviceDialog
        devices={devices}
        network={network}
        onClose={() => undefined}
      />
    )
  }
  renderWithProviders(<Parent />)
  return (devices: ListDevices200Item[]) => act(() => setDevices(devices))
}

const posts = (calls: { url: string; init?: RequestInit }[], end: string) =>
  calls.filter(
    (entry) => entry.init?.method === "POST" && entry.url.endsWith(end)
  )

describe("AddDeviceDialog", () => {
  it("creates a one-device link as soon as the system is picked", async () => {
    const calls = stubApi()
    const user = userEvent.setup()
    open()

    await user.click(await screen.findByRole("button", { name: "Linux" }))
    expect(
      await screen.findByText(/install\.sh \| sudo sh -s -- '.*ep_inv_test'/)
    ).toBeInTheDocument()
    expect(screen.getByText("Waiting for the device")).toBeInTheDocument()
    expect(JSON.parse(String(posts(calls, "/invites")[0]?.init?.body))).toEqual(
      { maxUses: 1, expiresInHours: 168 }
    )

    // Another system: the same link, and nothing of the first choice is left.
    await user.click(screen.getByRole("button", { name: "Back" }))
    await user.click(screen.getByRole("button", { name: /Another way/ }))
    await user.click(screen.getByRole("button", { name: "Docker" }))
    expect(await screen.findByText(/^docker run/)).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Back" }))
    await user.click(screen.getByRole("button", { name: "Linux" }))
    expect(screen.queryByText(/^docker run/)).toBeNull()
    expect(posts(calls, "/invites")).toHaveLength(1)
  })

  it("maps custom uses and never-expiry onto the invite API", async () => {
    const calls = stubApi()
    const user = userEvent.setup()
    open()

    await user.click(await screen.findByRole("button", { name: "Change" }))
    const uses = screen.getByRole("radiogroup", { name: "Can be used" })
    await user.click(within(uses).getByRole("radio", { name: "Custom" }))
    const custom = screen.getByRole("spinbutton", { name: "Maximum uses" })
    await user.clear(custom)
    expect(screen.getByRole("alert")).toHaveTextContent("1–10000")
    expect(screen.getByRole("button", { name: "Linux" })).toBeDisabled()
    await user.type(custom, "25")
    await user.click(
      within(screen.getByRole("radiogroup", { name: "Expires" })).getByRole(
        "radio",
        { name: "Never" }
      )
    )
    await user.click(screen.getByRole("button", { name: "Linux" }))
    await waitFor(() =>
      expect(
        JSON.parse(String(posts(calls, "/invites")[0]?.init?.body))
      ).toMatchObject({ maxUses: 25, expiresInHours: null })
    )
  })

  it("asks about the new device in the window and lets it in only after yes", async () => {
    const calls = stubApi()
    const user = userEvent.setup()
    const setDevices = open()
    await user.click(await screen.findByRole("button", { name: "Linux" }))
    await screen.findByText("Waiting for the device")

    setDevices([device()])
    expect(await screen.findByText("Is this your device?")).toBeInTheDocument()
    expect(screen.getByText("pixel-8")).toBeInTheDocument()
    expect(screen.getByText("198.51.100.7")).toBeInTheDocument()
    expect(posts(calls, "/approve")).toHaveLength(0)

    await user.click(screen.getByRole("button", { name: "Yes, accept" }))
    await waitFor(() =>
      expect(posts(calls, "/api/devices/device-pending/approve")).toHaveLength(1)
    )
    setDevices([device({ state: "approved" })])
    expect(
      await screen.findByText("pixel-8 is in your network")
    ).toBeInTheDocument()
  })

  it("turns a stranger away", async () => {
    const calls = stubApi()
    const user = userEvent.setup()
    const setDevices = open()
    await user.click(await screen.findByRole("button", { name: "Linux" }))
    await screen.findByText("Waiting for the device")
    setDevices([device()])
    await user.click(await screen.findByRole("button", { name: "Not mine" }))
    await waitFor(() => expect(posts(calls, "/block")).toHaveLength(1))
    setDevices([device({ state: "blocked" })])
    expect(await screen.findByText("Device declined")).toBeInTheDocument()
    expect(screen.getByText(/single-use and no longer works/)).toBeInTheDocument()
  })

  it("shows the answer someone else gave instead of asking", async () => {
    stubApi()
    const user = userEvent.setup()
    const setDevices = open()
    await user.click(await screen.findByRole("button", { name: "Linux" }))
    await screen.findByText("Waiting for the device")
    setDevices([device({ state: "approved" })])
    expect(
      await screen.findByText("pixel-8 is in your network")
    ).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Yes, accept" })).toBeNull()
  })

  it.each([
    ["version_too_old", "unsupported", "Needs a newer version"],
    ["version_unknown", "unknown", "Version unknown"],
  ])(
    "explains why the backup path keeps a device out (%s)",
    async (reason, status, heading) => {
      stubApi()
      const user = userEvent.setup()
      const setDevices = open({
        ...NETWORK,
        derp: { ...NETWORK.derp, enabled: true },
      })
      await user.click(await screen.findByRole("button", { name: "Linux" }))
      await screen.findByText("Waiting for the device")
      setDevices([
        device({
          easytierVersion: null,
          capabilities: [
            { feature: "derp", status, reason, requiredVersion: "2.7.2" },
          ],
        }),
      ])
      expect((await screen.findAllByText(heading)).length).toBeGreaterThan(0)
      expect(screen.getByText(/needs EasyTier 2\.7\.2/)).toBeInTheDocument()
      expect(screen.queryByRole("button", { name: "Yes, accept" })).toBeNull()
      expect(screen.getByRole("button", { name: "Not mine" })).toBeEnabled()
    }
  )

  it("ignores a pending device that joined with another link", async () => {
    stubApi()
    const user = userEvent.setup()
    const setDevices = open()
    await user.click(await screen.findByRole("button", { name: "Linux" }))
    await screen.findByText("Waiting for the device")
    setDevices([device(UNRELATED_PENDING)])
    expect(screen.getByText("Waiting for the device")).toBeInTheDocument()
    expect(screen.queryByText("Is this your device?")).toBeNull()
  })
})
