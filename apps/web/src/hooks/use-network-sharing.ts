import { useMemo, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import {
  decideDeviceRoute,
  requestDeviceRoute,
  updateDeviceExitNode,
  useListDevices,
  useListNetworkRoutes,
} from "@/api/generated/easyplane"
import type {
  ListDevices200Item,
  ListNetworkRoutes200RoutesItem,
} from "@/api/generated/model"

type Route = ListNetworkRoutes200RoutesItem

/** Who shares what in one network, from the two lists every screen already loads. */
export function useNetworkSharing(networkId: string) {
  const enabled = { query: { enabled: Boolean(networkId) } }
  const devicesQuery = useListDevices({ networkId }, enabled)
  const routesQuery = useListNetworkRoutes(networkId, enabled)
  return useMemo(() => {
    const devices = (
      Array.isArray(devicesQuery.data?.data) ? devicesQuery.data.data : []
    ).filter((device) => device.state === "approved")
    const routes = routesQuery.data?.data.routes ?? []
    const exits = new Map(
      routes
        .filter((route) => route.kind === "exit_node")
        .map((route) => [route.deviceId, route])
    )
    return {
      /** False until both lists are here; "not shared" is unknown before that. */
      ready: devicesQuery.data !== undefined && routesQuery.data !== undefined,
      devices,
      byId: new Map(devices.map((device) => [device.id, device])),
      exits,
      subnets: routes.filter((route) => route.kind === "subnet"),
      sharesInternet: (deviceId: string) =>
        exits.get(deviceId)?.state === "approved",
      usersOf: (deviceId: string): ListDevices200Item[] =>
        devices.filter((device) => device.exitNodeDeviceId === deviceId),
    }
  }, [devicesQuery.data, routesQuery.data])
}

export type NetworkSharing = ReturnType<typeof useNetworkSharing>

/**
 * Runs one decision made in the panel: several requests behave as one action,
 * one toast, one refresh. Server messages are English prose, so a failure is
 * described here and never printed raw.
 */
export function useSharingAction(networkId: string) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)

  const run = async (
    action: () => Promise<unknown>,
    done?: string,
    undo?: () => Promise<unknown>
  ): Promise<boolean> => {
    setBusy(true)
    try {
      await action()
      if (done) {
        toast.success(
          done,
          undo
            ? {
                action: {
                  label: t("devicePage.undo"),
                  onClick: () => void run(undo, t("devicePage.undone")),
                },
              }
            : undefined
        )
      }
      return true
    } catch (error) {
      const status = (error as { status?: number } | null)?.status
      toast.error(
        status === 403
          ? t("devicePage.failedForbidden")
          : t("devicePage.failed")
      )
      return false
    } finally {
      // Several requests may have partly succeeded, so refresh either way.
      await queryClient.invalidateQueries({
        predicate: ({ queryKey }) => {
          const key = String(queryKey[0])
          return (
            key.startsWith("/api/devices") ||
            key.startsWith(`/api/networks/${networkId}`)
          )
        },
      })
      setBusy(false)
    }
  }
  return { run, busy }
}

/** An admin's request is approved by the server at once; nobody is asked twice. */
export const shareInternet = (deviceId: string) =>
  requestDeviceRoute(deviceId, { kind: "exit_node" })

/** Off is a rejected decision, never a delete: the device would offer it again. */
export const declineRoute = (route: Pick<Route, "id">) =>
  decideDeviceRoute(route.id, { state: "rejected" })

export const acceptRoute = (route: Pick<Route, "id">) =>
  decideDeviceRoute(route.id, { state: "approved" })

export const chooseExit = (deviceId: string, exitId: string | null) =>
  updateDeviceExitNode(deviceId, { deviceId: exitId })
