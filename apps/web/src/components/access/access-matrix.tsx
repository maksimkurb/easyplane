import { useState } from "react"
import { useTranslation } from "react-i18next"
import { ChevronDownIcon } from "lucide-react"

import type {
  AccessChain,
  AccessChainName,
  AccessRule,
  AccessSubjects,
} from "@/lib/access-policy"
import { portsSummary } from "@/lib/access-policy"
import {
  computeAccessMatrix,
  type MatrixCell,
  type MatrixCellStatus,
} from "@/lib/access-matrix"
import { Segmented } from "@/components/ui/segmented"
import { cn } from "@/lib/utils"

type Scope = "tags" | "groups"
type Selected = { row: number; column: number }

function statusLabel(
  status: MatrixCellStatus,
  t: (key: string) => string
): string {
  if (status === "allow" || status === "self") {
    return t("accessRedesign.matrix.all")
  }
  if (status === "partial") return t("accessRedesign.matrix.partial")
  return t("accessRedesign.matrix.none")
}

function statusTone(status: MatrixCellStatus): string {
  if (status === "allow" || status === "self") {
    return "bg-ok-soft text-ok"
  }
  if (status === "partial") return "bg-warn-soft text-warn"
  return "bg-surface-2 text-fg-2"
}

/**
 * Read-only "who reaches whom" overview. It stays open for ordinary networks
 * and becomes a disclosure only when the tag/group set is too large to read.
 * A cell says the result in a word; clicking it explains the rules and
 * services behind that pair.
 */
