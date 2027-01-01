import { useTranslation } from "react-i18next"

import type { ListWireguardClients200Item } from "@/api/generated/model"
import { PhoneCode } from "@/components/device/phone-code"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"

/**
 * The QR code of an existing phone. The code is fetched on demand from the
 * device it connects through and contains a private key, so it is never cached
 * and never shown anywhere else.
 */
export function WireguardConfigDialog({
  client,
  config,
  loading,
  error,
  open,
  onOpenChange,
  onRetry,
  internetVia,
}: {
  client: ListWireguardClients200Item | null
  config: string | null
  loading: boolean
  error: unknown
  open: boolean
  onOpenChange: (open: boolean) => void
  onRetry?: () => void
  internetVia?: string | null
}) {
  const { t } = useTranslation()
  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>
            {t("networkUi.phone.codeTitle", { name: client?.name ?? "" })}
          </DialogTitle>
        </DialogHeader>
        <PhoneCode
          config={config}
          error={error}
          internetVia={internetVia}
          loading={loading}
          name={client?.name ?? "phone"}
          onRetry={onRetry}
        />
        <DialogFooter>
          <Button
            onClick={() => onOpenChange(false)}
            type="button"
            variant="outline"
          >
            {t("common.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
