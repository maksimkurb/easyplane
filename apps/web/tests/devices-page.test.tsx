import { describe, expect, it } from "vitest"
import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import { DevicesPage } from "@/pages/devices-page"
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

const network = makeNetwork({ id: NETWORK_ID, name: "Home lab" })

const devices = [
  makeDevice({
    id: "d-owrt",
    hostname: "router-3sad",
    dnsName: "owrt-h1",
    online: "online",
    state: "approved",
    sync: "in-sync",
  }),
  makeDevice({
    id: "d-nas",
    hostname: "nas-01",
    dnsName: "nas-01",
    online: "offline",
    state: "approved",
    sync: "stale",
  }),
  makeDevice({
    id: "d-pixel",
    hostname: "pixel-8",
    dnsName: "pixel-8",
    online: "offline",
    state: "pending",
    sync: "not-applicable",
    virtualIpv4: null,
  }),
]

function stubApi(
  list: typeof devices,
  users: Array<{
    id: string
    email: string
    displayName: string
    role: string
  }> = [],
  deviations: Array<Record<string, unknown>> = []
) {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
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
        : url.endsWith("/deviations")
          ? deviations
          : url.startsWith("/api/devices")
            ? list
            : url.startsWith("/api/networks")
              ? [network]
              : url.startsWith("/api/users")
                ? users
                : []
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    })
  }) as typeof fetch
}

describe("DevicesPage", () => {
  it("shows the display name first and the hostname as secondary text", async () => {
    stubApi(devices)
    renderWithProviders(<DevicesPage />)

    const link = await screen.findByRole("link", { name: /owrt-h1/i })
    expect(link).toHaveAttribute("href", "/devices/d-owrt")
    expect(screen.getByText("router-3sad")).toBeInTheDocument()
    expect(
      screen.getAllByRole("link", { name: "Home lab" })[0]
    ).toHaveAttribute("href", `/networks/${NETWORK_ID}`)
  })

  it("filters with the segmented control and offers inline decisions", async () => {
    stubApi(devices)
    const user = userEvent.setup()
    renderWithProviders(<DevicesPage />)

    expect(
      await screen.findByRole("button", { name: "Approve pixel-8" })
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "Reject pixel-8" })
    ).toBeInTheDocument()

    await user.click(screen.getByRole("radio", { name: /^Waiting for approval/ }))

    await waitFor(() => {
      expect(
        screen.queryByRole("link", { name: /owrt-h1/i })
      ).not.toBeInTheDocument()
    })
    expect(screen.getByRole("link", { name: /pixel-8/i })).toBeInTheDocument()
  })

  it("counts only approved devices as online, like a network's list", async () => {
    stubApi([
      ...devices,
      makeDevice({
        id: "d-pending-online",
        hostname: "tablet",
        dnsName: "tablet",
        online: "online",
        state: "pending",
        sync: "not-applicable",
        virtualIpv4: null,
      }),
    ])
    renderWithProviders(<DevicesPage />)

    expect(
      await screen.findByRole("radio", { name: /^Online\D*1$/ })
    ).toBeInTheDocument()
  })

  it("counts a client deviation as a device that needs attention", async () => {
    stubApi(
      [devices[0]!],
      [],
      [
        {
          id: "dev-1",
          deviceId: "d-owrt",
          field: "exit_nodes",
          baseRevision: 1,
          panelValue: [],
          clientValue: ["10.144.144.9"],
          origin: "client",
          firstSeenAt: new Date().toISOString(),
          lastSeenAt: new Date().toISOString(),
        },
      ]
    )
    renderWithProviders(<DevicesPage />)

    expect(
      await screen.findByRole("radio", { name: /^Needs attention\D*1$/ })
    ).toBeInTheDocument()
  })

  it("shows an error with Retry instead of an empty list when loading fails", async () => {
    stubApi(devices)
    const ok = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).startsWith("/api/devices")
        ? new Response(JSON.stringify({ error: "boom" }), {
            status: 500,
            headers: { "content-type": "application/json" },
          })
        : ok(input, init)) as typeof fetch
    renderWithProviders(<DevicesPage />)

    expect(await screen.findByText("Couldn't load data")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument()
    expect(screen.queryByText(/No devices yet/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Go to networks/i)).not.toBeInTheDocument()
  })

  it("shows the owner's name instead of a raw id and normalises tags", async () => {
    stubApi(
      [
        makeDevice({
          id: "d-owned",
          hostname: "nas-02",
          dnsName: "nas-02",
          ownerUserId: "8a2f1b0e-0000-4000-8000-000000000001",
          tags: ["tag:kz"],
        }),
      ],
      [
        {
          id: "8a2f1b0e-0000-4000-8000-000000000001",
          email: "anna@example.com",
          displayName: "Anna",
          role: "admin",
        },
      ]
    )
    renderWithProviders(<DevicesPage />)

    expect(await screen.findByText("Owner Anna")).toBeInTheDocument()
    expect(screen.queryByText(/805e3206/)).not.toBeInTheDocument()
    expect(screen.getByText("kz")).toBeInTheDocument()
    expect(screen.queryByText("tag:kz")).not.toBeInTheDocument()
  })

  it("shows the device description as one truncated line with the full text in the title", async () => {
    const description = "Роутер в гараже, рядом с полкой с инструментами"
    stubApi([
      makeDevice({
        id: "d-desc",
        hostname: "garage-router",
        dnsName: "garage-router",
        description,
      }),
    ])
    renderWithProviders(<DevicesPage />)

    const line = await screen.findByText(description)
    expect(line.tagName).toBe("P")
    expect(line).toHaveAttribute("title", description)
    expect(line.className).toContain("truncate")
  })
})
