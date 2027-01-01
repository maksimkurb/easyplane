import { useTranslation } from "react-i18next"
import { ServerIcon } from "lucide-react"

import type { GetNetwork200 } from "@/api/generated/model"
import { useAuth } from "@/auth/auth-context"
import { InsetSection } from "@/components/device/device-inset"
import {
  SettingLine,
  SettingSwitch,
} from "@/components/network/settings-layout"
import { useEasyplaneServer } from "@/hooks/use-easyplane-server"

/** The EasyPlane server as one of the places where devices find each other. */
export function NetworkRendezvousCard({ network }: { network: GetNetwork200 }) {
  const { t } = useTranslation()
  const { isAdmin } = useAuth()
  const server = useEasyplaneServer(network)
  const info = network.rendezvous

  if (!info.configured) {
    return (
      <SettingLine
        detail={t("networkUi.server.notRunning")}
        icon={<ServerIcon aria-hidden="true" />}
        muted
        title={t("networkUi.server.title")}
      />
    )
  }
  // Taking the node's key is refused while the backup path is on.
  const backupFirst = network.derp.enabled && info.secretMatches !== true
  return (
    <>
      <SettingSwitch
        canChange={isAdmin}
        checked={info.useBundled}
        detail={
          info.useBundled && info.secretMatches === false
            ? t("networkUi.server.otherKey")
            : backupFirst
              ? t("networkUi.server.backupFirst")
              : network.derp.enabled
                ? t("networkUi.server.replacesBackup")
                : t("networkUi.server.detail")
        }
        disabled={server.pending || backupFirst}
        icon={<ServerIcon aria-hidden="true" />}
        onChange={(checked) => (checked ? server.turnOn() : server.turnOff())}
        title={t("networkUi.server.title")}
      />
      {server.dialog}
    </>
  )
}

/** What the node is set up to do; read-only, for experts. */
export function RendezvousDetails({ network }: { network: GetNetwork200 }) {
  const { t } = useTranslation()
  const info = network.rendezvous
  if (!info.configured) return null
  const rows: Array<[string, string]> = [
    [t("rendezvous.endpoints"), info.endpoints.join(", ") || t("common.none")],
    [
      t("rendezvous.relayData"),
      info.relayData ? t("rendezvous.relayOn") : t("rendezvous.relayOff"),
    ],
    [
      t("rendezvous.privateMode"),
      info.privateMode ? t("rendezvous.privateOn") : t("rendezvous.privateOff"),
    ],
    [
      t("rendezvous.secretMatch"),
      info.secretMatches === true
        ? t("rendezvous.secretMatches")
        : info.secretMatches === false
          ? t("rendezvous.secretDiffers")
          : t("rendezvous.secretUnknown"),
    ],
    ...(info.networkName
      ? [[t("rendezvous.nodeNetwork"), info.networkName] as [string, string]]
      : []),
  ]
  return (
    <InsetSection title={t("networkUi.server.title")}>
      {rows.map(([title, value]) => (
        <SettingLine key={title} stack title={title}>
          <span className="min-w-0 text-[13px] break-all text-fg-2 sm:max-w-[60%] sm:text-right">
            {value}
          </span>
        </SettingLine>
      ))}
    </InsetSection>
  )
}
