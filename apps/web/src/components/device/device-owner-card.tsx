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
import { InsetRow, InsetSection } from "@/components/device/device-inset"
import { Chip } from "@/components/ui/chip"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { deviceDisplayName, tagLabel } from "@/lib/device-status"

export function DeviceOwnerCard({
  device,
  className,
}: {
  device: GetDevice200
  className?: string
}) {
  const { t } = useTranslation()
  const { isAdmin } = useAuth()
  const queryClient = useQueryClient()
  const users = useListUsers({ query: { enabled: isAdmin } })
  const owner = users.data?.data.find((user) => user.id === device.ownerUserId)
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

  return (
    <InsetSection
      className={className}
      title={t("redesign.device.ownerAndTags")}
    >
      <InsetRow>
        {isAdmin ? (
          ownerLoading ? (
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
                aria-label={t("redesign.device.ownerAndTags")}
                className="h-9 w-full border-0 bg-transparent px-1 text-left text-[13.5px] font-normal shadow-none hover:bg-surface-2"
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
          )
        ) : (
          <span className="min-w-0 flex-1 truncate text-[13.5px]">
            {owner?.displayName || owner?.email || t("redesign.device.noOwner")}
          </span>
        )}
      </InsetRow>

      <TagsRow device={device} />
    </InsetSection>
  )
}

function TagsRow({ device }: { device: GetDevice200 }) {
  const { t } = useTranslation()
  const { canManage } = useAuth()
  const [open, setOpen] = useState(false)

  return (
    <InsetRow className="flex-wrap gap-2">
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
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
