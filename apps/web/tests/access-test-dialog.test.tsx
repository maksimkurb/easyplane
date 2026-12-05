import { describe, expect, it, vi } from "vitest"
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import { AccessTools } from "@/components/access/access-accordions"
import { DOCUMENT, NETWORK_ID, SUBJECTS, VERSIONS } from "./access-fixtures"
import { renderWithProviders } from "./test-utils"

function stubApi() {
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
            trace: [
              { deviceId: "d-vps", chain: "inbound", matchedRule: null },
            ],
            decidedBy: { deviceId: "d-vps", hostname: "vps-fra", chain: "inbound" },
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

describe("access test dialog", () => {
  it("stays open while choosing and shows the verdict, including a default deny", async () => {
    stubApi()
    const onHighlightRule = vi.fn()
    renderWithProviders(
      <AccessTools
        canAdmin
        canTest
        jsonMode={false}
        mode="rules"
        networkId={NETWORK_ID}
        onHighlightRule={onHighlightRule}
        onToggleJson={vi.fn()}
        refresh={async () => undefined}
        rules={DOCUMENT.rules}
        subjects={SUBJECTS}
        users={[]}
        versions={VERSIONS}
      />
    )

    await userEvent.click(screen.getByRole("button", { name: "Tools" }))
    await userEvent.click(
      await screen.findByRole("menuitem", { name: /Test access/i })
    )
    const dialog = await screen.findByRole("dialog")

    await pick("From", "nas-01")
    expect(screen.getByRole("dialog")).toBe(dialog)
    await pick("To", "vps-fra")
    expect(screen.getByRole("dialog")).toBe(dialog)
    await userEvent.clear(within(dialog).getByRole("textbox", { name: "Port" }))
    await userEvent.type(within(dialog).getByRole("textbox", { name: "Port" }), "443")
    expect(screen.getByRole("dialog")).toBe(dialog)

    await userEvent.click(within(dialog).getByRole("button", { name: "Test" }))
    const result = await within(dialog).findByTestId("test-access-result")
    expect(result).toHaveTextContent(/vps-fra/)
    expect(result).toHaveTextContent(/default/i)
    await waitFor(() => expect(onHighlightRule).toHaveBeenLastCalledWith(null))
    expect(screen.getByRole("dialog")).toBe(dialog)
  })
})
