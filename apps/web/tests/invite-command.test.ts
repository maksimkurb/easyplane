import { describe, expect, it } from "vitest"

import {
  buildInviteUrl,
  connectCommands,
  normalizeConfigServerBase,
} from "@/lib/invite-command"

describe("invite command builder", () => {
  it("keeps explicit ws/wss/tcp bases", () => {
    expect(normalizeConfigServerBase("wss://vpn.example.com/")).toBe(
      "wss://vpn.example.com"
    )
    expect(normalizeConfigServerBase("ws://127.0.0.1:22023")).toBe(
      "ws://127.0.0.1:22023"
    )
    expect(normalizeConfigServerBase("tcp://vpn.example.com:22020")).toBe(
      "tcp://vpn.example.com:22020"
    )
  })

  it("maps https/http panel origins to wss/ws", () => {
    expect(normalizeConfigServerBase("https://panel.example.com")).toBe(
      "wss://panel.example.com"
    )
    expect(normalizeConfigServerBase("http://localhost:8080")).toBe(
      "ws://localhost:8080"
    )
  })

  it("defaults a bare host to wss", () => {
    expect(normalizeConfigServerBase("vpn.example.com")).toBe(
      "wss://vpn.example.com"
    )
  })

  it("appends the token as the last path segment", () => {
    expect(buildInviteUrl("wss://vpn.example.com", "abc+/=")).toBe(
      "wss://vpn.example.com/abc%2B%2F%3D"
    )
  })

  it("connects a device only to this network", () => {
    const commands = connectCommands(
      "https://panel.example.com",
      "wss://vpn.example.com/tok"
    )
    expect(commands.script).toBe(
      "curl -fsSL https://panel.example.com/install.sh | sudo sh -s -- 'wss://vpn.example.com/tok'"
    )
    expect(commands.core).toBe(
      "easytier-core --config-server 'wss://vpn.example.com/tok'"
    )
    // EasyTier's own install.sh also joins the public network "default".
    for (const command of Object.values(commands)) {
      expect(command).not.toMatch(/EasyTier\/.*install\.sh/)
    }
    expect(commands.windowsConnect).toContain("'wss://vpn.example.com/tok'")
  })
})
