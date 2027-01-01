import { useTranslation } from "react-i18next"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import {
  getGetDeviceQueryKey,
  getListDeviceDeviationsQueryKey,
  getListDeviceExitNodeTargetsQueryKey,
  getListDevicesQueryKey,
  getListNetworkDeviationsQueryKey,
  useGetNetwork,
  useListDeviceDeviations,
  useListDeviceExitNodeTargets,
  useListDevices,
  useRevertDeviceDeviation,
  useUpdateDeviceExitNode,
} from "@/api/generated/easyplane"
import type { GetDevice200 } from "@/api/generated/model"
import { apiErrorMessage } from "@/api/client"
import { useAuth } from "@/auth/auth-context"
import { Button } from "@/components/ui/button"

/**
 * A client that changed its own internet exit concerns only itself, so nobody
 * has to decide anything. With access rules on the exit admits only devices
 * that chose it in the panel, and then the banner says so. An admin can adopt
 * the value or put the panel's one back; the API allows nobody else.
 */
export function DeviceDeviationBanner({ device }: { device: GetDevice200 }) {
  const { t } = useTranslation()
  const { isAdmin } = useAuth()
  const queryClient = useQueryClient()
  const deviations = useListDeviceDeviations(device.id)
  const devices = useListDevices(
    device.networkId ? { networkId: device.networkId } : undefined,
    { query: { enabled: Boolean(device.networkId) } }
  )
  const network = useGetNetwork(device.networkId)
  const exitTargets = useListDeviceExitNodeTargets(device.id)

  const refresh = async () => {
    await queryClient.invalidateQueries({
      queryKey: getGetDeviceQueryKey(device.id),
    })
    await queryClient.invalidateQueries({
      queryKey: getListDeviceDeviationsQueryKey(device.id),
    })
    if (device.networkId) {
      await queryClient.invalidateQueries({
        queryKey: getListNetworkDeviationsQueryKey(device.networkId),
      })
    }
    await queryClient.invalidateQueries({
      queryKey: getListDeviceExitNodeTargetsQueryKey(device.id),
    })
    await queryClient.invalidateQueries({ queryKey: getListDevicesQueryKey() })
  }

  const updateExit = useUpdateDeviceExitNode({
    mutation: {
      onSuccess: async () => {
        toast.success(t("redesign.device.deviation.kept"))
        await refresh()
      },
      onError: (error) =>
        toast.error(apiErrorMessage(error, t("common.error"))),
    },
  })
  const revert = useRevertDeviceDeviation({
    mutation: {
      onSuccess: async () => {
        toast.success(t("redesign.device.deviation.reverted"))
        await refresh()
      },
      onError: (error) =>
        toast.error(apiErrorMessage(error, t("common.error"))),
    },
  })

  const deviation = (deviations.data?.data ?? []).find(
    (entry) => entry.field === "exit_nodes"
  )
  if (!deviation) return null

  const rows = devices.data?.data ?? []
  const targetByIp = new Map(
    rows
      .filter((entry) => entry.virtualIpv4)
      .map((entry) => [entry.virtualIpv4 as string, entry])
  )
  const clientValues = Array.isArray(deviation.clientValue)
    ? (deviation.clientValue as unknown[])
        .filter((value): value is string => typeof value === "string")
        .map((value) => targetByIp.get(value)?.id ?? null)
    : []
  const clientIp = Array.isArray(deviation.clientValue)
    ? (deviation.clientValue as unknown[]).find(
        (value): value is string => typeof value === "string"
      ) ?? null
    : null
  const clientName =
    (clientIp ? targetByIp.get(clientIp) : null)?.dnsName ??
    (clientIp ? targetByIp.get(clientIp) : null)?.hostname ??
    clientIp ??
    t("common.none")
  const adoptedDeviceId = clientValues.find((id): id is string => Boolean(id))
  const eligibleTargetIds = new Set(
    (exitTargets.data?.data.targets ?? [])
      .filter((target) => target.eligible)
      .map((target) => target.deviceId)
  )

  const panelName = device.exitNodeDeviceId
    ? (rows.find((entry) => entry.id === device.exitNodeDeviceId)?.dnsName ??
      rows.find((entry) => entry.id === device.exitNodeDeviceId)?.hostname ??
      null)
    : null

  return (
    <section
      aria-label={t("redesign.device.deviation.keep", { name: clientName })}
      className="flex flex-wrap items-center gap-3 rounded-xl bg-warn-soft px-4 py-3.5 ring-1 ring-warn-line"
    >
      <p className="min-w-[16rem] flex-1 text-[14px] leading-5 text-pretty">
        {panelName
          ? t("redesign.device.deviation.clientPanel", {
              name: clientName,
              panel: panelName,
            })
          : t("redesign.device.deviation.client", { name: clientName })}{" "}
        {network.data?.data.policyMode === "rules"
          ? t("devicePage.deviation.rules")
          : t("devicePage.deviation.open")}
      </p>
      {isAdmin ? (
        <div className="flex flex-wrap gap-2">
          {adoptedDeviceId && eligibleTargetIds.has(adoptedDeviceId) ? (
            <Button
              disabled={updateExit.isPending}
              onClick={() =>
                updateExit.mutate({
                  deviceId: device.id,
                  data: { deviceId: adoptedDeviceId },
                })
              }
              size="sm"
              variant="outline"
            >
              {t("redesign.device.deviation.keep", { name: clientName })}
            </Button>
          ) : null}
          <Button
            disabled={revert.isPending}
            onClick={() =>
              revert.mutate({ deviceId: device.id, field: "exit_nodes" })
            }
            size="sm"
          >
            {t("redesign.device.deviation.revert")}
          </Button>
        </div>
      ) : null}
    </section>
  )
}
