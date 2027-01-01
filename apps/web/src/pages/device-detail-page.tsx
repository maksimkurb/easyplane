import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Link, useLocation, useParams } from "wouter"
import {
  BanIcon,
  ChevronRightIcon,
  MapIcon,
  MoreHorizontalIcon,
  PencilIcon,
  RefreshCwIcon,
  ShieldCheckIcon,
  SlidersHorizontalIcon,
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
  useGetDeviceNetworkSettings,
  useListDeviceRevisions,
  usePushDeviceConfig,
} from "@/api/generated/easyplane"
import type { GetDevice200 } from "@/api/generated/model"
import { AnchorRemovalDialog } from "@/components/anchor-removal-dialog"
import { useAuth } from "@/auth/auth-context"
import { PageContainer } from "@/components/layout/page-container"
import { LoadError } from "@/components/shared/load-error"
import { NotFound } from "@/components/shared/not-found"
import { DeviceAboutCard } from "@/components/device/device-about-card"
import { DeviceChangesCard } from "@/components/device/device-changes-card"
import { DeviceDeviationBanner } from "@/components/device/device-deviation-banner"
import { DeviceIcon } from "@/components/device/device-icon"
import { DeviceRemovalDialog } from "@/components/device/device-removal-dialog"
import { DeviceRenameDialog } from "@/components/device/device-rename-dialog"
import { DeviceSharesCard } from "@/components/device/device-shares-card"
import { DeviceTagsDialog } from "@/components/device/device-tags-dialog"
import { DeviceStatusDot } from "@/components/device-status"
import { DeviceUsesCard } from "@/components/device/device-uses-card"
import { DeviceVersionCard } from "@/components/device/device-version-card"
import { InsetSection } from "@/components/device/device-inset"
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
  deviceGroup,
} from "@/lib/device-presentation"
import { retryableQuery } from "@/lib/query-retry"

