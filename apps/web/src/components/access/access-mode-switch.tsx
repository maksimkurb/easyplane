import { useState } from "react"

import { useTranslation } from "react-i18next"

import type { AccessMode } from "@/lib/access-policy"
import { Segmented } from "@/components/ui/segmented"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"

export type EnforcementMode = "open" | "rules"

function cardMode(value: AccessMode): EnforcementMode {
  return value === "open" ? "open" : "rules"
}

/**
 * The policy MODE: is traffic filtered at all? This is deliberately separate
 * from the editing view (form or JSON). Switching it changes connectivity, so
 * the confirmation defaults to Cancel.
 */
export function AccessModeSwitch({
  value,
  onChange,
  disabled = false,
}: {
  value: AccessMode
  onChange: (mode: EnforcementMode) => void
  disabled?: boolean
}) {
  const { t } = useTranslation()
  const current = cardMode(value)
  const [pending, setPending] = useState<EnforcementMode | null>(null)

  const pick = (next: EnforcementMode) => {
    if (next === current) return
    // Both rules and JSON enforce the same ACL; only crossing open <-> filtered
    // changes what devices can reach, so only that asks for confirmation.
    if (current === "open" || next === "open") {
      setPending(next)
      return
    }
    onChange(next)
  }

  return (
    <>
      <div className="flex min-w-0" data-testid="access-mode-switch">
        <Segmented
          className="[&>button]:h-8 max-sm:[&>button]:h-11"
          label={t("accessRedesign.mode.label")}
          onValueChange={pick}
          options={[
            {
              value: "open" as const,
              label: t("accessRedesign.mode.open"),
              disabled,
            },
            {
              value: "rules" as const,
              label: t("accessRedesign.mode.rules"),
              disabled,
            },
          ]}
          value={current}
        />
      </div>

      <ModeChangeDialog
        onConfirm={() => {
          if (pending) onChange(pending)
          setPending(null)
        }}
        onOpenChange={(open) => {
          if (!open) setPending(null)
        }}
        open={pending !== null}
        target={pending ?? "rules"}
      />
    </>
  )
}

/**
 * Shared confirmation for any transition that changes enforcement (including
 * the "Edit as JSON" shortcut from Open). Cancel is first and focused.
 */
export function ModeChangeDialog({
  open,
  target,
  onOpenChange,
  onConfirm,
}: {
  open: boolean
  target: EnforcementMode
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
}) {
  const { t } = useTranslation()
  const toOpen = target === "open"
  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>
            {toOpen
              ? t("accessA.mode.confirmOpenTitle")
              : t("accessA.mode.confirmRulesTitle")}
          </DialogTitle>
          <DialogDescription>
            {toOpen
              ? t("accessA.mode.confirmOpenBody")
              : t("accessA.mode.confirmRulesBody")}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            autoFocus
            onClick={() => onOpenChange(false)}
            type="button"
            variant="outline"
          >
            {t("common.cancel")}
          </Button>
          <Button onClick={onConfirm} type="button">
            {toOpen
              ? t("accessA.mode.confirmOpenAction")
              : t("accessA.mode.confirmRulesAction")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
