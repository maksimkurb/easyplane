import { describe, expect, it } from "vitest"
import { screen } from "@testing-library/react"

import i18n from "@/i18n"
import { NetworkSecuritySettings } from "@/components/network/network-security-card"
import { DeviceRoleBadge } from "@/components/network-access-card"
import { makeNetwork } from "./network-devices-page.fixtures"
import { renderWithProviders } from "./test-utils"

const NETWORK = makeNetwork({
  id: "8a2f1b0e-0000-4000-8000-000000000010",
  access: {
    mode: "credentials",
    anchors: 1,
    onlineAnchors: 0,
    members: 3,
    activeCredentials: 3,
    expiringCredentials: 0,
    warnings: ["no_anchor_online", "only_one_anchor"],
  },
})

const show = (network = NETWORK) =>
  renderWithProviders(
    <NetworkSecuritySettings
      invites={[]}
      network={network}
      onAddDevice={() => undefined}
    />
  )

describe("network security settings", () => {
  it("names device keys by what they are for and keeps the warnings", async () => {
    await i18n.changeLanguage("en")
    show()
    expect(
      screen.getByText("Lock out a lost device for good")
    ).toBeInTheDocument()
    expect(
      screen.getByText(/The devices that let others in are offline/)
    ).toBeInTheDocument()
    expect(
      screen.getByText("Only one device lets others in")
    ).toBeInTheDocument()
    expect(screen.queryByText(/anchor|credential/i)).toBeNull()
  })

  it("renders the same section in Russian", async () => {
    await i18n.changeLanguage("ru")
    show()
    expect(
      screen.getByText("Впускает остальных только одно устройство")
    ).toBeInTheDocument()
    await i18n.changeLanguage("en")
  })

  it("says why device keys are off limits while the backup path is on", async () => {
    await i18n.changeLanguage("en")
    show(
      makeNetwork({
        id: NETWORK.id,
        derp: { ...NETWORK.derp, enabled: true },
      })
    )
    expect(
      screen.getByText(/Doesn't work with the backup path via server/)
    ).toBeInTheDocument()
    expect(screen.queryByText(/let others in are offline/)).toBeNull()
  })
})

describe("device role badge", () => {
  it("labels an anchor as a secret holder and a member with its expiry", async () => {
    await i18n.changeLanguage("en")
    renderWithProviders(
      <div>
        <DeviceRoleBadge role="anchor" />
        <DeviceRoleBadge
          expiresAt="2026-06-01T00:00:00.000Z"
          role="member"
          status="active"
        />
      </div>
    )
    expect(screen.getByText("Lets others in")).toBeInTheDocument()
    expect(screen.getByText("Regular")).toBeInTheDocument()
  })
})
