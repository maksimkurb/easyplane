import { afterEach, describe, expect, it } from "vitest"
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import i18n from "@/i18n"
import { NetworkSettingsPage } from "@/pages/network-settings-page"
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
  policyMode: "open",
  useRendezvous: false,
  p2pOnly: false,
  steadyConnection: false,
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
  deviceCounts: { approved: 1, pending: 0, blocked: 0, pendingRoutes: 0, deviations: 0 },
}

const INVITES = [
  {
    id: "invite-1",
    networkId: NETWORK_ID,
    label: "Family phones",
    role: "member",
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    maxUses: 5,
    uses: 1,
    reusable: true,
    remainingUses: 4,
    status: "active",
    revokedAt: null,
    lastUsedAt: null,
  },
  {
    id: "invite-2",
    networkId: NETWORK_ID,
    label: "Old tablet",
    role: "member",
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    maxUses: 1,
    uses: 1,
    reusable: false,
    remainingUses: 0,
    status: "active",
    revokedAt: null,
    lastUsedAt: null,
  },
]

function stubApi() {
  const calls: { url: string; init?: RequestInit }[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    calls.push({ url, init })
    let body: unknown = []
    if (url.endsWith("/api/auth/me")) body = ADMIN
    else if (url.endsWith("/api/config")) {
      body = {
        orgName: "Acme",
        publicUrl: null,
        publicConfigServerUrl: null,
        bootstrapAvailable: false,
        providers: [],
      }
    } else if (url.endsWith(`/api/networks/${NETWORK_ID}/routes`)) {
      body = { routes: [], reports: [] }
    } else if (url.endsWith(`/api/networks/${NETWORK_ID}/dns`)) {
      body = {
        enabled: true,
        zone: "et.net",
        clientFlag: "--tld-dns-zone et.net",
        defaultZone: "et.net",
        names: [],
        records: [],
      }
    } else if (url.endsWith(`/api/networks/${NETWORK_ID}/topology`)) {
      body = { nodes: [], links: [] }
    } else if (url.endsWith(`/api/networks/${NETWORK_ID}/peers`)) {
      body = { peers: [] }
    } else if (url.endsWith(`/api/networks/${NETWORK_ID}/invites`)) {
      body = INVITES
    } else if (url.endsWith(`/api/networks/${NETWORK_ID}`)) {
      body = NETWORK
    } else if (url.endsWith("/api/networks")) {
      body = [NETWORK]
    } else if (url.startsWith("/api/devices")) {
      body = []
    }
    return new Response(JSON.stringify(body), {
      status: init?.method === "PATCH" || init?.method === "DELETE" ? 200 : 200,
      headers: { "content-type": "application/json" },
    })
  }) as typeof fetch
  return calls
}

const patches = (calls: { url: string; init?: RequestInit }[]) =>
  calls
    .filter((entry) => entry.init?.method === "PATCH")
    .map((entry) => JSON.parse(String(entry.init?.body)) as unknown)

describe("NetworkSettingsPage", () => {
  afterEach(async () => {
    window.localStorage.clear()
    window.history.replaceState({}, "", "/")
    await i18n.changeLanguage("en")
  })

  it("gives every section its own address", async () => {
    stubApi()
    renderWithProviders(
      <NetworkSettingsPage networkId={NETWORK_ID} section="security" />
    )
    const nav = await screen.findByRole("navigation", {
      name: "Settings sections",
    })
    expect(
      within(nav)
        .getAllByRole("link")
        .map((link) => link.getAttribute("href"))
    ).toEqual(
      ["general", "connection", "names", "security", "experts"].map(
        (id) => `/networks/${NETWORK_ID}/settings/${id}`
      )
    )
    expect(within(nav).getByRole("link", { name: "Security" })).toHaveAttribute(
      "aria-current",
      "page"
    )
    expect(
      screen.getByRole("region", { name: "Security" })
    ).toBeInTheDocument()
  })

  it("shows the first section for an unknown address", async () => {
    stubApi()
    renderWithProviders(
      <NetworkSettingsPage networkId={NETWORK_ID} section="nope" />
    )
    expect(
      await screen.findByRole("region", { name: "General" })
    ).toBeInTheDocument()
  })

  it("saves the name only when asked to", async () => {
    const calls = stubApi()
    const user = userEvent.setup()
    renderWithProviders(<NetworkSettingsPage networkId={NETWORK_ID} />)

    const name = await screen.findByLabelText("Name")
    await user.clear(name)
    await user.type(name, "Home network")
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument()
    expect(patches(calls)).toEqual([])
    await user.click(screen.getByRole("button", { name: "Save changes" }))
    await waitFor(() =>
      expect(patches(calls)).toEqual([{ name: "Home network" }])
    )
  })

  it("lists working links and only counts the ones that ended", async () => {
    stubApi()
    renderWithProviders(
      <NetworkSettingsPage networkId={NETWORK_ID} section="security" />
    )
    expect(await screen.findByText("Family phones")).toBeInTheDocument()
    expect(screen.getByText(/Shared, 1 of 5 joined/)).toBeInTheDocument()
    expect(screen.queryByText("Old tablet")).toBeNull()
    expect(
      screen.getByText("1 more link no longer works")
    ).toBeInTheDocument()
  })

  it("opens the delete dialog from its address and asks for the name", async () => {
    stubApi()
    window.history.replaceState(
      {},
      "",
      `/networks/${NETWORK_ID}/settings/general?delete=1`
    )
    const user = userEvent.setup()
    renderWithProviders(
      <NetworkSettingsPage networkId={NETWORK_ID} section="general" />
    )

    const dialog = await screen.findByRole("dialog", {
      name: "Delete network “Home lab”?",
    })
    const confirm = within(dialog).getByRole("button", {
      name: "Delete network",
    })
    expect(confirm).toBeDisabled()
    await user.type(
      within(dialog).getByLabelText(/type the network name/),
      "Home lab"
    )
    expect(confirm).toBeEnabled()
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }))
    await waitFor(() => expect(window.location.search).toBe(""))
  })

  it("keeps jargon out of everything but the expert section", async () => {
    stubApi()
    for (const section of ["general", "connection", "names", "security"]) {
      const view = renderWithProviders(
        <NetworkSettingsPage networkId={NETWORK_ID} section={section} />
      )
      const region = await screen.findByRole("region")
      expect(region.textContent).not.toMatch(
        /p2p|rendezvous|DERP|anchor|credential|secret|CIDR|hub\b/i
      )
      view.unmount()
    }
  })
})
