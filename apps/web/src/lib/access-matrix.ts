import type {
  AccessChain,
  AccessChainName,
  AccessProtocol,
  AccessRule,
  AccessSubjects,
} from "@/lib/access-policy"
import {
  findDevice,
  findGroup,
  findTag,
  stripSubjectKind,
} from "@/lib/access-policy"

/** One tag or user group as a row and column of the reachability matrix. */
export type MatrixEntity = {
  key: string
  subject: string
  label: string
  kind: "tag" | "group"
  deviceIds: Set<string>
}

export type MatrixCellStatus = "allow" | "deny" | "partial" | "empty" | "self"

/** A rule that decided at least one device pair inside a cell. */
export type MatrixRuleDecision = {
  index: number
  /** The name a person wrote, or `#<position>`. */
  label: string
  action: "allow" | "deny"
}

export type MatrixCell = {
  status: MatrixCellStatus
  /** Deciding rule labels; kept because callers show them in the cell note. */
  rules: string[]
  /** Deciding rules with their order and action, for the explanation pane. */
  decisions: MatrixRuleDecision[]
  /** At least one flow fell through to the chain defaults. */
  usesDefault: boolean
  /**
   * Evaluated protocol/port flows and how many of them are allowed. A cell is
   * "allow" only when every flow is allowed and "deny" only when none is.
   */
  flows: { total: number; allowed: number; denied: number }
}

export type AccessMatrix = {
  rows: MatrixEntity[]
  cols: MatrixEntity[]
  cells: MatrixCell[][]
  /** What the chain defaults do when no rule matches. */
  defaultAllowed: boolean
}

type FlowProtocol = "tcp" | "udp" | "icmp" | "icmpv6"

/** One representative packet: an ICMP flow or a TCP/UDP destination port. */
type Flow = { protocol: FlowProtocol; port?: number }

type PortRange = { start: number; end: number }

/**
 * A rule as the compiler sees it: its subjects resolved to device ids and its
 * ports parsed once. `ranges === null` means the rule matches every port.
 */
type CompiledRule = {
  index: number
  action: "allow" | "deny"
  protocol: AccessProtocol
  ranges: PortRange[] | null
  from: Set<string>
  to: Set<string>
}

function subjectDeviceIds(
  subject: string,
  subjects: AccessSubjects,
  guestIds: readonly string[]
): string[] {
  const { kind, name } = stripSubjectKind(subject)
  if (kind === "members") {
    return subjects.devices
      .map((device) => device.id)
      .filter((id) => !guestIds.includes(id))
  }
  if (kind === "any") return subjects.devices.map((device) => device.id)
  if (kind === "device") {
    const device = findDevice(subjects, name)
    return device ? [device.id] : []
  }
  if (kind === "tag") {
    return findTag(subjects, name)?.devices.map((device) => device.id) ?? []
  }
  if (kind === "group") {
    return findGroup(subjects, name)?.devices.map((device) => device.id) ?? []
  }
  return []
}

function ruleLabel(rule: AccessRule, index: number): string {
  return rule.name?.trim() ? rule.name.trim() : `#${index + 1}`
}

/** Parses one port or range exactly like the server's `normalizePortSpec`. */
function parsePortRange(spec: string): PortRange | null {
  const match = /^(\d{1,5})(?:-(\d{1,5}))?$/.exec(spec.trim())
  if (!match) return null
  const start = Number(match[1])
  const end = match[2] === undefined ? start : Number(match[2])
  if (start < 1 || start > 65535 || end < 1 || end > 65535) return null
  if (end < start) return null
  return { start, end }
}

/**
 * The smallest port no rule mentions, i.e. a representative of "every other
 * port". Port criteria only change behaviour at the edges of their ranges, so
 * range ends plus this sentinel describe every distinct flow class.
 */
function uncoveredPort(ranges: readonly PortRange[]): number | null {
  if (ranges.length === 0) return 1
  const sorted = [...ranges].sort(
    (left, right) => left.start - right.start || left.end - right.end
  )
  let next = 1
  for (const range of sorted) {
    if (range.start > next) return next
    if (range.end >= next) next = range.end + 1
    if (next > 65535) return null
  }
  return next <= 65535 ? next : null
}

/**
 * Every protocol/port combination the document can tell apart. ICMP carries no
 * port, so it is one flow per protocol; TCP and UDP get one flow per relevant
 * port class.
 */
function flowUniverse(rules: readonly CompiledRule[]): Flow[] {
  const ranges: PortRange[] = []
  for (const rule of rules) {
    if (!rule.ranges) continue
    ranges.push(...rule.ranges)
  }
  const ports = new Set<number>()
  for (const range of ranges) {
    ports.add(range.start)
    ports.add(range.end)
  }
  const other = uncoveredPort(ranges)
  if (other !== null) ports.add(other)
  const flows: Flow[] = [{ protocol: "icmp" }, { protocol: "icmpv6" }]
  for (const protocol of ["tcp", "udp"] as const) {
    for (const port of [...ports].sort((left, right) => left - right)) {
      flows.push({ protocol, port })
    }
  }
  return flows
}

