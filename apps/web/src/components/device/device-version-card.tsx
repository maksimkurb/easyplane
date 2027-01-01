import { useState } from "react"
import { useTranslation } from "react-i18next"
import { CheckIcon, MinusIcon } from "lucide-react"

import type { GetDevice200 } from "@/api/generated/model"
import { InsetRow, InsetSection } from "@/components/device/device-inset"
import { UpdateDialog } from "@/components/device/update-dialog"
import { Button } from "@/components/ui/button"
import { shortVersion, versionSummary } from "@/lib/client-version"
import { formatDateTimeShort } from "@/lib/format"

/** Only when the version limits something, or when the panel cannot tell. */
export function DeviceVersionCard({
  device,
  className,
}: {
  device: GetDevice200
  className?: string
}) {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState(false)
  const summary = versionSummary(device)
  if (summary.state === "current") return null
  const unknown = summary.state === "unknown"
  const offline = device.online !== "online"

  return (
    <InsetSection className={className} title={t("devicePage.version.title")}>
      <InsetRow className="flex-wrap py-3">
        <div className={unknown ? "w-full" : "min-w-0 flex-1 basis-40"}>
          <p className="text-[13.5px] font-medium">
            {unknown
              ? t("devicePage.version.unknown")
              : `EasyTier ${shortVersion(device.easytierVersion)}`}
          </p>
          <p className="mt-0.5 text-[13px] text-pretty text-fg-3">
            {unknown
              ? t("devicePage.version.unknownText")
              : t("devicePage.version.detected", { version: summary.needed })}
            {!unknown && offline && device.lastSeenAt
              ? ` ${t("devicePage.version.seenAt", {
                  time: formatDateTimeShort(device.lastSeenAt, i18n.language),
                })}`
              : null}
          </p>
        </div>
        <Button
          className="max-sm:h-11"
          onClick={() => setOpen(true)}
          size="sm"
          variant="outline"
        >
          {t("devicePage.version.how")}
        </Button>
      </InsetRow>
      <div className="flex flex-col gap-2 px-4 py-3 text-[13px] sm:px-5">
        <h3 className="text-fg-3">{t("devicePage.version.now")}</h3>
        <p className="flex items-start gap-2.5">
          <CheckIcon aria-hidden="true" className="mt-0.5 size-4 flex-none text-ok" />
          {t("devicePage.version.basics")}
        </p>
        {summary.later.length > 0 ? (
          <>
            <h3 className="mt-1 text-fg-3">
              {unknown
                ? t("devicePage.version.offUntilKnown")
                : t("devicePage.version.later")}
            </h3>
            <ul className="flex flex-col gap-2">
              {summary.later.map((entry) => (
                <li className="flex items-start gap-2.5" key={entry.feature}>
                  <MinusIcon
                    aria-hidden="true"
                    className="mt-0.5 size-4 flex-none text-fg-3"
                  />
                  <span className="min-w-0 flex-1">
                    {t(`devicePage.version.features.${entry.feature}`)}
                  </span>
                  <span className="flex-none text-fg-3">
                    {t("devicePage.version.from", { version: entry.version })}
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
      <UpdateDialog device={device} onOpenChange={setOpen} open={open} />
    </InsetSection>
  )
}
