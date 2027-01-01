import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"

/**
 * One setting inside an `InsetSection`: what it gives on the left, the control
 * on the right. With `stack` the control goes under the text on phones, for
 * rows with a wide field or two buttons.
 */
export function SettingLine({
  title,
  detail,
  icon,
  children,
  htmlFor,
  stack = false,
  muted = false,
  indent = false,
}: {
  title: ReactNode
  detail?: ReactNode
  icon?: ReactNode
  children?: ReactNode
  htmlFor?: string
  stack?: boolean
  /** Unavailable right now; the reason belongs into `detail` or the next row. */
  muted?: boolean
  indent?: boolean
}) {
  return (
    <div
      className={cn(
        "flex min-h-14 min-w-0 items-center gap-x-4 gap-y-3 px-4 py-3 sm:px-5",
        stack && "max-sm:flex-col max-sm:items-stretch",
        indent && "pl-8 sm:pl-10"
      )}
    >
      {icon ? (
        <span className="grid size-9 flex-none place-items-center rounded-[9px] bg-surface-2 text-fg-2 ring-1 ring-line [&_svg]:size-4">
          {icon}
        </span>
      ) : null}
      <div className="min-w-0 flex-1">
        <p className={cn("text-[13.5px] font-medium", muted && "text-fg-2")}>
          {htmlFor ? <label htmlFor={htmlFor}>{title}</label> : title}
        </p>
        {detail ? (
          <div className="mt-0.5 text-[13px] text-pretty text-fg-3">
            {detail}
          </div>
        ) : null}
      </div>
      {children}
    </div>
  )
}

/**
 * An on/off setting. People who may not change it see its value, never a
 * disabled switch.
 */
export function SettingSwitch({
  title,
  detail,
  icon,
  checked,
  canChange,
  disabled,
  onChange,
}: {
  title: string
  detail?: ReactNode
  icon?: ReactNode
  checked: boolean
  canChange: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}) {
  const { t } = useTranslation()
  return (
    <SettingLine detail={detail} icon={icon} muted={disabled} title={title}>
      {canChange ? (
        <Switch
          aria-label={title}
          checked={checked}
          disabled={disabled}
          onCheckedChange={onChange}
        />
      ) : (
        <span className="flex-none text-[13px] text-fg-2">
          {checked ? t("networkUi.on") : t("networkUi.off")}
        </span>
      )}
    </SettingLine>
  )
}

/**
 * Sticky bar for a section's text fields. It appears only while the form is
 * dirty so there is exactly one save model per section.
 */
export function UnsavedChangesBar({
  show,
  saving,
  disabled,
  onSave,
  onDiscard,
}: {
  show: boolean
  saving?: boolean
  disabled?: boolean
  onSave: () => void
  onDiscard: () => void
}) {
  const { t } = useTranslation()
  if (!show) return null

  return (
    <div
      aria-live="polite"
      className="sticky bottom-3 z-20 mx-3 mb-3 flex flex-wrap items-center gap-2 rounded-xl bg-card px-3 py-2.5 shadow-lg ring-1 ring-line sm:mx-4 sm:px-4"
      role="status"
    >
      <span className="mr-auto inline-flex items-center gap-2 text-[13px] font-medium">
        <span aria-hidden="true" className="size-2 rounded-full bg-warn" />
        {t("settings.unsaved")}
      </span>
      <Button onClick={onDiscard} size="sm" type="button" variant="ghost">
        {t("settings.discard")}
      </Button>
      <Button
        disabled={saving || disabled}
        onClick={onSave}
        size="sm"
        type="button"
      >
        {saving ? t("common.loading") : t("settings.saveChanges")}
      </Button>
    </div>
  )
}
