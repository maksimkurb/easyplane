import { describe, expect, it } from "vitest"
import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import type { GetDeviceNetworkSettings200 } from "@/api/generated/model"
import { DeviceNetworkForm } from "@/components/device/device-network-form"
import {
  countChanges,
  resetSetting,
  toFormValues,
  validateDraft,
} from "@/lib/device-network-settings"
import { detailDevice } from "../.storybook/fixtures/devices"
import { revisions } from "../.storybook/fixtures/network"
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

const DEFAULTS = {
  mtu: 1380,
  latencyFirst: false,
  p2pOnly: false,
  disableP2p: false,
  relayData: true,
  dataCompressAlgo: "none" as const,
  noTun: false,
  proxyForwardBySystem: false,
}

function settings(
  overrides: Partial<GetDeviceNetworkSettings200> = {}
): GetDeviceNetworkSettings200 {
  return {
    revision: 3,
    network: { ...DEFAULTS },
    effective: { ...DEFAULTS },
    overrides: {},
    portForwards: [],
    socks5: { enabled: false, port: null },
    supported: {
      relayData: true,
      compression: true,
      portForwards: true,
      socks5: true,
    },
    connection: {
      isHub: false,
      listenPort: null,
      protocols: [],
      listeners: [],
      advertisedEndpoints: [],
    },
    ...overrides,
  }
}

describe("device network form state", () => {
  const saved = toFormValues(settings())

  it("counts one change per setting, and a list as one", () => {
    expect(countChanges(saved, saved)).toBe(0)
    expect(
      countChanges(
        {
          ...saved,
          settings: { ...saved.settings, p2pOnly: true, latencyFirst: true },
        },
        saved
      )
    ).toBe(2)
    expect(
      countChanges(
        {
          ...saved,
          portForwards: [
            {
              proto: "tcp",
              bindIp: "0.0.0.0",
              bindPort: 8080,
              dstIp: "192.168.1.10",
              dstPort: 80,
              label: null,
            },
          ],
        },
        saved
      )
    ).toBe(1)
    expect(
      countChanges(
        { ...saved, socks5: { enabled: true, port: 1080 } },
        saved
      )
    ).toBe(1)
  })

  it("resets one row to the network value", () => {
    const changed = {
      ...saved,
      settings: { ...saved.settings, relayData: false, mtu: 1400 },
    }
    const reset = resetSetting(changed, "relayData", DEFAULTS)
    expect(reset.settings.relayData).toBe(true)
    expect(reset.settings.mtu).toBe(1400)
  })

  it("rejects contradictory modes and an incomplete SOCKS5 proxy", () => {
    expect(
      validateDraft({
        ...saved,
        settings: { ...saved.settings, p2pOnly: true, disableP2p: true },
      })
    ).toBe("p2p")
    expect(
      validateDraft({ ...saved, socks5: { enabled: true, port: null } })
    ).toBe("socks5")
    expect(validateDraft(saved)).toBeNull()
  })
})

describe("DeviceNetworkForm", () => {
  function stubApi(calls: Array<{ url: string; method: string; body: unknown }>) {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = (init?.method ?? "GET").toUpperCase()
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      calls.push({ url, method, body })
      const json = (value: unknown, status = 200) =>
        new Response(JSON.stringify(value), {
          status,
          headers: { "content-type": "application/json" },
        })
      if (url.endsWith("/api/auth/me")) return json(ADMIN)
      if (url.endsWith(`/api/devices/${detailDevice.id}/network`) && method === "PATCH") {
        return json({ revision: revisions[0], device: detailDevice })
      }
      return json([])
    }) as typeof fetch
    return calls
  }

  it("marks an invalid forward port and address instead of only disabling Add", async () => {
    stubApi([])
    const user = userEvent.setup()
    renderWithProviders(
      <DeviceNetworkForm data={settings()} device={detailDevice} />
    )

    await user.click(
      await screen.findByRole("button", { name: /Add port forward/ })
    )
    const localPort = await screen.findByLabelText("Local port")
    await user.type(localPort, "70000")
    expect(
      screen.getByText("Enter a port from 1 to 65535.")
    ).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled()

    await user.clear(localPort)
    await user.type(localPort, "8080")
    await user.type(screen.getByLabelText("Target port"), "80")
    await user.type(screen.getByLabelText("Target address"), "999.1.1.1")
    expect(screen.getByText("Enter an IPv4 address.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled()
  })

  it("shows the dirty count, resets a row and saves the override", async () => {
    const calls: Array<{ url: string; method: string; body: unknown }> = []
    stubApi(calls)
    const user = userEvent.setup()
    renderWithProviders(
      <DeviceNetworkForm data={settings()} device={detailDevice} />
    )

    expect(await screen.findByText("No changes")).toBeInTheDocument()
    const save = screen.getByRole("button", { name: "Save and apply" })
    expect(save).toBeDisabled()

    await user.click(
      screen.getByRole("switch", { name: "Direct connections only" })
    )
    expect(await screen.findByText("1 change")).toBeInTheDocument()
    expect(save).toBeEnabled()
    expect(
      screen.getByText("Changed for this device", { exact: false })
    ).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "Same as network" }))
    expect(await screen.findByText("No changes")).toBeInTheDocument()
    expect(save).toBeDisabled()

    await user.click(
      screen.getByRole("switch", { name: "Direct connections only" })
    )
    await user.click(screen.getByRole("button", { name: "Save and apply" }))
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === "PATCH" &&
            call.url.endsWith(`/api/devices/${detailDevice.id}/network`)
        )
      ).toBe(true)
    )
    const patch = calls.find((call) => call.method === "PATCH")
    expect(patch?.body).toMatchObject({
      settings: { p2pOnly: true },
      socks5: { enabled: false, port: null },
    })
  })

  it("toggles system forwarding and saves it as an override", async () => {
    const calls: Array<{ url: string; method: string; body: unknown }> = []
    stubApi(calls)
    const user = userEvent.setup()
    renderWithProviders(
      <DeviceNetworkForm data={settings()} device={detailDevice} />
    )

    await user.click(
      screen.getByRole("switch", {
        name: "Forward proxy traffic via the system",
      })
    )
    expect(await screen.findByText("1 change")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Save and apply" }))
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === "PATCH" &&
            call.url.endsWith(`/api/devices/${detailDevice.id}/network`)
        )
      ).toBe(true)
    )
    const patch = calls.find((call) => call.method === "PATCH")
    expect(patch?.body).toMatchObject({
      settings: { proxyForwardBySystem: true },
    })
  })
})
