import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Link, useLocation, useParams } from "wouter"
import {
  BanIcon,
  ChevronRightIcon,
  MoreHorizontalIcon,
  PencilIcon,
  RefreshCwIcon,
  ShieldCheckIcon,
  TagIcon,
  TrashIcon,
} from "lucide-react"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import {
  getGetDeviceQueryKey,
  getGetNetworkQueryKey,
  getListDeviceRevisionsQueryKey,
  getListDeviceRoutesQueryKey,
  getListDevicesQueryKey,
  getListNetworkRoutesQueryKey,
  useApproveDevice,
  useBlockDevice,
  useDeleteDevice,
  useGetDevice,
  useGetNetwork,
  useGetNetworkTopology,
  useListDeviceRevisions,
  useListDeviceRoutes,
  usePushDeviceConfig,
} from "@/api/generated/easyplane"
import { AnchorRemovalDialog } from "@/components/anchor-removal-dialog"
import { useAuth } from "@/auth/auth-context"
import { PageContainer } from "@/components/layout/page-container"
import { LoadError } from "@/components/shared/load-error"
import { NotFound } from "@/components/shared/not-found"
import { ConfirmDialog } from "@/components/device/confirm-dialog"
import { DeviceConnectionsCard } from "@/components/device/device-connections-card"
import { DeviceDeviationBanner } from "@/components/device/device-deviation-banner"
import { DeviceHistoryCard } from "@/components/device/device-history-card"
import { DeviceIcon } from "@/components/device/device-icon"
import { DeviceMoreCard } from "@/components/device/device-more-card"
import { DeviceNetworkFacts } from "@/components/device/device-network-facts"
import { DeviceOwnerCard } from "@/components/device/device-owner-card"
import { DeviceRenameDialog } from "@/components/device/device-rename-dialog"
import { DeviceRoleCard } from "@/components/device/device-role-card"
import { DeviceSharesCard } from "@/components/device/device-shares-card"
import { DeviceTagsDialog } from "@/components/device/device-tags-dialog"
import { DeviceStatusDot } from "@/components/device-status"
import { DeviceUsesCard } from "@/components/device/device-uses-card"
import { RouteLoadError } from "@/components/routes/route-load-error"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Skeleton } from "@/components/ui/skeleton"
import {
  deriveDeviceStatus,
  deviceDisplayName,
  deviceStatusLine,
} from "@/lib/device-status"
import {
  deviceRole,
  deviceOsSummary,
  deviceKind,
} from "@/lib/device-presentation"
import { retryableQuery } from "@/lib/query-retry"

/**
 * One device. The header answers "is it working"; the grouped rows answer what
 * it shares, what it uses and what role it plays. Everything that is an action
 * lives in the menu or the two links at the end, never in a card of its own.
 */
