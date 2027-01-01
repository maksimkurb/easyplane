import { useTranslation } from "react-i18next"
import { GlobeIcon, HouseIcon } from "lucide-react"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import {
  getGetNetworkQueryKey,
  getListDeviceRoutesQueryKey,
  getListDevicesQueryKey,
  getListNetworkRoutesQueryKey,
  getListNetworksQueryKey,
  useDecideDeviceRoute,
  useListUsers,
} from "@/api/generated/easyplane"
import type { ListNetworkRoutes200RoutesItem } from "@/api/generated/model"
import { useAuth } from "@/auth/auth-context"
import { DecisionRow } from "@/components/network/decision-row"
import { errorText } from "@/lib/error-text"

/**
 * A device, or a person, offers the internet or a home network to the others.
 * It says who asked: a device declares it in its own settings, a person asks
 * in the panel. Undo is the opposite decision.
 */
export function PendingRouteApprovalRow({
  route,
  networkId,
}: {
  route: ListNetworkRoutes200RoutesItem
  networkId: string
}) {
  const { t } = useTranslation()
  const { isAdmin } = useAuth()
  const queryClient = useQueryClient()
  const users = useListUsers({
    query: { enabled: isAdmin && route.requestedBy !== null },
  })
  const person = Array.isArray(users.data?.data)
    ? users.data.data.find((user) => user.id === route.requestedBy)
    : undefined

  const decide = useDecideDeviceRoute({
    mutation: {
      onError: (error) => {
        toast.error(errorText(t, error))
      },
    },
  })
  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({
        queryKey: getListNetworkRoutesQueryKey(networkId),
      }),
      queryClient.invalidateQueries({
        queryKey: getListDeviceRoutesQueryKey(route.deviceId),
      }),
      queryClient.invalidateQueries({ queryKey: getListDevicesQueryKey() }),
      queryClient.invalidateQueries({ queryKey: getListNetworksQueryKey() }),
      queryClient.invalidateQueries({ queryKey: getGetNetworkQueryKey(networkId) }),
    ])

  const kind = route.kind === "exit_node" ? "internet" : "home"
  const name = route.deviceHostname
  const params = {
    name,
    cidr: route.cidr,
    person: person?.displayName || person?.email || "",
  }
  // Awaited: the row may be gone before the answer arrives (see PendingDeviceRow).
  const answer = async (
    state: "approved" | "rejected",
    message: string,
    undoable = true
  ) => {
    try {
      await decide.mutateAsync({ routeId: route.id, data: { state } })
    } catch {
      return // told by `onError`
    }
    toast.success(
      message,
      undoable
        ? {
            action: {
              label: t("common.undo"),
              onClick: () =>
                void answer(
                  state === "approved" ? "rejected" : "approved",
                  t("settings.undone"),
                  false
                ),
            },
          }
        : undefined
    )
    await invalidate()
  }

  return (
    <DecisionRow
      canDecide={isAdmin}
      detail={[
        route.source === "device_declared"
          ? t("networkUi.decisions.setOnDevice")
          : null,
        t(`networkUi.decisions.${kind}.effect`, params),
      ]
        .filter(Boolean)
        .join(" ")}
      icon={kind === "internet" ? <GlobeIcon /> : <HouseIcon />}
      name={name}
      onAccept={() =>
        void answer("approved", t(`networkUi.decisions.${kind}.accepted`, params))
      }
      onDecline={() =>
        void answer("rejected", t("networkUi.decisions.declined", params))
      }
      pending={decide.isPending}
      title={
        person
          ? t(`networkUi.decisions.${kind}.asks`, params)
          : t(`networkUi.decisions.${kind}.offers`, params)
      }
    />
  )
}
