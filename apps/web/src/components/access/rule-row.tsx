import { useTranslation } from "react-i18next"
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CopyIcon,
  GripVerticalIcon,
  MoreHorizontalIcon,
  PencilIcon,
  Trash2Icon,
} from "lucide-react"

import type { AccessRule, AccessSubjects } from "@/lib/access-policy"
import { buildRuleSentence } from "@/lib/access-sentence"
import { Switch } from "@/components/ui/switch"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { SubjectTokenView } from "@/components/access/access-chips"
import { cn } from "@/lib/utils"

/**
 * The row is one big button whose accessible name must contain every visible
 * fragment in reading order: heading, sentence, CIDR detail, any error. The
 * purpose ("Edit rule N") goes last so the name still starts with the visible
 * heading.
 */
function ruleVisibleName(
  sentence: ReturnType<typeof buildRuleSentence>,
  label: string,
  error: string | undefined
): string {
  return [
    sentence.title,
    sentence.text,
    sentence.detail,
    error ?? null,
    label,
  ]
    .filter(Boolean)
    .join(" ")
}

/**
 * One rule in the ordered list, in two calm lines:
 * `Title  ● Allow`
 * `source → destination · TCP 445, 548`
 *
 * The row chrome is deliberately quiet: the drag handle appears on hover or
 * keyboard focus (always on touch), the order number is gone, and a disabled
 * rule is simply dimmed with its switch off.
 */
export function RuleRow({
  rule,
  index,
  subjects,
  canEdit,
  busy,
  highlighted = false,
  error,
  canMoveUp,
  canMoveDown,
  onOpen,
  onToggle,
  onDuplicate,
  onDelete,
  onMove,
  onDragStart,
  onDrop,
}: {
  rule: AccessRule
  index: number
  subjects: AccessSubjects
  canEdit: boolean
  busy: boolean
  highlighted?: boolean
  error?: string
  canMoveUp: boolean
  canMoveDown: boolean
  onOpen: () => void
  onToggle: (enabled: boolean) => void
  onDuplicate: () => void
  onDelete: () => void
  onMove: (direction: -1 | 1) => void
  onDragStart: () => void
  onDrop: () => void
}) {
  const { t } = useTranslation()
  const sentence = buildRuleSentence(rule, subjects, t)
  const name = sentence.title
  const purpose = t("accessA.rules.edit", { rule: index + 1 })
  const visibleName = ruleVisibleName(sentence, purpose, error)
  const dimmed = rule.enabled === false

  return (
    <div
      className={cn(
        "group/rule relative grid min-h-[52px] min-w-0 grid-cols-[18px_minmax(0,1fr)_auto] items-center gap-x-1 px-1 py-1.5 max-sm:min-h-14",
        highlighted && "bg-brand-soft/70 shadow-[inset_3px_0_0_var(--brand)]"
      )}
      data-disabled={dimmed ? "true" : undefined}
      data-highlighted={highlighted ? "true" : undefined}
      data-testid={`rule-row-${index}`}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault()
        onDrop()
      }}
    >
      <button
        aria-label={t("accessA.rules.drag", { rule: index + 1 })}
        className="grid size-6 cursor-grab place-items-center rounded-md text-fg-3 opacity-0 transition-opacity group-hover/rule:opacity-100 group-focus-within/rule:opacity-100 hover:bg-surface-2 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none active:cursor-grabbing disabled:cursor-default [@media(pointer:coarse)]:opacity-100"
        disabled={!canEdit}
        draggable={canEdit}
        onDragStart={(event) => {
          event.dataTransfer.effectAllowed = "move"
          onDragStart()
        }}
        onKeyDown={(event) => {
          if (!event.altKey) return
          if (event.key === "ArrowUp") {
            event.preventDefault()
            onMove(-1)
          }
          if (event.key === "ArrowDown") {
            event.preventDefault()
            onMove(1)
          }
        }}
        type="button"
      >
        <GripVerticalIcon aria-hidden="true" className="size-4" />
      </button>

      <button
        aria-label={visibleName}
        className={cn(
          "flex min-w-0 cursor-pointer flex-col gap-0.5 py-1 text-left focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none",
          dimmed && "opacity-60"
        )}
        data-testid={`rule-open-${index}`}
        onClick={onOpen}
        type="button"
      >
        {sentence.title ? (
          <span className="line-clamp-2 min-w-0 text-[14px] leading-[19px] font-semibold [overflow-wrap:anywhere]">
            {sentence.title}
          </span>
        ) : null}
        {/* Wraps instead of truncating: a cut destination makes the rule
            unreadable, especially on a phone. */}
        <span
          className={cn(
            "min-w-0 [overflow-wrap:anywhere]",
            sentence.title
              ? "text-[13px] leading-[18px] text-fg-2"
              : "text-[14.5px] leading-[20px] font-medium"
          )}
        >
          {sentence.parts.map((part, partIndex) =>
            part.type === "text" ? (
              <span key={partIndex}>{part.text}</span>
            ) : (
              <SubjectTokenView
                chip={part.chip}
                className="align-baseline text-[13px]"
                key={`${part.type}-${part.subject}-${partIndex}`}
              />
            )
          )}
        </span>
        {sentence.detail ? (
          <span className="min-w-0 font-mono text-[12px] leading-[17px] text-fg-3 [overflow-wrap:anywhere]">
            {sentence.detail}
          </span>
        ) : null}

        {error ? (
          <span
            aria-live="polite"
            className="text-[12px] leading-[18px] text-err"
          >
            {error}
          </span>
        ) : null}
      </button>

      <span
        className={cn(
          "flex flex-none items-center gap-0.5 sm:gap-1",
          dimmed && "opacity-60"
        )}
      >
        <Switch
          aria-label={
            name
              ? `${t("accessA.rules.enabled")}: ${name}`
              : `${t("accessA.rules.enabled")}, ${t("accessA.rules.edit", { rule: index + 1 })}`
          }
          checked={rule.enabled}
          disabled={!canEdit || busy}
          onCheckedChange={onToggle}
          size="sm"
        />

        {canEdit ? (
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label={
                name
                  ? t("accessA.rules.actionsNamed", { name })
                  : t("accessA.rules.actions", { rule: index + 1 })
              }
              className="grid size-7 cursor-pointer place-items-center rounded-lg text-fg-3 outline-none hover:bg-surface-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 max-sm:size-11"
              disabled={busy}
              data-testid={`rule-menu-${index}`}
            >
              <MoreHorizontalIcon aria-hidden="true" className="size-[18px]" />
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onClick={onOpen}>
                <PencilIcon aria-hidden="true" />
                {t("accessA.rules.editAction")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onDuplicate}>
                <CopyIcon aria-hidden="true" />
                {t("accessA.rules.duplicate")}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!canMoveUp}
                onClick={() => onMove(-1)}
              >
                <ArrowUpIcon aria-hidden="true" />
                {t("accessA.rules.moveUp")}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!canMoveDown}
                onClick={() => onMove(1)}
              >
                <ArrowDownIcon aria-hidden="true" />
                {t("accessA.rules.moveDown")}
              </DropdownMenuItem>
              <DropdownMenuItem destructive onClick={onDelete}>
                <Trash2Icon aria-hidden="true" />
                {t("accessA.rules.delete")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </span>
    </div>
  )
}
