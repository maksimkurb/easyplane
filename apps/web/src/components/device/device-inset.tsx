import type { ReactNode } from "react"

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
      <span aria-hidden="true" className="flex-none text-lg text-fg-3">
        {expanded ? "⌄" : "›"}
      </span>
    </button>
  )
}
