import { beforeEach, describe, expect, it } from "vitest"
import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { toast } from "sonner"

import type { GetDevice200, ListDevices200Item } from "@/api/generated/model"
import { DeviceRemovalDialog } from "@/components/device/device-removal-dialog"
import { DeviceSharesCard } from "@/components/device/device-shares-card"
import { DeviceUsesCard } from "@/components/device/device-uses-card"
import { DeviceVersionCard } from "@/components/device/device-version-card"
import { Toaster } from "@/components/ui/sonner"
import { makeDevice, makeNetwork } from "./network-devices-page.fixtures"
import { renderWithProviders } from "./test-utils"

const NET = "8a2f1b0e-0000-4000-8000-000000000010"

interface Route {
  id: string
  deviceId: string
  kind: "subnet" | "exit_node"
  cidr: string
  state: "pending" | "approved" | "rejected"
  source: "panel" | "device_declared"
  note: string
}

interface World {
  role: "admin" | "member" | "viewer"
  mode: "open" | "rules"
  devices: ListDevices200Item[]
  routes: Route[]
  lan: {
    asked: boolean
    devices: {
      deviceId: string
      name: string
      receives: boolean
      sameAddresses: boolean
      lanAddresses: string[]
      withheld: string[]
    }[]
  }
  calls: { method: string; path: string; body: unknown }[]
}

let world: World

const route = (overrides: Partial<Route> & { id: string; deviceId: string }): Route => ({
  kind: "exit_node",
  cidr: "",
  state: "approved",
  source: "panel",
  note: "",
  ...overrides,
})

const ROUTER = makeDevice({
  id: "router",
  hostname: "router-home",
  dnsName: "router-home",
  os: { type: "linux", distribution: "OpenWrt", version: "24.10" },
  publicIps: ["203.0.113.24"],
  exitNodeDeviceId: null,
  capabilities: [],
})
const LAPTOP = makeDevice({
  id: "laptop",
  hostname: "laptop-anna",
  dnsName: "laptop-anna",
  virtualIpv4: "10.144.144.4",
  os: { type: "linux", distribution: "Ubuntu", version: "24.04" },
  exitNodeDeviceId: null,
  appliedAt: "2026-12-30T10:00:00.000Z",
  capabilities: [],
})

/** A small stateful panel: routes and choices change like on the server. */
function stubPanel() {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input).split("?")[0]!
    const method = (init?.method ?? "GET").toUpperCase()
    const body = init?.body ? (JSON.parse(String(init.body)) as never) : undefined
    const json = (value: unknown, status = 200) =>
      new Response(JSON.stringify(value), {
        status,
        headers: { "content-type": "application/json" },
      })
    if (method !== "GET") world.calls.push({ method, path, body })
    if (path === "/api/auth/me") {
      return json({
        user: { id: "u1", email: "a@example.com", displayName: "A", role: world.role },
        organisation: { id: "o", name: "Acme", slug: "acme" },
        csrfToken: "csrf",
        providers: [],
      })
    }
    if (path === "/api/config") {
      return json({
        publicConfigServerUrl: "udp://panel.example.org:22020",
        providers: [],
      })
    }
    if (path === "/api/devices") return json(world.devices)
    if (path === `/api/networks/${NET}`)
      return json({
        ...makeNetwork({ id: NET }),
        policyMode: world.mode,
        derp: { enabled: false, urls: [] },
      })
    if (path === `/api/networks/${NET}/routes`)
      return json({ routes: world.routes, reports: [] })
    if (path === `/api/networks/${NET}/peers`) return json({ peers: [] })
    if (path === `/api/networks/${NET}/topology`)
      return json({ nodes: [], links: [] })
    if (path === `/api/networks/${NET}/lan-access`) {
      if (method === "POST") {
        const chosen = (body as { deviceIds: string[] }).deviceIds
        world.lan = {
          asked: true,
          devices: world.lan.devices.map((entry) => ({
            ...entry,
            receives: entry.receives || chosen.includes(entry.deviceId),
          })),
        }
      }
      return json(world.lan)
    }
    const request = /^\/api\/devices\/([^/]+)\/routes$/.exec(path)
    if (request && method === "POST") {
      const { kind, cidr = "" } = body as { kind: Route["kind"]; cidr?: string }
      const created = route({
        id: `r-${world.routes.length + 1}`,
        deviceId: request[1]!,
        kind,
        cidr,
        state: world.role === "admin" ? "approved" : "pending",
      })
      world.routes = [
        ...world.routes.filter(
          (entry) =>
            !(
              entry.deviceId === created.deviceId &&
              entry.kind === kind &&
              entry.cidr === cidr
            )
        ),
        created,
      ]
      return json(created, 201)
    }
    const decision = /^\/api\/routes\/([^/]+)\/decision$/.exec(path)
    if (decision) {
      world.routes = world.routes.map((entry) =>
        entry.id === decision[1]
          ? { ...entry, state: (body as { state: Route["state"] }).state }
          : entry
      )
      return json(world.routes.find((entry) => entry.id === decision[1]))
    }
    const exit = /^\/api\/devices\/([^/]+)\/exit-node$/.exec(path)
    if (exit && method === "PUT") {
      world.devices = world.devices.map((entry) =>
        entry.id === exit[1]
          ? { ...entry, exitNodeDeviceId: (body as { deviceId: string | null }).deviceId }
          : entry
      )
      return json(world.devices.find((entry) => entry.id === exit[1]))
    }
    if (/\/network$/.test(path))
      return json({ effective: { noTun: false }, overrides: {} })
    return json([])
  }) as typeof fetch
}

