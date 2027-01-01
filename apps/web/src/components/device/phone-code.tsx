import { useTranslation } from "react-i18next"
import { QRCodeSVG } from "qrcode.react"
import { DownloadIcon } from "lucide-react"

import { CopyButton } from "@/components/copy-button"
import { WireguardAwgOptions } from "@/components/device/wireguard-awg-options"
import { SettingSwitch } from "@/components/network/settings-layout"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useAwgConfig } from "@/hooks/use-awg-config"
import { downloadTextFile } from "@/lib/awg"
import { errorText } from "@/lib/error-text"

/**
 * The QR code of a phone. It holds a private key and comes from the device the
 * phone connects through, so it is fetched when it is shown and never stored.
 * The choices above it only change the code itself, hence "scan it again".
 */
export function PhoneCode({
  name,
  config,
  loading,
  error,
  onRetry,
  internetVia,
}: {
  name: string
  config: string | null
  loading: boolean
  error: unknown
  onRetry?: () => void
  /** The device the phone connects through, if it shares the internet. */
  internetVia?: string | null
}) {
  const { t } = useTranslation()
  const awg = useAwgConfig(config)
  const shown = awg.value

  if (loading) {
    return (
      <div className="flex flex-col items-center gap-3 py-4">
        <Skeleton className="size-56 rounded-xl" />
        <span className="text-[13px] text-fg-3" role="status">
          {t("wireguard.loadingConfig")}
        </span>
      </div>
    )
  }
  if (!config || !shown) {
    return (
      <div
        className="flex flex-col items-start gap-2 rounded-xl bg-surface-2 px-4 py-3.5 text-[13px] ring-1 ring-line"
        role="alert"
      >
        <p className="text-sm font-medium">{t("wireguard.configUnavailable")}</p>
        <p className="text-fg-2">
          {error ? errorText(t, error) : t("wireguard.configOffline")}
        </p>
        {onRetry ? (
          <Button onClick={onRetry} size="sm" type="button" variant="outline">
            {t("common.retry")}
          </Button>
        ) : null}
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-4">
      {internetVia ? (
        <div className="overflow-hidden rounded-xl ring-1 ring-line">
          <SettingSwitch
            canChange
            checked={awg.fullTunnel}
            detail={t("networkUi.phone.internetText", { name: internetVia })}
            onChange={awg.setFullTunnel}
            title={t("networkUi.phone.internet")}
          />
        </div>
      ) : null}
      <div className="self-center rounded-xl bg-white p-3 ring-1 ring-line">
        <QRCodeSVG
          aria-label={t("wireguard.qrLabel")}
          className="size-52 max-w-full sm:size-56"
          level="M"
          role="img"
          value={shown}
        />
      </div>
      <p className="text-[13px] text-pretty text-fg-3">
        {t("networkUi.phone.secret")}
      </p>
      <details className="rounded-xl ring-1 ring-line">
        <summary className="flex min-h-11 cursor-pointer items-center px-4 text-[13px] font-medium focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none">
          {t("networkUi.sections.experts")}
        </summary>
        <div className="flex flex-col gap-3 border-t border-line p-4">
          <WireguardAwgOptions awg={awg} />
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() => downloadTextFile(`${name}.conf`, shown)}
              size="sm"
              type="button"
              variant="outline"
            >
              <DownloadIcon className="size-4" />
              {t("wireguard.download")}
            </Button>
            <CopyButton value={shown} />
          </div>
        </div>
      </details>
    </div>
  )
}
