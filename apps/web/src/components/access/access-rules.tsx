import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import type { AccessRule, AccessSubjects } from "@/lib/access-policy"
import type { RuleFieldErrors } from "@/components/access/rule-editor"
import { RuleRow } from "@/components/access/rule-row"
import { RuleSheet } from "@/components/access/rule-sheet"

export type RuleErrors = Record<number, RuleFieldErrors>

export type RuleEditing = { index: number | null; rule: AccessRule }

/**
 * The ordered rule list. The toolbar above owns "Add rule", so this section
 * only draws the caption, the rows and the editor sheet. Editing can be
 * controlled by the page (the toolbar button opens the same sheet).
 */
export function AccessRules({
  rules,
  subjects,
  networkId,
  canEdit,
  busy,
  errors,
  generalError,
  highlightIndex,
  editing,
  onEditingChange,
  onChangeRule,
  onSaveRule,
  onDeleteRule,
  onUndoDelete,
  onMoveRule,
  onReorderRule,
  onDuplicateRule,
  onCreateRule,
}: {
  rules: AccessRule[]
  subjects: AccessSubjects
  networkId: string
  canEdit: boolean
  busy: boolean
  errors: RuleErrors
  generalError?: string
  highlightIndex?: number | null
  editing?: RuleEditing | null
  onEditingChange?: (editing: RuleEditing | null) => void
  onChangeRule: (index: number, patch: Partial<AccessRule>) => void
  onSaveRule: (index: number, rule: AccessRule) => void
  onDeleteRule: (index: number) => void
  onUndoDelete: (index: number, rule: AccessRule) => void
  onMoveRule: (index: number, direction: -1 | 1) => void
  onReorderRule: (from: number, to: number) => void
  onDuplicateRule: (index: number) => void
  onCreateRule: (rule: AccessRule) => void
}) {
  const { t } = useTranslation()
  const [localEditing, setLocalEditing] = useState<RuleEditing | null>(null)
  const dragIndex = useRef<number | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const active = editing === undefined ? localEditing : editing
  const setActive = onEditingChange ?? setLocalEditing

  useEffect(() => {
    if (highlightIndex === null || highlightIndex === undefined) return
    const row = listRef.current?.querySelector<HTMLElement>(
      '[data-highlighted="true"]'
    )
    row?.scrollIntoView?.({ block: "nearest" })
  }, [highlightIndex])

  const removeRule = (index: number) => {
    const rule = rules[index]
    if (!rule) return
    onDeleteRule(index)
    toast.success(t("accessA.rules.deleted"), {
      action: {
        label: t("common.undo"),
        onClick: () => onUndoDelete(index, rule),
      },
    })
  }

  return (
    <section className="flex min-w-0 flex-col gap-2" data-testid="rules-card">
      <h2 className="px-1 text-[13px] leading-[18px] font-semibold text-fg-2">
        {t("accessRedesign.rules.title")}
      </h2>
      <div className="min-w-0 rounded-xl bg-card shadow-sm ring-1 ring-line">
        {generalError ? (
          <p
            aria-live="assertive"
            className="border-b border-err-line bg-err-soft px-3 py-2 text-[12.5px] leading-[18px] text-err"
            role="alert"
          >
            {generalError}
          </p>
        ) : null}

        <div
          className="min-w-0 divide-y divide-line"
          ref={listRef}
        >
          {rules.length === 0 ? (
            <p className="px-3 py-3 text-sm text-fg-3">
              {t("accessRedesign.rules.empty")}
            </p>
          ) : null}
          {rules.map((rule, index) => (
            <RuleRow
              busy={busy}
              canEdit={canEdit}
              canMoveDown={index < rules.length - 1}
              canMoveUp={index > 0}
              error={
                errors[index]
                  ? Object.values(errors[index]!).find(Boolean)
                  : undefined
              }
              highlighted={highlightIndex === index}
              index={index}
              key={index}
              onDelete={() => removeRule(index)}
              onDragStart={() => {
                dragIndex.current = index
              }}
              onDrop={() => {
                const from = dragIndex.current
                dragIndex.current = null
                if (from !== null && from !== index) onReorderRule(from, index)
              }}
              onDuplicate={() => onDuplicateRule(index)}
              onMove={(direction) => onMoveRule(index, direction)}
              onOpen={() => setActive({ index, rule })}
              onToggle={(enabled) => onChangeRule(index, { enabled })}
              rule={rule}
              subjects={subjects}
            />
          ))}
        </div>
      </div>

      {active ? (
        <RuleSheet
          busy={busy}
          canEdit={canEdit}
          errors={active.index !== null ? errors[active.index] : undefined}
          index={active.index}
          networkId={networkId}
          onOpenChange={(open) => {
            if (!open) setActive(null)
          }}
          onSave={(rule) => {
            if (active.index === null) onCreateRule(rule)
            else onSaveRule(active.index, rule)
            setActive(null)
          }}
          open
          rule={active.rule}
          subjects={subjects}
        />
      ) : null}
    </section>
  )
}
