import { useTranslation } from "react-i18next"

import type { GetDevice200 } from "@/api/generated/model"
import { InsetRow, InsetSection } from "@/components/device/device-inset"
import { deviceOsSummary, dnsFqdn } from "@/lib/device-presentation"

/** The three facts a phone screen shows without opening Details. */
export function DeviceNetworkFacts({
  device,
  className,
}: {
  device: GetDevice200
  className?: string
}) {
  const { t } = useTranslation()
  const name =
    dnsFqdn(device.magicDnsName, null) ||
    dnsFqdn(device.dnsName ?? device.hostname, device.magicDnsZone)

  return (
    <InsetSection className={className} title={t("redesign.device.networkFacts")}>
      <Fact label={t("redesign.device.addressShort")} value={device.virtualIpv4} />
      <Fact label={t("redesign.device.nameShort")} value={name} />
      <Fact
        label={t("redesign.device.systemShort")}
        mono={false}
        value={deviceOsSummary(device.os)}
      />
    </InsetSection>
  )
}

function Fact({
  label,
  value,
  mono = true,
}: {
  label: string
  value: string | null
  mono?: boolean
}) {
  return (
    <InsetRow>
      <span className="w-24 flex-none text-[13px] text-fg-3">{label}</span>
      <span
        className={`min-w-0 text-[13.5px] break-all ${mono ? "font-mono text-[13px]" : ""}`}
      >
        {value || "—"}
      </span>
    </InsetRow>
  )
}
