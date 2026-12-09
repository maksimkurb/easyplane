import { describe, expect, it } from "vitest"
import { act, screen } from "@testing-library/react"

import { DeviceDeviationBanner } from "@/components/device/device-deviation-banner"
import type {
  GetDevice200,
  ListDeviceExitNodeTargets200TargetsItem,
} from "@/api/generated/model"
import { renderWithProviders } from "./test-utils"
import { makeDevice } from "./network-devices-page.fixtures"

const DEVICE_ID = "d-laptop"
const EXIT_ID = "d-nas"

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

const DEVICE = makeDevice({
  id: DEVICE_ID,
  hostname: "laptop-maxim",
  dnsName: "laptop-maxim",
  virtualIpv4: "10.144.144.7",
  exitNodeDeviceId: null,
}) as unknown as GetDevice200

const DEVICES = [
  DEVICE,
  makeDevice({
    id: EXIT_ID,
    hostname: "nas-01",
    dnsName: "nas-01",
    virtualIpv4: "10.144.144.2",
  }),
]

function deferred() {
  let resolve!: (value: Response) => void
  const promise = new Promise<Response>((next) => {
    resolve = next
  })
  return { promise, resolve }
}

function stubApi(options: {
  targets: ListDeviceExitNodeTargets200TargetsItem[] | Promise<Response>
}) {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    const json = (body: unknown) =>
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    if (url.endsWith("/api/auth/me")) return json(ADMIN)
    if (url.endsWith("/api/config")) {
      return json({
        orgName: "Acme",
        publicUrl: null,
        publicConfigServerUrl: null,
        bootstrapAvailable: false,
        providers: [],
      })
    }
    if (url.endsWith(`/api/devices/${DEVICE_ID}/exit-node`)) {
      return Array.isArray(options.targets)
        ? json({ selected: null, targets: options.targets })
        : options.targets
    }
    if (url.endsWith(`/api/devices/${DEVICE_ID}/deviations`)) {
      return json([
        {
          id: "deviation-1",
          deviceId: DEVICE_ID,
          field: "exit_nodes",
          baseRevision: 1,
          panelValue: [],
          clientValue: ["10.144.144.2"],
          origin: "client",
          firstSeenAt: new Date().toISOString(),
          lastSeenAt: new Date().toISOString(),
        },
      ])
    }
    if (url.startsWith("/api/devices?")) return json(DEVICES)
    return json([])
  }) as typeof fetch
}

describe("DeviceDeviationBanner", () => {
  it("offers to keep a client exit that is an eligible target", async () => {
    stubApi({
      targets: [
        {
          deviceId: EXIT_ID,
          hostname: "nas-01",
          ipv4: "10.144.144.2",
          eligible: true,
        },
      ],
    })

    renderWithProviders(<DeviceDeviationBanner device={DEVICE} />)

    expect(
      await screen.findByRole("button", { name: "Keep nas-01" })
    ).toBeInTheDocument()
  })

  it("hides the keep action when the client exit is not an eligible target", async () => {
    const targets = deferred()
    stubApi({ targets: targets.promise })

    renderWithProviders(<DeviceDeviationBanner device={DEVICE} />)
    expect(
      await screen.findByRole("button", { name: "Restore the panel setting" })
    ).toBeInTheDocument()

    await act(async () => {
      targets.resolve(
        new Response(JSON.stringify({ selected: null, targets: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })
      )
    })

    expect(
      screen.queryByRole("button", { name: /^Keep / })
    ).not.toBeInTheDocument()
  })
})