/**
 * One device. The header says whether it is connected; the grouped rows say what
 * it gives others, how it reaches the internet and who can reach it. Actions
 * live in the menu, everything technical behind the last row.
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
  const settingsQuery = useGetDeviceNetworkSettings(id)
  const device = deviceQuery.data?.data
  const networkQuery = useGetNetwork(device?.networkId ?? "", {
    query: { enabled: Boolean(device?.networkId) },
  })

  const revisions = revisionsQuery.data?.data ?? []
  const network = networkQuery.data?.data
  const settings = settingsQuery.data?.data
  const manualChanges = settings
    ? Object.keys(settings.overrides).length +
      (settings.portForwards.length > 0 ? 1 : 0) +
      (settings.socks5.enabled ? 1 : 0)
    : 0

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
    toast.error(
      (error as { status?: number } | null)?.status === 403
        ? t("devicePage.failedForbidden")
        : t("devicePage.failed")
    )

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
  // People come to a laptop's page for its internet, to a router's for what it
  // shares. Linux laptops look like servers, so a chosen exit counts as well.
  const internetFirst =
    deviceGroup(device.os) === "personal" || device.exitNodeDeviceId !== null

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
                    {status.kind === "online"
                      ? t("devicePage.online")
                      : deviceStatusLine(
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
                    <DropdownMenuItem onClick={() => setRenameOpen(true)}>
                      <PencilIcon />
                      {t("devices.menu.rename")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setTagsOpen(true)}>
                      <TagIcon />
                      {t("devicePage.about.groups")}
                    </DropdownMenuItem>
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
                        {t("devicePage.menu.resend")}
                      </DropdownMenuItem>
                    ) : null}
                    <DropdownMenuItem
                      onClick={() =>
                        navigate(`/networks/${device.networkId}/map`)
                      }
                    >
                      <MapIcon />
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
                        {t("devicePage.menu.turnOn")}
                      </DropdownMenuItem>
                    ) : (
                      <DropdownMenuItem
                        disabled={block.isPending}
                        onClick={() => askRemoval("block")}
                      >
                        <BanIcon />
                        {t("devicePage.menu.off")}
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem
                      destructive
                      disabled={remove.isPending}
                      onClick={() => askRemoval("delete")}
                    >
                      <TrashIcon />
                      {t("devicePage.menu.delete")}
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

          <DeviceProblem
            device={device}
            onResend={
              canManage ? () => push.mutate({ deviceId: device.id }) : undefined
            }
            pending={push.isPending}
          />

          <div className="flex flex-col gap-6 xl:flex-row xl:items-start xl:gap-7">
            <div className="flex min-w-0 flex-col gap-6 xl:flex-1">
              <DeviceUsesCard
                className={internetFirst ? undefined : "order-2"}
                device={device}
                key={device.id}
                revisions={revisions}
              />
              <DeviceSharesCard
                className={internetFirst ? undefined : "order-1"}
                device={device}
              />
              <InsetSection
                className="order-3"
                title={t("devicePage.sections.access")}
              >
                <LinkRow
                  href={`/networks/${device.networkId}/access`}
                  label={t("devicePage.canConnect")}
                  value={
                    network
                      ? network.policyMode === "rules"
                        ? t("devicePage.byRules")
                        : t("devicePage.everyone")
                      : ""
                  }
                />
              </InsetSection>
            </div>

            <aside className="flex min-w-0 flex-col gap-6 xl:w-[350px] xl:flex-none">
              <DeviceVersionCard device={device} />
              <DeviceAboutCard
                device={device}
                onRename={() => setRenameOpen(true)}
              />
              <DeviceChangesCard device={device} revisions={revisions} />
              <Link
                className="flex items-center gap-3 rounded-xl bg-card px-4 py-3.5 shadow-sm ring-1 ring-line transition-colors hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none sm:px-5"
                href={`/devices/${device.id}/network`}
              >
                <SlidersHorizontalIcon
                  aria-hidden="true"
                  className="size-4.5 flex-none text-fg-2"
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] font-medium">
                    {t("devicePage.expert.title")}
                  </span>
                  <span className="block text-[13px] text-pretty text-fg-3">
                    {t("devicePage.expert.hint")}
                    {manualChanges > 0
                      ? ` ${t("devicePage.expert.changed", { count: manualChanges })}`
                      : null}
                  </span>
                </span>
                <ChevronRightIcon
                  aria-hidden="true"
                  className="size-4 flex-none text-fg-3"
                />
              </Link>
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
      <DeviceRemovalDialog
        device={device}
        onClose={() => setConfirmOperation(null)}
        onConfirm={confirmRemoval}
        operation={confirmOperation}
        pending={block.isPending || remove.isPending}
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

function LinkRow({
  href,
  label,
  value,
}: {
  href: string
  label: string
  value: string
}) {
  return (
    <Link
      className="flex min-h-12 items-center gap-3 px-4 py-2.5 transition-colors hover:bg-surface-2/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none sm:px-5"
      href={href}
    >
      <span className="text-[13.5px] font-medium">{label}</span>
      <span className="min-w-0 flex-1 truncate text-right text-[13.5px] text-fg-2">
        {value}
      </span>
      <span aria-hidden="true" className="flex-none text-lg text-fg-3">
        ›
      </span>
    </Link>
  )
}

/** What went wrong, in words first; the device's own text is a detail. */
function DeviceProblem({
  device,
  pending,
  onResend,
}: {
  device: GetDevice200
  pending: boolean
  onResend?: () => void
}) {
  const { t } = useTranslation()
  if (device.state !== "approved") return null
  const reason = device.instanceError ?? device.lastPushError
  const kind = device.instanceError
    ? "instance"
    : device.lastPushError
      ? "push"
      : device.configManagedLocally
        ? "local"
        : null
  if (!kind) return null
  return (
    <section
      className="flex flex-wrap items-start gap-3 rounded-xl bg-warn-soft px-4 py-3.5 ring-1 ring-warn-line"
      role="status"
    >
      <div className="min-w-0 flex-1 basis-64">
        <p className="text-[14px] font-medium">
          {t(`devicePage.problem.${kind}.title`)}
        </p>
        <p className="mt-0.5 text-[13px] text-pretty text-fg-2">
          {t(`devicePage.problem.${kind}.text`)}
        </p>
        {reason && kind !== "local" ? (
          <details className="mt-1 text-[13px] text-fg-2">
            <summary className="cursor-pointer">
              {t("devicePage.problem.details")}
            </summary>
            <p className="mt-1 font-mono text-xs break-words">{reason}</p>
          </details>
        ) : null}
      </div>
      {onResend && kind !== "local" ? (
        <Button
          className="max-sm:h-11"
          disabled={pending || device.online !== "online"}
          onClick={onResend}
          size="sm"
          variant="outline"
        >
          {t("devicePage.menu.resend")}
        </Button>
      ) : null}
    </section>
  )
}
