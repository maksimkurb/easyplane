import { describe, expect, it } from "vitest"

import i18n from "@/i18n"
import { buildRuleSentence } from "@/lib/access-sentence"
import type { AccessRule, AccessSubjects } from "@/lib/access-policy"
import { SUBJECTS as BASE } from "./access-fixtures"

const t = (language: "en" | "ru") => i18n.getFixedT(language)

const SUBNETS = [
  ["home-a", "192.168.40.0/23"],
  ["home-b", "192.168.42.0/24"],
  ["home-c", "192.168.62.0/24"],
  ["home-d", "192.168.100.0/22"],
] as const

const SUBJECTS: AccessSubjects = {
  ...BASE,
  devices: [
    ...BASE.devices,
    {
      id: "d-router-max",
      name: "router-max",
      hostname: "router-max",
      virtualIpv4: "10.144.144.9",
      state: "approved",
      tags: ["kz"],
    },
  ],
  tags: [
    ...BASE.tags,
    {
      id: "t-kz",
      name: "kz",
      subject: "tag:kz",
      color: "",
      deviceCount: 1,
      devices: [
        { id: "d-router-max", name: "router-max", hostname: "router-max" },
      ],
    },
  ],
  subnets: [
    ...BASE.subnets,
    ...SUBNETS.map(([name, cidr]) => ({
      id: name,
      name,
      display: cidr,
      cidr,
      viaDeviceId: "d-router",
      viaHostname: "router-01",
      routeId: null,
      approved: true,
    })),
    {
      id: "internet",
      name: "internet",
      display: "0.0.0.0/0 via owrt-h3",
      cidr: "0.0.0.0/0",
      viaDeviceId: "d-exit",
      viaHostname: "owrt-h3",
      routeId: null,
      approved: true,
    },
  ],
}

const RULE: AccessRule = {
  enabled: true,
  action: "allow",
  from: ["tag:kz"],
  to: ["device:router-max"],
  protocol: "any",
  ports: [],
  sourcePorts: [],
  stateful: true,
}

function sentence(patch: Partial<AccessRule>, language: "en" | "ru" = "ru") {
  return buildRuleSentence({ ...RULE, ...patch }, SUBJECTS, t(language))
}

