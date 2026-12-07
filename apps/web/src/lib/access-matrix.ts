import type {
  AccessChain,
  AccessChainName,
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

export type MatrixCellStatus =
  | "allow"
  | "deny"
  | "partial"
  | "empty"
  | "self"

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
  /** At least one pair fell through to the chain defaults. */
  usesDefault: boolean
  /** Compared device pairs and how many of them are allowed. */
  pairs: { total: number; allowed: number; denied: number }
}

export type AccessMatrix = {
  rows: MatrixEntity[]
  cols: MatrixEntity[]
  cells: MatrixCell[][]
  /** What the chain defaults do when no rule matches. */
  defaultAllowed: boolean
}

function subjectMatchesDevice(
  subject: string,
  deviceId: string,
  subjects: AccessSubjects
): boolean {
  const { kind, name } = stripSubjectKind(subject)
  if (kind === "any") return true
  if (kind === "device") return findDevice(subjects, name)?.id === deviceId
  if (kind === "tag") {
    return (
      findTag(subjects, name)?.devices.some((device) => device.id === deviceId) ??
      false
    )
  }
  if (kind === "group") {
    return (
      findGroup(subjects, name)?.devices.some(
        (device) => device.id === deviceId
      ) ?? false
    )
  }
  return false
}

function ruleLabel(rule: AccessRule, index: number): string {
  return rule.name?.trim() ? rule.name.trim() : `#${index + 1}`
}

/**
 * A compact, read-only summary: rows are tag/user-group sources, columns are
 * tag/user-group destinations. Every concrete device pair is evaluated with the
 * same first-match-wins order as the compiler; a cell is "partial" when some
 * pairs inside it are allowed and some are denied.
 */
export function computeAccessMatrix(
  subjects: AccessSubjects,
  rules: AccessRule[],
  chains: Record<AccessChainName, AccessChain>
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
  const enabled = rules
    .map((rule, index) => ({ rule, index }))
    .filter((entry) => entry.rule.enabled !== false)
  const defaultAllowed =
    chains.inbound.default === "allow" && chains.outbound.default === "allow"

  const cells = entities.map((source) =>
    entities.map((destination): MatrixCell => {
      let allowed = 0
      let denied = 0
      let usesDefault = false
      const decisions = new Map<number, MatrixRuleDecision>()
      for (const srcId of source.deviceIds) {
        for (const dstId of destination.deviceIds) {
          if (srcId === dstId) continue
          const match = enabled.find(
            ({ rule }) =>
              rule.from.some((subject) =>
                subjectMatchesDevice(subject, srcId, subjects)
              ) &&
              rule.to.some((subject) =>
                subjectMatchesDevice(subject, dstId, subjects)
              )
          )
          if (!match) {
            usesDefault = true
            if (defaultAllowed) allowed += 1
            else denied += 1
            continue
          }
          if (!decisions.has(match.index)) {
            decisions.set(match.index, {
              index: match.index,
              label: ruleLabel(match.rule, match.index),
              action: match.rule.action,
            })
          }
          if (match.rule.action === "allow") allowed += 1
          else denied += 1
        }
      }
      const total = allowed + denied
      const list = [...decisions.values()].sort(
        (left, right) => left.index - right.index
      )
      const pairs = { total, allowed, denied }
      if (total === 0) {
        const noDevices =
          source.deviceIds.size === 0 || destination.deviceIds.size === 0
        return {
          status: noDevices ? "empty" : "self",
          rules: [],
          decisions: [],
          usesDefault: false,
          pairs,
        }
      }
      const status: MatrixCellStatus =
        denied === 0 ? "allow" : allowed === 0 ? "deny" : "partial"
      return {
        status,
        rules: list.map((decision) => decision.label),
        decisions: list,
        usesDefault,
        pairs,
      }
    })
  )

  return { rows: entities, cols: entities, cells, defaultAllowed }
}
