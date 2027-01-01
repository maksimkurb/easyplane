import { useState } from "react"
import { useTranslation } from "react-i18next"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import {
  getGetDeviceQueryKey,
  getListDevicesQueryKey,
  useListUsers,
  useSetDeviceOwner,
} from "@/api/generated/easyplane"
import type { GetDevice200 } from "@/api/generated/model"
import { useAuth } from "@/auth/auth-context"
import { DeviceTagsDialog } from "@/components/device/device-tags-dialog"
import {
  InsetRow,
  InsetSection,
  InsetSetting,
  InsetValueRow,
} from "@/components/device/device-inset"
import { CopyInline } from "@/components/shared/copy-inline"
import { Chip } from "@/components/ui/chip"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { versionSummary } from "@/lib/client-version"
import { deviceDisplayName, tagLabel } from "@/lib/device-status"

/** Who the device is. The version gets its own card while it limits something. */
export function DeviceAboutCard({
  device,
  onRename,
  className,
}: {
  device: GetDevice200
  onRename: () => void
  className?: string
}) {
  const { t } = useTranslation()
  const { isAdmin, canManage, me } = useAuth()
  const version = versionSummary(device)
  const queryClient = useQueryClient()
  const users = useListUsers({ query: { enabled: isAdmin } })
  const ownerLoading = users.isLoading || users.isPending

  const setOwner = useSetDeviceOwner({
    mutation: {
      onSuccess: async () => {
        toast.success(t("devices.ownerSaved"))
        await queryClient.invalidateQueries({
          queryKey: getGetDeviceQueryKey(device.id),
        })
        await queryClient.invalidateQueries({
          queryKey: getListDevicesQueryKey(),
        })
      },
      onError: (error) =>
        toast.error(error instanceof Error ? error.message : t("common.error")),
    },
  })

  const mine = device.ownerUserId !== null && device.ownerUserId === me?.user.id

  return (
    <InsetSection className={className} title={t("devicePage.sections.about")}>
      {canManage ? (
        <InsetValueRow
          label={t("devicePage.about.name")}
          onClick={onRename}
          value={deviceDisplayName(device)}
        />
      ) : null}
      {isAdmin ? (
        <InsetSetting label={t("devicePage.about.owner")}>
          {ownerLoading ? (
            <Skeleton className="h-4 w-28" />
          ) : (
            <Select
              items={[
                { value: "__none", label: t("redesign.device.noOwner") },
                ...(users.data?.data ?? []).map((user) => ({
                  value: user.id,
                  label: user.displayName || user.email,
                })),
              ]}
              onValueChange={(value) =>
                value &&
                setOwner.mutate({
                  deviceId: device.id,
                  data: { userId: value === "__none" ? null : value },
                })
              }
              value={device.ownerUserId ?? "__none"}
            >
              <SelectTrigger
                aria-label={t("devicePage.about.owner")}
                className="h-9 w-auto max-w-44 border-0 bg-transparent px-1 text-right text-[13.5px] font-normal shadow-none hover:bg-surface-2"
                size="sm"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none">
                  {t("redesign.device.noOwner")}
                </SelectItem>
                {(users.data?.data ?? []).map((user) => (
                  <SelectItem key={user.id} value={user.id}>
                    {user.displayName || user.email}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </InsetSetting>
      ) : mine ? (
        // Only an admin may read the list of people.
        <InsetSetting label={t("devicePage.about.owner")}>
          <span className="text-[13.5px] text-fg-2">{t("devicePage.about.you")}</span>
        </InsetSetting>
      ) : null}
      <TagsRow device={device} />
      {version.state === "current" ? (
        <InsetSetting hint={t("devicePage.version.all")} label="EasyTier">
          <span className="text-[13.5px] text-fg-2">{device.easytierVersion}</span>
        </InsetSetting>
      ) : null}
      {device.virtualIpv4 ? (
        <InsetSetting label={t("redesign.device.address")}>
          <CopyInline
            label={t("redesign.device.address")}
            value={device.virtualIpv4}
          />
        </InsetSetting>
      ) : null}
    </InsetSection>
  )
}

function TagsRow({ device }: { device: GetDevice200 }) {
  const { t } = useTranslation()
  const { canManage } = useAuth()
  const [open, setOpen] = useState(false)

  return (
    <InsetRow className="flex-wrap gap-2">
      <span className="text-[13.5px] font-medium">{t("devicePage.about.groups")}</span>
      <span className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-1.5">
        {device.tags.length === 0 ? (
          <span className="text-[13px] text-fg-3">—</span>
        ) : (
          device.tags.map((tag) => (
            <Chip key={tag} title={tagLabel(tag)} variant="tag">
              {tagLabel(tag)}
            </Chip>
          ))
        )}
      </span>
      {canManage ? (
        <button
          className="cursor-pointer text-[13px] font-medium text-brand-text hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
          onClick={() => setOpen(true)}
          type="button"
        >
          {t("redesign.device.edit")}
        </button>
      ) : null}
      <DeviceTagsDialog
        currentTags={device.tags}
        deviceId={device.id}
        deviceName={deviceDisplayName(device)}
        onOpenChange={setOpen}
        open={open}
      />
    </InsetRow>
  )
}
