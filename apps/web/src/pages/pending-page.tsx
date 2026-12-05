import { useTranslation } from "react-i18next"
import { Link } from "wouter"
import { CheckCircle2Icon } from "lucide-react"

import {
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
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { pendingDecisionCount } from "@/lib/pending"

/**
 * Everything waiting for a decision across networks: pending devices and
 * pending subnet/exit requests, in the same approval block a network shows.
 */
export function PendingPage() {
  const { t } = useTranslation()
  const networksQuery = useListNetworks()
  const devicesQuery = useListDevices({ state: "pending" })
  const networks = (networksQuery.data?.data ?? []).filter(
    (network) => pendingDecisionCount(network.deviceCounts) > 0
  )
  const devices = devicesQuery.data?.data ?? []
  const failed = networksQuery.isError || devicesQuery.isError
  const loading = networksQuery.isLoading || devicesQuery.isLoading

  return (
    <PageContainer className="py-6 sm:py-8">
      <PageHeader title={t("devicesGlobal.pendingTitle")} />
      {failed ? (
        <LoadError
          onRetry={() => {
            void networksQuery.refetch()
            void devicesQuery.refetch()
          }}
          pending={networksQuery.isFetching || devicesQuery.isFetching}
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
          </EmptyHeader>
        </Empty>
      ) : (
        networks.map((network) => (
          <NetworkPending
            devices={devices.filter(
              (device) => device.networkId === network.id
            )}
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
}: {
  network: ListNetworks200Item
  devices: ListDevices200Item[]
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
