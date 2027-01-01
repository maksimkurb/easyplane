import { useTranslation } from "react-i18next"
import { Link, useParams } from "wouter"
import { ChevronRightIcon } from "lucide-react"

import {
  useGetDevice,
  useGetDeviceNetworkSettings,
  useGetNetworkTopology,
  useListDeviceRevisions,
  useListDeviceRoutes,
} from "@/api/generated/easyplane"
import { DeviceAcceptRoutes } from "@/components/device/device-accept-routes"
import { DeviceConnectionsCard } from "@/components/device/device-connections-card"
import { DeviceHistoryCard } from "@/components/device/device-history-card"
import { DeviceMoreCard } from "@/components/device/device-more-card"
import { DeviceNetworkForm } from "@/components/device/device-network-form"
import { DeviceRoleCard } from "@/components/device/device-role-card"
import { DeviceSubnetsCard } from "@/components/device/device-subnets-card"
import { RouteLoadError } from "@/components/routes/route-load-error"
import { PageContainer } from "@/components/layout/page-container"
import { LoadError } from "@/components/shared/load-error"
import { NotFound } from "@/components/shared/not-found"
import { Skeleton } from "@/components/ui/skeleton"
import { deviceDisplayName } from "@/lib/device-status"
import { retryableQuery } from "@/lib/query-retry"

export function DeviceNetworkPage() {
  const { t } = useTranslation()
  const { id = "" } = useParams<{ id: string }>()
  const deviceQuery = useGetDevice(id)
  const settingsQuery = useGetDeviceNetworkSettings(id, {
    query: { enabled: Boolean(id) },
  })
  const device = deviceQuery.data?.data
  const routesQuery = useListDeviceRoutes(id, { query: retryableQuery })
  const revisionsQuery = useListDeviceRevisions(id, { query: retryableQuery })
  const topologyQuery = useGetNetworkTopology(
    device?.networkId ?? "",
    undefined,
    { query: { enabled: Boolean(device?.networkId) } }
  )
  const revisions = revisionsQuery.data?.data ?? []
  const topology = topologyQuery.data?.data
  const settings = settingsQuery.data?.data

  if (deviceQuery.isLoading || settingsQuery.isLoading) {
    return (
      <PageContainer className="py-6">
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="mt-5 h-96 w-full rounded-xl" />
      </PageContainer>
    )
  }
  if (!device || !settings) {
    const status = (deviceQuery.error as { status?: number } | null)?.status
    if (
      (deviceQuery.isError && status !== 404) ||
      settingsQuery.isError
    ) {
      return (
        <PageContainer className="py-10">
          <LoadError
            onRetry={() => {
              void deviceQuery.refetch()
              void settingsQuery.refetch()
            }}
            pending={deviceQuery.isFetching || settingsQuery.isFetching}
          />
        </PageContainer>
      )
    }
    return (
      <NotFound
        backHref={device ? `/devices/${device.id}` : "/devices"}
        backLabel={device ? deviceDisplayName(device) : t("nav.items.devices")}
      />
    )
  }

  const name = deviceDisplayName(device)
  return (
    <>
      <section className="border-b border-line bg-card">
        <PageContainer className="py-4 sm:py-5">
          <nav
            aria-label={t("devices.breadcrumbs")}
            className="mb-2 flex min-w-0 items-center gap-1.5 text-[13px] text-fg-3"
          >
            <Link
              className="inline-flex min-h-11 max-w-full min-w-0 items-center truncate rounded-md hover:text-foreground hover:underline sm:min-h-0"
              href={`/networks/${device.networkId}`}
              title={device.networkName}
            >
              {device.networkName}
            </Link>
            <ChevronRightIcon aria-hidden="true" className="size-3.5 flex-none" />
            <Link
              className="inline-flex min-h-11 min-w-0 items-center truncate rounded-md hover:text-foreground hover:underline sm:min-h-0"
              href={`/devices/${device.id}`}
              title={name}
            >
              {name}
            </Link>
            <ChevronRightIcon aria-hidden="true" className="size-3.5 flex-none" />
            <span aria-current="page" className="min-w-0 truncate font-medium text-fg-2">
              {t("devicePage.expert.title")}
            </span>
          </nav>
          <h1
            className="text-[22px] leading-7 font-semibold tracking-[-0.018em] sm:text-2xl sm:leading-8"
            id="page-title"
          >
            {t("devicePage.expert.title")}
          </h1>
          <p className="mt-1 max-w-[70ch] text-[13.5px] text-pretty text-fg-3">
            {t("devicePage.expert.intro")}
          </p>
        </PageContainer>
      </section>

      <PageContainer className="py-5">
        <div className="flex max-w-[860px] flex-col gap-6">
          <DeviceNetworkForm data={settings} device={device} />
          {routesQuery.isError ? (
            <RouteLoadError
              onRetry={() => void routesQuery.refetch()}
              pending={routesQuery.isFetching}
            />
          ) : (
            <DeviceSubnetsCard
              device={device}
              routes={routesQuery.data?.data ?? []}
            />
          )}
          <DeviceAcceptRoutes device={device} revisions={revisions} />
          <div className="scroll-mt-20" id="role">
            <DeviceRoleCard device={device} />
          </div>
          <DeviceConnectionsCard
            deviceId={device.id}
            links={topology?.links ?? []}
            loading={topologyQuery.isLoading}
            networkId={device.networkId}
            nodes={topology?.nodes ?? []}
          />
          <DeviceMoreCard
            device={device}
            publicIp={
              topology?.nodes.find((node) => node.deviceId === device.id)
                ?.publicIps[0] ?? null
            }
            revisions={revisions}
          />
          <div className="scroll-mt-20" id="history">
            <DeviceHistoryCard device={device} revisions={revisions} />
          </div>
        </div>
      </PageContainer>
    </>
  )
}