const as = (device: ListDevices200Item) => device as unknown as GetDevice200
const shares = (device = ROUTER) =>
  renderWithProviders(<DeviceSharesCard device={as(device)} />)
const uses = (device: ListDevices200Item, revisions: unknown[] = []) =>
  renderWithProviders(
    <DeviceUsesCard device={as(device)} revisions={revisions as never} />
  )
const SHARE = "Share internet"

beforeEach(() => {
  localStorage.clear()
  toast.dismiss()
  world = {
    role: "admin",
    mode: "open",
    devices: [ROUTER, LAPTOP],
    routes: [],
    lan: { asked: true, devices: [] },
    calls: [],
  }
  stubPanel()
})

describe("sharing internet", () => {
  it("is one switch for an admin: no approval, then who goes through it", async () => {
    const user = userEvent.setup({ document })
    shares()
    const toggle = await screen.findByRole("switch", { name: SHARE })
    await waitFor(() => expect(toggle).toBeEnabled())
    await user.click(toggle)

    const dialog = await screen.findByRole("dialog")
    expect(world.calls).toEqual([
      {
        method: "POST",
        path: "/api/devices/router/routes",
        body: { kind: "exit_node" },
      },
    ])
    expect(screen.queryByRole("button", { name: "Accept" })).not.toBeInTheDocument()

    await user.click(within(dialog).getByRole("checkbox", { name: "laptop-anna" }))
    // Without access rules nothing keeps the provider's home closed.
    expect(dialog).toHaveTextContent("also be able to open")
    await user.click(within(dialog).getByRole("button", { name: "Done" }))
    await waitFor(() =>
      expect(world.calls.at(-1)).toEqual({
        method: "PUT",
        path: "/api/devices/laptop/exit-node",
        body: { deviceId: "router" },
      })
    )
  })

  it("asks about an offer the device made itself instead of showing a switch", async () => {
    world.routes = [
      route({ id: "r1", deviceId: "router", state: "pending", source: "device_declared" }),
    ]
    const user = userEvent.setup({ document })
    shares()
    await user.click(await screen.findByRole("button", { name: "Accept" }))
    expect(world.calls).toEqual([
      { method: "POST", path: "/api/routes/r1/decision", body: { state: "approved" } },
    ])
    expect(await screen.findByRole("switch", { name: SHARE })).toBeChecked()
  })

  it("turns off as a rejected decision and names who loses internet", async () => {
    world.routes = [route({ id: "r1", deviceId: "router" })]
    world.devices = [ROUTER, { ...LAPTOP, exitNodeDeviceId: "router" }]
    const user = userEvent.setup({ document })
    shares()
    const toggle = await screen.findByRole("switch", { name: SHARE })
    await waitFor(() => expect(toggle).toBeChecked())
    await waitFor(() => expect(toggle).toBeEnabled())
    await user.click(toggle)

    const dialog = await screen.findByRole("dialog")
    expect(dialog).toHaveTextContent("laptop-anna")
    expect(
      within(dialog).getByRole("button", { name: "Copy the undo command" })
    ).toBeInTheDocument()
    expect(world.calls).toEqual([])
    await user.click(within(dialog).getByRole("button", { name: "Stop anyway" }))
    await waitFor(() =>
      expect(world.calls).toEqual([
        { method: "POST", path: "/api/routes/r1/decision", body: { state: "rejected" } },
      ])
    )
  })

  it("lets a member only offer, and says it waits", async () => {
    world.role = "member"
    const user = userEvent.setup({ document })
    shares({ ...ROUTER, ownerUserId: "u1" })
    const offer = await screen.findByRole("button", { name: `Offer: ${SHARE}` })
    await waitFor(() => expect(offer).toBeEnabled())
    expect(screen.queryByRole("switch")).not.toBeInTheDocument()
    await user.click(offer)
    expect(await screen.findByText("Waiting for an administrator")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Accept" })).not.toBeInTheDocument()
  })

  it("does not let a member offer somebody else's device", async () => {
    world.role = "member"
    shares({ ...ROUTER, ownerUserId: "u2" })
    expect(await screen.findAllByText("Off")).not.toHaveLength(0)
    expect(screen.queryByRole("button", { name: /Offer/ })).not.toBeInTheDocument()
  })

  it("shows a viewer plain words, no controls", async () => {
    world.role = "viewer"
    shares()
    expect(await screen.findAllByText("Off")).not.toHaveLength(0)
    expect(screen.queryByRole("switch")).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Offer/ })).not.toBeInTheDocument()
  })
})

