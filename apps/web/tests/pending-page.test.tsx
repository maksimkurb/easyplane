import { describe, expect, it } from "vitest"
import { screen } from "@testing-library/react"

import { PendingPage } from "@/pages/pending-page"
import { renderWithProviders } from "./test-utils"
import { makeDevice, makeNetwork } from "./network-devices-page.fixtures"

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

const route = (id: string, kind: "subnet" | "exit_node", cidr: string) => ({
  id,
  networkId: NETWORK_ID,
  deviceId: "d-router",
  deviceHostname: "router-home",
  kind,
  cidr,
  state: "pending",
  source: "device_declared",
  note: "",
  requestedBy: null,
  decidedBy: null,
  decidedAt: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
})

function stubApi({
  pendingRoutes,
  failDevices = false,
  deviations = [],
}: {
  pendingRoutes: number
  failDevices?: boolean
  deviations?: Array<Record<string, unknown>>
}) {
  const network = makeNetwork({
    id: NETWORK_ID,
    name: "Home",
    deviceCounts: {
      approved: 2,
      pending: deviations.length > 0 ? 0 : 1,
      blocked: 0,
      pendingRoutes,
      deviations: deviations.length,
    },
  })
  const devices = [
    makeDevice({
      id: "d-pixel",
      hostname: "pixel-8",
      dnsName: "pixel-8",
      state: "pending",
      online: "online",
      virtualIpv4: null,
    }),
    makeDevice({
      id: "d-router",
      hostname: "router-home",
      dnsName: "router-home",
      virtualIpv4: "10.144.144.2",
    }),
    makeDevice({
      id: "d-exit",
      hostname: "exit-node",
      dnsName: "exit-node",
      virtualIpv4: "10.144.144.3",
    }),
  ]
  const routes = [
    route("r-subnet", "subnet", "192.168.8.0/24"),
    route("r-exit", "exit_node", "0.0.0.0/0"),
  ].slice(0, pendingRoutes)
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
      : url.endsWith("/deviations")
        ? deviations
        : url.includes("/routes")
          ? { routes, reports: [] }
          : url.includes("/invites")
            ? []
            : url.startsWith("/api/networks")
              ? [network]
              : url.startsWith("/api/devices")
                ? devices
                : []
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    })
  }) as typeof fetch
}

describe("PendingPage", () => {
  it("lists pending devices together with route and exit requests", async () => {
    stubApi({ pendingRoutes: 2 })
    renderWithProviders(<PendingPage />)

    expect(await screen.findByRole("link", { name: "Home" })).toHaveAttribute(
      "href",
      `/networks/${NETWORK_ID}`
    )
    expect(await screen.findByText("pixel-8 wants to join")).toBeInTheDocument()
    expect(await screen.findByText(/192\.168\.8\.0\/24/)).toBeInTheDocument()
    expect(
      screen.getByText("router-home offers to share internet")
    ).toBeInTheDocument()
    expect(screen.getAllByRole("button", { name: /^Accept / })).toHaveLength(3)
  })

  it("shows a client deviation even when no device or route is pending", async () => {
    stubApi({
      pendingRoutes: 0,
      deviations: [
        {
          id: "dev-1",
          deviceId: "d-router",
          field: "exit_nodes",
          baseRevision: 1,
          panelValue: [],
          clientValue: ["10.144.144.3"],
          origin: "client",
          firstSeenAt: new Date().toISOString(),
          lastSeenAt: new Date().toISOString(),
        },
      ],
    })
    renderWithProviders(<PendingPage />)

    expect(
      await screen.findByText(/router-home: the device uses exit-node/)
    ).toBeInTheDocument()
    expect(
      screen.queryByText("Nothing to decide")
    ).not.toBeInTheDocument()
  })

  it("shows an error with Retry instead of an empty queue when loading fails", async () => {
    stubApi({ pendingRoutes: 0, failDevices: true })
    renderWithProviders(<PendingPage />)

    expect(await screen.findByText("Couldn't load data")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument()
    expect(
      screen.queryByText("Nothing to decide")
    ).not.toBeInTheDocument()
  })
})
