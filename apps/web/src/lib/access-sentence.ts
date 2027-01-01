import type { TFunction } from "i18next"

import type {
  AccessRule,
  AccessSubjects,
  SubjectChip,
} from "@/lib/access-policy"
import {
  findSubnet,
  isGeneratedRuleName,
  stripSubjectKind,
  subjectChip,
} from "@/lib/access-policy"
import { prettySubnetName } from "@/lib/access-subnet"

/**
 * One readable sentence per rule: "kz can connect to router-max on any port".
 * The builder is pure and takes `t`, so English and Russian are covered by the
 * same unit tests as the rest of the policy helpers.
 */

export type RuleSentencePart =
  | { type: "text"; text: string }
  | {
      type: "subject"
      subject: string
      side: "from" | "to"
      chip: SubjectChip
    }

export type RuleSentence = {
  /** Custom name, only when a person wrote one. */
  title?: string
  parts: RuleSentencePart[]
  /** Plain text of the whole sentence, for accessible names. */
  text: string
  /** CIDRs of a multi-subnet destination, for the row's second line. */
  detail?: string
}

function isAny(subject: string): boolean {
  return stripSubjectKind(subject).kind === "any"
}

function isInternetSubject(
  subject: string,
  subjects: AccessSubjects
): { via?: string } | null {
  const { kind, name } = stripSubjectKind(subject)
  if (kind === "cidr" && (name === "0.0.0.0/0" || name === "::/0")) {
    return {}
  }
  if (kind !== "subnet") return null
  const subnet = findSubnet(subjects, name)
  if (!subnet) return null
  if (subnet.cidr !== "0.0.0.0/0" && subnet.cidr !== "::/0") return null
  return subnet.viaHostname ? { via: subnet.viaHostname } : {}
}

function subnetCidr(subject: string, subjects: AccessSubjects): string | undefined {
  const { kind, name } = stripSubjectKind(subject)
  if (kind === "cidr") return name
  const subnet = findSubnet(subjects, name)
  if (subnet) return subnet.cidr
  const parsed = prettySubnetName(name)
  return parsed.auto ? parsed.label : undefined
}

function chipFor(
  subject: string,
  subjects: AccessSubjects,
  side: "from" | "to"
): SubjectChip {
  const chip = subjectChip(subject, subjects, side)
  if (chip.kind !== "subnet") return chip
  const subnet = findSubnet(subjects, stripSubjectKind(subject).name)
  const pretty = prettySubnetName(
    chip.label,
    subnet?.cidr,
    subnet?.viaHostname
  )
  return pretty.auto
    ? { ...chip, label: pretty.label, mono: true }
    : chip
}

function subjectParts(
  subjects: string[],
  access: AccessSubjects,
  side: "from" | "to",
  t: TFunction
): RuleSentencePart[] {
  const parts: RuleSentencePart[] = []
  subjects.forEach((subject, index) => {
    if (index > 0) {
      parts.push({
        type: "text",
        text:
          index === subjects.length - 1
            ? ` ${t("accessRedesign.sentence.and")} `
            : ", ",
      })
    }
    if (isAny(subject)) {
      parts.push({
        type: "text",
        text:
          side === "from"
            ? t("accessRedesign.sentence.everyone")
            : t("accessRedesign.sentence.anywhere"),
      })
      return
    }
    if (stripSubjectKind(subject).kind === "members") {
      const text = t("accessList.who.members")
      parts.push({
        type: "text",
        text: index === 0 ? text : text[0]!.toLowerCase() + text.slice(1),
      })
      return
    }
    parts.push({
      type: "subject",
      subject,
      side,
      chip: chipFor(subject, access, side),
    })
  })
  return parts
}

function protocolName(protocol: AccessRule["protocol"]): string {
  return protocol === "any" ? "" : protocol.toUpperCase()
}

