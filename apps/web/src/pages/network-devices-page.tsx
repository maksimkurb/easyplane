import { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "wouter"
import { SearchIcon } from "lucide-react"

import {
  useListNetworkDeviations,
  useListNetworkRoutes,
} from "@/api/generated/easyplane"
import type {
  ListDevices200Item,
  ListNetworkDeviations200Item,
} from "@/api/generated/model"
import { ApprovalsPanel } from "@/components/network/approvals-panel"
import {
  NetworkShell,
  type NetworkShellData,
} from "@/components/network/network-shell"
import { NetworkWireguardGroup } from "@/components/network/network-wireguard-group"
import { DeviceStatusDot } from "@/components/device-status"
import { InsetSection } from "@/components/device/device-inset"
import { RouteLoadError } from "@/components/routes/route-load-error"
import { LoadError } from "@/components/shared/load-error"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { deriveDeviceStatus, deviceDisplayName, deviceStatusLine } from "@/lib/device-status"
import { deviceGroup } from "@/lib/device-presentation"
import { devicePurpose } from "@/lib/network-presentation"
import { retryableQuery } from "@/lib/query-retry"
import { MonitorSmartphoneIcon } from "lucide-react"

export function NetworkDevicesPage({ networkId }: { networkId: string }) {
  return (
    <NetworkShell networkId={networkId} tab="devices">
      {(data) => <DevicesTab data={data} />}
    </NetworkShell>
  )
}

function DevicesTab({ data }: { data: NetworkShellData }) {
  const { t } = useTranslation()
  const [query, setQuery] = useState("")

  // The shell already loads the routes; this observer only adds the retry
  // policy from lib/query-retry and gives the page an error state to show.
  // Same query key, so no extra request is made.
  const routesQuery = useListNetworkRoutes(data.network.id, {
    query: retryableQuery,
  })

  // Pending devices belong to the approvals block, not to this list.
  const rows = useMemo(
    () => data.devices.filter((device) => device.state !== "pending"),
    [data.devices]
  )

  const routesByDevice = useMemo(() => {
    const map = new Map<string, Array<{ kind: "subnet" | "exit_node"; state: "pending" | "approved" | "rejected" }>>()
    for (const route of data.routes) {
      const list = map.get(route.deviceId) ?? []
      list.push({ kind: route.kind, state: route.state })
      map.set(route.deviceId, list)
    }
    return map
  }, [data.routes])

  const approved = useMemo(
    () => rows.filter((device) => device.state === "approved"),
    [rows]
  )
  const deviationsQuery = useListNetworkDeviations(data.network.id, {
    query: { staleTime: 30_000 },
  })

  const exitDeviationByDevice = useMemo(() => {
    const map = new Map<string, ListNetworkDeviations200Item>()
    for (const deviation of deviationsQuery.data?.data ?? []) {
      if (deviation.field === "exit_nodes") {
        map.set(deviation.deviceId, deviation)
      }
    }
    return map
  }, [deviationsQuery.data])

  const nameById = useMemo(
    () => new Map(data.devices.map((device) => [device.id, deviceDisplayName(device)])),
    [data.devices]
  )
  const idByIp = useMemo(
    () =>
      new Map(
        data.devices
          .filter((device) => device.virtualIpv4)
          .map((device) => [device.virtualIpv4 as string, device.id])
      ),
    [data.devices]
  )

  const deviations = useMemo(
    () =>
      approved.flatMap((device) => {
        const deviation = exitDeviationByDevice.get(device.id)
        if (!deviation) return []
        const values = Array.isArray(deviation.clientValue)
          ? (deviation.clientValue as unknown[]).filter(
              (value): value is string => typeof value === "string"
            )
          : []
        const clientId = values
          .map((value) => idByIp.get(value))
          .find((value): value is string => Boolean(value))
        const clientName = clientId
          ? (nameById.get(clientId) ?? values[0] ?? "")
          : (values[0] ?? "")
        const panelName = device.exitNodeDeviceId
          ? (nameById.get(device.exitNodeDeviceId) ?? null)
          : null
        return [
          {
            deviceId: device.id,
            deviceName: deviceDisplayName(device),
            clientName,
            panelName,
          },
        ]
      }),
    [approved, exitDeviationByDevice, idByIp, nameById]
  )

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return rows
    return rows.filter((device) => {
      const haystack = [
        deviceDisplayName(device),
        device.hostname,
        device.label,
        device.description ?? "",
        device.dnsName ?? "",
        device.virtualIpv4 ?? "",
        device.machineId,
        ...device.tags,
      ]
        .join(" ")
        .toLowerCase()
      return haystack.includes(needle)
    })
  }, [rows, query])

  const groups = useMemo(
    () => [
      {
        key: "infrastructure",
        title: t("redesign.network.routers"),
        devices: filtered.filter(
          (device) => deviceGroup(device.os) === "infrastructure"
        ),
      },
      {
        key: "personal",
        title: t("redesign.network.personal"),
        devices: filtered.filter(
          (device) => deviceGroup(device.os) === "personal"
        ),
      },
    ],
    [filtered, t]
  )

  return (
    <>
      <ApprovalsPanel
        devices={data.devices}
        deviations={deviations}
        invites={data.invites}
        networkId={data.network.id}
        routes={data.routes}
      />

      {routesQuery.isError ? (
        <RouteLoadError
          className="mb-4"
          onRetry={() => void routesQuery.refetch()}
          pending={routesQuery.isFetching}
        />
      ) : null}

      {data.devicesFailed ? (
        <LoadError className="mb-4" onRetry={data.retryDevices} />
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <div className="relative min-w-0 flex-1 sm:max-w-[320px] sm:flex-none">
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
          </div>

          {rows.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <MonitorSmartphoneIcon />
                </EmptyMedia>
                <EmptyTitle>{t("devices.title")}</EmptyTitle>
                <EmptyDescription>{t("devices.empty")}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : filtered.length === 0 ? (
            <p className="flex min-h-28 items-center justify-center px-4 text-center text-sm text-fg-3">
              {t("devices.noMatches")}
            </p>
          ) : (
            <div className="flex flex-col gap-5">
              {groups.map((group) =>
                group.devices.length === 0 ? null : (
                  <InsetSection key={group.key} title={group.title}>
                    {group.devices.map((device) => (
                      <NetworkDeviceRow
                        device={device}
                        key={device.id}
                        routes={routesByDevice.get(device.id) ?? []}
                      />
                    ))}
                  </InsetSection>
                )
              )}
            </div>
          )}

          <div className="mt-5">
            <NetworkWireguardGroup
              devices={data.devices}
              networkId={data.network.id}
            />
          </div>
        </>
      )}
    </>
  )
}

function NetworkDeviceRow({
  device,
  routes,
}: {
  device: ListDevices200Item
  routes: Array<{ kind: "subnet" | "exit_node"; state: "pending" | "approved" | "rejected" }>
}) {
  const { t, i18n } = useTranslation()
  const status = deriveDeviceStatus(device)
  const name = deviceDisplayName(device)

  return (
    <Link
      aria-label={t("devices.openDevice", { name })}
      className="flex min-h-14 min-w-0 items-center gap-3 px-4 py-2.5 transition-colors hover:bg-surface-2/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none sm:px-5"
      href={`/devices/${device.id}`}
    >
      <DeviceStatusDot status={status} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13.5px] font-medium">
          {name}
        </span>
        <span className="block truncate text-[13px] text-fg-3">
          {devicePurpose(t, device, routes)}
        </span>
      </span>
      <span className="flex-none font-mono text-[13px] text-fg-3">
        {device.virtualIpv4 ?? t("common.none")}
      </span>
      <span className="w-[110px] flex-none text-right text-[13px] text-fg-3 sm:w-[150px]">
        {deviceStatusLine(t, status, device.lastSeenAt, i18n.language)}
      </span>
    </Link>
  )
}