describe("rule sentence builder", () => {
  it("reads a plain allow as one sentence with the tag and device as chips", () => {
    const result = sentence({})
    expect(result.text).toBe(
      "kz может подключаться к router-max на любой порт"
    )
    expect(result.parts).toContainEqual(
      expect.objectContaining({
        type: "subject",
        subject: "tag:kz",
        chip: expect.objectContaining({ kind: "tag", label: "kz" }),
      })
    )
    expect(result.parts).toContainEqual(
      expect.objectContaining({
        type: "subject",
        subject: "device:router-max",
        chip: expect.objectContaining({ kind: "device", label: "router-max" }),
      })
    )
  })

  it("spells out ports, port lists and protocols", () => {
    expect(sentence({ protocol: "tcp", ports: ["22"] }).text).toBe(
      "kz может подключаться к router-max на порт 22"
    )
    expect(sentence({ protocol: "tcp", ports: ["22", "443"] }).text).toBe(
      "kz может подключаться к router-max на порты 22, 443"
    )
    expect(sentence({ protocol: "udp" }).text).toBe(
      "kz может подключаться к router-max по UDP на любой порт"
    )
  })

  it("says ping for ICMP and keeps the IPv6 qualifier", () => {
    expect(sentence({ protocol: "icmp" }).text).toBe(
      "kz может пинговать router-max"
    )
    expect(sentence({ protocol: "icmpv6" }).text).toBe(
      "kz может пинговать router-max по IPv6"
    )
  })

  it("uses cannot for deny and may for several sources", () => {
    expect(sentence({ action: "deny" }).text).toBe(
      "kz не может подключаться к router-max на любой порт"
    )
    expect(sentence({ from: ["tag:kz", "tag:home"] }).text).toBe(
      "kz и home могут подключаться к router-max на любой порт"
    )
  })

  it("reads open subjects as words, not chips", () => {
    expect(sentence({ from: ["*"] }).text).toBe(
      "Все могут подключаться к router-max на любой порт"
    )
    expect(sentence({ from: ["*"], action: "deny" }).text).toBe(
      "Никто не может подключаться к router-max на любой порт"
    )
    expect(
      sentence({ from: ["*"], action: "deny" }, "en").text
    ).toBe("No one can connect to router-max on any port")
    expect(sentence({ to: ["*"] }).text).toBe(
      "kz может подключаться к куда угодно на любой порт"
    )
  })

  it("counts subnet destinations and lists their CIDRs underneath", () => {
    const ping = sentence({
      protocol: "icmp",
      to: SUBNETS.map(([name]) => `subnet:${name}`),
    })
    expect(ping.text).toBe("kz может пинговать 4 подсети")
    expect(ping.detail).toBe(
      "192.168.40.0/23, 192.168.42.0/24, 192.168.62.0/24, 192.168.100.0/22"
    )

    expect(
      sentence({ to: SUBNETS.map(([name]) => `subnet:${name}`) }).text
    ).toBe("kz может подключаться к 4 подсетям на любой порт")

    expect(
      sentence({ protocol: "icmp", to: ["subnet:home-a"] }).text
    ).toBe("kz может пинговать home-a")
    expect(
      sentence({ protocol: "icmp", to: ["subnet:home-a"] }).detail
    ).toBeUndefined()
  })

  it("uses the input language for plurals", () => {
    expect(
      sentence({ protocol: "icmp", to: ["subnet:home-a"] }, "ru").text
    ).toBe("kz может пинговать home-a")
    expect(
      sentence(
        { protocol: "icmp", to: SUBNETS.slice(0, 2).map(([name]) => `subnet:${name}`) },
        "ru"
      ).text
    ).toBe("kz может пинговать 2 подсети")
    expect(
      sentence(
        { protocol: "icmp", to: SUBNETS.map(([name]) => `subnet:${name}`) },
        "en"
      ).text
    ).toBe("kz can ping 4 subnets")
  })

  it("counts plain CIDR destinations and lists them as detail", () => {
    const result = sentence(
      {
        protocol: "icmp",
        to: ["cidr:192.168.40.0/23", "cidr:192.168.42.0/24", "cidr:192.168.62.0/24"],
      },
      "ru"
    )
    expect(result.text).toBe("kz может пинговать 3 подсети")
    expect(result.detail).toBe("192.168.40.0/23, 192.168.42.0/24, 192.168.62.0/24")
  })

  it("says reach the internet, with the exit device when one is known", () => {
    expect(
      sentence({ from: ["tag:eu"], to: ["subnet:internet"] }).text
    ).toBe("eu может выходить в интернет через owrt-h3")
    expect(sentence({ to: ["cidr:0.0.0.0/0"] }).text).toBe(
      "kz может выходить в интернет"
    )
    expect(
      sentence({ from: ["tag:eu"], to: ["subnet:internet"] }, "en").text
    ).toBe("eu can reach the internet via owrt-h3")
  })

  it("renders English sentences for ports, ICMP and deny", () => {
    expect(sentence({}, "en").text).toBe(
      "kz can connect to router-max on any port"
    )
    expect(sentence({ action: "deny" }, "en").text).toBe(
      "kz cannot connect to router-max on any port"
    )
    expect(sentence({ protocol: "icmp" }, "en").text).toBe(
      "kz can ping router-max"
    )
    expect(sentence({ protocol: "tcp", ports: ["22", "443"] }, "en").text).toBe(
      "kz can connect to router-max on ports 22, 443"
    )
  })

  it("uses a name a person wrote as the title and ignores generated ones", () => {
    expect(sentence({ name: "Домашние сети" }).title).toBe("Домашние сети")
    expect(sentence({ name: "Allow KZ -> router-max" }).title).toBeUndefined()
    expect(sentence({ name: "" }).title).toBeUndefined()
  })
})
