import { afterEach, describe, expect, it } from "vitest"
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import type {
  GetNetwork200,
  GetNetwork200DerpBlockersItem,
} from "@/api/generated/model"
import i18n from "@/i18n"
import { BackupPathSetting } from "@/components/network/backup-path-setting"
import { derpUrl } from "@/lib/derp-blockers"
import { errorText } from "@/lib/error-text"
import { hasNoMeetingPoint } from "@/lib/network-health"
import { makeDevice, makeNetwork } from "./network-devices-page.fixtures"
import { renderWithProviders } from "./test-utils"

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

const URLS = ["derp://derp.example.com"]
const nas = makeDevice({ id: "d-nas", hostname: "nas-01", dnsName: "nas-01" })

function network(
  blockers: GetNetwork200DerpBlockersItem[] = [],
  overrides: Partial<GetNetwork200> = {}
) {
  return makeNetwork({
    id: "n1",
    derp: { enabled: false, urls: URLS, suggestedUrls: [], blockers },
    ...overrides,
  })
}

const blocker = (
  code: GetNetwork200DerpBlockersItem["code"],
  subject: string | null = null,
  deviceId: string | null = null,
  version: string | null = null
): GetNetwork200DerpBlockersItem => ({ code, subject, deviceId, version })

function show(value: GetNetwork200, role = "admin") {
  const patches: unknown[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "PATCH") patches.push(JSON.parse(String(init.body)))
    const body = String(input).endsWith("/api/auth/me")
      ? { ...ADMIN, user: { ...ADMIN.user, role } }
      : String(input).endsWith("/api/config")
        ? { orgName: "Acme", providers: [] }
        : value
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    })
  }) as typeof fetch
  renderWithProviders(<BackupPathSetting devices={[nas]} network={value} />)
  return patches
}

describe("backup path via server", () => {
  afterEach(async () => {
    await i18n.changeLanguage("en")
  })

  it.each([
    [blocker("device_offline", "nas-01", "d-nas"), "Offline: nas-01"],
    [
      blocker("device_locally_managed", "nas-01", "d-nas"),
      "Configured on the device itself: nas-01",
    ],
    [blocker("credentials_mode"), "Can't be used with device keys"],
    [blocker("network_secret"), "The network key is too simple"],
    [
      blocker("network_name"),
      "The EasyTier network name is too simple: homelab-7f3a91",
    ],
    [
      blocker("external_peer", "tcp://old.example.com:11010"),
      "Other people's nodes among the meeting points: tcp://old.example.com:11010",
    ],
    [
      blocker("public_server", "public.easytier.top"),
      "The network connects to the shared EasyTier server",
    ],
  ])("explains what is in the way: $code", async (entry, title) => {
    show(network([entry]))
    expect(await screen.findByText(title)).toBeInTheDocument()
    expect(await screen.findByRole("switch")).toHaveAttribute(
      "aria-disabled",
      "true"
    )
  })

  it("names old and unreadable versions apart and links to the devices", async () => {
    show(
      network(
        [
          blocker("device_version", "nas-01", "d-nas", "2.6.4"),
          blocker("device_version", "router", "d-router", "2.5.0"),
          blocker("device_version", "box", "d-box", ""),
        ],
        {
          capabilities: [
            {
              feature: "derp",
              available: false,
              requiredVersion: "2.7.2",
              blockedBy: [
                { deviceId: "d-nas", hostname: "nas-01", version: "2.6.4", status: "unsupported" },
                { deviceId: "d-router", hostname: "router", version: "2.5.0", status: "unsupported" },
                { deviceId: "d-box", hostname: "box", version: "", status: "unknown" },
              ],
            },
          ],
        }
      )
    )
    expect(
      await screen.findByText("2 devices are in the way: nas-01, router")
    ).toBeInTheDocument()
    expect(screen.getByText("Version unknown: box")).toBeInTheDocument()
    expect(screen.getByText(/need EasyTier 2\.7\.2 or newer/)).toBeInTheDocument()
    const links = screen
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"))
    expect(links).toEqual(
      expect.arrayContaining(["/devices/d-nas", "/devices/d-router", "/devices/d-box"])
    )
  })

  it("has a text for every reason in both languages", () => {
    for (const code of [
      "device_version",
      "device_version_unknown",
      "device_offline",
      "device_locally_managed",
      "credentials_mode",
      "network_secret",
      "network_name",
      "external_peer",
      "public_server",
    ]) {
      for (const lng of ["en", "ru"]) {
        for (const part of ["title", "text"]) {
          const key = `networkUi.derp.blockers.${code}.${part}`
          const text = i18n.t(key as never, { lng, count: 1 } as never)
          expect(text).not.toContain("networkUi")
        }
      }
    }
  })

  it("switches the EasyPlane server off in the same request", async () => {
    const patches = show(
      network([blocker("rendezvous")], { useRendezvous: true })
    )
    const user = userEvent.setup()
    expect(
      await screen.findByText(/EasyPlane server turns off/)
    ).toBeInTheDocument()
    await user.click(await screen.findByRole("switch"))
    await waitFor(() =>
      expect(patches).toEqual([
        { derp: { enabled: true }, useRendezvous: false },
      ])
    )
  })

  it("shows a member the state but no way to change it", async () => {
    show(network([blocker("credentials_mode")]), "member")
    expect(await screen.findByText("Backup path via server")).toBeInTheDocument()
    expect(screen.queryByRole("switch")).toBeNull()
    expect(screen.queryByText("Can't be used with device keys")).toBeNull()
  })

  it("asks for a server first when there is none", async () => {
    const patches = show(
      network([], {
        derp: { enabled: false, urls: [], suggestedUrls: [], blockers: [] },
      })
    )
    const user = userEvent.setup()
    await user.click(await screen.findByRole("button", { name: "How to start it" }))
    await user.type(screen.getByLabelText("Server address"), "derp.home.net")
    await user.click(
      within(screen.getByLabelText("Server address").closest("form")!).getByRole(
        "button",
        { name: "Save" }
      )
    )
    await waitFor(() =>
      expect(patches).toEqual([{ derp: { urls: ["derp://derp.home.net"] } }])
    )
  })
})

describe("network helpers", () => {
  it("adds the scheme to a server address once", () => {
    expect(derpUrl(" derp.example.com ")).toBe("derp://derp.example.com")
    expect(derpUrl("derp://derp.example.com")).toBe("derp://derp.example.com")
  })

  it("reports a missing meeting point only when two devices are online", () => {
    const pair = [nas, makeDevice({ id: "b", hostname: "b", dnsName: "b" })]
    expect(hasNoMeetingPoint(network(), pair)).toBe(true)
    expect(hasNoMeetingPoint(network(), [nas])).toBe(false)
    const base = network()
    expect(
      hasNoMeetingPoint(
        { ...base, peerPlan: { ...base.peerPlan, hasPeerEndpoint: true } },
        pair
      )
    ).toBe(false)
  })

  it("never shows the server's English message", async () => {
    await i18n.changeLanguage("ru")
    const t = i18n.t.bind(i18n)
    const say = (error: unknown) => errorText(t, error)
    const message = "internal detail"
    for (const error of [
      { status: 409, code: "derp_rendezvous_conflict", message },
      { status: 409, code: "something_new", message },
      { status: 503, message },
      new TypeError(message),
    ]) {
      expect(say(error)).toMatch(/[а-я]/)
      expect(say(error)).not.toContain(message)
    }
    expect(say({ status: 409, code: "derp_rendezvous_conflict" })).not.toBe(
      say({ status: 409, code: "something_new" })
    )
  })
})
