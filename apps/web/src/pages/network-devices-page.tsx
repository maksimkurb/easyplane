import { useMemo, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import {
  ChevronRightIcon,
  MonitorSmartphoneIcon,
  PlusIcon,
  SearchIcon,
  SmartphoneIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { Link } from "wouter"

import {
  useListNetworkDeviations,
  useListNetworkRoutes,
  useListWireguardClients,
} from "@/api/generated/easyplane"
import type {
  ListDevices200Item,
  ListWireguardClients200Item,
} from "@/api/generated/model"
import { useAuth } from "@/auth/auth-context"
import { DeviceIcon } from "@/components/device/device-icon"
import { InsetSection } from "@/components/device/device-inset"
import { useEasyplaneServer } from "@/hooks/use-easyplane-server"
import { ApprovalsPanel } from "@/components/network/approvals-panel"
import { NetworkAbilities } from "@/components/network/network-abilities"
import {
  NetworkShell,
  type NetworkShellData,
} from "@/components/network/network-shell"
import { SettingLine } from "@/components/network/settings-layout"
import { RouteLoadError } from "@/components/routes/route-load-error"
import { LinkButton } from "@/components/shared/link-button"
import { LoadError } from "@/components/shared/load-error"
import { Button } from "@/components/ui/button"
import { Dot } from "@/components/ui/chip"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import {
  deriveDeviceStatus,
  deviceDisplayName,
  deviceStatusLine,
} from "@/lib/device-status"
import { summarizeDeviations } from "@/lib/deviations"
import { formatRelativeTime } from "@/lib/format"
import { devicePurpose } from "@/lib/network-presentation"
import { retryableQuery } from "@/lib/query-retry"

/** A list this long is easier to search than to read. */
const SEARCH_FROM = 8

export function NetworkDevicesPage({ networkId }: { networkId: string }) {
  return (
    <NetworkShell networkId={networkId} tab="devices">
      {(data) => <DevicesTab data={data} />}
    </NetworkShell>
  )
}

function DevicesTab({ data }: { data: NetworkShellData }) {
  const { t } = useTranslation()
  const { canManage } = useAuth()
  const [query, setQuery] = useState("")
  const { network, devices, routes } = data

  // The shell already loads the routes; this observer only adds the retry
  // policy from lib/query-retry and gives the page an error state to show.
  // Same query key, so no extra request is made.
  const routesQuery = useListNetworkRoutes(network.id, { query: retryableQuery })
  const clientsQuery = useListWireguardClients(network.id)
  const clients = useMemo(
    () => (Array.isArray(clientsQuery.data?.data) ? clientsQuery.data.data : []),
    [clientsQuery.data]
  )
  const deviationsQuery = useListNetworkDeviations(network.id, {
    query: { staleTime: 30_000 },
  })
  const deviations = useMemo(
    () => summarizeDeviations(devices, deviationsQuery.data?.data ?? []),
    [devices, deviationsQuery.data]
  )

  // Pending devices belong to the decisions block, not to this list.
  const rows = useMemo(
    () => devices.filter((device) => device.state !== "pending"),
    [devices]
  )
  const nameById = useMemo(
    () => new Map(devices.map((device) => [device.id, deviceDisplayName(device)])),
    [devices]
  )

  const needle = query.trim().toLowerCase()
  const shown = rows.filter((device) =>
    [
      deviceDisplayName(device),
      device.hostname,
      device.label,
      device.description ?? "",
      device.virtualIpv4 ?? "",
      device.machineId,
      ...device.tags,
    ]
      .join(" ")
      .toLowerCase()
      .includes(needle)
  )
  const shownClients = clients.filter((client) =>
    `${client.name} ${client.virtualIpv4} ${client.tags.join(" ")}`
      .toLowerCase()
      .includes(needle)
  )
  // A personal link nobody has used yet: the device that "does not connect".
  const unused = canManage
    ? data.invites.filter(
        (invite) =>
          invite.status === "active" && invite.maxUses === 1 && invite.uses === 0
      )
    : []
  const total = rows.length + clients.length

  return (
    <>
      <ApprovalsPanel
        devices={devices}
        deviations={deviations}
        invites={data.invites}
        networkId={network.id}
        routes={routes}
      />

      {data.isolated ? <NoMeetingPoint data={data} /> : null}

      {routesQuery.isError ? (
        <RouteLoadError
          className="mb-4"
          onRetry={() => void routesQuery.refetch()}
          pending={routesQuery.isFetching}
        />
      ) : null}

      {data.devicesFailed ? (
        <LoadError className="mb-4" onRetry={data.retryDevices} />
      ) : data.devicesLoading ? (
        <InsetSection title={t("network.tabs.devices")}>
          {[0, 1, 2].map((row) => (
            <div className="flex h-16 items-center gap-3.5 px-4 sm:px-5" key={row}>
              <Skeleton className="size-9 rounded-[9px]" />
              <Skeleton className="h-4 w-48" />
            </div>
          ))}
        </InsetSection>
      ) : total === 0 ? (
        devices.length > 0 ? null : (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <MonitorSmartphoneIcon />
              </EmptyMedia>
              <EmptyTitle>{t("networkUi.home.emptyTitle")}</EmptyTitle>
              <EmptyDescription>
                {canManage
                  ? t("networkUi.home.emptyText")
                  : t("networkUi.home.emptyMember")}
              </EmptyDescription>
            </EmptyHeader>
            {canManage ? (
              <EmptyContent>
                <Button onClick={() => data.openAddDevice()}>
                  <PlusIcon className="size-4" />
                  {t("network.addDevice")}
                </Button>
              </EmptyContent>
            ) : null}
          </Empty>
        )
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-3">
            {total >= SEARCH_FROM ? (
              <div className="relative sm:max-w-[320px]">
                <SearchIcon
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-fg-3"
                />
                <Input
                  aria-label={t("devices.searchLabel")}
                  className="min-h-11 pl-9 text-ellipsis sm:min-h-10"
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={t("devices.searchPlaceholder")}
                  type="search"
                  value={query}
                />
              </div>
            ) : null}
            {shown.length + shownClients.length === 0 ? (
              <p className="flex min-h-28 items-center justify-center px-4 text-center text-sm text-fg-3">
                {t("devices.noMatches")}
              </p>
            ) : (
              <InsetSection title={t("network.tabs.devices")}>
                {shown.map((device) => (
                  <NetworkDeviceRow
                    device={device}
                    exitName={
                      device.exitNodeDeviceId
                        ? nameById.get(device.exitNodeDeviceId)
                        : null
                    }
                    isolated={data.isolated}
                    key={device.id}
                    routes={routes.filter((route) => route.deviceId === device.id)}
                  />
                ))}
                {shownClients.map((client) => (
                  <PhoneRow client={client} key={client.id} />
                ))}
                {needle
                  ? null
                  : unused.map((invite) => (
                      <UnusedInviteRow
                        createdAt={invite.createdAt}
                        key={invite.id}
                        label={invite.label}
                        onNewLink={() => data.openAddDevice()}
                      />
                    ))}
              </InsetSection>
            )}
          </div>
          <NetworkAbilities
            devices={devices}
            network={network}
            onAddPhone={() => data.openAddDevice("iphone")}
            routes={routes}
          />
        </div>
      )}
    </>
  )
}

/** Devices reach the panel but not each other; offers the shortest way out. */
function NoMeetingPoint({ data }: { data: NetworkShellData }) {
  const { t } = useTranslation()
  const { isAdmin } = useAuth()
  const server = useEasyplaneServer(data.network)
  const settings = `/networks/${data.network.id}/settings/connection`
  const hasServer = data.network.rendezvous.configured
  return (
    <section className="mb-5 flex flex-col gap-4 rounded-xl bg-warn-soft px-4 py-4 ring-1 ring-warn-line sm:px-5">
      <div className="flex items-start gap-3">
        <TriangleAlertIcon
          aria-hidden="true"
          className="mt-0.5 size-[18px] flex-none text-warn"
        />
        <div className="min-w-0">
          <h2 className="font-semibold">{t("networkUi.trouble.title")}</h2>
          <p className="mt-1 text-[13px] text-pretty text-fg-2">
            {isAdmin
              ? hasServer
                ? t("networkUi.trouble.textServer")
                : t("networkUi.trouble.text")
              : t("networkUi.trouble.textMember")}
          </p>
        </div>
      </div>
      {isAdmin ? (
        <div className="flex flex-wrap gap-2 sm:pl-[30px]">
          {hasServer ? (
            <Button disabled={server.pending} onClick={server.turnOn} size="sm">
              {t("networkUi.trouble.turnOnServer")}
            </Button>
          ) : null}
          <LinkButton
            href={settings}
            size="sm"
            variant={hasServer ? "outline" : "default"}
          >
            {hasServer
              ? t("networkUi.trouble.otherWays")
              : t("networkUi.meeting.choose")}
          </LinkButton>
        </div>
      ) : null}
      {server.dialog}
    </section>
  )
}

function RowFrame({
  href,
  name,
  icon,
  detail,
  status,
}: {
  href: string
  name: string
  icon: ReactNode
  detail: string
  status: ReactNode
}) {
  const { t } = useTranslation()
  return (
    <Link
      aria-label={t("devices.openDevice", { name })}
      className="flex min-h-16 min-w-0 items-center gap-3.5 px-4 py-3 transition-colors hover:bg-surface-2/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none sm:px-5"
      href={href}
    >
      <span className="grid size-9 flex-none place-items-center rounded-[9px] bg-surface-2 text-fg-2 ring-1 ring-line">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13.5px] font-medium">{name}</span>
        <span className="mt-0.5 block text-[13px] text-pretty text-fg-3">
          {detail}
        </span>
        <span className="mt-1 flex items-center gap-2 text-[13px] text-fg-2 sm:hidden">
          {status}
        </span>
      </span>
      <span className="flex flex-none items-center gap-2 text-[13px] text-fg-2 max-sm:hidden">
        {status}
      </span>
      <ChevronRightIcon aria-hidden="true" className="size-4 flex-none text-fg-3" />
    </Link>
  )
}

function NetworkDeviceRow({
  device,
  routes,
  exitName,
  isolated,
}: {
  device: ListDevices200Item
  routes: NetworkShellData["routes"]
  exitName?: string | null
  isolated: boolean
}) {
  const { t, i18n } = useTranslation()
  const status = deriveDeviceStatus(device)
  const alone = isolated && status.connected
  return (
    <RowFrame
      detail={devicePurpose(t, device, routes, exitName)}
      href={`/devices/${device.id}`}
      icon={
        <DeviceIcon className="size-4" hostname={device.hostname} os={device.os} />
      }
      name={deviceDisplayName(device)}
      status={
        alone ? (
          <>
            <TriangleAlertIcon aria-hidden="true" className="size-3.5 text-warn" />
            {t("networkUi.trouble.alone")}
          </>
        ) : (
          <>
            {status.kind === "push-failed" || status.kind === "kept-out" ? (
              <TriangleAlertIcon aria-hidden="true" className="size-3.5 text-warn" />
            ) : null}
            <Dot online={status.connected} />
            {/* What failed is in the line above; the device itself is online. */}
            {status.kind === "push-failed"
              ? t("redesign.status.online")
              : deviceStatusLine(t, status, device.lastSeenAt, i18n.language)}
          </>
        )
      }
    />
  )
}

/** A phone that joined with a QR code; it is one of the devices here. */
function PhoneRow({ client }: { client: ListWireguardClients200Item }) {
  const { t } = useTranslation()
  return (
    <RowFrame
      detail={t("networkUi.phone.rowDetail", { name: client.hubHostname })}
      href={`/devices/wg/${client.id}`}
      icon={<SmartphoneIcon className="size-4" />}
      name={client.name}
      status={
        <>
          <Dot online={client.state === "online"} />
          {t(`networkUi.phone.status.${client.state}`)}
        </>
      }
    />
  )
}

function UnusedInviteRow({
  label,
  createdAt,
  onNewLink,
}: {
  label: string
  createdAt: string
  onNewLink: () => void
}) {
  const { t, i18n } = useTranslation()
  return (
    <SettingLine
      detail={t("networkUi.home.unusedText", {
        when: formatRelativeTime(createdAt, i18n.language) ?? "",
      })}
      icon={<MonitorSmartphoneIcon aria-hidden="true" />}
      stack
      title={label || t("networkUi.home.unusedTitle")}
    >
      <Button onClick={onNewLink} size="sm" variant="outline">
        {t("networkUi.home.newLink")}
      </Button>
    </SettingLine>
  )
}
