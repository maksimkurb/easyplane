import { useState } from "react"
import { useTranslation } from "react-i18next"

import { answerLanAccess } from "@/api/generated/easyplane"
import type { GetLanAccess200DevicesItem } from "@/api/generated/model"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { useSharingAction } from "@/hooks/use-network-sharing"

/**
 * Devices connected before home networks became visible by default keep what
 * they had until an admin answers here. New devices never appear in it.
 */
export function LanAccessDialog({
  networkId,
  devices,
  asked,
  open,
  onOpenChange,
}: {
  networkId: string
  /** Devices that do not see home networks yet. */
  devices: GetLanAccess200DevicesItem[]
  asked: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useTranslation()
  const { run, busy } = useSharingAction(networkId)
  const [draft, setDraft] = useState<Set<string> | null>(null)
  const chosen =
    draft ??
    new Set(
      devices.filter((entry) => !entry.sameAddresses).map((entry) => entry.deviceId)
    )
  const answer = async (deviceIds: string[]) => {
    const ok = await run(
      () => answerLanAccess(networkId, { deviceIds }),
      deviceIds.length > 0 ? t("devicePage.saved") : undefined
    )
    if (ok) {
      setDraft(null)
      onOpenChange(false)
    }
  }
  const ids = devices.map((entry) => entry.deviceId).filter((id) => chosen.has(id))

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("devicePage.lan.accessTitle")}</DialogTitle>
          <DialogDescription>{t("devicePage.lan.accessText")}</DialogDescription>
        </DialogHeader>
        <ul className="divide-y divide-line rounded-xl ring-1 ring-line">
          {devices.map((entry) => (
            <li key={entry.deviceId}>
              <label className="flex min-h-12 cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-surface-2/60">
                <Checkbox
                  aria-label={entry.name}
                  checked={chosen.has(entry.deviceId)}
                  onCheckedChange={(checked) => {
                    const next = new Set(chosen)
                    if (checked) next.add(entry.deviceId)
                    else next.delete(entry.deviceId)
                    setDraft(next)
                  }}
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] font-medium">{entry.name}</span>
                  {entry.sameAddresses ? (
                    <span className="block text-[13px] text-pretty text-warn">
                      {t("devicePage.lan.same")}
                    </span>
                  ) : null}
                </span>
              </label>
            </li>
          ))}
        </ul>
        <p className="text-[13px] text-pretty text-fg-3">
          {t("devicePage.lan.accessNote")}
        </p>
        <DialogFooter>
          <Button
            disabled={busy}
            onClick={() => (asked ? onOpenChange(false) : void answer([]))}
            type="button"
            variant="outline"
          >
            {t("devicePage.lan.notNow")}
          </Button>
          <Button
            disabled={busy || ids.length === 0}
            onClick={() => void answer(ids)}
            type="button"
          >
            {t("devicePage.lan.showTo", { count: ids.length })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