export function AccessMatrix({
  subjects,
  rules,
  chains,
  enforced = true,
  guestIds,
}: {
  subjects: AccessSubjects
  rules: AccessRule[]
  chains: Record<AccessChainName, AccessChain>
  enforced?: boolean
  guestIds?: readonly string[]
}) {
  const { t } = useTranslation()
  const [scope, setScope] = useState<Scope>(
    subjects.tags.length > 0 ? "tags" : "groups"
  )
  const [selected, setSelected] = useState<Selected | null>(null)
  const [expanded, setExpanded] = useState(false)

  const matrix = computeAccessMatrix(subjects, rules, chains, guestIds)
  const hasGroups = subjects.userGroups.length > 0
  const activeScope: Scope =
    scope === "groups" && !hasGroups
      ? "tags"
      : scope === "tags" && subjects.tags.length === 0 && hasGroups
        ? "groups"
        : scope
  const entityKind = activeScope === "tags" ? "tag" : "group"
  const entries = matrix.rows
    .map((entity, index) => ({ entity, index }))
    .filter(({ entity }) => entity.kind === entityKind)
  const targets = entries.map(({ entity }) => entity)
  const rows = entries.map(({ entity, index }) => ({
    entity,
    cells: entries.map(
      ({ index: targetIndex }) => matrix.cells[index]![targetIndex]!
    ),
  }))
  const collapsible =
    subjects.tags.length + subjects.userGroups.length > 12
  const visible = collapsible ? expanded : true
  const pair =
    selected && rows[selected.row] && targets[selected.column]
      ? {
          source: rows[selected.row]!.entity,
          destination: targets[selected.column]!,
          cell: rows[selected.row]!.cells[selected.column]!,
        }
      : null

  const describeCell = (
    source: string,
    destination: string,
    cell: MatrixCell
  ) => {
    const status = enforced ? cell.status : "allow"
    const label = statusLabel(status, t)
    const decisions = enforced
      ? cell.decisions
          .map((decision) =>
            t(
              decision.action === "allow"
                ? "accessRedesign.matrix.ruleAllows"
                : "accessRedesign.matrix.ruleBlocks",
              {
                rule: decision.label,
                service: portsSummary(rules[decision.index]!, t),
              }
            )
          )
          .join(". ")
      : ""
    return [
      t("accessRedesign.matrix.pair", { from: source, to: destination }),
      label,
      decisions,
    ]
      .filter(Boolean)
      .join(": ")
  }

  return (
    <section
      className="flex min-w-0 flex-col gap-2"
      data-testid="access-matrix"
    >
      <h2 className="px-1 text-[13px] leading-[18px] font-semibold text-fg-2">
        {t("accessRedesign.matrix.title")}
      </h2>
      <div className="min-w-0 rounded-xl bg-card shadow-sm ring-1 ring-line">
        {collapsible ? (
          <button
            aria-expanded={expanded}
            className="flex min-h-12 w-full cursor-pointer items-center gap-2 rounded-xl px-3 text-left text-sm font-medium hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none focus-visible:ring-inset"
            onClick={() => setExpanded((current) => !current)}
            type="button"
          >
            <span className="min-w-0 flex-1">
              {expanded
                ? t("accessRedesign.matrix.hide")
                : t("accessRedesign.matrix.show")}
            </span>
            <ChevronDownIcon
              aria-hidden="true"
              className={cn(
                "size-4 flex-none text-fg-2 transition-transform",
                expanded && "rotate-180"
              )}
            />
          </button>
        ) : null}

        {visible ? (
          <div className={cn("min-w-0 px-2 py-3 sm:px-3", collapsible && "border-t border-line")}>
            {hasGroups ? (
              <Segmented
                className="mb-2 [&>button]:h-9 max-sm:[&>button]:h-11"
                label={t("accessA.matrix.scope")}
                onValueChange={(value) => {
                  setScope(value)
                  setSelected(null)
                }}
                options={[
                  {
                    value: "tags" as const,
                    label: t("accessA.matrix.scopeTags"),
                  },
                  {
                    value: "groups" as const,
                    label: t("accessA.matrix.scopeGroups"),
                  },
                ]}
                value={activeScope}
              />
            ) : null}

            {rows.length === 0 ? (
              <p className="text-[13px] text-fg-2">
                {t("accessRedesign.matrix.empty")}
              </p>
            ) : (
              <div
                className={cn(
                  "grid min-w-0 gap-4",
                  pair &&
                    "lg:grid-cols-[minmax(0,1fr)_minmax(240px,0.8fr)]"
                )}
              >
                <div className="relative min-w-0">
                  <div
                    aria-label={t("accessRedesign.matrix.title")}
                    className="max-w-full overflow-x-auto overscroll-x-contain pb-1 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none focus-visible:ring-inset"
                    role="region"
                    tabIndex={0}
                  >
                    <table className="w-full min-w-max border-separate border-spacing-0 text-[12.5px]">
                      <caption className="sr-only">
                        {t("accessRedesign.matrix.title")}
                      </caption>
                      <thead>
                        <tr>
                          <th
                            className="sticky left-0 z-10 bg-card px-2 py-1.5 text-left font-medium text-fg-2"
                            scope="col"
                          >
                            {t("accessRedesign.matrix.from")}
                          </th>
                          {targets.map((entity) => (
                            <th
                              className="max-w-28 truncate px-1 py-1.5 text-center align-bottom font-medium text-fg-2"
                              key={entity.key}
                              scope="col"
                              title={entity.label}
                            >
                              {entity.label}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((source, rowIndex) => (
                          <tr key={source.entity.key}>
                            <th
                              className="sticky left-0 z-10 max-w-32 truncate bg-card px-2 py-1 text-left font-medium text-fg-2"
                              scope="row"
                              title={source.entity.label}
                            >
                              {source.entity.label}
                            </th>
                            {targets.map((destination, columnIndex) => {
                              const cell = source.cells[columnIndex]!
                              const status = enforced ? cell.status : "allow"
                              const isSelected =
                                selected?.row === rowIndex &&
                                selected.column === columnIndex
                              return (
                                <td
                                  className="border-t border-line px-1 py-1 text-center"
                                  key={destination.key}
                                >
                                  <button
                                    aria-label={describeCell(
                                      source.entity.label,
                                      destination.label,
                                      cell
                                    )}
                                    aria-pressed={isSelected}
                                    className={cn(
                                      "min-h-8 w-full cursor-pointer rounded-lg px-1.5 py-1 text-[12.5px] leading-5 font-medium whitespace-nowrap focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none max-sm:min-h-11",
                                      statusTone(status),
                                      isSelected &&
                                        "ring-2 ring-brand ring-offset-1"
                                    )}
                                    onClick={() =>
                                      setSelected({ row: rowIndex, column: columnIndex })
                                    }
                                    type="button"
                                  >
                                    {statusLabel(status, t)}
                                  </button>
                                </td>
                              )
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {rows.length > 3 ? (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-card to-transparent lg:hidden"
                    />
                  ) : null}
                </div>

                {pair ? (
                  <div
                    aria-live="polite"
                    className="min-w-0 border-t border-line pt-3 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-4"
                  >
                    <p className="text-[14px] leading-[19px] font-semibold">
                      {t("accessRedesign.matrix.pair", {
                        from: pair.source.label,
                        to: pair.destination.label,
                      })}
                    </p>
                    <p className="mt-1 text-[13px] leading-[18px] text-fg-2">
                      {statusLabel(
                        enforced ? pair.cell.status : "allow",
                        t
                      )}
                    </p>
                    {enforced && pair.cell.decisions.length > 0 ? (
                      <ul className="mt-2 flex min-w-0 flex-col gap-1">
                        {pair.cell.decisions.map((decision) => (
                          <li
                            className="min-w-0 text-[13px] leading-[18px] [overflow-wrap:anywhere]"
                            key={decision.index}
                          >
                            {t(
                              decision.action === "allow"
                                ? "accessRedesign.matrix.ruleAllows"
                                : "accessRedesign.matrix.ruleBlocks",
                              {
                                rule: decision.label,
                                service: portsSummary(
                                  rules[decision.index]!,
                                  t
                                ),
                              }
                            )}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {!enforced ? (
                      <p className="mt-2 text-[13px] leading-[18px] text-fg-2">
                        {t("accessRedesign.matrix.open")}
                      </p>
                    ) : pair.cell.usesDefault ? (
                      <p className="mt-2 text-[13px] leading-[18px] text-fg-2">
                        {matrix.defaultAllowed
                          ? t("accessRedesign.matrix.byDefaultAllow")
                          : t("accessRedesign.matrix.byDefaultBlock")}
                      </p>
                    ) : pair.cell.status === "self" ? (
                      <p className="mt-2 text-[13px] leading-[18px] text-fg-2">
                        {t("accessRedesign.matrix.self")}
                      </p>
                    ) : pair.cell.status === "empty" ? (
                      <p className="mt-2 text-[13px] leading-[18px] text-fg-2">
                        {t("accessRedesign.matrix.empty")}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            )}
          </div>
        ) : null}
      </div>
    </section>
  )
}
