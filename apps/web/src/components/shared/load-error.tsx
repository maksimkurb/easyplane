import { useTranslation } from "react-i18next"
import { AlertTriangleIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

/**
 * A failed load, never shown as an empty list: an error with Retry in place of
 * the content that could not be loaded.
 */
export function LoadError({
  onRetry,
  pending = false,
  message,
  className,
}: {
  onRetry: () => void
  pending?: boolean
  message?: string
  className?: string
}) {
  const { t } = useTranslation()
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-err-soft px-4 py-3 text-sm ring-1 ring-err-line",
        className
      )}
      role="alert"
    >
      <AlertTriangleIcon
        aria-hidden="true"
        className="size-4 flex-none text-err"
      />
      <span className="min-w-0 flex-1">{message ?? t("common.loadError")}</span>
      <Button
        className="flex-none"
        disabled={pending}
        onClick={onRetry}
        size="sm"
        variant="outline"
      >
        {t("common.retry")}
      </Button>
    </div>
  )
}
