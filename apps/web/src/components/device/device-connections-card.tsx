import { useMemo } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "wouter"

import type {
  GetNetworkTopology200LinksItem as TopologyLink,
  GetNetworkTopology200NodesItem as TopologyNode,
} from "@/api/generated/model"
import { InsetRow, InsetSection } from "@/components/device/device-inset"
import { Skeleton } from "@/components/ui/skeleton"

/**
 * Direct and relayed peers from the topology snapshot. The link's own fields
 * decide the words, so this matches what the map draws for the same device.
 */
export function DeviceConnectionsCard({
  networkId,
  deviceId,
  nodes,
  links,
  loading,
  className,
}: {
  networkId: string
  deviceId: string
  nodes: TopologyNode[]
  links: TopologyLink[]
  loading: boolean
  className?: string
}) {
  const { t } = useTranslation()
  const byId = useMemo(
    () => new Map(nodes.map((node) => [node.id, node])),
    [nodes]
  )
  const node = nodes.find((entry) => entry.deviceId === deviceId)
  const connections = node
    ? links.filter(
        (link) => link.source === node.id || link.target === node.id
      )
    : []

  return (
    <InsetSection className={className} title={t("redesign.device.connections")}>
      {loading ? (
        <div className="space-y-2 px-4 py-3 sm:px-5">
          <Skeleton className="h-5 w-full" />
          <Skeleton className="h-5 w-full" />
        </div>
      ) : connections.length === 0 ? (
        <p className="px-4 py-3 text-[13px] text-fg-3 sm:px-5">
          {t("redesign.device.noConnections")}
        </p>
      ) : (
        connections.map((link) => {
          const other = byId.get(
            link.source === node?.id ? link.target : link.source
          )
          return (
            <InsetRow key={link.id}>
              <span className="min-w-0 flex-1 truncate text-[13.5px]">
                {other?.hostname ?? link.target}
              </span>
              <span className="flex-none text-[13px] text-fg-3">
                {link.kind === "direct"
                  ? t("topology.direct")
                  : t("topology.relayed")}
                {" · "}
                {link.latencyMs !== null
                  ? `${link.latencyMs} ms`
                  : t("common.none")}
              </span>
            </InsetRow>
          )
        })
      )}

      <Link
        className="flex min-h-12 items-center px-4 py-2.5 text-[13.5px] font-medium text-brand-text hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none sm:px-5"
        href={`/networks/${networkId}/map`}
      >
        {t("redesign.device.showOnMap")}
      </Link>
    </InsetSection>
  )
}
