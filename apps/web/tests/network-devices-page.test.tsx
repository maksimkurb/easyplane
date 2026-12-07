import { describe, expect, it } from "vitest"
import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import { NetworkDevicesPage } from "@/pages/network-devices-page"
import { renderWithProviders } from "./test-utils"
import {
  makeDevice,
  makeNetwork,
  type Device,
  type Network,
} from "./network-devices-page.fixtures"

const NETWORK_ID = "8a2f1b0e-0000-4000-8000-000000000010"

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

const network: Network = makeNetwork({ id: NETWORK_ID })
const devices: Device[] = [
  makeDevice({
    id: "d-nas",
    hostname: "nas-01",
    dnsName: "nas-01",
    virtualIpv4: "10.144.144.2",
    online: "online",
    sync: "in-sync",
    isHub: true,
    tags: ["tag:server"],
  }),
  makeDevice({
    id: "d-relay",
    hostname: "relay-fra",
    dnsName: "relay-fra",
    virtualIpv4: "10.144.144.3",
    online: "online",
    sync: "stale",
    lastPushError: "listener in use",
  }),
  makeDevice({
    id: "d-laptop",
    hostname: "laptop-maxim",
    dnsName: "laptop-maxim",
    virtualIpv4: "10.144.144.7",
    online: "offline",
    sync: "error",
    lastPushError: "connection refused",
  }),
  makeDevice({
    id: "d-pending",
    hostname: "pixel-8",
    dnsName: "pixel-8",
    state: "pending",
    online: "offline",
    sync: "not-applicable",
    virtualIpv4: null,
  }),
]

function stubApi({ failDevices = false }: { failDevices?: boolean } = {}) {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (failDevices && url.startsWith("/api/devices")) {
      return new Response(JSON.stringify({ error: "boom" }), {
        status: 500,
        headers: { "content-type": "application/json" },
      })
    }
    const body = url.endsWith("/api/auth/me")
      ? ADMIN
      : url.endsWith("/api/config")
        ? {
            orgName: "Acme",
            publicUrl: null,
            publicConfigServerUrl: null,
            bootstrapAvailable: false,
            providers: [],
          }
        : url.startsWith(`/api/networks/${NETWORK_ID}/routes`)
          ? {
              routes: [
                {
                  id: "r1",
                  networkId: NETWORK_ID,
                  deviceId: "d-nas",
                  deviceHostname: "nas-01",
                  kind: "subnet",
                  cidr: "10.20.0.0/16",
                  state: "approved",
                  note: "",
                  requestedBy: null,
                  decidedBy: null,
                  decidedAt: null,
                  createdAt: new Date().toISOString(),
                  updatedAt: new Date().toISOString(),
                },
              ],
              reports: [],
            }
          : url.startsWith(`/api/networks/${NETWORK_ID}/invites`)
            ? []
            : url.startsWith(`/api/networks/${NETWORK_ID}/deviations`)
              ? []
              : url.startsWith("/api/devices")
              ? devices
              : url.startsWith(`/api/networks/${NETWORK_ID}`)
                ? network
                : []
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    })
  }) as typeof fetch
}

describe("NetworkDevicesPage", () => {
  it("shows an error with Retry instead of an empty network when devices fail to load", async () => {
    stubApi({ failDevices: true })
    renderWithProviders(<NetworkDevicesPage networkId={NETWORK_ID} />)

    expect(await screen.findByText("Couldn't load data")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument()
    expect(screen.queryByText(/0 of 0 online/)).not.toBeInTheDocument()
    expect(screen.queryByText("Add your first device")).not.toBeInTheDocument()
    expect(screen.queryByText(/No devices/)).not.toBeInTheDocument()
  })

  it("searches by name and groups devices by kind", async () => {
    stubApi()
    const user = userEvent.setup()
    renderWithProviders(<NetworkDevicesPage networkId={NETWORK_ID} />)

    expect(
      await screen.findByRole("link", { name: "Open nas-01" })
    ).toBeInTheDocument()
    expect(
      screen.getByRole("link", { name: "Open relay-fra" })
    ).toBeInTheDocument()
    expect(
      screen.getByRole("link", { name: "Open laptop-maxim" })
    ).toBeInTheDocument()
    expect(screen.getByText("Routers and servers")).toBeInTheDocument()
    expect(
      screen.getByText("Server · shares 1 subnet · accepts connections")
    ).toBeInTheDocument()

    // One derived status per row, in words.
    expect(screen.getAllByText("Online").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Couldn't apply the settings")).toHaveLength(1)
    expect(screen.queryByText("tag:server")).not.toBeInTheDocument()
    // The OS string is not a row field any more.
    expect(screen.queryByText("Debian 12")).not.toBeInTheDocument()

    // Pending devices live in the approvals block, not in the list.
    expect(screen.getByText("Needs attention")).toBeInTheDocument()

    const search = screen.getByRole("searchbox", { name: "Search devices" })
    await user.type(search, "relay")
    await waitFor(() =>
      expect(
        screen.queryByRole("link", { name: "Open nas-01" })
      ).not.toBeInTheDocument()
    )
    expect(
      screen.getByRole("link", { name: "Open relay-fra" })
    ).toBeInTheDocument()
  })
})
