import { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { PlusIcon } from "lucide-react"

import { useListWireguardClients } from "@/api/generated/easyplane"
import type { ListDevices200Item } from "@/api/generated/model"
import { useAuth } from "@/auth/auth-context"
import { InsetSection } from "@/components/device/device-inset"
import { WireguardAddDialog } from "@/components/device/wireguard-add-dialog"
import {
  WireguardClientListSkeleton,
  WireguardConfigDialogHost,
} from "@/components/device/wireguard-client-list"
import {
  useInvalidateWireguardClients,
  useWireguardConfigDialogState,
} from "@/hooks/use-wireguard"

/**
 * WireGuard clients are not devices in the mesh; they dial into one hub. They
 * keep their own group so the device list never suggests they can be approved
 * or configured like a peer.
 */
export function NetworkWireguardGroup({
  networkId,
  devices,
}: {
  networkId: string
  devices: ListDevices200Item[]
}) {
  const { t } = useTranslation()
  const { canManage } = useAuth()
  const [addOpen, setAddOpen] = useState(false)
  const configState = useWireguardConfigDialogState()
  const invalidate = useInvalidateWireguardClients(networkId)
  const clientsQuery = useListWireguardClients(networkId)
  const clients = Array.isArray(clientsQuery.data?.data)
    ? clientsQuery.data.data
    : []

  const hubs = useMemo(
    () =>
      devices
        .filter(
          (device) =>
            device.isHub &&
            device.state === "approved" &&
            device.wgPortalMode === "per-client" &&
            device.wgPortalState !== "unsupported"
        )
        .map((device) => ({
          id: device.id,
          name: device.dnsName ?? device.hostname,
        }))
        .sort((left, right) => left.name.localeCompare(right.name)),
    [devices]
  )

  if (!clientsQuery.isLoading && clients.length === 0 && hubs.length === 0) {
    return null
  }

  return (
    <InsetSection title={t("redesign.network.wireguard")}>
      {clientsQuery.isLoading ? (
        <WireguardClientListSkeleton />
      ) : (
        clients.map((client) => (
          <button
            className="flex min-h-12 w-full min-w-0 cursor-pointer items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-surface-2/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none sm:px-5"
            key={client.id}
            onClick={() => configState.show(client)}
            type="button"
          >
            <span
              aria-hidden="true"
              className={`size-2 flex-none rounded-full ${
                client.state === "online" ? "bg-ok-dot" : "bg-fg-3/60"
              }`}
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px] font-medium">
                {client.name}
              </span>
              <span className="block truncate text-[13px] text-fg-3">
                {t("redesign.network.via", { name: client.hubHostname })}
              </span>
            </span>
            <span className="flex-none font-mono text-[13px] text-fg-3">
              {client.virtualIpv4}
            </span>
            <span className="w-[150px] flex-none text-right text-[13px] text-fg-3 max-sm:w-auto">
              {t(`wireguard.status.${client.state}`)}
            </span>
          </button>
        ))
      )}

      {canManage && hubs.length > 0 ? (
        <button
          className="flex min-h-12 w-full cursor-pointer items-center gap-2 px-4 py-2.5 text-left text-[13.5px] font-medium text-brand-text transition-colors hover:bg-surface-2/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none sm:px-5"
          onClick={() => setAddOpen(true)}
          type="button"
        >
          <PlusIcon aria-hidden="true" className="size-4" />
          {t("wireguard.add")}
        </button>
      ) : null}

      <WireguardAddDialog
        hubs={hubs}
        networkId={networkId}
        onCreated={(client) => {
          void invalidate()
          configState.show(client)
        }}
        onOpenChange={setAddOpen}
        open={addOpen}
      />
      <WireguardConfigDialogHost state={configState} />
    </InsetSection>
  )
}
