import { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import {
  getGetDeviceQueryKey,
  getGetNetworkQueryKey,
  getListNetworkPeersQueryKey,
  getListWireguardClientsQueryKey,
  useListWireguardClients,
  useUpdateDeviceHub,
} from "@/api/generated/easyplane"
import type {
  GetDevice200,
  ListWireguardClients200Item,
} from "@/api/generated/model"
import { useAuth } from "@/auth/auth-context"
import { DeviceHubSettings } from "@/components/device/device-hub-card"
import { InsetRow, InsetSection } from "@/components/device/device-inset"
import {
  WireguardClientListSkeleton,
  WireguardConfigDialogHost,
} from "@/components/device/wireguard-client-list"
import { WireguardPortalSettings } from "@/components/device/wireguard-portal-card"
import {
  useWireguardConfigDialogState,
  useWireguardPortal,
} from "@/hooks/use-wireguard"
import { Switch } from "@/components/ui/switch"
import { dnsFqdn } from "@/lib/device-presentation"

const DEFAULT_LISTEN_PORT = 11010
const DEFAULT_WIREGUARD_PORT = 11013

/**
 * Hub role and its WireGuard portal. The row states the role in one line and
 * keeps ports, advertised addresses and portal details behind a click, so the
 * page stays a summary instead of a form.
 */
export function DeviceRoleCard({
  device,
  className,
}: {
  device: GetDevice200
  className?: string
}) {
  const { t } = useTranslation()
  const { isAdmin } = useAuth()
  const queryClient = useQueryClient()
  const [portsOpen, setPortsOpen] = useState(false)
  const [portalOpen, setPortalOpen] = useState(false)
  const configState = useWireguardConfigDialogState()
  const { update: portalUpdate, perClient } = useWireguardPortal(device)

  const clientsQuery = useListWireguardClients(device.networkId)
  const clients = useMemo(() => {
    const rows = Array.isArray(clientsQuery.data?.data)
      ? clientsQuery.data.data
      : []
    return rows.filter(
      (client: ListWireguardClients200Item) => client.hubDeviceId === device.id
    )
  }, [clientsQuery.data, device.id])

  const refresh = async () => {
    await queryClient.invalidateQueries({
      queryKey: getGetDeviceQueryKey(device.id),
    })
    await queryClient.invalidateQueries({
      queryKey: getListNetworkPeersQueryKey(device.networkId),
    })
    await queryClient.invalidateQueries({
      queryKey: getGetNetworkQueryKey(device.networkId),
    })
    await queryClient.invalidateQueries({
      queryKey: getListWireguardClientsQueryKey(device.networkId),
    })
  }

  const updateHub = useUpdateDeviceHub({
    mutation: {
      onSuccess: async (_response, variables) => {
        toast.success(
          variables.data.isHub
            ? t("devices.detail.hub.enabled")
            : t("devices.detail.hub.disabled")
        )
        await refresh()
      },
      onError: (error) =>
        toast.error(error instanceof Error ? error.message : t("common.error")),
    },
  })

  const host = (
    device.magicDnsName ||
    dnsFqdn(device.dnsName ?? device.hostname, device.magicDnsZone) ||
    device.hostname
  ).replace(/\.$/, "")
  const listenPort = device.listenPort ?? DEFAULT_LISTEN_PORT
  // What other devices actually dial: the operator's advertised address, not
  // the overlay DNS name.
  const advertised = device.advertisedEndpoints[0]?.replace(/^[a-z0-9+.-]+:\/\//i, "")
  const portalOn = device.wgListenPort !== null
  const portalPort = device.wgListenPort ?? DEFAULT_WIREGUARD_PORT

  return (
    <InsetSection className={className} title={t("redesign.device.role")}>
      <InsetRow className={portsOpen ? "bg-surface-2/40" : undefined}>
        <button
          aria-expanded={portsOpen}
          className="min-w-0 flex-1 cursor-pointer text-left focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
          disabled={!device.isHub}
          onClick={() => setPortsOpen((value) => !value)}
          type="button"
        >
          <span className="block text-[13.5px] font-medium">
            {t("redesign.device.accepts")}
          </span>
          <span className="mt-0.5 block truncate font-mono text-[13px] text-fg-3">
            {device.isHub
              ? (advertised ??
                t("redesign.device.acceptsAddress", {
                  host,
                  port: listenPort,
                }))
              : t("redesign.device.notAccepting")}
          </span>
        </button>
        {device.isHub ? (
          <span
            aria-hidden="true"
            className="flex-none text-lg text-fg-3"
          >
            {portsOpen ? "⌄" : "›"}
          </span>
        ) : null}
        <Switch
          aria-label={t("redesign.device.accepts")}
          checked={device.isHub}
          disabled={!isAdmin || updateHub.isPending}
          onCheckedChange={(checked) =>
            updateHub.mutate({ deviceId: device.id, data: { isHub: checked } })
          }
        />
      </InsetRow>

      {portsOpen && device.isHub ? (
        <div className="bg-surface-2/40 px-4 py-4 sm:px-5">
          <DeviceHubSettings
            device={device}
            className="max-w-2xl"
          />
        </div>
      ) : null}

      {device.isHub ? (
        <>
          <InsetRow className={portalOpen ? "bg-surface-2/40" : undefined}>
            <button
              aria-expanded={portalOpen}
              className="min-w-0 flex-1 cursor-pointer text-left focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
              onClick={() => setPortalOpen((value) => !value)}
              type="button"
            >
              <span className="block text-[13.5px] font-medium">
                {t("redesign.device.wireguard")}
              </span>
              <span className="mt-0.5 block text-[13px] text-fg-3">
                {portalOn
                  ? t("redesign.device.wireguardClients", {
                      count: clients.length,
                      port: portalPort,
                    })
                  : t("redesign.device.wireguardOff")}
              </span>
            </button>
            <span aria-hidden="true" className="flex-none text-lg text-fg-3">
              {portalOpen ? "⌄" : "›"}
            </span>
            <Switch
              aria-label={t("redesign.device.wireguard")}
              checked={portalOn}
              disabled={
                !isAdmin ||
                portalUpdate.isPending ||
                (portalOn && perClient && clients.length > 0)
              }
              onCheckedChange={(checked) => {
                portalUpdate.mutate({
                  deviceId: device.id,
                  data: checked
                    ? {
                        enabled: true,
                        port: DEFAULT_WIREGUARD_PORT,
                        ...(perClient
                          ? {}
                          : {
                              clientCidr:
                                device.wgLegacyClientCidr ?? "10.14.14.0/24",
                            }),
                      }
                    : { enabled: false },
                })
              }}
            />
          </InsetRow>

          {portalOn && perClient && clients.length > 0 ? (
            clients.map((client) => (
              <button
                className="flex min-h-12 w-full min-w-0 cursor-pointer items-center gap-3 py-2 pr-4 pl-10 text-left transition-colors hover:bg-surface-2/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none sm:pr-5"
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
                <span className="min-w-0 flex-1 truncate text-[13.5px]">
                  {client.name}
                </span>
                <span className="flex-none font-mono text-[13px] text-fg-3">
                  {client.virtualIpv4}
                </span>
              </button>
            ))
          ) : portalOn && clientsQuery.isLoading ? (
            <WireguardClientListSkeleton />
          ) : null}

          {portalOpen ? (
            <div className="bg-surface-2/40 px-4 py-4 sm:px-5">
              <WireguardPortalSettings
                className="max-w-2xl"
                device={device}
              />
            </div>
          ) : null}
        </>
      ) : null}

      <WireguardConfigDialogHost state={configState} />
    </InsetSection>
  )
}
