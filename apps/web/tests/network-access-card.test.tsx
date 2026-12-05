import { describe, expect, it } from "vitest"
import { screen } from "@testing-library/react"

import i18n from "@/i18n"
import type { GetNetwork200 } from "@/api/generated/model"
import { NetworkSecuritySettings } from "@/components/network/network-security-card"
import { DeviceRoleBadge } from "@/components/network-access-card"
import { renderWithProviders } from "./test-utils"

const NETWORK = {
  id: "8a2f1b0e-0000-4000-8000-000000000010",
  useRendezvous: true,
  access: {
    mode: "credentials",
    anchors: 1,
    onlineAnchors: 0,
    members: 3,
    activeCredentials: 3,
    expiringCredentials: 0,
    warnings: ["no_anchor_online", "only_one_anchor"],
  },
} as unknown as GetNetwork200

describe("network security settings", () => {
  it("shows the mode, counts and warnings without explanations", async () => {
    await i18n.changeLanguage("en")
    renderWithProviders(<NetworkSecuritySettings network={NETWORK} />)
    expect(screen.getByText("Per-device credentials")).toBeInTheDocument()
    expect(screen.getByText(/Anchors online: 0 of 1/)).toBeInTheDocument()
    expect(screen.getByText(/No anchor is online/)).toBeInTheDocument()
    expect(screen.getByText(/Only one anchor/)).toBeInTheDocument()
    expect(screen.queryByText("Compare the two modes")).toBeNull()
    expect(document.querySelector("details")).toBeNull()
  })

  it("renders the same section in Russian", async () => {
    await i18n.changeLanguage("ru")
    renderWithProviders(<NetworkSecuritySettings network={NETWORK} />)
    expect(screen.getByText("Аутентификация устройств")).toBeInTheDocument()
    expect(screen.getByText(/Anchor-ов онлайн: 0 из 1/)).toBeInTheDocument()
    expect(
      screen.getByText(/Ни одно опорное устройство не в сети/)
    ).toBeInTheDocument()
    await i18n.changeLanguage("en")
  })

  it("does not render anchor warnings in shared-secret mode", async () => {
    await i18n.changeLanguage("en")
    renderWithProviders(
      <NetworkSecuritySettings
        network={
          {
            ...NETWORK,
            access: {
              mode: "shared_secret",
              anchors: 2,
              onlineAnchors: 2,
              members: 0,
              activeCredentials: 0,
              expiringCredentials: 0,
              warnings: [],
            },
          } as unknown as GetNetwork200
        }
      />
    )
    expect(screen.getByText("Shared secret")).toBeInTheDocument()
    expect(screen.queryByText(/No anchor is online/)).not.toBeInTheDocument()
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
    expect(screen.getByText("Anchor")).toBeInTheDocument()
    expect(screen.getByText("Member")).toBeInTheDocument()
  })
})
