import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { useAlignNetworkRendezvousSecret } from "@/api/generated/easyplane"
import type { GetNetwork200 } from "@/api/generated/model"
import { ConfirmDialog } from "@/components/device/confirm-dialog"
import { useNetworkPatch } from "@/hooks/use-network-patch"
import { errorText } from "@/lib/error-text"

/**
 * Turning the EasyPlane server (the bundled rendezvous node) on and off.
 *
 * The node only admits networks with its own key. When the keys differ the
 * network has to take the node's key first, and that changes the key of every
 * device, so this one case asks before it does anything.
 */
export function useEasyplaneServer(network: GetNetwork200) {
  const { t } = useTranslation()
  const { apply, refresh, pending } = useNetworkPatch(network.id)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const align = useAlignNetworkRendezvousSecret({
    mutation: {
      onError: (error) => {
        toast.error(errorText(t, error))
        void refresh()
      },
    },
  })
  const info = network.rendezvous
  const otherKey = info.secretMatches === false
  const replacesBackup = network.derp.enabled

  const enable = () =>
    apply(
      {
        useRendezvous: true,
        ...(replacesBackup ? { derp: { enabled: false } } : {}),
      },
      // The old key cannot be brought back, so undo is offered without it.
      otherKey
        ? undefined
        : {
            useRendezvous: false,
            ...(replacesBackup ? { derp: { enabled: true } } : {}),
          }
    )

  return {
    pending: pending || align.isPending,
    turnOn: () => (info.secretMatches === true ? enable() : setConfirmOpen(true)),
    turnOff: () => apply({ useRendezvous: false }, { useRendezvous: true }),
    dialog: (
      <ConfirmDialog
        confirmLabel={t("networkUi.server.turnOn")}
        description={
          otherKey
            ? t("networkUi.server.confirmOtherKey")
            : t("networkUi.server.confirmUnknownKey")
        }
        onConfirm={() => {
          setConfirmOpen(false)
          if (otherKey) {
            align.mutate({ networkId: network.id }, { onSuccess: enable })
          } else enable()
        }}
        onOpenChange={setConfirmOpen}
        open={confirmOpen}
        title={t("networkUi.server.confirmTitle")}
      />
    ),
  }
}