function portPhrase(rule: AccessRule, t: TFunction): string | undefined {
  if (rule.protocol === "any") return t("accessRedesign.sentence.onAnyPort")
  if (rule.protocol === "icmp" || rule.protocol === "icmpv6") return undefined
  const protocol = protocolName(rule.protocol)
  const ports = rule.ports.map((port) => port.trim()).filter(Boolean)
  if (ports.length === 0) {
    return t("accessRedesign.sentence.overAnyPort", { protocol })
  }
  if (ports.length === 1 && !ports[0]!.includes("-")) {
    return t("accessRedesign.sentence.onPort", { ports: ports[0]! })
  }
  return t("accessRedesign.sentence.onPorts", { ports: ports.join(", ") })
}

export function buildRuleSentence(
  rule: AccessRule,
  subjects: AccessSubjects,
  t: TFunction
): RuleSentence {
  const fromCount = rule.from.length
  const noOne =
    rule.action === "deny" && fromCount === 1 && isAny(rule.from[0]!)
  const fromPlural = fromCount > 1 || rule.from.some((subject) =>
    ["any", "members"].includes(stripSubjectKind(subject).kind)
  )
  const verb = noOne
    ? t("accessRedesign.sentence.noOneVerb")
    : rule.action === "allow"
      ? t(
          fromPlural
            ? "accessRedesign.sentence.allowMany"
            : "accessRedesign.sentence.allowOne"
        )
      : t(
          fromPlural
            ? "accessRedesign.sentence.denyMany"
            : "accessRedesign.sentence.denyOne"
        )

  const destinationKinds = rule.to.map((subject) => stripSubjectKind(subject).kind)
  const allSubnets =
    rule.to.length > 1 &&
    destinationKinds.every((kind) => kind === "subnet" || kind === "cidr") &&
    rule.to.every((subject) => !isInternetSubject(subject, subjects))
  const internet =
    rule.to.length === 1 ? isInternetSubject(rule.to[0]!, subjects) : null
  const ports = portPhrase(rule, t)

  const fromParts: RuleSentencePart[] = noOne
    ? [{ type: "text", text: t("accessRedesign.sentence.noOne") }]
    : subjectParts(rule.from, subjects, "from", t)

  const parts: RuleSentencePart[] = [
    ...fromParts,
    { type: "text", text: ` ${verb}` },
    { type: "text", text: " " },
  ]

  if (rule.protocol === "icmp" || rule.protocol === "icmpv6") {
    if (allSubnets) {
      parts.push({
        type: "text",
        text: t("accessRedesign.sentence.pingSubnets", {
          count: rule.to.length,
        }),
      })
    } else {
      parts.push({
        type: "text",
        text: t("accessRedesign.sentence.ping"),
      })
      parts.push({ type: "text", text: " " })
      parts.push(...subjectParts(rule.to, subjects, "to", t))
    }
    if (rule.protocol === "icmpv6") {
      parts.push({
        type: "text",
        text: ` ${t("accessRedesign.sentence.pingV6Suffix")}`,
      })
    }
  } else if (internet && rule.to.length === 1) {
    parts.push({
      type: "text",
      text: internet.via
        ? t("accessRedesign.sentence.internetVia", { device: internet.via })
        : t("accessRedesign.sentence.internet"),
    })
    if (ports && rule.protocol !== "any") {
      parts.push({ type: "text", text: ` ${ports}` })
    }
  } else {
    parts.push({
      type: "text",
      text: t("accessRedesign.sentence.connect"),
    })
    parts.push({ type: "text", text: " " })
    if (allSubnets) {
      parts.push({
        type: "text",
        text: t("accessRedesign.sentence.subnetCountTo", {
          count: rule.to.length,
        }),
      })
    } else {
      parts.push(...subjectParts(rule.to, subjects, "to", t))
    }
    if (ports) parts.push({ type: "text", text: ` ${ports}` })
  }

  const text = parts
    .map((part) => (part.type === "text" ? part.text : part.chip.label))
    .join("")
    .replace(/\s+/g, " ")
    .trim()

  const storedName = rule.name?.trim()
  const title =
    storedName && !isGeneratedRuleName(storedName) ? storedName : undefined

  const detail = allSubnets
    ? rule.to
        .map((subject) => subnetCidr(subject, subjects))
        .filter((cidr): cidr is string => Boolean(cidr))
        .join(", ")
    : undefined

  return {
    ...(title ? { title } : {}),
    parts,
    text,
    ...(detail ? { detail } : {}),
  }
}