describe("going through another device", () => {
  it("turns sharing on and chooses in one click", async () => {
    const user = userEvent.setup({ document })
    uses(LAPTOP)
    await user.click(await screen.findByRole("button", { name: /Internet access/ }))
    await user.click(await screen.findByRole("button", { name: "Turn on and choose" }))
    await waitFor(() =>
      expect(world.calls.map((call) => `${call.method} ${call.path}`)).toEqual([
        "POST /api/devices/router/routes",
        "PUT /api/devices/laptop/exit-node",
      ])
    )
  })

  it("warns before the choice and undoes sharing together with it", async () => {
    const user = userEvent.setup({ document })
    renderWithProviders(
      <>
        <DeviceUsesCard device={as(LAPTOP)} revisions={[]} />
        <Toaster />
      </>
    )
    await user.click(await screen.findByRole("button", { name: /Internet access/ }))
    const dialog = await screen.findByRole("dialog")
    expect(dialog).toHaveTextContent("laptop-anna loses its internet")
    expect(dialog).toHaveTextContent("until it is run again, internet goes directly")
    await user.click(
      await within(dialog).findByRole("button", { name: "Turn on and choose" })
    )
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }))
    await waitFor(() =>
      expect(world.calls.slice(2)).toEqual([
        {
          method: "PUT",
          path: "/api/devices/laptop/exit-node",
          body: { deviceId: null },
        },
        { method: "POST", path: "/api/routes/r-1/decision", body: { state: "rejected" } },
      ])
    )
  })

  it("keeps Linux at 'one step left' until the person confirms both steps", async () => {
    world.routes = [route({ id: "r1", deviceId: "router" })]
    const laptop = { ...LAPTOP, exitNodeDeviceId: "router" }
    world.devices = [ROUTER, laptop]
    const user = userEvent.setup({ document })
    const view = uses(laptop)
    expect(await screen.findByText("One step left on laptop-anna")).toBeInTheDocument()
    expect(screen.queryByText(/working|works/i)).not.toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "Show what to do" }))
    const dialog = await screen.findByRole("dialog")
    await waitFor(() =>
      expect(dialog).toHaveTextContent(
        "for host in panel.example.org 203.0.113.24 198.51.100.7; do"
      )
    )
    await user.click(within(dialog).getByRole("button", { name: "I ran the command" }))
    await user.click(
      await within(dialog).findByRole("button", { name: "The address matches" })
    )
    expect(await screen.findByText(/On\. You checked it/)).toBeInTheDocument()
    view.unmount()

    // A new delivery restarts EasyTier and takes the routes with it.
    const again = { ...laptop, appliedAt: "2026-12-31T10:00:00.000Z" }
    world.devices = [ROUTER, again]
    uses(again)
    expect(await screen.findByText("One step left on laptop-anna")).toBeInTheDocument()
  })

  it("does not offer a command when the exit's address is unknown", async () => {
    world.routes = [route({ id: "r1", deviceId: "router" })]
    const laptop = { ...LAPTOP, exitNodeDeviceId: "router" }
    world.devices = [{ ...ROUTER, publicIps: [], sourceIp: "172.18.0.1" }, laptop]
    const user = userEvent.setup({ document })
    uses(laptop)
    await user.click(await screen.findByRole("button", { name: "Show what to do" }))
    const dialog = await screen.findByRole("dialog")
    await waitFor(() =>
      expect(dialog).toHaveTextContent("doesn't know the internet address")
    )
    expect(dialog).not.toHaveTextContent("for host in")
  })

  it("gives a member the value without a control", async () => {
    world.role = "member"
    uses(LAPTOP)
    expect(await screen.findByText("Directly, as usual")).toBeInTheDocument()
    expect(screen.queryByRole("button")).not.toBeInTheDocument()
  })
})

