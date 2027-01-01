import { useTranslation } from "react-i18next"

import type { GetDevice200 } from "@/api/generated/model"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { useNetworkSharing } from "@/hooks/use-network-sharing"
import { deviceDisplayName } from "@/lib/device-status"
import { rangeLabel } from "@/lib/home-network"

/** Turning off and deleting, with everything that stops together with it. */
export function DeviceRemovalDialog({
  device,
  operation,
  pending,
  onConfirm,
  onClose,
}: {
  device: GetDevice200
  operation: "block" | "delete" | null
  pending: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const sharing = useNetworkSharing(device.networkId)
  const name = deviceDisplayName(device)
  const users = sharing.usersOf(device.id).map(deviceDisplayName)
  const ranges = sharing.subnets
    .filter((route) => route.deviceId === device.id && route.state === "approved")
    .map((route) => rangeLabel(route.cidr))
  const list = (values: string[]) =>
    new Intl.ListFormat(i18n.language, { type: "conjunction" }).format(values)
  const losses = [
    ...(users.length > 0
      ? [{ label: t("devicePage.removal.internet", { device: name }), text: list(users) }]
      : []),
    ...(ranges.length > 0
      ? [{ label: t("devicePage.removal.lan"), text: list(ranges) }]
      : []),
    ...(device.wireguardClientCount > 0
      ? [
          {
            label: t("devicePage.removal.phones"),
            text: t("devicePage.phones.count", { count: device.wireguardClientCount }),
          },
        ]
      : []),
  ]
  const deleting = operation === "delete"

  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      open={operation !== null}
    >
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>
            {deleting
              ? t("devicePage.removal.deleteTitle", { device: name })
              : t("devicePage.removal.offTitle", { device: name })}
          </DialogTitle>
          <DialogDescription>
            {deleting
              ? t("devicePage.removal.deleteText")
              : t("devicePage.removal.offText")}
          </DialogDescription>
        </DialogHeader>
        {losses.length > 0 ? (
          <section>
            <h3 className="mb-2 text-[13px] font-medium">
              {t("devicePage.removal.also")}
            </h3>
            <ul className="divide-y divide-line rounded-xl ring-1 ring-line">
              {losses.map((loss) => (
                <li className="px-4 py-2.5" key={loss.label}>
                  <p className="text-[13.5px] font-medium">{loss.label}</p>
                  <p className="text-[13px] text-fg-3">{loss.text}</p>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        <p className="text-[13px] text-pretty text-fg-3">
          {deleting
            ? t("devicePage.removal.deleteAlternative")
            : device.knowsSecret
              ? t("devicePage.removal.keyStays")
              : null}
        </p>
        <DialogFooter>
          <Button autoFocus onClick={onClose} type="button" variant="outline">
            {t("common.cancel")}
          </Button>
          <Button
            disabled={pending}
            onClick={onConfirm}
            type="button"
            variant={deleting ? "destructive" : "default"}
          >
            {deleting
              ? t("devicePage.removal.delete")
              : t("devicePage.removal.off")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
