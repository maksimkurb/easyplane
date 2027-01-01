import { useTranslation } from "react-i18next"

import { createDeviceRevision } from "@/api/generated/easyplane"
import type {
  GetDevice200,
  ListDeviceRevisions200Item,
} from "@/api/generated/model"
import { useAuth } from "@/auth/auth-context"
import { InsetSection, InsetSetting } from "@/components/device/device-inset"
import { Switch } from "@/components/ui/switch"
import { useSharingAction } from "@/hooks/use-network-sharing"

/** The exception for one device; everywhere else home networks are just visible. */
export function DeviceAcceptRoutes({
  device,
  revisions,
}: {
  device: GetDevice200
  revisions: ListDeviceRevisions200Item[]
}) {
  const { t } = useTranslation()
  const { canManage } = useAuth()
  const { run, busy } = useSharingAction(device.networkId)
  const config = revisions[0]?.config as Record<string, unknown> | undefined
  return (
    <InsetSection title={t("devicePage.expert.receives")}>
      <InsetSetting
        hint={t("devicePage.expert.acceptRoutesHint")}
        label={t("devicePage.expert.acceptRoutes")}
      >
        <Switch
          aria-label={t("devicePage.expert.acceptRoutes")}
          checked={config?.acceptRoutes === true}
          disabled={!canManage || busy || !config}
          onCheckedChange={(checked) =>
            void run(
              () =>
                createDeviceRevision(device.id, {
                  config: { ...config, acceptRoutes: checked },
                  note: t("routes.acceptRoutesNote"),
                }),
              t("devicePage.saved")
            )
          }
        />
      </InsetSetting>
    </InsetSection>
  )
}
