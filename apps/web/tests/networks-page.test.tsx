import { describe, expect, it } from "vitest"
import { screen } from "@testing-library/react"

import { NetworksPage } from "@/pages/networks-page"
import { renderWithProviders } from "./test-utils"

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
  organisation: {
    id: "8a2f1b0e-0000-4000-8000-000000000002",
    name: "Acme",
    slug: "acme",
  },
  csrfToken: "csrf",
  providers: [],
}

const NETWORK = {
  id: "8a2f1b0e-0000-4000-8000-000000000010",
  name: "Home lab",
  networkName: "homelab-7f3a91",
  ipv4Cidr: "10.144.144.0/24",
  deviceCounts: { approved: 3, pending: 1, blocked: 0, pendingRoutes: 1 , deviations: 0},
}

function stubApi(networks: unknown[] = [], failNetworks = false) {
  const fetchMock = async (input: RequestInfo | URL) => {
    const url = String(input)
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
        : url.startsWith("/api/networks")
          ? networks
          : []
    const failed = failNetworks && url.startsWith("/api/networks")
    return new Response(JSON.stringify(failed ? { error: "boom" } : body), {
      status: failed ? 500 : 200,
      headers: { "content-type": "application/json" },
    })
  }
  globalThis.fetch = fetchMock as typeof fetch
}

describe("NetworksPage", () => {
  it("links the import action to the dedicated import page", async () => {
    stubApi()
    renderWithProviders(<NetworksPage />)

    const link = await screen.findByRole("link", { name: /Upload network settings/i })
    expect(link).toHaveAttribute("href", "/networks/import")
  })

  it("offers a first-network action when there are no networks", async () => {
    stubApi()
    renderWithProviders(<NetworksPage />)

    expect(await screen.findByText("No networks yet")).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "Create your first network" })
    ).toBeInTheDocument()
  })

  it("counts pending devices and route requests as waiting", async () => {
    stubApi([NETWORK])
    renderWithProviders(<NetworksPage />)

    expect(await screen.findByText("Home lab")).toBeInTheDocument()
    expect(screen.queryByText(/1 network ·/)).not.toBeInTheDocument()
    expect(screen.getAllByText("10.144.144.0/24").length).toBeGreaterThan(0)
    expect(screen.getAllByText("2 waiting").length).toBeGreaterThan(0)
  })

  it("shows an error with Retry instead of an empty list when loading fails", async () => {
    stubApi([], true)
    renderWithProviders(<NetworksPage />)

    expect(
      await screen.findByText("Couldn't load data", {}, { timeout: 15_000 })
    ).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument()
    expect(screen.queryByText("No networks yet")).not.toBeInTheDocument()
  }, 20_000)
})
