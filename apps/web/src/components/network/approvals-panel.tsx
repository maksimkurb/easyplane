import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { AlertTriangleIcon } from "lucide-react"

import type {
  ListDevices200Item,
  ListInvites200Item,
  ListNetworkRoutes200RoutesItem,
} from "@/api/generated/model"
import { PendingDeviceRow } from "@/components/layout/pending-device-row"
import { SettingLine } from "@/components/network/settings-layout"
import { PendingRouteApprovalRow } from "@/components/routes/pending-route-approvals"
import { LinkButton } from "@/components/shared/link-button"
import type { NetworkDeviationSummary } from "@/lib/deviations"

/**
 * What waits for a decision in one network: requests from devices and from
 * other people, never the administrator's own actions. Shown above the device
 * list and, per network, on the "Waiting for a decision" page.
 */
export function ApprovalsPanel({
  networkId,
  devices,
  routes,
  invites,
  deviations = [],
  title,
}: {
  networkId: string
  devices: ListDevices200Item[]
  routes: ListNetworkRoutes200RoutesItem[]
  invites: ListInvites200Item[]
  /** Changes made on a device that wait for a decision on its page. */
  deviations?: NetworkDeviationSummary[]
  /** Heading override (the pending page names the network instead). */
  title?: ReactNode
}) {
  const { t } = useTranslation()
  const pendingDevices = devices.filter((device) => device.state === "pending")
  const pendingRoutes = routes.filter((route) => route.state === "pending")
  const count = pendingDevices.length + pendingRoutes.length + deviations.length
  if (count === 0) return null

  const heading = t("networkUi.decisions.title", { count })
  return (
    <section
      aria-label={heading}
      className="mb-6 overflow-hidden rounded-xl bg-card shadow-sm ring-1 ring-warn-line"
    >
      <h2 className="flex min-h-12 items-center gap-2.5 border-b border-warn-line bg-warn-soft px-4 font-semibold text-warn sm:px-5">
        <AlertTriangleIcon aria-hidden="true" className="size-4 flex-none" />
        <span className="min-w-0 truncate">
          {title ? (
            <>
              {title}: {count}
            </>
          ) : (
            heading
          )}
        </span>
      </h2>
      <div className="divide-y divide-line">
        {pendingRoutes.map((route) => (
          <PendingRouteApprovalRow
            key={route.id}
            networkId={networkId}
            route={route}
          />
        ))}
        {pendingDevices.map((device) => (
          <PendingDeviceRow
            device={device}
            inviteLabel={
              invites.find((invite) => invite.id === device.inviteId)?.label
            }
            key={device.id}
          />
        ))}
        {deviations.map((deviation) => (
          <SettingLine
            detail={
              deviation.panelName
                ? t("redesign.network.deviationPanel", {
                    panel: deviation.panelName,
                  })
                : t("redesign.network.deviationNoPanel")
            }
            key={`deviation-${deviation.deviceId}`}
            stack
            title={t("redesign.network.deviation", {
              name: deviation.deviceName,
              exit: deviation.clientName,
            })}
          >
            <LinkButton
              href={`/devices/${deviation.deviceId}`}
              size="sm"
              variant="outline"
            >
              {t("redesign.network.investigate")}
            </LinkButton>
          </SettingLine>
        ))}
      </div>
    </section>
  )
}
