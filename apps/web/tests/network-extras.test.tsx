import { afterEach, describe, expect, it } from "vitest"
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactElement } from "react"

import type {
  GetDevice200CapabilitiesItem,
  ListMagicDnsNames200RecordsItem,
} from "@/api/generated/model"
import { LanGamesSection } from "@/components/network/lan-games-section"
import { OwnNamesSection } from "@/components/network/own-names-section"
import { SteadyConnectionSetting } from "@/components/network/steady-connection-setting"
import i18n from "@/i18n"
import { makeDevice, makeNetwork } from "./network-devices-page.fixtures"
import { renderWithProviders } from "./test-utils"

type Feature = GetDevice200CapabilitiesItem["feature"]
const capability = (
  feature: Feature,
  reason: GetDevice200CapabilitiesItem["reason"],
  requiredVersion = "2.7.1"
): GetDevice200CapabilitiesItem => ({
  feature,
  requiredVersion,
  reason,
  status: reason === null ? "supported" : reason === "version_unknown" ? "unknown" : "unsupported",
})
const device = (
  name: string,
  capabilities: GetDevice200CapabilitiesItem[],
  extra: object = {}
) => makeDevice({ id: `d-${name}`, hostname: name, dnsName: name, capabilities, ...extra })

const network = makeNetwork({
  id: "n1",
  magicDnsZone: "home.lan.",
  steadyConnection: false,
  capabilities: [
    {
      feature: "steadyConnection",
      available: false,
      requiredVersion: "2.7.1",
      blockedBy: [],
    },
    {
      feature: "dnsRecords",
      available: false,
      requiredVersion: "2.7.1",
      blockedBy: [
        { deviceId: "d-old", hostname: "old", version: "2.6.4", status: "unsupported" },
      ],
    },
  ],
})

