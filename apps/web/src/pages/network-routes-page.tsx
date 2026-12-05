import { NetworkRoutesCard } from "@/components/network-routes-card"
import { NetworkShell } from "@/components/network/network-shell"

/**
 * Subnets and exit nodes of the whole network: who offers what, what is
 * approved, and what devices actually report. Device pages show the same
 * routes for one device; pending requests can be decided here as well as in
 * the approvals block.
 */
export function NetworkRoutesPage({ networkId }: { networkId: string }) {
  return (
    <NetworkShell networkId={networkId} tab="routes">
      {(data) => <NetworkRoutesCard networkId={data.network.id} />}
    </NetworkShell>
  )
}
