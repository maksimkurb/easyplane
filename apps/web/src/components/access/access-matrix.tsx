import { useState } from "react"
import { useTranslation } from "react-i18next"
import {
  ChevronDownIcon,
  EyeIcon,
  ShieldCheckIcon,
  ShieldXIcon,
} from "lucide-react"

import type {
  AccessChain,
  AccessChainName,
  AccessRule,
  AccessSubjects,
} from "@/lib/access-policy"
import {
  computeAccessMatrix,
  type MatrixCell,
} from "@/components/access/access-rule-summary"
import { Segmented } from "@/components/ui/segmented"
import { cn } from "@/lib/utils"

type Scope = "tags" | "groups"

function CellGlyph({ status }: { status: MatrixCell["status"] }) {
  const { t } = useTranslation()
  if (status === "allow")
    return <ShieldCheckIcon aria-hidden="true" className="size-4 text-ok" />
  if (status === "deny")
    return <ShieldXIcon aria-hidden="true" className="size-4 text-err" />
  // A word rather than a symbol that would need a legend.
  if (status === "partial")
    return (
      <span aria-hidden="true" className="text-[11.5px] font-medium text-fg-2">
        {t("accessA.matrix.partialShort")}
      </span>
    )
  return (
    <span aria-hidden="true" className="text-fg-2">
      ·
    </span>
  )
}

function cellText(cell: MatrixCell, t: (key: string) => string): string {
  if (cell.status === "allow") return t("accessA.matrix.allowed")
  if (cell.status === "deny") return t("accessA.matrix.denied")
  if (cell.status === "partial") return t("accessA.matrix.partial")
  if (cell.status === "self") return t("accessA.matrix.self")
  return t("accessA.matrix.empty")
}

/**
 * Read-only "who can reach whom" overview. The default view is the tag matrix;
 * user groups are one switch away so the table stays at 12x12 instead of a wall
 * of half-filled cells. On a phone the table scrolls sideways with an edge fade
 * rather than collapsing into noise.
 */
export function AccessMatrix({
  subjects,
  rules,
  chains,
  enforced = true,
}: {
  subjects: AccessSubjects
  rules: AccessRule[]
  chains: Record<AccessChainName, AccessChain>
  enforced?: boolean
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [scope, setScope] = useState<Scope>("tags")
  const matrix = computeAccessMatrix(subjects, rules, chains)
  const hasGroups = subjects.userGroups.length > 0
  const activeScope = scope === "groups" && !hasGroups ? "tags" : scope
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
  const hasEntities = rows.length > 0

  return (
    <section
      className="min-w-0 rounded-xl bg-card shadow-sm ring-1 ring-line"
      data-testid="access-matrix"
    >
      <button
        aria-expanded={open}
        className="flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 text-left text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none max-sm:min-h-12"
        onClick={() => setOpen((current) => !current)}
        type="button"
      >
        <EyeIcon aria-hidden="true" className="size-4 flex-none text-fg-2" />
        <span className="min-w-0 flex-1">{t("accessA.matrix.title")}</span>
        <ChevronDownIcon
          aria-hidden="true"
          className={cn(
            "size-4 flex-none text-fg-2 transition-transform",
            open && "rotate-180"
          )}
        />
      </button>

      {open ? (
        <div className="border-t border-line px-2 pt-2 pb-3 sm:px-3">
          {!enforced ? (
            <p className="pb-2 text-[13px] text-fg-2">
              {t("accessA.matrix.openMode")}
            </p>
          ) : !hasEntities ? (
            <p className="pb-2 text-[13px] text-fg-2">
              {t("accessA.matrix.empty")}
            </p>
          ) : (
            <>
              {hasGroups ? (
                <Segmented
                  className="mb-2 [&>button]:h-9 max-sm:[&>button]:h-11"
                  label={t("accessA.matrix.scope")}
                  onValueChange={(value) => setScope(value)}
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

              <div className="relative -mx-2 sm:-mx-3">
                <div
                  aria-label={t("accessA.matrix.title")}
                  className="overflow-x-auto overscroll-x-contain px-2 pb-1 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none focus-visible:ring-inset sm:px-3"
                  role="region"
                  tabIndex={0}
                >
                  <table className="w-full min-w-max border-separate border-spacing-0 text-[12.5px]">
                    <caption className="sr-only">
                      {t("accessA.matrix.title")}
                    </caption>
                    <thead>
                      <tr>
                        <th
                          className="sticky left-0 z-10 bg-card px-2 py-1.5 text-left font-medium text-fg-2"
                          scope="col"
                        >
                          {t("accessA.matrix.from")}
                        </th>
                        {targets.map((entity) => (
                          <th
                            className="max-w-28 truncate px-2 py-1.5 text-center align-bottom font-medium text-fg-2"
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
                      {rows.map((source) => (
                        <tr key={source.entity.key}>
                          <th
                            className="sticky left-0 z-10 max-w-32 truncate bg-card px-2 py-1.5 text-left font-medium text-fg-2"
                            scope="row"
                            title={source.entity.label}
                          >
                            {source.entity.label}
                          </th>
                          {targets.map((destination, colIndex) => {
                            const cell = source.cells[colIndex]!
                            const rulesText =
                              cell.rules.length > 0
                                ? t("accessA.matrix.byRules", {
                                    rules: cell.rules.join(", "),
                                  })
                                : cell.usesDefault
                                  ? t("accessA.matrix.byDefault")
                                  : t("accessA.matrix.noDevices")
                            const description = `${t("accessA.matrix.pair", {
                              from: source.entity.label,
                              to: destination.label,
                            })}: ${cellText(cell, t)}. ${rulesText}`
                            return (
                              <td
                                aria-label={description}
                                className={cn(
                                  "border-t border-line px-2 py-1.5 text-center",
                                  cell.status === "allow" && "bg-ok-soft/50",
                                  cell.status === "deny" && "bg-err-soft/45"
                                )}
                                key={destination.key}
                                title={description}
                              >
                                <span className="inline-flex items-center justify-center">
                                  <CellGlyph status={cell.status} />
                                </span>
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
                    className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-card to-transparent sm:hidden"
                  />
                ) : null}
              </div>
            </>
          )}
        </div>
      ) : null}
    </section>
  )
}