export function DeviceDetailPage() {
  const { t, i18n } = useTranslation()
  const { id = "" } = useParams<{ id: string }>()
  const queryClient = useQueryClient()
  const [, navigate] = useLocation()
  const { canManage } = useAuth()
  const [renameOpen, setRenameOpen] = useState(false)
  const [tagsOpen, setTagsOpen] = useState(false)
  const [anchorOperation, setAnchorOperation] = useState<
    "block" | "delete" | null
  >(null)
  const [confirmOperation, setConfirmOperation] = useState<
    "block" | "delete" | null
  >(null)

  const deviceQuery = useGetDevice(id)
  const revisionsQuery = useListDeviceRevisions(id, { query: retryableQuery })
  const routesQuery = useListDeviceRoutes(id, { query: retryableQuery })
  const device = deviceQuery.data?.data
  const networkQuery = useGetNetwork(device?.networkId ?? "", {
    query: { enabled: Boolean(device?.networkId) },
  })
  const topologyQuery = useGetNetworkTopology(
    device?.networkId ?? "",
    undefined,
    {
      query: { enabled: Boolean(device?.networkId) },
    }
  )

  const revisions = revisionsQuery.data?.data ?? []
  const routes = routesQuery.data?.data ?? []
  const network = networkQuery.data?.data
  const topology = topologyQuery.data?.data
  const topologyNode =
    topology?.nodes.find((node) => node.deviceId === device?.id) ?? null
  const publicIp = topologyNode?.publicIps[0] ?? null

  const refresh = async () => {
    if (!device) return
    await queryClient.invalidateQueries({
      queryKey: getGetDeviceQueryKey(device.id),
    })
    await queryClient.invalidateQueries({
      queryKey: getListDeviceRevisionsQueryKey(device.id),
    })
    await queryClient.invalidateQueries({
      queryKey: getListDeviceRoutesQueryKey(device.id),
    })
    await queryClient.invalidateQueries({ queryKey: getListDevicesQueryKey() })
    await queryClient.invalidateQueries({
      queryKey: getListNetworkRoutesQueryKey(device.networkId),
    })
    await queryClient.invalidateQueries({
      queryKey: getGetNetworkQueryKey(device.networkId),
    })
  }
  const onError = (error: unknown) =>
    toast.error(error instanceof Error ? error.message : t("common.error"))

  const push = usePushDeviceConfig({
    mutation: {
      onSuccess: async () => {
        toast.success(t("devices.pushRequested"))
        await refresh()
      },
      onError,
    },
  })
  const block = useBlockDevice({
    mutation: {
      onSuccess: async () => {
        toast.success(t("devices.blocked"))
        await refresh()
      },
      onError,
    },
  })
  const approve = useApproveDevice({
    mutation: {
      onSuccess: async () => {
        toast.success(t("devices.approved"))
        await refresh()
      },
      onError,
    },
  })
  const remove = useDeleteDevice({
    mutation: {
      onSuccess: async () => {
        toast.success(t("devices.deleted"))
        await queryClient.invalidateQueries({
          queryKey: getListDevicesQueryKey(),
        })
        if (device) navigate(`/networks/${device.networkId}`)
      },
      onError,
    },
  })

  if (deviceQuery.isLoading) {
    return (
      <PageContainer className="py-6">
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="mt-5 h-96 w-full rounded-xl" />
      </PageContainer>
    )
  }
  if (!device) {
    const status = (deviceQuery.error as { status?: number } | null)?.status
    if (deviceQuery.isError && status !== 404) {
      return (
        <PageContainer className="py-10">
          <LoadError
            onRetry={() => void deviceQuery.refetch()}
            pending={deviceQuery.isFetching}
          />
        </PageContainer>
      )
    }
    return <NotFound backHref="/devices" backLabel={t("nav.items.devices")} />
  }

  const name = deviceDisplayName(device)
  const status = deriveDeviceStatus(device)
  const blocked = status.kind === "blocked"
  const credentialsMode = device.accessMode === "credentials"
  const role = t(`redesign.roles.${deviceRole(device.os)}`)
  const os = deviceOsSummary(device.os)
  const secondary = [device.description?.trim() || role, os]
    .filter(Boolean)
    .join(" · ")
  const isPhone = deviceKind(device.os) === "phone"
  const showRole = device.isHub || !isPhone

  const askRemoval = (operation: "block" | "delete") => {
    if (credentialsMode && device.effectiveRole === "anchor") {
      setAnchorOperation(operation)
      return
    }
    setConfirmOperation(operation)
  }

  const confirmRemoval = () => {
    if (!confirmOperation) return
    if (confirmOperation === "block")
      block.mutate({ deviceId: device.id, data: {} })
    else remove.mutate({ deviceId: device.id, data: {} })
    setConfirmOperation(null)
  }

  return (
    <>
      <section className="border-b border-line bg-card">
        <PageContainer className="py-4 sm:py-5">
          <nav
            aria-label={t("devices.breadcrumbs")}
            className="mb-2 flex min-w-0 items-center gap-1.5 text-[13px] text-fg-3"
          >
            {network ? (
              <Link
                className="inline-flex min-h-11 max-w-full min-w-0 items-center truncate rounded-md hover:text-foreground hover:underline sm:min-h-0"
                href={`/networks/${network.id}`}
                title={network.name}
              >
                {network.name}
              </Link>
            ) : networkQuery.isLoading ? (
              <Skeleton className="h-4 w-28" />
            ) : (
              <Link
                className="inline-flex min-h-11 items-center rounded-md hover:text-foreground hover:underline sm:min-h-0"
                href="/networks"
              >
                {t("networks.title")}
              </Link>
            )}
            <ChevronRightIcon
              aria-hidden="true"
              className="size-3.5 flex-none text-fg-3"
            />
            <span
              aria-current="page"
              className="min-w-0 truncate font-medium text-fg-2"
            >
              {name}
            </span>
          </nav>

          <div className="flex items-start gap-3 sm:gap-4">
            <span className="grid size-12 flex-none place-items-center rounded-xl bg-surface-2 text-fg-2 ring-1 ring-line sm:size-14">
              <DeviceIcon
                className="size-6 sm:size-7"
                hostname={device.hostname}
                os={device.os}
              />
            </span>

            <div className="min-w-0 flex-1">
              <h1
                className="min-w-0 truncate text-[22px] leading-7 font-semibold tracking-[-0.018em] sm:text-2xl sm:leading-8"
                id="page-title"
              >
                {name}
              </h1>
              <div className="mt-1 flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 text-[15px]">
                <span className="inline-flex items-baseline gap-2">
                  <span className="inline-flex h-[1lh] flex-none items-center">
                    <DeviceStatusDot status={status} />
                  </span>
                  <span className="font-medium">
                    {deviceStatusLine(
                      t,
                      status,
                      device.lastSeenAt,
                      i18n.language
                    )}
                  </span>
                </span>
                {secondary ? (
                  <span className="min-w-0 text-fg-3">{secondary}</span>
                ) : null}
              </div>
            </div>

            <div className="flex flex-none items-center gap-2">
              {status.kind === "pending" && canManage ? (
                <Button
                  disabled={approve.isPending}
                  onClick={() =>
                    approve.mutate({ deviceId: device.id, data: {} })
                  }
                  size="sm"
                >
                  <ShieldCheckIcon className="size-4" />
                  {t("common.approve")}
                </Button>
              ) : null}
              {status.kind === "push-failed" && canManage ? (
                <Button
                  disabled={push.isPending}
                  onClick={() => push.mutate({ deviceId: device.id })}
                  size="sm"
                  variant="outline"
                >
                  <RefreshCwIcon className="size-4" />
                  {t("common.retry")}
                </Button>
              ) : null}
              {canManage ? (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        aria-label={t("redesign.device.actions")}
                        className="flex-none"
                        size="icon"
                        variant="outline"
                      />
                    }
                  >
                    <MoreHorizontalIcon className="size-4" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent>
                    {device.state === "approved" ? (
                      <DropdownMenuItem
                        disabled={push.isPending || !status.connected}
                        onClick={() => push.mutate({ deviceId: device.id })}
                        title={
                          status.connected
                            ? undefined
                            : t("deviceStatus.hint.pushOffline")
                        }
                      >
                        <RefreshCwIcon />
                        {t("redesign.device.resend")}
                      </DropdownMenuItem>
                    ) : null}
                    <DropdownMenuItem onClick={() => setRenameOpen(true)}>
                      <PencilIcon />
                      {t("devices.menu.rename")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setTagsOpen(true)}>
                      <TagIcon />
                      {t("devices.menu.tags")}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() =>
                        navigate(`/networks/${device.networkId}/map`)
                      }
                    >
                      {t("redesign.device.showOnMap")}
                    </DropdownMenuItem>
                    <div
                      aria-hidden="true"
                      className="-mx-1.5 my-1.5 h-px bg-line"
                    />
                    {blocked ? (
                      <DropdownMenuItem
                        disabled={approve.isPending}
                        onClick={() =>
                          approve.mutate({ deviceId: device.id, data: {} })
                        }
                      >
                        <ShieldCheckIcon />
                        {t("redesign.device.unblock")}
                      </DropdownMenuItem>
                    ) : (
                      <DropdownMenuItem
                        disabled={block.isPending}
                        onClick={() => askRemoval("block")}
                      >
                        <BanIcon />
                        {t("redesign.device.block")}
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem
                      destructive
                      disabled={remove.isPending}
                      onClick={() => askRemoval("delete")}
                    >
                      <TrashIcon />
                      {t("redesign.device.delete")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
            </div>
          </div>
        </PageContainer>
      </section>

      <PageContainer className="py-5">
        <div className="flex flex-col gap-5">
          <DeviceDeviationBanner device={device} />

          <div className="flex flex-col gap-6 xl:flex-row xl:items-start xl:gap-7">
            <div className="contents xl:flex xl:min-w-0 xl:flex-1 xl:flex-col xl:gap-6">
              <DeviceSharesCard
                className="order-2 xl:order-none"
                device={device}
                routes={routes}
              />
              <DeviceUsesCard
                className="order-1 xl:order-none"
                device={device}
                revisions={revisions}
              />

              <DeviceNetworkFacts
                className="order-3 xl:hidden"
                device={device}
              />

              {showRole ? (
                <DeviceRoleCard
                  className="order-5 xl:order-none"
                  device={device}
                />
              ) : null}

              <DeviceMoreCard
                className="order-6 xl:order-none"
                device={device}
                publicIp={publicIp}
                revisions={revisions}
              />

              {routesQuery.isError ? (
                <RouteLoadError
                  className="order-0 xl:order-none"
                  onRetry={() => void routesQuery.refetch()}
                  pending={routesQuery.isFetching}
                />
              ) : null}

              <Link
                  className="order-7 flex items-center gap-3 rounded-xl bg-card px-4 py-3.5 text-sm font-medium shadow-sm ring-1 ring-line transition-colors hover:bg-surface-2 sm:px-5 xl:order-none"
                  href={`/devices/${device.id}/network`}
                >
                  <span className="flex-1">{t("deviceNetwork.title")}</span>
                  <ChevronRightIcon aria-hidden="true" className="size-4 text-fg-3" />
                </Link>

              <DeviceHistoryCard
                className="order-7 xl:order-none"
                device={device}
                revisions={revisions}
              />

              {canManage ? (
                <div className="order-9 flex flex-wrap gap-x-5 gap-y-2 px-1 xl:order-none">
                  {blocked ? (
                    <button
                      className="inline-flex min-h-11 cursor-pointer items-center text-[13.5px] text-fg-2 hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
                      disabled={approve.isPending}
                      onClick={() =>
                        approve.mutate({ deviceId: device.id, data: {} })
                      }
                      type="button"
                    >
                      {t("redesign.device.unblock")}
                    </button>
                  ) : (
                    <button
                      className="inline-flex min-h-11 cursor-pointer items-center text-[13.5px] text-fg-2 hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
                      disabled={block.isPending}
                      onClick={() => askRemoval("block")}
                      type="button"
                    >
                      {t("redesign.device.block")}
                    </button>
                  )}
                  <button
                    className="inline-flex min-h-11 cursor-pointer items-center text-[13.5px] text-err hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
                    disabled={remove.isPending}
                    onClick={() => askRemoval("delete")}
                    type="button"
                  >
                    {t("redesign.device.delete")}
                  </button>
                </div>
              ) : null}
            </div>

            <aside className="contents xl:flex xl:w-[300px] xl:min-w-0 xl:flex-none xl:flex-col xl:gap-6">
              <DeviceOwnerCard
                className="order-4 xl:order-none"
                device={device}
              />
              <DeviceConnectionsCard
                className="order-8 xl:order-none"
                deviceId={device.id}
                links={topology?.links ?? []}
                loading={topologyQuery.isLoading}
                networkId={device.networkId}
                nodes={topology?.nodes ?? []}
              />
            </aside>
          </div>
        </div>
      </PageContainer>

      <DeviceRenameDialog
        currentName={device.dnsName ?? name}
        deviceId={device.id}
        networkId={device.networkId}
        onOpenChange={setRenameOpen}
        open={renameOpen}
        zone={device.magicDnsZone}
      />
      <DeviceTagsDialog
        currentTags={device.tags}
        deviceName={name}
        deviceId={device.id}
        onOpenChange={setTagsOpen}
        open={tagsOpen}
      />
      <ConfirmDialog
        confirmLabel={
          confirmOperation === "block"
            ? t("redesign.device.block")
            : t("redesign.device.delete")
        }
        description={
          confirmOperation === "block"
            ? t("devices.blockConfirm")
            : t("devices.deleteConfirm")
        }
        destructive={confirmOperation === "delete"}
        onConfirm={confirmRemoval}
        onOpenChange={(open) => {
          if (!open) setConfirmOperation(null)
        }}
        open={confirmOperation !== null}
        pending={block.isPending || remove.isPending}
        title={
          confirmOperation === "block"
            ? t("deviceStatus.danger.blockTitle")
            : t("deviceStatus.danger.deleteTitle")
        }
      />
      <AnchorRemovalDialog
        hostname={name}
        networkId={device.networkId}
        onClose={() => setAnchorOperation(null)}
        onConfirm={() => {
          if (!anchorOperation) return
          if (anchorOperation === "block") {
            block.mutate({
              deviceId: device.id,
              data: { acknowledgeAnchorRisk: true },
            })
          } else {
            remove.mutate({
              deviceId: device.id,
              data: { acknowledgeAnchorRisk: true },
            })
          }
          setAnchorOperation(null)
        }}
        open={anchorOperation !== null}
        operation={anchorOperation ?? "block"}
        pending={block.isPending || remove.isPending}
        useRendezvous={network?.useRendezvous ?? false}
      />
    </>
  )
}
