import type { ReactNode } from "react"
import { ChevronRightIcon } from "lucide-react"

import { cn } from "@/lib/utils"

/**
 * Grouped inset list used on the device page: one caption above one bordered
 * surface. Rows are separated by hairlines, never by their own cards, so a
 * group reads as one answer instead of a stack of unrelated boxes.
 */
export function InsetSection({
  title,
  children,
  className,
  id,
}: {
  title?: string
  children: ReactNode
  className?: string
  id?: string
}) {
  return (
    <section className={cn("min-w-0", className)} id={id}>
      {title ? (
        <h2 className="mb-2 px-1 text-[13px] font-semibold text-fg-3">
          {title}
        </h2>
      ) : null}
      <div className="divide-y divide-line overflow-hidden rounded-xl bg-card shadow-sm ring-1 ring-line">
        {children}
      </div>
    </section>
  )
}

export function InsetRow({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        "flex min-h-12 min-w-0 items-center gap-3 px-4 py-2.5 sm:px-5",
        className
      )}
    >
      {children}
    </div>
  )
}

/** The one arrow of every row that opens something. */
export function RowArrow({ expanded = false }: { expanded?: boolean }) {
  return (
    <ChevronRightIcon
      aria-hidden="true"
      className={cn(
        "size-4 flex-none text-fg-3 transition-transform",
        expanded && "rotate-90"
      )}
    />
  )
}

/** A whole row that opens something; the chevron is the only affordance. */
export function InsetButtonRow({
  children,
  onClick,
  expanded,
  className,
  ariaLabel,
}: {
  children: ReactNode
  onClick: () => void
  expanded?: boolean
  className?: string
  ariaLabel?: string
}) {
  return (
    <button
      aria-expanded={expanded}
      aria-label={ariaLabel}
      className={cn(
        "flex min-h-12 w-full min-w-0 cursor-pointer items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-surface-2/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none sm:px-5",
        className
      )}
      onClick={onClick}
      type="button"
    >
      {children}
      <RowArrow expanded={expanded} />
    </button>
  )
}

/** One outcome: what it does, one line about the consequence, one control. */
export function InsetSetting({
  label,
  hint,
  children,
  nested,
  muted,
}: {
  label: ReactNode
  hint?: ReactNode
  children?: ReactNode
  /** A question that only exists while the row above is on. */
  nested?: boolean
  muted?: boolean
}) {
  return (
    <InsetRow className={cn("flex-wrap sm:flex-nowrap", nested && "pl-8 sm:pl-10")}>
      <div className="min-w-0 flex-1 basis-40">
        <p className={cn("text-[13.5px] font-medium", muted && "text-fg-3")}>
          {label}
        </p>
        {hint ? (
          <p className="mt-0.5 text-[13px] text-pretty break-words text-fg-3">
            {hint}
          </p>
        ) : null}
      </div>
      {children}
    </InsetRow>
  )
}

/** Label on the left, current value and a chevron on the right. */
export function InsetValueRow({
  label,
  value,
  onClick,
  nested,
}: {
  label: string
  value: string
  onClick: () => void
  nested?: boolean
}) {
  return (
    <InsetButtonRow className={nested ? "pl-8 sm:pl-10" : undefined} onClick={onClick}>
      <span className="flex-none text-[13.5px] font-medium">{label}</span>
      <span className="min-w-0 flex-1 truncate text-right text-[13.5px] text-fg-2">
        {value}
      </span>
    </InsetButtonRow>
  )
}