describe("home network", () => {
  it("says on the device why a home network is not passed on to it", async () => {
    world.routes = [
      route({ id: "s1", deviceId: "router", kind: "subnet", cidr: "192.168.50.0/24" }),
    ]
    world.lan = {
      asked: true,
      devices: [
        {
          deviceId: "laptop",
          name: "laptop-anna",
          receives: true,
          sameAddresses: true,
          lanAddresses: ["192.168.50.7"],
          withheld: ["192.168.50.0/24"],
        },
      ],
    }
    uses(LAPTOP)
    expect(
      await screen.findByText(
        "The home network of router-home is not passed on to this device"
      )
    ).toBeInTheDocument()
  })

  const entry = (deviceId: string, overrides: object = {}) => ({
    deviceId,
    name: deviceId,
    receives: true,
    sameAddresses: false,
    lanAddresses: [] as string[],
    withheld: [] as string[],
    ...overrides,
  })

  it("opens from the router address and then asks once about older devices", async () => {
    world.lan = {
      asked: false,
      devices: [
        entry("router", { lanAddresses: ["192.168.50.1"] }),
        entry("nas", { receives: false }),
        entry("laptop", { receives: false, sameAddresses: true }),
      ],
    }
    const user = userEvent.setup({ document })
    shares()
    const toggle = await screen.findByRole("switch", { name: "Open home network" })
    await waitFor(() => expect(toggle).toBeEnabled())
    await user.click(toggle)
    expect(await screen.findByLabelText(/Home router address/)).toHaveValue(
      "192.168.50.1"
    )
    expect(screen.getByText("Opens addresses 192.168.50.1–254.")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Open" }))

    expect(
      await screen.findByText("Who should see the home network?")
    ).toBeInTheDocument()
    expect(world.calls[0]).toMatchObject({
      path: "/api/devices/router/routes",
      body: { kind: "subnet", cidr: "192.168.50.0/24" },
    })
    // The one that sits in the same range is not preselected.
    expect(screen.getByRole("checkbox", { name: "nas" })).toBeChecked()
    expect(screen.getByRole("checkbox", { name: "laptop" })).not.toBeChecked()
    await user.click(screen.getByRole("button", { name: "Show to 1" }))
    await waitFor(() =>
      expect(world.calls.at(-1)).toMatchObject({
        path: `/api/networks/${NET}/lan-access`,
        body: { deviceIds: ["nas"] },
      })
    )
  })

  it("changes nothing on 'not now' but remembers the answer", async () => {
    world.routes = [
      route({ id: "s1", deviceId: "router", kind: "subnet", cidr: "192.168.50.0/24" }),
    ]
    world.lan = {
      asked: false,
      devices: [entry("router"), entry("nas", { receives: false })],
    }
    const user = userEvent.setup({ document })
    shares()
    await user.click(await screen.findByRole("button", { name: "Choose" }))
    await user.click(await screen.findByRole("button", { name: "Not now" }))
    await waitFor(() =>
      expect(world.calls).toEqual([
        {
          method: "POST",
          path: `/api/networks/${NET}/lan-access`,
          body: { deviceIds: [] },
        },
      ])
    )
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Choose" })).not.toBeInTheDocument()
    )
  })

  it("refuses the same addresses at two homes", async () => {
    world.routes = [
      route({ id: "s1", deviceId: "laptop", kind: "subnet", cidr: "192.168.50.0/24" }),
    ]
    world.lan = {
      asked: true,
      devices: [entry("router", { lanAddresses: ["192.168.50.1"] })],
    }
    const user = userEvent.setup({ document })
    shares()
    const toggle = await screen.findByRole("switch", { name: "Open home network" })
    await waitFor(() => expect(toggle).toBeEnabled())
    await user.click(toggle)
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "laptop-anna already opened the same addresses"
    )
    expect(screen.getByRole("button", { name: "Open" })).toBeDisabled()
  })
})

