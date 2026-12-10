import { describe, expect, it, vi } from "vitest"
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import i18n from "@/i18n"
import { AccessTestDialog } from "@/components/access/access-accordions"
import { DOCUMENT, NETWORK_ID, SUBJECTS } from "./access-fixtures"
import { renderWithProviders } from "./test-utils"

function stubApi(chain = "inbound") {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    const body = url.endsWith("/policy/test")
      ? {
          devices: [],
          reachability: {
            allowed: false,
            egress: { allowed: true },
            ingress: { allowed: false },
            explanation: [],
            trace: [{ deviceId: "d-vps", chain, matchedRule: null }],
            decidedBy: { deviceId: "d-vps", hostname: "vps-fra", chain },
            srcIp: "10.144.144.5",
            dstIp: "10.144.144.7",
          },
        }
      : url.endsWith("/api/auth/me")
        ? {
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
        : []
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    })
  }) as typeof fetch
}

async function pick(name: string, option: string) {
  await userEvent.click(screen.getByRole("combobox", { name }))
  await userEvent.click(await screen.findByRole("option", { name: option }))
}

function renderDialog() {
  renderWithProviders(
    <AccessTestDialog
      canTest
      networkId={NETWORK_ID}
      onOpenChange={vi.fn()}
      onResult={vi.fn()}
      open
      rules={DOCUMENT.rules}
      subjects={SUBJECTS}
    />
  )
}

describe("access test dialog", () => {
  it("stays open while choosing and shows the verdict, including a default deny", async () => {
    stubApi()
    const onHighlightRule = vi.fn()
    renderWithProviders(
      <AccessTestDialog
        canTest
        networkId={NETWORK_ID}
        onOpenChange={vi.fn()}
        onResult={onHighlightRule}
        open
        rules={DOCUMENT.rules}
        subjects={SUBJECTS}
      />
    )

    const dialog = await screen.findByRole("dialog")

    await pick("From", "nas-01")
    expect(screen.getByRole("dialog")).toBe(dialog)
    await pick("To", "vps-fra")
    expect(screen.getByRole("dialog")).toBe(dialog)
    await userEvent.clear(within(dialog).getByRole("textbox", { name: "Port" }))
    await userEvent.type(
      within(dialog).getByRole("textbox", { name: "Port" }),
      "443"
    )
    expect(screen.getByRole("dialog")).toBe(dialog)

    await userEvent.click(within(dialog).getByRole("button", { name: "Test" }))
    const result = await within(dialog).findByTestId("test-access-result")
    expect(result).toHaveTextContent(/vps-fra/)
    expect(result).toHaveTextContent(/default/i)
    await waitFor(() => expect(onHighlightRule).toHaveBeenLastCalledWith(null))
    expect(screen.getByRole("dialog")).toBe(dialog)
  })

  it("translates the chain name the server returns", async () => {
    await i18n.changeLanguage("ru")
    stubApi("Inbound")
    renderDialog()
    const dialog = await screen.findByRole("dialog")

    await pick("Откуда", "nas-01")
    await pick("Куда", "vps-fra")
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Проверить" })
    )

    const result = await within(dialog).findByTestId("test-access-result")
    expect(result).toHaveTextContent("Входящие")
    expect(result).not.toHaveTextContent("Inbound")
    await i18n.changeLanguage("en")
  })
})