/** Answers by path suffix; an entry may be `{ status, body }`. */
function show(ui: ReactElement, answers: Record<string, unknown> = {}) {
  const sent: Array<{ method: string; path: string; body: unknown }> = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), "http://panel").pathname
    const method = init?.method ?? "GET"
    if (method !== "GET") {
      sent.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : null })
    }
    const key = Object.keys(answers).find((entry) => `${method} ${path}`.endsWith(entry))
    const answer = key ? answers[key] : path.endsWith("/auth/me") ? me : network
    const { status = 200, body = answer } = (answer ?? {}) as { status?: number; body?: unknown }
    return new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    })
  }) as typeof fetch
  renderWithProviders(ui)
  return sent
}
const me = {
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

afterEach(async () => {
  await i18n.changeLanguage("en")
})

describe("steady connection", () => {
  const good = [capability("steadyConnection", null)]
  const old = [capability("steadyConnection", "version_too_old")]
  const topology = {
    nodes: [
      { id: "a", deviceId: "d-laptop" },
      { id: "b", deviceId: "d-nas" },
      { id: "c", deviceId: "d-old" },
    ],
    links: [
      { source: "a", target: "b", kind: "direct", lossPercent: 6.2 },
      { source: "a", target: "c", kind: "direct", lossPercent: 40 },
    ],
  }

  it("works in a mixed network and says who stays as before", async () => {
    const sent = show(
      <SteadyConnectionSetting
        devices={[device("laptop", good), device("nas", good), device("old", old)]}
        network={network}
      />,
      { "/topology": topology }
    )
    expect(await screen.findByText("old: connection stays as before")).toBeTruthy()
    // The worst link is to a device where the switch would not help.
    expect(await screen.findByText(/6% is lost between laptop and nas/)).toBeTruthy()
    await userEvent.click(await screen.findByRole("switch"))
    await waitFor(() =>
      expect(sent).toMatchObject([{ method: "PATCH", body: { steadyConnection: true } }])
    )
  })

  it("is off when no device can use it", async () => {
    show(<SteadyConnectionSetting devices={[device("old", old)]} network={network} />, {
      "/topology": { nodes: [], links: [] },
    })
    expect((await screen.findByRole("switch")).getAttribute("aria-disabled")).toBe("true")
    expect(screen.getByText(/No device can use it yet/)).toBeTruthy()
  })
})

describe("LAN games", () => {
  const linux = device("nas", [capability("lanGames", "os_unsupported", "2.6.4")])

  it("are not mentioned without a Windows computer", () => {
    show(<LanGamesSection devices={[linux]} />)
    expect(screen.queryByText("Games")).toBeNull()
  })

  it("have a switch per computer, off with the reason on an old one", async () => {
    const sent = show(
      <LanGamesSection
        devices={[
          linux,
          device("pc", [capability("lanGames", null, "2.6.4")]),
          device("attic", [capability("lanGames", "version_too_old", "2.6.4")], {
            easytierVersion: "2.6.3-abc",
          }),
        ]}
      />,
      { "/lan-games": device("pc", [], { lanGames: true }) }
    )
    expect(screen.getByText("Needs EasyTier 2.6.4 or newer, now 2.6.3.")).toBeTruthy()
    expect(screen.queryByText("nas")).toBeNull()
    const attic = await screen.findByRole("switch", { name: "attic" })
    expect(attic.getAttribute("aria-disabled")).toBe("true")
    await userEvent.click(screen.getByRole("switch", { name: "pc" }))
    await waitFor(() =>
      expect(sent).toMatchObject([
        { method: "PUT", path: "/api/devices/d-pc/lan-games", body: { enabled: true } },
      ])
    )
  })
})

describe("own names", () => {
  const record = (extra: Partial<ListMagicDnsNames200RecordsItem>) => ({
    id: "r1",
    name: "printer",
    fqdn: "printer.home.lan.",
    deviceId: "d-router",
    deviceName: "router",
    address: "192.168.50.20",
    ipv4: "192.168.50.20",
    state: "active" as const,
    ...extra,
  })
  const routes = [
    { deviceId: "d-router", kind: "subnet", state: "approved", cidr: "192.168.50.0/24" },
  ] as never
  const ui = (
    <OwnNamesSection
      devices={[device("router", []), device("old", [])]}
      network={network}
      routes={routes}
    />
  )
  const dns = (records: object[]) => ({ enabled: true, zone: "home.lan.", names: [], records })

  it("say what they open, and where they do not", async () => {
    show(ui, {
      "/dns": dns([
        record({}),
        record({ id: "r2", fqdn: "files.home.lan.", name: "files", address: null }),
        record({ id: "r3", fqdn: "cam.home.lan.", name: "cam", state: "lan_closed" }),
      ]),
    })
    expect(await screen.findByText("Home network of router, 192.168.50.20")).toBeTruthy()
    expect(screen.getByText("Another name for router")).toBeTruthy()
    expect(screen.getByText(/192.168.50.20 is not in an open home network/)).toBeTruthy()
    expect(screen.getByText(/don't open on old; addresses still work/)).toBeTruthy()
  })

  it("adds one for an address at home and keeps the dialog on a duplicate", async () => {
    const sent = show(ui, {
      "GET /api/networks/n1/dns": dns([]),
      "/dns/records": { status: 409, body: { error: "used", code: "name_taken" } },
    })
    await userEvent.click(await screen.findByRole("button", { name: "Add a name" }))
    const dialog = within(await screen.findByRole("dialog"))
    const save = dialog.getByRole("button", { name: "Save" }) as HTMLButtonElement
    await userEvent.type(dialog.getByLabelText("Name"), "принтер")
    expect(save.disabled).toBe(true)
    await userEvent.clear(dialog.getByLabelText("Name"))
    await userEvent.type(dialog.getByLabelText("Name"), "Printer")
    expect(dialog.getByText("printer.home.lan")).toBeTruthy()
    expect(dialog.getByText(/192.168.50.1–254/)).toBeTruthy()
    expect(save.disabled).toBe(true)
    await userEvent.type(dialog.getByLabelText("Address in the home network"), "192.168.50.20")
    await userEvent.click(save)
    expect((await dialog.findByRole("alert")).textContent).toBe(
      "This name is already taken in the network."
    )
    expect(sent).toMatchObject([
      {
        method: "POST",
        body: { name: "Printer", deviceId: "d-router", address: "192.168.50.20" },
      },
    ])
  })
})
