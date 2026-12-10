import type { TFunction } from "i18next"

import { buildRuleSentence } from "@/lib/access-sentence"
import type {
  AccessProtocol,
  AccessRule,
  AccessSubjects,
} from "@/lib/access-policy"

/**
 * A readable view of one revision's compiled ACL. The snapshot stores the
 * canonical JSON string, which is precise but unreadable in a compare dialog;
 * these helpers turn it into the same per-rule sentences the access editor
 * uses (`buildRuleSentence`), with the chain name kept as context.
 */

interface CompiledRule {
  name?: unknown
  enabled?: unknown
  action?: unknown
  protocol?: unknown
  ports?: unknown
  sourceIps?: unknown
  destinationIps?: unknown
  sourceGroups?: unknown
  destinationGroups?: unknown
}

interface CompiledChain {
  name?: unknown
  type?: unknown
  rules?: unknown
}

export interface AclRuleLine {
  chain: string
  text: string
  kind: "added" | "removed"
}

const CHAIN_NAMES: Record<number, "inbound" | "outbound" | "forward"> = {
  1: "inbound",
  2: "outbound",
  3: "forward",
}

const PROTOCOLS: Record<number, AccessProtocol> = {
  0: "any",
  1: "tcp",
  2: "udp",
  3: "icmp",
  4: "icmpv6",
  5: "any",
}

const EMPTY_SUBJECTS: AccessSubjects = {
  devices: [],
  tags: [],
  userGroups: [],
  subnets: [],
  hosts: [],
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : []
}

function parse(value: unknown): { chains: CompiledChain[] } | null {
  if (value === null || value === undefined || value === "") {
    return { chains: [] }
  }
  let parsed = value
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value)
    } catch {
      return null
    }
  }
  if (!parsed || typeof parsed !== "object") return null
  const chains = (parsed as { chains?: unknown }).chains
  if (!Array.isArray(chains)) return null
  return { chains: chains as CompiledChain[] }
}

function chainName(chain: CompiledChain): string {
  if (typeof chain.type === "number" && CHAIN_NAMES[chain.type]) {
    return CHAIN_NAMES[chain.type]
  }
  if (typeof chain.name === "string" && chain.name) {
    return chain.name.toLowerCase()
  }
  return "forward"
}

function protocolOf(value: unknown): AccessProtocol {
  if (typeof value === "number") return PROTOCOLS[value] ?? "any"
  if (typeof value === "string") {
    const normalized = value.toLowerCase()
    if (
      normalized === "tcp" ||
      normalized === "udp" ||
      normalized === "icmp" ||
      normalized === "icmpv6"
    ) {
      return normalized
    }
  }
  return "any"
}

function actionOf(value: unknown): AccessRule["action"] {
  if (typeof value === "number") return value === 1 ? "allow" : "deny"
  return typeof value === "string" && /^(allow|accept)$/i.test(value)
    ? "allow"
    : "deny"
}

function subjects(ips: string[], groups: string[]): string[] {
  const result = [
    ...ips.map((ip) => `cidr:${ip}`),
    ...groups.map((group) => `group:${group}`),
  ]
  return result.length > 0 ? result : ["*"]
}

function ruleOf(rule: CompiledRule): AccessRule {
  return {
    enabled: rule.enabled !== false,
    action: actionOf(rule.action),
    from: subjects(strings(rule.sourceIps), strings(rule.sourceGroups)),
    to: subjects(strings(rule.destinationIps), strings(rule.destinationGroups)),
    protocol: protocolOf(rule.protocol),
    ports: strings(rule.ports),
    sourcePorts: [],
    stateful: true,
  }
}

function linesOf(value: unknown, t: TFunction): string[] | null {
  const parsed = parse(value)
  if (!parsed) return null
  const lines: string[] = []
  for (const chain of parsed.chains) {
    const name = chainName(chain)
    const rules = Array.isArray(chain.rules) ? chain.rules : []
    for (const rule of rules as CompiledRule[]) {
      const sentence = buildRuleSentence(ruleOf(rule), EMPTY_SUBJECTS, t)
      lines.push(`${name}: ${sentence.text}`)
    }
  }
  return lines
}

function counts(lines: string[]): Map<string, number> {
  const result = new Map<string, number>()
  for (const line of lines) result.set(line, (result.get(line) ?? 0) + 1)
  return result
}

/**
 * Per-rule difference between two ACL snapshots, in display order. Returns
 * `null` when a value is not a canonical ACL, so the caller can fall back to
 * the generic formatter instead of hiding data.
 */
export function aclDiffRows(
  before: unknown,
  after: unknown,
  t: TFunction
): AclRuleLine[] | null {
  const left = linesOf(before, t)
  const right = linesOf(after, t)
  if (left === null || right === null) return null

  const leftCounts = counts(left)
  const rightCounts = counts(right)
  const rows: AclRuleLine[] = []

  for (const [line, count] of leftCounts) {
    const extra = count - (rightCounts.get(line) ?? 0)
    if (extra <= 0) continue
    const [chain = "", ...rest] = line.split(": ")
    for (let index = 0; index < extra; index += 1) {
      rows.push({ chain, text: rest.join(": "), kind: "removed" })
    }
  }
  for (const [line, count] of rightCounts) {
    const extra = count - (leftCounts.get(line) ?? 0)
    if (extra <= 0) continue
    const [chain = "", ...rest] = line.split(": ")
    for (let index = 0; index < extra; index += 1) {
      rows.push({ chain, text: rest.join(": "), kind: "added" })
    }
  }
  return rows
}