describe("version and phones", () => {
  const old = {
    ...ROUTER,
    easytierVersion: "2.6.4",
    capabilities: [
      {
        feature: "wireguardClients",
        status: "unsupported",
        requiredVersion: "2.7.0",
        reason: "version_too_old",
      },
      {
        feature: "derp",
        status: "unsupported",
        requiredVersion: "2.7.2",
        reason: "version_too_old",
      },
    ],
  } as unknown as ListDevices200Item
  const unknown = {
    ...old,
    easytierVersion: "",
    capabilities: old.capabilities.map((item) => ({
      ...item,
      status: "unknown",
      reason: "version_unknown",
    })),
  } as unknown as ListDevices200Item

  it("names what works, what comes later and the version it needs", () => {
    renderWithProviders(<DeviceVersionCard device={as(old)} />)
    expect(screen.getByText("EasyTier 2.6.4")).toBeInTheDocument()
    expect(screen.getByText(/2\.7\.2 is needed for all/)).toBeInTheDocument()
    expect(screen.getByText("from 2.7.0")).toBeInTheDocument()
  })

  it("keeps an unknown version as its own state", () => {
    renderWithProviders(<DeviceVersionCard device={as(unknown)} />)
    expect(screen.getByText("Version unknown")).toBeInTheDocument()
    expect(screen.queryByText("Available after an update")).not.toBeInTheDocument()
  })

  it("locks phones with the reason next to the switch", async () => {
    shares(old)
    expect(
      await screen.findByText("Needs EasyTier 2.7.0 or newer.")
    ).toBeInTheDocument()
    const toggle = await screen.findByRole("switch", {
      name: "Connect phones with a QR code",
    })
    expect(toggle).toHaveAttribute("aria-disabled", "true")
  })

  it("makes the device reachable and turns phones on in one click", async () => {
    const user = userEvent.setup({ document })
    shares({
      ...old,
      capabilities: old.capabilities.map((item) => ({
        ...item,
        status: "supported" as const,
        reason: null,
      })),
    })
    await user.click(
      await screen.findByRole("switch", { name: "Connect phones with a QR code" })
    )
    await waitFor(() =>
      expect(world.calls.map((call) => call.body)).toEqual([
        { isHub: true },
        { enabled: true, port: 11013 },
      ])
    )
  })
})

describe("turning a device off", () => {
  it("lists everything that stops with it", async () => {
    world.routes = [
      route({ id: "r1", deviceId: "router" }),
      route({ id: "s1", deviceId: "router", kind: "subnet", cidr: "192.168.50.0/24" }),
    ]
    world.devices = [ROUTER, { ...LAPTOP, exitNodeDeviceId: "router" }]
    renderWithProviders(
      <DeviceRemovalDialog
        device={as({ ...ROUTER, wireguardClientCount: 1 })}
        onClose={() => undefined}
        onConfirm={() => undefined}
        operation="block"
        pending={false}
      />
    )
    const dialog = await screen.findByRole("dialog")
    await waitFor(() => expect(dialog).toHaveTextContent("laptop-anna"))
    expect(dialog).toHaveTextContent("192.168.50.1–254")
    expect(dialog).toHaveTextContent("1 phone")
    expect(dialog).toHaveTextContent("It keeps the network key")
  })
})
