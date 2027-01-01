import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Button } from "@/components/ui/button"

/** One request that waits for an answer: who asks, what for, yes or no. */
export function DecisionRow({
  icon,
  title,
  detail,
  name,
  canDecide,
  pending,
  onAccept,
  onDecline,
}: {
  icon: ReactNode
  title: ReactNode
  detail: ReactNode
  /** Device the buttons are about, for screen readers. */
  name: string
  canDecide: boolean
  pending: boolean
  onAccept: () => void
  onDecline: () => void
}) {
  const { t } = useTranslation()
  return (
    <div className="flex min-w-0 gap-3.5 px-4 py-3.5 max-sm:flex-col sm:items-center sm:px-5">
      <div className="flex min-w-0 flex-1 items-start gap-3.5 sm:items-center">
        <span className="grid size-9 flex-none place-items-center rounded-[9px] bg-surface-2 text-fg-2 ring-1 ring-line [&_svg]:size-4">
          {icon}
        </span>
        <div className="min-w-0">
          <p className="font-medium break-words">{title}</p>
          <p className="mt-0.5 text-[13px] text-pretty text-fg-3">{detail}</p>
        </div>
      </div>
      {canDecide ? (
        <div className="grid flex-none grid-cols-2 gap-2 sm:flex">
          <Button
            aria-label={t("networkUi.decisions.declineNamed", { name })}
            disabled={pending}
            onClick={onDecline}
            size="sm"
            variant="outline"
          >
            {t("networkUi.decisions.decline")}
          </Button>
          <Button
            aria-label={t("networkUi.decisions.acceptNamed", { name })}
            disabled={pending}
            onClick={onAccept}
            size="sm"
          >
            {t("networkUi.decisions.accept")}
          </Button>
        </div>
      ) : (
        <p className="flex-none text-[13px] text-fg-3">
          {t("networkUi.decisions.adminDecides")}
        </p>
      )}
    </div>
  )
}
