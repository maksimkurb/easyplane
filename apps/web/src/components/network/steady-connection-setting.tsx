import { useTranslation } from "react-i18next"

import { useGetNetworkTopology } from "@/api/generated/easyplane"
import type { GetNetwork200, ListDevices200Item } from "@/api/generated/model"
import { useAuth } from "@/auth/auth-context"
import { SettingLine, SettingSwitch } from "@/components/network/settings-layout"
import { useNetworkPatch } from "@/hooks/use-network-patch"
import { missingCapability } from "@/lib/client-version"
import { deviceDisplayName } from "@/lib/device-status"

/** Below this a link works fine and the extra traffic buys nothing. */
const NOTICEABLE_LOSS = 3

/**
 * One switch for everything that helps on a lossy link. Devices that are too
 * old keep the connection they have, so nothing blocks the switch.
 */
export function SteadyConnectionSetting({
  network,
  devices,
}: {
  network: GetNetwork200
  devices: ListDevices200Item[]
}) {
  const { t, i18n } = useTranslation()
  const { isAdmin } = useAuth()
  const { apply, pending } = useNetworkPatch(network.id)
  const topology = useGetNetworkTopology(network.id, undefined, {
    query: { enabled: !network.steadyConnection },
  }).data?.data

  const approved = devices.filter((device) => device.state === "approved")
  const older = approved.filter((device) =>
    missingCapability(device, "steadyConnection")
  )
  const able = new Map(
    approved
      .filter((device) => !older.includes(device))
      .map((device) => [device.id, deviceDisplayName(device)])
  )
  const version =
    network.capabilities.find((entry) => entry.feature === "steadyConnection")
      ?.requiredVersion ?? ""
  const nobody = approved.length > 0 && able.size === 0
  const names = new Map(
    topology?.nodes.map((node) => [node.id, able.get(node.deviceId ?? "")])
  )
  const worst = (topology?.links ?? [])
    .flatMap((link) => {
      const from = names.get(link.source)
      const to = names.get(link.target)
      const percent = link.lossPercent ?? 0
      return from && to && link.kind === "direct" && percent >= NOTICEABLE_LOSS
        ? [{ from, to, percent: Math.round(percent) }]
        : []
    })
    .sort((a, b) => b.percent - a.percent)[0]

  return (
    <>
      <SettingSwitch
        canChange={isAdmin}
        checked={network.steadyConnection}
        detail={
          <>
            {t("extras.steady.detail")}
            {worst && !network.steadyConnection
              ? ` ${t("extras.steady.helps", worst)}`
              : null}
          </>
        }
        disabled={pending || (nobody && !network.steadyConnection)}
        onChange={(steadyConnection) =>
          apply({ steadyConnection }, { steadyConnection: !steadyConnection })
        }
        title={t("extras.steady.title")}
      />
      {nobody ? (
        <SettingLine indent title={t("extras.steady.nobody", { version })} />
      ) : older.length > 0 ? (
        <SettingLine
          detail={t("extras.steady.olderText", { version })}
          indent
          title={t("extras.steady.older", {
            list: new Intl.ListFormat(i18n.language).format(
              older.map(deviceDisplayName)
            ),
          })}
        />
      ) : null}
      {network.steadyConnection ? (
        <SettingLine
          detail={t("extras.steady.sourceText")}
          indent
          title={t("extras.steady.source")}
        />
      ) : null}
    </>
  )
}
