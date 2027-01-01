import { useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { useLocation, useSearch } from "wouter"

import {
  useGetNetwork,
  useListDevices,
  useListInvites,
  useListNetworkRoutes,
} from "@/api/generated/easyplane"
import type {
  GetNetwork200,
  ListDevices200Item,
  ListInvites200Item,
  ListNetworkRoutes200RoutesItem,
} from "@/api/generated/model"
import {
  AddDeviceDialog,
  type AddDeviceStart,
} from "@/components/invites/add-device-dialog"
import { NetworkHero, type NetworkTab } from "@/components/network/network-hero"
import { PageContainer } from "@/components/layout/page-container"
import { LoadError } from "@/components/shared/load-error"
import { NotFound } from "@/components/shared/not-found"
import { Skeleton } from "@/components/ui/skeleton"
import { deriveDeviceStatus } from "@/lib/device-status"
import { hasNoMeetingPoint } from "@/lib/network-health"
import { pendingDecisionCount } from "@/lib/pending"

export type NetworkShellData = {
  network: GetNetwork200
  devices: ListDevices200Item[]
  routes: ListNetworkRoutes200RoutesItem[]
  invites: ListInvites200Item[]
  /** Approved devices, the denominator of "x of y online". */
  total: number
  online: number
  /** Pending devices plus pending routes (see lib/pending). */
  waiting: number
  /** Devices reach the panel but have nowhere to meet each other. */
  isolated: boolean
  devicesLoading: boolean
  /** The device list failed to load; lists show an error, not "empty". */
  devicesFailed: boolean
  retryDevices: () => void
  /** Opens the Add device invite dialog (it lives in the shell). */
  openAddDevice: (start?: AddDeviceStart) => void
}

/**
 * Shared frame for the four network sections: loads the network, its devices,
 * routes and invites once, renders the hero/tabs and offers Add device on
 * every tab.
 */
export function NetworkShell({
  networkId,
  tab,
  children,
}: {
  networkId: string
  tab: NetworkTab
  children: (data: NetworkShellData) => ReactNode
}) {
  const { t } = useTranslation()
  const networkQuery = useGetNetwork(networkId)
  const devicesQuery = useListDevices({ networkId })
  const routesQuery = useListNetworkRoutes(networkId)
  const invitesQuery = useListInvites(networkId)
  const [addOpen, setAddOpen] = useState<AddDeviceStart | null>(null)
  const search = useSearch()
  const [location, navigate] = useLocation()

  // Creating a network redirects here with ?addDevice=1 so the invite flow
  // opens straight away. Closing it removes the flag, so the back button and
  // a reload do not reopen the dialog.
  const addFromLink = new URLSearchParams(search ?? "").get("addDevice") === "1"
  const addVisible = addOpen !== null || addFromLink

  const network = networkQuery.data?.data
  const devices = devicesQuery.data?.data ?? []
  const routes = routesQuery.data?.data?.routes ?? []
  const invites = invitesQuery.data?.data ?? []

  if (networkQuery.isLoading) {
    return (
      <>
        <section className="border-b border-line bg-card">
          <PageContainer className="pt-7">
            <Skeleton className="h-8 w-64" />
            <Skeleton className="mt-3 h-4 w-96 max-w-full" />
            <Skeleton className="mt-5 h-10 w-full max-w-md" />
          </PageContainer>
        </section>
        <PageContainer className="pt-5 pb-10">
          <Skeleton className="h-64 w-full rounded-xl" />
        </PageContainer>
      </>
    )
  }

  if (!network) {
    const status = (networkQuery.error as { status?: number } | null)?.status
    if (networkQuery.isError && status !== 404) {
      return (
        <PageContainer className="py-10">
          <LoadError
            onRetry={() => void networkQuery.refetch()}
            pending={networkQuery.isFetching}
          />
        </PageContainer>
      )
    }
    return <NotFound backHref="/networks" backLabel={t("nav.items.networks")} />
  }

  const devicesFailed = devicesQuery.isError
  const approved = devices.filter((device) => device.state === "approved")
  const online = approved.filter((device) => deriveDeviceStatus(device).connected).length
  const waiting = pendingDecisionCount(network.deviceCounts)
  const isolated = hasNoMeetingPoint(network, devices)
  const retryDevices = () => void devicesQuery.refetch()

  return (
    <>
      <NetworkHero
        active={tab}
        deviceCount={
          devices.filter((device) => device.state !== "pending").length
        }
        devicesFailed={devicesFailed}
        devicesLoading={devicesQuery.isLoading}
        isolated={isolated}
        network={network}
        onAddDevice={() => setAddOpen("pick")}
        online={online}
        total={approved.length}
        waiting={waiting}
      />
      <PageContainer className="pt-5 pb-10">
        {children({
          network,
          devices,
          routes,
          invites,
          total: approved.length,
          online,
          waiting,
          isolated,
          devicesLoading: devicesQuery.isLoading,
          devicesFailed,
          retryDevices,
          openAddDevice: (start = "pick") => setAddOpen(start),
        })}
      </PageContainer>
      {/* Mounted only while open: every opening starts from a clean state. */}
      {addVisible ? (
        <AddDeviceDialog
          devices={devices}
          network={network}
          onClose={() => {
            setAddOpen(null)
            if (addFromLink) navigate(location, { replace: true })
          }}
          start={addOpen ?? "pick"}
        />
      ) : null}
    </>
  )
}
