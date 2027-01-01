import { useTranslation } from "react-i18next"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import {
  getListDevicesQueryKey,
  useSetDeviceLanGames,
} from "@/api/generated/easyplane"
import type { ListDevices200Item } from "@/api/generated/model"
import { useAuth } from "@/auth/auth-context"
import { InsetSection } from "@/components/device/device-inset"
import { SettingLine, SettingSwitch } from "@/components/network/settings-layout"
import { missingCapability } from "@/lib/client-version"
import { deviceDisplayName } from "@/lib/device-status"
import { errorText } from "@/lib/error-text"

/** Only Windows computers can show their games, so without one it is hidden. */
export function LanGamesSection({ devices }: { devices: ListDevices200Item[] }) {
  const { t } = useTranslation()
  const { isAdmin } = useAuth()
  const queryClient = useQueryClient()
  const save = useSetDeviceLanGames({
    mutation: {
      onSuccess: async ({ data: device }) => {
        toast.success(
          t(device.lanGames ? "extras.games.on" : "extras.games.off", {
            name: deviceDisplayName(device),
          })
        )
        await queryClient.invalidateQueries({ queryKey: getListDevicesQueryKey() })
      },
      onError: (error) => toast.error(errorText(t, error)),
    },
  })
  const computers = devices.filter(
    (device) =>
      device.state === "approved" &&
      device.capabilities.some(
        (entry) => entry.feature === "lanGames" && entry.reason !== "os_unsupported"
      )
  )
  if (computers.length === 0) return null

  return (
    <InsetSection title={t("extras.games.section")}>
      <SettingLine
        detail={t("extras.games.detail")}
        title={t("extras.games.title")}
      />
      {computers.map((device) => {
        const missing = missingCapability(device, "lanGames")
        return (
          <SettingSwitch
            canChange={isAdmin}
            checked={device.lanGames}
            detail={
              missing
                ? missing.status === "unknown"
                  ? t("extras.games.unknown")
                  : t("extras.games.needs", {
                      version: missing.requiredVersion,
                      current: device.easytierVersion.split("-")[0],
                    })
                : undefined
            }
            disabled={save.isPending || (Boolean(missing) && !device.lanGames)}
            key={device.id}
            onChange={(enabled) =>
              save.mutate({ deviceId: device.id, data: { enabled } })
            }
            title={deviceDisplayName(device)}
          />
        )
      })}
    </InsetSection>
  )
}
