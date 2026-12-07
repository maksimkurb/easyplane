import { useState } from "react"
import { useTranslation } from "react-i18next"

import type {
  GetDevice200,
  ListDeviceRevisions200Item,
} from "@/api/generated/model"
import {
  InsetButtonRow,
  InsetRow,
  InsetSection,
} from "@/components/device/device-inset"
import {
  deviceOsSummary,
  deviceRawOs,
  dnsFqdn,
} from "@/lib/device-presentation"
import { formatDate } from "@/lib/format"

/**
 * Reference data behind one "More" row. The page header answers "is it
 * working"; this answers "which device exactly" without competing with it.
 */
export function DeviceMoreCard({
  device,
  publicIp,
  revisions,
  className,
}: {
  device: GetDevice200
  publicIp: string | null
  revisions: ListDeviceRevisions200Item[]
  className?: string
}) {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState(false)
  const [configOpen, setConfigOpen] = useState(false)
  const latest = revisions[0]
  const magicName =
    dnsFqdn(device.magicDnsName, null) ||
    dnsFqdn(device.dnsName ?? device.hostname, device.magicDnsZone)

  return (
    <InsetSection className={className}>
      <InsetButtonRow
        ariaLabel={t("redesign.device.more")}
        expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="flex-1 text-[13.5px] font-medium">
          {t("redesign.device.more")}
        </span>
      </InsetButtonRow>

      {open ? (
        <>
          <DetailRow
            label={t("redesign.device.address")}
            value={device.virtualIpv4}
          />
          <DetailRow label={t("redesign.device.name")} value={magicName} />
          <DetailRow
            label={t("redesign.device.externalAddress")}
            value={publicIp}
          />
          <DetailRow
            label={t("redesign.device.easytier")}
            value={device.easytierVersion}
          />
          <DetailRow
            label={t("redesign.device.system")}
            value={deviceOsSummary(device.os)}
          />
          <DetailRow
            label={t("redesign.device.rawSystem")}
            value={deviceRawOs(device.os)}
          />
          <InsetRow className="flex-wrap">
            <span className="w-full flex-none text-[13px] text-fg-3 sm:w-44">
              {t("redesign.device.deviceId")}
            </span>
            <span className="min-w-0 overflow-x-auto font-mono text-xs whitespace-nowrap">
              {device.machineId}
            </span>
          </InsetRow>
          <DetailRow
            label={t("redesign.device.added")}
            value={formatDate(device.approvedAt ?? device.createdAt, i18n.language)}
          />

          {latest ? (
            <div className="px-4 py-2.5 sm:px-5">
              <button
                aria-expanded={configOpen}
                className="cursor-pointer text-[13.5px] font-medium text-brand-text hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
                onClick={() => setConfigOpen((value) => !value)}
                type="button"
              >
                {t("redesign.device.config")}
              </button>
              {configOpen ? (
                <pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-surface-2 p-3 text-xs whitespace-pre-wrap">
                  {JSON.stringify(latest.config, null, 2)}
                </pre>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}
    </InsetSection>
  )
}

function DetailRow({
  label,
  value,
}: {
  label: string
  value: string | null | undefined
}) {
  return (
    <InsetRow className="flex-wrap">
      <span className="w-full flex-none text-[13px] text-fg-3 sm:w-44">
        {label}
      </span>
      <span className="min-w-0 font-mono text-xs break-words">
        {value || "—"}
      </span>
    </InsetRow>
  )
}