function flowMatchesRule(rule: CompiledRule, flow: Flow): boolean {
  if (rule.protocol !== "any" && rule.protocol !== flow.protocol) return false
  // EasyTier checks port criteria only when the packet carries a port; an ICMP
  // packet therefore matches a rule that lists ports.
  if (flow.port === undefined || rule.ranges === null) return true
  return rule.ranges.some(
    (range) => flow.port! >= range.start && flow.port! <= range.end
  )
}

function compileRules(
  rules: readonly AccessRule[],
  subjects: AccessSubjects,
  guestIds: readonly string[]
): CompiledRule[] {
  const compiled: CompiledRule[] = []
  rules.forEach((rule, index) => {
    if (rule.enabled === false) return
    compiled.push({
      index,
      action: rule.action,
      protocol: rule.protocol,
      ranges:
        rule.ports.length === 0
          ? null
          : rule.ports
              .map(parsePortRange)
              .filter((range): range is PortRange => range !== null),
      from: new Set(
        rule.from.flatMap((subject) =>
          subjectDeviceIds(subject, subjects, guestIds)
        )
      ),
      to: new Set(
        rule.to.flatMap((subject) =>
          subjectDeviceIds(subject, subjects, guestIds)
        )
      ),
    })
  })
  return compiled
}

function lastDeny(rules: readonly CompiledRule[]): number {
  return Math.max(
    -1,
    ...rules.filter((rule) => rule.action === "deny").map((rule) => rule.index)
  )
}

/** A client port no rule is expected to name (same value as the server). */
const CLIENT_PORT = 50_000

/**
 * The deny that drops the answer of an allowed flow on the destination's
 * Outbound chain, where EasyTier has no "established" match. An allow above
 * the deny lets its own replies through (`replyRaised`).
 */
function replyDeny(
  srcId: string,
  dstId: string,
  flow: Flow,
  rules: readonly CompiledRule[],
  replyRaised: (rule: CompiledRule) => boolean
): CompiledRule | undefined {
  const answer: Flow =
    flow.port === undefined ? flow : { ...flow, port: CLIENT_PORT }
  const first = rules.find((rule) => {
    const sameDirection = rule.from.has(dstId) && rule.to.has(srcId)
    if (sameDirection && flowMatchesRule(rule, answer)) return true
    return (
      rule.action === "allow" &&
      rule.from.has(srcId) &&
      rule.to.has(dstId) &&
      replyRaised(rule) &&
      flowMatchesRule(rule, flow)
    )
  })
  return first?.action === "deny" ? first : undefined
}

type PairEvaluation = {
  allowed: number
  denied: number
  usesDefault: boolean
  /** Rule index -> action, for every rule that decided at least one flow. */
  decisions: Map<number, "allow" | "deny">
}

/**
 * Evaluates one concrete device pair over every flow class, mirroring
 * `apps/server/src/domain/policy`:
 *
 * - The destination's Inbound chain holds an explicit rule for every rule whose
 *   `to` matches the device.
 * - The source's Outbound chain holds explicit denies always and explicit
 *   allows when egress is default-block or a deny follows them; the compiler's
 *   low-priority reply rules (`*-reply-out`) are included too, because the
 *   reachability endpoint sees them.
 * - A missing chain (or a disabled one) allows that direction; otherwise the
 *   chain default decides.
 * - The answer leaves the destination through its Outbound chain (`replyDeny`).
 *   A flow is allowed when all three allow it.
 */
