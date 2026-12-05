/**
 * Everything in a network that waits for an admin decision: pending devices
 * plus pending subnet and exit-node requests. The sidebar, the networks list,
 * the network header and the pending page all count it this way.
 */
export function pendingDecisionCount(counts: {
  pending: number
  pendingRoutes: number
}): number {
  return counts.pending + counts.pendingRoutes
}

export function totalPendingDecisions(
  networks: ReadonlyArray<{
    deviceCounts: { pending: number; pendingRoutes: number }
  }>
): number {
  return networks.reduce(
    (sum, network) => sum + pendingDecisionCount(network.deviceCounts),
    0
  )
}
