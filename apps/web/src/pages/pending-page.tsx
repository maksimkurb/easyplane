import { useTranslation } from "react-i18next"
import { Link } from "wouter"
import { CheckCircle2Icon } from "lucide-react"
import { useQueries } from "@tanstack/react-query"

import {
  getListNetworkDeviationsQueryOptions,
  useListDevices,
  useListInvites,
  useListNetworkRoutes,
  useListNetworks,
} from "@/api/generated/easyplane"
import type {
  ListDevices200Item,
  ListNetworks200Item,
} from "@/api/generated/model"
import { PageContainer } from "@/components/layout/page-container"
import { ApprovalsPanel } from "@/components/network/approvals-panel"
import { LoadError } from "@/components/shared/load-error"
import { PageHeader } from "@/components/shared/page-header"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import {
  summarizeDeviations,
  type NetworkDeviationSummary,
} from "@/lib/deviations"
import { pendingDecisionCount } from "@/lib/pending"

/**
 * Everything waiting for a decision across networks: pending devices, pending
 * subnet/exit requests and active client deviations, in the same approval block
 * a network shows.
 */
export function PendingPage() {
  const { t } = useTranslation()
  const networksQuery = useListNetworks()
  // All devices, not only pending ones: a deviation belongs to an approved
  // device and its exit/client addresses need names from the same list.
  const devicesQuery = useListDevices()
  const networks = (networksQuery.data?.data ?? []).filter(
    (network) => pendingDecisionCount(network.deviceCounts) > 0
  )
  // One request per waiting network (the network-level endpoint), never per
  // device. The count above already includes the deviations.
  const deviationQueries = useQueries({
    queries: networks.map((network) =>
      getListNetworkDeviationsQueryOptions(network.id, {
        query: { staleTime: 30_000 },
      })
    ),
  })
  const deviationsByNetwork = new Map<string, NetworkDeviationSummary[]>(
    networks.map((network, index) => [
      network.id,
      summarizeDeviations(
        devicesQuery.data?.data ?? [],
        deviationQueries[index]?.data?.data ?? []
      ),
    ])
  )
  const devices = devicesQuery.data?.data ?? []
  const failed =
    networksQuery.isError ||
    devicesQuery.isError ||
    deviationQueries.some((query) => query.isError)
  const fetching =
    networksQuery.isFetching ||
    devicesQuery.isFetching ||
    deviationQueries.some((query) => query.isFetching)
  const loading =
    networksQuery.isLoading ||
    devicesQuery.isLoading ||
    deviationQueries.some((query) => query.isLoading)

  return (
    <PageContainer className="py-6 sm:py-8">
      <PageHeader
        description={t("networkUi.decisions.pageHint")}
        title={t("devicesGlobal.pendingTitle")}
      />
      {failed ? (
        <LoadError
          onRetry={() => {
            void networksQuery.refetch()
            void devicesQuery.refetch()
            for (const query of deviationQueries) void query.refetch()
          }}
          pending={fetching}
        />
      ) : loading ? (
        <div className="space-y-2">
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-16 w-full rounded-xl" />
        </div>
      ) : networks.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CheckCircle2Icon />
            </EmptyMedia>
            <EmptyTitle>{t("devicesGlobal.emptyPending")}</EmptyTitle>
            <EmptyDescription>
              {t("devicesGlobal.emptyPendingHint")}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        networks.map((network) => (
          <NetworkPending
            devices={devices.filter(
              (device) => device.networkId === network.id
            )}
            deviations={deviationsByNetwork.get(network.id) ?? []}
            key={network.id}
            network={network}
          />
        ))
      )}
    </PageContainer>
  )
}

function NetworkPending({
  network,
  devices,
  deviations,
}: {
  network: ListNetworks200Item
  devices: ListDevices200Item[]
  deviations: NetworkDeviationSummary[]
}) {
  const routesQuery = useListNetworkRoutes(network.id)
  const invitesQuery = useListInvites(network.id)
  if (routesQuery.isError) {
    return (
      <LoadError
        className="mb-5"
        onRetry={() => void routesQuery.refetch()}
        pending={routesQuery.isFetching}
      />
    )
  }
  return (
    <ApprovalsPanel
      devices={devices}
      deviations={deviations}
      invites={invitesQuery.data?.data ?? []}
      networkId={network.id}
      routes={routesQuery.data?.data?.routes ?? []}
      title={
        <Link className="hover:underline" href={`/networks/${network.id}`}>
          {network.name}
        </Link>
      }
    />
  )
}
