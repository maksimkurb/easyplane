import { useTranslation } from "react-i18next"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import {
  getGetNetworkQueryKey,
  getListDevicesQueryKey,
  getListInvitesQueryKey,
  getListNetworksQueryKey,
  useApproveDevice,
  useBlockDevice,
} from "@/api/generated/easyplane"
import type { ListDevices200Item } from "@/api/generated/model"
import { useAuth } from "@/auth/auth-context"
import { DeviceIcon } from "@/components/device/device-icon"
import { DecisionRow } from "@/components/network/decision-row"
import { deviceName, deviceOsSummary } from "@/lib/device-presentation"
import { errorText } from "@/lib/error-text"
import { formatRelativeTime } from "@/lib/format"

/**
 * A device that wants to join. The same row is used by the network page, the
 * list of all devices and "Waiting for a decision". Both answers can be undone
 * from the toast: the undo is the opposite answer.
 */
export function PendingDeviceRow({
  device,
  inviteLabel,
}: {
  device: ListDevices200Item
  inviteLabel?: string | null
}) {
  const { t, i18n } = useTranslation()
  const { canManage } = useAuth()
  const queryClient = useQueryClient()
  const name = deviceName(device)
  const when = formatRelativeTime(device.createdAt, i18n.language) ?? ""

  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: getListDevicesQueryKey() }),
      queryClient.invalidateQueries({ queryKey: getListNetworksQueryKey() }),
      queryClient.invalidateQueries({
        queryKey: getListInvitesQueryKey(device.networkId),
      }),
      queryClient.invalidateQueries({
        queryKey: getGetNetworkQueryKey(device.networkId),
      }),
    ])
  const mutation = {
    onError: (error: unknown) => {
      toast.error(errorText(t, error))
    },
  }
  const approve = useApproveDevice({ mutation })
  const block = useBlockDevice({ mutation })
  const accept = () => approve.mutateAsync({ deviceId: device.id, data: {} })
  const decline = () =>
    block.mutateAsync({
      deviceId: device.id,
      data: { acknowledgeAnchorRisk: device.effectiveRole === "anchor" },
    })
  // Awaited, not a `mutate` callback: a live update removes this row before the
  // answer arrives, and callbacks of an unmounted component never run.
  const decide = async (
    answer: () => Promise<unknown>,
    message: string,
    undo?: () => Promise<unknown>
  ) => {
    try {
      await answer()
    } catch {
      return // told by `onError`
    }
    toast.success(
      message,
      undo
        ? {
            action: {
              label: t("common.undo"),
              onClick: () => void decide(undo, t("settings.undone")),
            },
          }
        : undefined
    )
    await invalidate()
  }

  return (
    <DecisionRow
      canDecide={canManage}
      detail={`${deviceOsSummary(device.os)}. ${
        inviteLabel
          ? t("networkUi.decisions.joinedBy", { label: inviteLabel, when })
          : t("networkUi.decisions.joined", { when })
      } ${t("networkUi.decisions.seesNobody")}`}
      icon={<DeviceIcon hostname={device.hostname} os={device.os} />}
      name={name}
      onAccept={() =>
        void decide(accept, t("networkUi.decisions.accepted", { name }), decline)
      }
      onDecline={() =>
        void decide(decline, t("networkUi.decisions.declined", { name }), accept)
      }
      pending={approve.isPending || block.isPending}
      title={t("networkUi.decisions.wantsToJoin", { name })}
    />
  )
}
