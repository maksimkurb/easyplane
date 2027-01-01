import { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "wouter"
import {
  ChevronRightIcon,
  FileUpIcon,
  NetworkIcon,
  PlusIcon,
} from "lucide-react"

import { useListDevices, useListNetworks } from "@/api/generated/easyplane"
import { useAuth } from "@/auth/auth-context"
import { PageContainer } from "@/components/layout/page-container"
import { NewNetworkDialog } from "@/components/network/new-network-dialog"
import { LoadError } from "@/components/shared/load-error"
import { Button } from "@/components/ui/button"
import { LinkButton } from "@/components/shared/link-button"
import { Chip, Dot } from "@/components/ui/chip"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { deriveDeviceStatus, deviceNeedsAttention } from "@/lib/device-status"
import { pendingDecisionCount } from "@/lib/pending"

export function NetworksPage() {
  const { t } = useTranslation()
  const { isAdmin } = useAuth()
  const [open, setOpen] = useState(false)

  const networksQuery = useListNetworks()
  const devicesQuery = useListDevices()

  const networks = networksQuery.data?.data ?? []
  const devices = useMemo(
    () => devicesQuery.data?.data ?? [],
    [devicesQuery.data]
  )
  const statsByNetwork = useMemo(() => {
    const stats = new Map<
      string,
      { online: number; total: number; issues: number }
    >()
    for (const device of devices) {
      const entry = stats.get(device.networkId) ?? {
        online: 0,
        total: 0,
        issues: 0,
      }
      if (device.state === "approved") {
        entry.total += 1
        if (deriveDeviceStatus(device).connected) entry.online += 1
      }
      // Same rule as the network's own "Needs attention" filter.
      if (device.state !== "pending" && deviceNeedsAttention(device)) {
        entry.issues += 1
      }
      stats.set(device.networkId, entry)
    }
    return stats
  }, [devices])

  return (
    <PageContainer className="py-8 sm:py-10">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1
            className="text-2xl leading-8 font-semibold tracking-[-0.018em]"
            id="page-title"
          >
            {t("networks.title")}
          </h1>
        </div>
        {isAdmin ? (
          <div className="flex w-full gap-2 sm:w-auto sm:flex-none">
            <LinkButton
              aria-label={t("networks.import.open")}
              className="flex-1 justify-center sm:flex-none"
              href="/networks/import"
              variant="outline"
            >
              <FileUpIcon className="size-4" />
              {t("networks.import.short")}
            </LinkButton>
            <Button
              className="flex-1 justify-center sm:flex-none"
              onClick={() => setOpen(true)}
            >
              <PlusIcon className="size-4" />
              {t("networks.create")}
            </Button>
          </div>
        ) : null}
      </header>

      <section aria-label={t("networks.title")} className="mt-6">
        {networksQuery.isError ? (
          <LoadError
            onRetry={() => void networksQuery.refetch()}
            pending={networksQuery.isFetching}
          />
        ) : networksQuery.isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-16 w-full rounded-xl" />
            <Skeleton className="h-16 w-full rounded-xl" />
            <Skeleton className="h-16 w-full rounded-xl" />
          </div>
        ) : networks.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <NetworkIcon />
              </EmptyMedia>
              <EmptyTitle>{t("networks.emptyTitle")}</EmptyTitle>
              <EmptyDescription>{t(isAdmin ? "networks.empty" : "networks.emptyMember")}</EmptyDescription>
            </EmptyHeader>
            {isAdmin ? (
              <EmptyContent>
                <Button onClick={() => setOpen(true)}>
                  <PlusIcon className="size-4" />
                  {t("networks.createFirst")}
                </Button>
              </EmptyContent>
            ) : null}
          </Empty>
        ) : (
          <div className="overflow-hidden rounded-xl bg-card shadow-sm ring-1 ring-line">
            <div
              aria-hidden="true"
              className="hidden h-10 grid-cols-[minmax(0,2fr)_minmax(140px,1fr)_minmax(170px,1.2fr)_44px] items-center gap-4 border-b border-line px-5 text-xs font-medium text-fg-3 md:grid"
            >
              <span>{t("networks.table.network")}</span>
              <span>{t("networks.table.range")}</span>
              <span>{t("networks.table.devices")}</span>
              <span />
            </div>
            <ul className="divide-y divide-line">
              {networks.map((network) => {
                const stats = statsByNetwork.get(network.id)
                const total = stats?.total ?? network.deviceCounts.approved
                const online = stats?.online ?? 0
                const waiting = pendingDecisionCount(network.deviceCounts)
                const issues = stats?.issues ?? 0
                const offline = Math.max(total - online, 0)
                const hint =
                  waiting > 0 ? (
                    <Chip variant="warn">
                      {t("networks.waitingCount", { count: waiting })}
                    </Chip>
                  ) : issues > 0 ? (
                    <span className="text-xs font-medium whitespace-nowrap text-warn">
                      {t("networks.needAttention", { count: issues })}
                    </span>
                  ) : offline > 0 ? (
                    <span className="text-xs whitespace-nowrap text-fg-3">
                      {t("networks.offlineCount", { count: offline })}
                    </span>
                  ) : null
                return (
                  <li key={network.id}>
                    <Link
                      className="grid min-h-16 grid-cols-[minmax(0,1fr)_auto_24px] items-center gap-2 px-4 py-3 transition-colors hover:bg-surface-2/70 md:grid-cols-[minmax(0,2fr)_minmax(140px,1fr)_minmax(170px,1.2fr)_44px] md:gap-4 md:px-5"
                      href={`/networks/${network.id}`}
                    >
                      <div className="flex min-w-0 items-center gap-3.5">
                        <span className="grid size-9 flex-none place-items-center rounded-[9px] bg-surface-2 text-fg-2 ring-1 ring-line">
                          <NetworkIcon className="size-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="truncate font-semibold">
                              {network.name}
                            </span>
                          </div>
                          <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-3">
                            <span className="truncate font-mono md:hidden">
                              {network.ipv4Cidr}
                            </span>
                            {network.networkName !== network.name ? (
                              <span className="hidden max-w-full truncate font-mono md:inline">
                                {network.networkName}
                              </span>
                            ) : (
                              <span className="hidden max-w-full truncate font-mono md:inline">
                                {network.ipv4Cidr}
                              </span>
                            )}
                            <span className="flex items-center gap-1.5 whitespace-nowrap md:hidden">
                              <Dot online={online > 0} />
                              {t("networks.onlineOf", { online, total })}
                            </span>
                            {hint ? (
                              <span className="flex md:hidden">{hint}</span>
                            ) : null}
                          </div>
                        </div>
                      </div>
                      <span className="hidden truncate font-mono text-xs text-fg-2 md:block">
                        {network.ipv4Cidr}
                      </span>
                      <div className="flex items-center justify-end gap-2.5">
                        <span className="hidden items-center gap-2 text-[13px] whitespace-nowrap text-fg-2 md:inline-flex">
                          <Dot online={online > 0} />
                          {t("networks.onlineOf", { online, total })}
                        </span>
                        <span className="hidden md:inline-flex">{hint}</span>
                      </div>
                      <span className="flex justify-end text-fg-3">
                        <ChevronRightIcon className="size-4" />
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </section>

      <NewNetworkDialog onOpenChange={setOpen} open={open} />
    </PageContainer>
  )
}