function evaluatePair(
  srcId: string,
  dstId: string,
  rules: readonly CompiledRule[],
  chains: Record<AccessChainName, AccessChain>,
  wireguardIds: ReadonlySet<string>
): PairEvaluation {
  const lastDenyIndex = lastDeny(rules)
  const inboundEnabled = chains.inbound.enabled !== false
  const outboundEnabled = chains.outbound.enabled !== false
  const outboundDefaultBlock =
    outboundEnabled && chains.outbound.default === "block"
  const inboundDefaultAllow =
    !inboundEnabled || chains.inbound.default === "allow"
  const outboundDefaultAllow =
    !outboundEnabled || chains.outbound.default === "allow"

  const outbound: CompiledRule[] = []
  const inbound: CompiledRule[] = []
  const replies: CompiledRule[] = []
  for (const rule of rules) {
    if (!rule.from.has(srcId) || !rule.to.has(dstId)) continue
    inbound.push(rule)
    // A deny is always emitted on the source, so an allow above one is too.
    if (
      rule.action === "deny" ||
      outboundDefaultBlock ||
      rule.index < lastDenyIndex
    ) {
      outbound.push(rule)
    }
  }
  // `*-reply-out`: the destination of an allow rule may answer the source.
  // The compiler writes these at a priority below every explicit rule.
  if (outboundDefaultBlock) {
    for (const rule of rules) {
      if (rule.action !== "allow") continue
      if (!rule.to.has(srcId)) continue
      if (!rule.from.has(dstId)) continue
      replies.push(rule)
    }
  }
  const outboundRules = [...outbound, ...replies]
  // Only the rules that can decide this pair shape the flow classes.
  const flows = flowUniverse([...outboundRules, ...inbound])
  const replyRaised = (rule: CompiledRule) =>
    rule.index < lastDenyIndex &&
    ((rule.ranges !== null && rule.protocol !== "icmp") ||
      (inboundEnabled &&
        chains.forward.enabled !== false &&
        !wireguardIds.has(srcId)))

  const decisions = new Map<number, "allow" | "deny">()
  let allowed = 0
  let denied = 0
  let usesDefault = false

  for (const flow of flows) {
    const egress = outboundEnabled
      ? outboundRules.find((rule) => flowMatchesRule(rule, flow))
      : undefined
    const ingress = inboundEnabled
      ? inbound.find((rule) => flowMatchesRule(rule, flow))
      : undefined
    if (!egress || !ingress) usesDefault = true
    if (egress) decisions.set(egress.index, egress.action)
    if (ingress) decisions.set(ingress.index, ingress.action)
    const egressAllows = egress
      ? egress.action === "allow"
      : outboundDefaultAllow
    const ingressAllows = ingress
      ? ingress.action === "allow"
      : inboundDefaultAllow
    if (!egressAllows || !ingressAllows) {
      denied += 1
      continue
    }
    const cutBy = outboundEnabled
      ? replyDeny(srcId, dstId, flow, rules, replyRaised)
      : undefined
    if (cutBy) {
      decisions.set(cutBy.index, "deny")
      denied += 1
    } else {
      allowed += 1
    }
  }

  return { allowed, denied, usesDefault, decisions }
}

/**
 * A compact, read-only summary: rows are tag/user-group sources, columns are
 * tag/user-group destinations. Every concrete device pair is evaluated per
 * protocol and port with the same first-match-wins order, chain placement and
 * defaults as the compiler; a cell is "partial" when some flows inside it are
 * allowed and some are denied.
 */
export function computeAccessMatrix(
  subjects: AccessSubjects,
  rules: AccessRule[],
  chains: Record<AccessChainName, AccessChain>,
  /** Devices `autogroup:members` leaves out. */
  guestIds: readonly string[] = []
): AccessMatrix {
  const entities: MatrixEntity[] = [
    ...subjects.tags.map((tag) => ({
      key: `tag:${tag.name}`,
      subject: `tag:${tag.name}`,
      label: tag.name,
      kind: "tag" as const,
      deviceIds: new Set(tag.devices.map((device) => device.id)),
    })),
    ...subjects.userGroups.map((group) => ({
      key: `group:${group.name}`,
      subject: `group:${group.name}`,
      label: group.name,
      kind: "group" as const,
      deviceIds: new Set(group.devices.map((device) => device.id)),
    })),
  ]
  const compiled = compileRules(rules, subjects, guestIds)
  const wireguardIds = new Set(
    subjects.devices
      .filter((device) => device.kind === "wireguard")
      .map((device) => device.id)
  )
  const defaultAllowed =
    (chains.inbound.enabled === false || chains.inbound.default === "allow") &&
    (chains.outbound.enabled === false || chains.outbound.default === "allow")

  const cells = entities.map((source) =>
    entities.map((destination): MatrixCell => {
      let allowed = 0
      let denied = 0
      let usesDefault = false
      const decisions = new Map<number, "allow" | "deny">()
      for (const srcId of source.deviceIds) {
        for (const dstId of destination.deviceIds) {
          if (srcId === dstId) continue
          const pair = evaluatePair(
            srcId,
            dstId,
            compiled,
            chains,
            wireguardIds
          )
          allowed += pair.allowed
          denied += pair.denied
          usesDefault = usesDefault || pair.usesDefault
          for (const [index, action] of pair.decisions) {
            decisions.set(index, action)
          }
        }
      }
      const total = allowed + denied
      const list = [...decisions.entries()]
        .map(([index, action]): MatrixRuleDecision => ({
          index,
          label: ruleLabel(rules[index]!, index),
          action,
        }))
        .sort((left, right) => left.index - right.index)
      const counts = { total, allowed, denied }
      if (total === 0) {
        const noDevices =
          source.deviceIds.size === 0 || destination.deviceIds.size === 0
        return {
          status: noDevices ? "empty" : "self",
          rules: [],
          decisions: [],
          usesDefault: false,
          flows: counts,
        }
      }
      const status: MatrixCellStatus =
        denied === 0 ? "allow" : allowed === 0 ? "deny" : "partial"
      return {
        status,
        rules: list.map((decision) => decision.label),
        decisions: list,
        usesDefault,
        flows: counts,
      }
    })
  )

  return { rows: entities, cols: entities, cells, defaultAllowed }
}
