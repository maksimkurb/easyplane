import { useEffect } from "react"
import { useTranslation } from "react-i18next"
import { ExternalLinkIcon, LoaderCircleIcon } from "lucide-react"

import type { GetDevice200 } from "@/api/generated/model"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { shortVersion, versionSummary } from "@/lib/client-version"
import { deviceKind } from "@/lib/device-presentation"
import { deviceDisplayName } from "@/lib/device-status"
import { manualStep } from "@/lib/internet-exit"

const RELEASES = "https://github.com/EasyTier/EasyTier/releases"

/**
 * The panel has no update command of its own, so it says where the new version
 * is and waits: the device reports its version by itself.
 */
export function UpdateDialog({
  device,
  open,
  onOpenChange,
}: {
  device: GetDevice200
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useTranslation()
  const summary = versionSummary(device)
  const current = summary.state === "current"
  useEffect(() => {
    if (open && current) onOpenChange(false)
  }, [open, current, onOpenChange])

  const system =
    deviceKind(device.os) === "phone"
      ? "phone"
      : manualStep(device.os) === "openwrt"
        ? "openwrt"
        : manualStep(device.os) === "linux"
          ? "linux"
          : "desktop"
  const needed = summary.needed ?? summary.later.at(-1)?.version

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>
            {t("devicePage.update.title", { device: deviceDisplayName(device) })}
          </DialogTitle>
          <DialogDescription>
            {summary.state === "unknown"
              ? t("devicePage.update.unknown", { needed })
              : t("devicePage.update.text", {
                  current: shortVersion(device.easytierVersion),
                  needed,
                })}
          </DialogDescription>
        </DialogHeader>
        <p className="text-[13.5px] text-pretty">
          {t(`devicePage.update.steps.${system}`)}
        </p>
        <a
          className="inline-flex min-h-11 items-center gap-1.5 self-start text-[13.5px] font-medium text-brand-text hover:underline"
          href={RELEASES}
          rel="noreferrer"
          target="_blank"
        >
          {t("devicePage.update.releases")}
          <ExternalLinkIcon aria-hidden="true" className="size-3.5" />
        </a>
        <div className="flex items-start gap-3 rounded-lg bg-surface-2 px-3 py-2.5" role="status">
          <LoaderCircleIcon
            aria-hidden="true"
            className="mt-0.5 size-4 flex-none text-fg-3 motion-safe:animate-spin"
          />
          <div>
            <p className="text-[13.5px] font-medium">{t("devicePage.update.waiting")}</p>
            <p className="text-[13px] text-pretty text-fg-3">
              {t("devicePage.update.waitingText")}
            </p>
          </div>
        </div>
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)} type="button" variant="outline">
            {t("common.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
