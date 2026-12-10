import type { GetNetworkTopology200NodesItem as TopologyNode } from "@/api/generated/model"

function withoutPrefix(ip: string): string {
  return ip.split("/")[0] ?? ip
}

/**
 * A node's display name by its id. Relayed-route bookkeeping stores the
 * address key (`ip:10.144.144.8`) while the same WireGuard client is a
 * `wg:` node with that virtual address, so a plain id lookup would leak the
 * internal key into the drawer. Match the address as a fallback.
 */
export function topologyNodeName(
  nodes: readonly TopologyNode[],
  id: string
): string {
  const direct = nodes.find((node) => node.id === id)
  if (direct?.hostname) return direct.hostname
  if (id.startsWith("ip:")) {
    const ip = withoutPrefix(id.slice(3))
    const byAddress = nodes.find(
      (node) =>
        node.virtualIpv4 !== null && withoutPrefix(node.virtualIpv4) === ip
    )
    if (byAddress?.hostname) return byAddress.hostname
  }
  return direct?.hostname || id
}

/** Comma-separated names for a node's relay list, never raw `ip:` keys. */
export function topologyRelayNames(
  nodes: readonly TopologyNode[],
  ids: readonly string[]
): string {
  return ids.map((id) => topologyNodeName(nodes, id)).join(", ")
}
