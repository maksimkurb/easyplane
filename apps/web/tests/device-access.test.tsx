import { expect, it } from "vitest"
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import type { GetDevice200 } from "@/api/generated/model"
import { DeviceAccessCard } from "@/components/device/device-access"
import { DeviceRenameDialog } from "@/components/device/device-rename-dialog"
import i18n from "@/i18n"
import { shortVersion } from "@/lib/client-version"
import { revisionLabel } from "@/lib/revision-history"
import { ACCESS, DOCUMENT, NETWORK_ID, POLICY, SUBJECTS, USER } from "./access-fixtures"
import { makeDevice } from "./network-devices-page.fixtures"
import { renderWithProviders } from "./test-utils"

function stubApi() {
  const puts: { document: { access: { guests: string[] } } }[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    let body: unknown = []
    if (url.endsWith("/api/auth/me"))
      body = { user: USER, organisation: {}, csrfToken: "c", providers: [] }
    else if (url.endsWith("/policy/validate"))
      body = { warnings: [], devices: [], accessChanges: [] }
    else if (url.endsWith("/policy/access")) body = ACCESS
    else if (url.endsWith("/policy/subjects")) body = SUBJECTS
    else if (url.endsWith("/policy") && init?.method === "PUT") {
      puts.push(JSON.parse(String(init.body)))
      body = { policy: { version: 4 }, mode: "rules" }
    } else if (url.endsWith("/policy"))
      body = { ...POLICY, version: 3, document: DOCUMENT }
    return new Response(JSON.stringify(body), {
      headers: { "content-type": "application/json" },
    })
  }) as typeof fetch
  return puts
}

it("names who can connect and makes the device a guest from its own page", async () => {
  const puts = stubApi()
  const user = userEvent.setup({ document })
  renderWithProviders(
    <DeviceAccessCard
      device={
        makeDevice({
          id: "d-nas",
          networkId: NETWORK_ID,
          state: "approved",
        }) as unknown as GetDevice200
      }
    />
  )
  await waitFor(() => expect(screen.getByText("vps-fra")).toBeInTheDocument())
  const toggle = await screen.findByRole("switch", { name: "Guest device" })
  await waitFor(() => expect(toggle).toBeEnabled())
  expect(toggle).not.toBeChecked()
  await user.click(toggle)
  const dialog = await screen.findByRole("dialog")
  await within(dialog).findByText("Nobody loses access.")
  expect(puts).toEqual([])
  await user.click(within(dialog).getByRole("button", { name: /guest/i }))
  await waitFor(() => expect(puts).toHaveLength(1))
  expect(puts[0]!.document.access.guests).toEqual(["device:d-vps", "device:d-nas"])
})

it("lets an old long name stay but not become another long one", async () => {
  stubApi()
  const long = "a".repeat(40)
  const user = userEvent.setup({ document })
  renderWithProviders(
    <DeviceRenameDialog
      currentName={long}
      deviceId="d"
      networkId={NETWORK_ID}
      onOpenChange={() => undefined}
      open
      zone="et.net"
    />
  )
  const save = await screen.findByRole("button", { name: "Save" })
  expect(save).toBeEnabled()
  await user.type(screen.getByRole("textbox"), "{Backspace}")
  expect(save).toBeDisabled()
  await user.clear(screen.getByRole("textbox"))
  await user.type(screen.getByRole("textbox"), "b".repeat(32))
  expect(save).toBeEnabled()
})

it("tells the history in words, also for old English notes", () => {
  const label = (source: string, note: string) =>
    revisionLabel(i18n.t, { source, note } as never)
  expect(label("system", "system:lan_approved|nas")).toBe("Home network of nas opened")
  expect(label("settings", "settings:tags|home")).toBe("Groups: home")
  expect(label("system", "Exit node offer approved")).toBe("Sharing internet allowed")
  expect(label("system", "something nobody translated")).toBe(
    "Updated after changes in the network"
  )
})

it("drops only the build id of a version", () => {
  expect(shortVersion("2.6.4-6d2e5a1b")).toBe("2.6.4")
  expect(shortVersion("2.7.2-beta")).toBe("2.7.2-beta")
  expect(shortVersion(null)).toBeNull()
})
