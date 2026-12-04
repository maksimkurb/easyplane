import { useTranslation } from "react-i18next"
import { useQueryClient } from "@tanstack/react-query"
import { Undo2Icon } from "lucide-react"
import { toast } from "sonner"

import {
  getGetDeviceQueryKey,
  getListDeviceDeviationsQueryKey,
  getListDeviceExitNodeTargetsQueryKey,
  getListDevicesQueryKey,
  useListDeviceDeviations,
  useListDeviceExitNodeTargets,
  useListDevices,
  useRevertDeviceDeviation,
  useUpdateDeviceExitNode,
} from "@/api/generated/easyplane"
import type { GetDevice200 } from "@/api/generated/model"
import { useAuth } from "@/auth/auth-context"
import { Button } from "@/components/ui/button"
import { Chip } from "@/components/ui/chip"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { deviceDisplayName } from "@/lib/device-status"

/**
 * Device-owned internet exit. The panel selection is a revision; a value the
 * client changed itself is a deviation and is shown under the selector with a
 * revert action. Nothing here creates a revision on behalf of the device.
 */
export function DeviceExitCard({ device }: { device: GetDevice200 }) {
  const { t } = useTranslation()
  const { canManage } = useAuth()
  const queryClient = useQueryClient()

  const options = useListDeviceExitNodeTargets(device.id)
  const deviations = useListDeviceDeviations(device.id)
  const devices = useListDevices(
    device.networkId ? { networkId: device.networkId } : undefined,
    { query: { enabled: Boolean(device.networkId) } }
  )

  const refresh = async () => {
    await queryClient.invalidateQueries({
      queryKey: getGetDeviceQueryKey(device.id),
    })
    await queryClient.invalidateQueries({
      queryKey: getListDeviceExitNodeTargetsQueryKey(device.id),
    })
    await queryClient.invalidateQueries({
      queryKey: getListDeviceDeviationsQueryKey(device.id),
    })
    await queryClient.invalidateQueries({ queryKey: getListDevicesQueryKey() })
  }

  const update = useUpdateDeviceExitNode({
    mutation: {
      onSuccess: refresh,
      onError: (error) =>
        toast.error(error instanceof Error ? error.message : t("common.error")),
    },
  })
  const revert = useRevertDeviceDeviation({
    mutation: {
      onSuccess: refresh,
      onError: (error) =>
        toast.error(error instanceof Error ? error.message : t("common.error")),
    },
  })

  const selected = options.data?.data.selected ?? null
  const targets = options.data?.data.targets ?? []
  const deviation = (deviations.data?.data ?? []).find(
    (entry) => entry.field === "exit_nodes"
  )
  const nameByIp = new Map(
    (devices.data?.data ?? [])
      .filter((entry) => entry.virtualIpv4)
      .map((entry) => [entry.virtualIpv4 as string, deviceDisplayName(entry)])
  )
  const clientValues = Array.isArray(deviation?.clientValue)
    ? (deviation.clientValue as string[]).map(
        (value) => nameByIp.get(value) ?? value
      )
    : []
  const panelValue = selected?.hostname ?? t("devices.exit.none")
  const selectable = selected && !targets.some((entry) => entry.deviceId === selected.deviceId)
    ? [selected, ...targets]
    : targets

  return (
    <section className="rounded-xl bg-card shadow-sm ring-1 ring-line">
      <div className="px-4 pt-4 pb-3 sm:px-5">
        <h2 className="text-base leading-6 font-semibold tracking-[-0.006em]">
          {t("devices.exit.title")}
        </h2>
      </div>
      <div className="border-t border-line px-4 py-3 sm:px-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
          <span className="text-[13px] text-fg-2">
            {t("devices.exit.via")}
          </span>
          {canManage ? (
            <Select
              items={[
                { value: "__none", label: t("devices.exit.none") },
                ...selectable.map((entry) => ({
                  value: entry.deviceId,
                  label: entry.hostname,
                })),
              ]}
              onValueChange={(value) => {
                if (!value) return
                update.mutate({
                  deviceId: device.id,
                  data: { deviceId: value === "__none" ? null : value },
                })
              }}
              value={selected?.deviceId ?? "__none"}
            >
              <SelectTrigger
                aria-label={t("devices.exit.via")}
                className="h-9 w-full sm:max-w-xs"
                disabled={update.isPending}
                size="sm"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none">{t("devices.exit.none")}</SelectItem>
                {selectable.map((entry) => (
                  <SelectItem key={entry.deviceId} value={entry.deviceId}>
                    {entry.hostname}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <span className="text-[13px]">{panelValue}</span>
          )}
        </div>

        {deviation ? (
          <div className="mt-3 flex flex-col gap-2 border-t border-line pt-3 sm:flex-row sm:items-center sm:gap-3">
            <Chip variant="warn">{t("devices.exit.fromDevice")}</Chip>
            <p className="min-w-0 flex-1 font-mono text-xs break-words text-fg-2">
              {panelValue} → {clientValues.join(", ") || "—"}
            </p>
            {canManage ? (
              <Button
                className="max-sm:w-full max-sm:justify-center"
                disabled={revert.isPending}
                onClick={() =>
                  revert.mutate({
                    deviceId: device.id,
                    field: "exit_nodes",
                  })
                }
                size="sm"
                variant="outline"
              >
                <Undo2Icon className="size-4" />
                {t("devices.exit.usePanel")}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  )
}
