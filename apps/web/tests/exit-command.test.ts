import { describe, expect, it } from "vitest"

import {
  buildExitCommand,
  buildExitUndoCommand,
  endpointHost,
  isPublicIpv4,
} from "@/lib/exit-command"

describe("exit command", () => {
  const command = buildExitCommand({
    address: "10.144.144.4",
    hosts: ["panel.example.org", "203.0.113.24", "203.0.113.24"],
  })

  it("pins EasyTier's own traffic before it redirects the rest", () => {
    expect(command).toContain("for host in panel.example.org 203.0.113.24; do")
    expect(command.indexOf("ip route replace")).toBeLessThan(
      command.indexOf("ip route add 0.0.0.0/1")
    )
    // The default route stays, so undoing is only removing the two halves.
    expect(command).not.toMatch(/default|0\.0\.0\.0\/0/)
  })

  it("finds the tunnel by the device's own address and refuses without it", () => {
    expect(command).toContain('grep -F " 10.144.144.4/"')
    expect(command).toContain("EasyTier is not running")
    expect(command).toContain("Another VPN is on")
  })

  it("is one single-quoted script, so any login shell passes it on unchanged", () => {
    expect(command.match(/'/g)).toHaveLength(2)
    expect(command).not.toMatch(/[\\!`]/)
    expect(buildExitUndoCommand("10.144.144.4").match(/'/g)).toHaveLength(2)
  })

  it("never lets an address from the API reach the root shell as code", () => {
    expect(endpointHost("tcp://a;reboot:11010")).toBeNull()
    expect(endpointHost("tcp://$(reboot):11010")).toBeNull()
    expect(endpointHost("tcp://-x:1")).toBeNull()
    const text = buildExitCommand({
      address: "10.144.144.4",
      hosts: ["203.0.113.24", "x' ; reboot '"],
    })
    expect(text).not.toContain("reboot")
    expect(() => buildExitCommand({ address: "$(id)", hosts: ["a.b"] })).toThrow()
    expect(() => buildExitUndoCommand("10.0.0.1/24; id")).toThrow()
  })

  it("reads hosts from endpoint URLs and skips loopback", () => {
    expect(endpointHost("wss://panel.example.org:22020/token")).toBe(
      "panel.example.org"
    )
    expect(endpointHost("udp://203.0.113.24:11010")).toBe("203.0.113.24")
    expect(endpointHost("tcp://127.0.0.1:1")).toBeNull()
    expect(endpointHost("tcp://[2001:db8::1]:1")).toBeNull()
  })

  it("knows which addresses a website can see", () => {
    expect(isPublicIpv4("203.0.113.24")).toBe(true)
    for (const ip of ["10.1.1.1", "172.18.0.1", "192.168.1.1", "100.64.0.1", "x"])
      expect(isPublicIpv4(ip)).toBe(false)
  })
})
