/**
 * Everything in a network that waits for an admin decision: pending devices,
 * pending subnet and exit-node requests, and active client deviations (a
 * changed internet exit still needs a keep/revert decision). The sidebar, the
 * networks list, the network header and the pending page all count it this way.
 */
export function pendingDecisionCount(counts: {
  pending: number
  pendingRoutes: number
  deviations?: number
}): number {
  return counts.pending + counts.pendingRoutes + (counts.deviations ?? 0)
}

export function totalPendingDecisions(
  networks: ReadonlyArray<{
    deviceCounts: {
      pending: number
      pendingRoutes: number
      deviations?: number
    }
  }>
): number {
  return networks.reduce(
    (sum, network) => sum + pendingDecisionCount(network.deviceCounts),
    0
  )
}
