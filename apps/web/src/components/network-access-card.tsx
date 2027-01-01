import { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import {
  LockKeyholeIcon,
  UsersIcon,
} from "lucide-react"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import {
  getGetNetworkQueryKey,
  getListDevicesQueryKey,
  getListNetworksQueryKey,
  useListDevices,
  useSwitchNetworkAccessMode,
} from "@/api/generated/easyplane"
import type { SwitchNetworkAccessModeBodyMode } from "@/api/generated/model"
import { useAuth } from "@/auth/auth-context"
import { SettingSwitch } from "@/components/network/settings-layout"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { deviceDisplayName } from "@/lib/device-status"
import { errorText } from "@/lib/error-text"

/** The network fields the access controls read; works for both DTO shapes. */
export interface AccessCardNetwork {
  id: string
  derp: { enabled: boolean }
  access: {
    mode: "shared_secret" | "credentials"
    anchors: number
    onlineAnchors: number
    members: number
    activeCredentials: number
    expiringCredentials: number
    warnings: Array<
      | "no_anchor"
      | "no_anchor_online"
      | "only_one_anchor"
      | "no_members"
      | "rendezvous_needs_anchor"
      | "credentials_expiring"
    >
  }
}

/**
 * "Lock out a lost device for good": personal device keys instead of one
 * shared network key. Turning it on and off both change every device, so the
 * switch opens one dialog that names what happens.
 */
export function DeviceKeysSetting({
  network,
}: {
  network: AccessCardNetwork
}) {
  const { t } = useTranslation()
  const { isAdmin } = useAuth()
  const [open, setOpen] = useState(false)
  const on = network.access.mode === "credentials"
  const blocked = !on && network.derp.enabled
  return (
    <>
      <SettingSwitch
        canChange={isAdmin}
        checked={on}
        detail={
          blocked ? t("networkUi.keys.blocked") : t("networkUi.keys.detail")
        }
        disabled={blocked}
        onChange={() => setOpen(true)}
        title={t("networkUi.keys.title")}
      />
      {open ? (
        <AccessModeDialog
          network={network}
          onClose={() => setOpen(false)}
          target={on ? "shared_secret" : "credentials"}
        />
      ) : null}
    </>
  )
}

function AccessModeDialog({
  network,
  target,
  onClose,
}: {
  network: AccessCardNetwork
  target: SwitchNetworkAccessModeBodyMode
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  const devicesQuery = useListDevices({ networkId: network.id })
  const devices = useMemo(
    () =>
      (devicesQuery.data?.data ?? []).filter(
        (device) => device.state === "approved"
      ),
    [devicesQuery.data]
  )
  // `null` means "use the default selection". Keeping it derived avoids a
  // setState-in-effect that would reset the user's choice on every refetch.
  const [selection, setSelection] = useState<string[] | null>(null)
  const [choosing, setChoosing] = useState(false)
  // Preselect the devices that already let others in: meeting points, otherwise
  // the single approved device if there is exactly one (the first-device rule).
  const defaultAnchorIds = useMemo(() => {
    const hubs = devices.filter(
      (device) => device.isHub || device.advertisedEndpoints.length > 0
    )
    if (hubs.length > 0) return hubs.map((device) => device.id)
    return devices.length === 1 ? [devices[0]!.id] : []
  }, [devices])
  const anchorIds = selection ?? defaultAnchorIds
  const names = new Intl.ListFormat(i18n.language).format(
    devices
      .filter((device) => anchorIds.includes(device.id))
      .map((device) => deviceDisplayName(device))
  )

  const apply = useSwitchNetworkAccessMode({
    mutation: {
      onSuccess: async () => {
        toast.success(t("settings.saved"))
        onClose()
        await Promise.all([
          queryClient.invalidateQueries({
            queryKey: getGetNetworkQueryKey(network.id),
          }),
          queryClient.invalidateQueries({ queryKey: getListNetworksQueryKey() }),
          queryClient.invalidateQueries({ queryKey: getListDevicesQueryKey() }),
        ])
      },
      onError: (error) => {
        toast.error(errorText(t, error))
      },
    },
  })

  const toggle = (deviceId: string) =>
    setSelection(
      anchorIds.includes(deviceId)
        ? anchorIds.filter((id) => id !== deviceId)
        : [...anchorIds, deviceId]
    )
  const turningOn = target === "credentials"

  return (
    <Dialog onOpenChange={(next) => (next ? undefined : onClose())} open>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>
            {turningOn ? t("networkUi.keys.onTitle") : t("networkUi.keys.offTitle")}
          </DialogTitle>
          <DialogDescription>
            {turningOn ? t("networkUi.keys.onBody") : t("networkUi.keys.offBody")}
          </DialogDescription>
        </DialogHeader>

        {turningOn ? (
          <div className="flex flex-col gap-2 rounded-xl bg-surface-2 px-4 py-3 ring-1 ring-line">
            <p className="font-medium">
              {anchorIds.length > 0
                ? t("networkUi.keys.keeps", { list: names })
                : t("networkUi.keys.keepsNobody")}
            </p>
            <p className="text-[13px] text-fg-2">{t("networkUi.keys.keepsText")}</p>
            {choosing || (!devicesQuery.isLoading && anchorIds.length === 0) ? (
              <div className="max-h-56 overflow-y-auto">
                {devices.map((device) => (
                  <label
                    className="flex min-h-11 items-center gap-2.5 sm:min-h-9"
                    key={device.id}
                  >
                    <Checkbox
                      checked={anchorIds.includes(device.id)}
                      onCheckedChange={() => toggle(device.id)}
                    />
                    {deviceDisplayName(device)}
                  </label>
                ))}
              </div>
            ) : (
              <Button
                className="self-start"
                onClick={() => setChoosing(true)}
                size="sm"
                variant="outline"
              >
                {t("networkUi.keys.choose")}
              </Button>
            )}
          </div>
        ) : null}
        <p className="text-[13px] text-fg-2">
          {turningOn ? t("networkUi.keys.onEffect") : t("networkUi.reconnect")}
        </p>

        <DialogFooter>
          <Button onClick={onClose} type="button" variant="outline">
            {t("common.cancel")}
          </Button>
          <Button
            disabled={apply.isPending || (turningOn && anchorIds.length === 0)}
            onClick={() =>
              apply.mutate({
                networkId: network.id,
                data: turningOn
                  ? { mode: target, anchorDeviceIds: anchorIds }
                  : { mode: target, acknowledge: true },
              })
            }
            type="button"
            variant={turningOn ? "default" : "destructive"}
          >
            {turningOn ? t("networkUi.turnOn") : t("networkUi.keys.offConfirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Small role badge reused by the device list/detail pages. */
export function DeviceRoleBadge({
  role,
  expiresAt,
  status,
}: {
  role: "anchor" | "member"
  expiresAt?: string | null
  status?: "active" | "revoked" | "expired" | null
}) {
  const { t } = useTranslation()
  if (role === "anchor") {
    return (
      <Badge className="gap-1" variant="warning">
        <LockKeyholeIcon className="size-3" />
        {t("access.anchorBadge")}
      </Badge>
    )
  }
  return (
    <Badge
      className="gap-1"
      variant={status === "active" ? "outline" : "destructive"}
    >
      <UsersIcon className="size-3" />
      {t("access.memberBadge")}
      {expiresAt ? (
        <span className="text-[10px] text-muted-foreground">
          {new Date(expiresAt).toLocaleDateString()}
        </span>
      ) : null}
    </Badge>
  )
}
