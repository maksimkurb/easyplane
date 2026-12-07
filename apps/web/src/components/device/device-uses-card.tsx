import { useTranslation } from "react-i18next"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import {
  getGetDeviceQueryKey,
  getListDeviceExitNodeTargetsQueryKey,
  getListDeviceRevisionsQueryKey,
  getListDevicesQueryKey,
  useCreateDeviceRevision,
  useListDeviceExitNodeTargets,
  useUpdateDeviceExitNode,
} from "@/api/generated/easyplane"
import type {
  GetDevice200,
  ListDeviceRevisions200Item,
} from "@/api/generated/model"
import { useAuth } from "@/auth/auth-context"
import { InsetRow, InsetSection } from "@/components/device/device-inset"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"

/**
 * What the device takes from the mesh. "Subnets of other devices" is the
 * accept-routes revision flag; the internet exit is the existing exit-node
 * selection. Both are revision content, so they go through the same APIs as
 * before.
 */
export function DeviceUsesCard({
  device,
  revisions,
  className,
}: {
  device: GetDevice200
  revisions: ListDeviceRevisions200Item[]
  className?: string
}) {
  const { t } = useTranslation()
  const { canManage } = useAuth()
  const queryClient = useQueryClient()
  const revision = revisions[0]
  const latestConfig = (revision?.config ?? {}) as Record<string, unknown>
  const acceptRoutes = latestConfig.acceptRoutes === true

  const options = useListDeviceExitNodeTargets(device.id)
  const selected = options.data?.data.selected ?? null
  const targets = options.data?.data.targets ?? []

  const invalidate = async () => {
    await queryClient.invalidateQueries({
      queryKey: getListDeviceExitNodeTargetsQueryKey(device.id),
    })
    await queryClient.invalidateQueries({
      queryKey: getGetDeviceQueryKey(device.id),
    })
    await queryClient.invalidateQueries({
      queryKey: getListDeviceRevisionsQueryKey(device.id),
    })
    await queryClient.invalidateQueries({ queryKey: getListDevicesQueryKey() })
  }

  const createRevision = useCreateDeviceRevision({
    mutation: {
      onSuccess: async () => {
        toast.success(t("devices.detail.revisionCreated"))
        await invalidate()
      },
      onError: (error) =>
        toast.error(error instanceof Error ? error.message : t("common.error")),
    },
  })
  const updateExit = useUpdateDeviceExitNode({
    mutation: {
      onSuccess: async () => {
        toast.success(t("redesign.device.exitUpdated"))
        await invalidate()
      },
      onError: (error) =>
        toast.error(error instanceof Error ? error.message : t("common.error")),
    },
  })

  const selectable =
    selected && !targets.some((entry) => entry.deviceId === selected.deviceId)
      ? [selected, ...targets]
      : targets

  return (
    <InsetSection className={className} title={t("redesign.device.uses")}>
      <InsetRow>
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-medium">
            {t("redesign.device.otherSubnets")}
          </p>
        </div>
        <Switch
          aria-label={t("redesign.device.otherSubnets")}
          checked={acceptRoutes}
          disabled={!canManage || createRevision.isPending || !revision}
          onCheckedChange={(checked) =>
            createRevision.mutate({
              deviceId: device.id,
              data: {
                config: { ...latestConfig, acceptRoutes: checked === true },
                note: t("routes.acceptRoutesNote"),
              },
            })
          }
        />
      </InsetRow>

      <InsetRow>
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-medium">
            {t("redesign.device.internetExit")}
          </p>
        </div>
        {canManage ? (
          <Select
            items={[
              { value: "__none", label: t("redesign.device.noExit") },
              ...selectable.map((entry) => ({
                value: entry.deviceId,
                label: entry.hostname,
              })),
            ]}
            onValueChange={(value) => {
              if (!value) return
              updateExit.mutate({
                deviceId: device.id,
                data: { deviceId: value === "__none" ? null : value },
              })
            }}
            value={selected?.deviceId ?? "__none"}
          >
            <SelectTrigger
              aria-label={t("redesign.device.internetExit")}
              className="h-9 w-auto max-w-[60%] border-0 bg-transparent px-2 text-right text-[13.5px] shadow-none hover:bg-surface-2"
              disabled={updateExit.isPending}
              size="sm"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none">{t("redesign.device.noExit")}</SelectItem>
              {selectable.map((entry) => (
                <SelectItem key={entry.deviceId} value={entry.deviceId}>
                  {entry.hostname}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <span className="text-[13.5px] text-fg-2">
            {selected?.hostname ?? t("redesign.device.noExit")}
          </span>
        )}
      </InsetRow>
    </InsetSection>
  )
}
