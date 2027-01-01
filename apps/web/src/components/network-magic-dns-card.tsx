import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "wouter"
import { useQueryClient } from "@tanstack/react-query"
import { PencilIcon } from "lucide-react"
import { toast } from "sonner"

import {
  getListDevicesQueryKey,
  getListMagicDnsNamesQueryKey,
  useListMagicDnsNames,
  useRenameDevice,
} from "@/api/generated/easyplane"
import { useAuth } from "@/auth/auth-context"
import { InsetSection } from "@/components/device/device-inset"
import { SettingLine } from "@/components/network/settings-layout"
import { LoadError } from "@/components/shared/load-error"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { normalizeDnsName } from "@/lib/device-presentation"
import { errorText } from "@/lib/error-text"

/** The name every device answers to, with a way to change it. */
export function NetworkMagicDnsCard({ networkId }: { networkId: string }) {
  const { t } = useTranslation()
  const { canManage } = useAuth()
  const queryClient = useQueryClient()
  const namesQuery = useListMagicDnsNames(networkId)
  const [editing, setEditing] = useState<{
    deviceId: string
    name: string
  } | null>(null)
  const dns = namesQuery.data?.data

  const rename = useRenameDevice({
    mutation: {
      onSuccess: async () => {
        setEditing(null)
        toast.success(t("magicDns.renamed"))
        await queryClient.invalidateQueries({
          queryKey: getListMagicDnsNamesQueryKey(networkId),
        })
        await queryClient.invalidateQueries({ queryKey: getListDevicesQueryKey() })
      },
      onError: (error) => {
        toast.error(errorText(t, error))
      },
    },
  })

  if (namesQuery.isError) {
    return (
      <LoadError
        onRetry={() => void namesQuery.refetch()}
        pending={namesQuery.isFetching}
      />
    )
  }
  if (!dns) return null

  return (
    <InsetSection title={t("magicDns.namesTitle")}>
      {dns.names.length === 0 ? (
        <SettingLine muted title={t("magicDns.empty")} />
      ) : null}
      {dns.names.map((name) => (
        <SettingLine
          detail={name.ipv4}
          key={name.deviceId}
          title={
            <Link
              className="break-all hover:underline"
              href={`/devices/${name.deviceId}`}
            >
              {normalizeDnsName(name.fqdn)}
            </Link>
          }
        >
          {canManage ? (
            <Button
              aria-label={t("magicDns.renameFor", { name: name.hostname })}
              className="flex-none"
              onClick={() =>
                setEditing({ deviceId: name.deviceId, name: name.hostname })
              }
              size="icon-sm"
              variant="ghost"
            >
              <PencilIcon className="size-4" />
            </Button>
          ) : null}
        </SettingLine>
      ))}

      <Dialog
        onOpenChange={(open) => (open ? undefined : setEditing(null))}
        open={editing !== null}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>{t("magicDns.renameTitle")}</DialogTitle>
          </DialogHeader>
          {editing ? (
            <form
              id="rename-device"
              onSubmit={(event) => {
                event.preventDefault()
                rename.mutate({
                  deviceId: editing.deviceId,
                  data: { dnsName: editing.name.trim() },
                })
              }}
            >
              <label className="flex flex-col gap-1.5 text-[13px] font-medium">
                {t("magicDns.label")}
                <Input
                  autoFocus
                  onChange={(event) =>
                    setEditing({ ...editing, name: event.target.value })
                  }
                  value={editing.name}
                />
              </label>
              <p className="mt-1.5 text-[13px] text-fg-3">
                {normalizeDnsName(`${editing.name}.${dns.zone}`)}
              </p>
            </form>
          ) : null}
          <DialogFooter>
            <Button onClick={() => setEditing(null)} variant="outline">
              {t("common.cancel")}
            </Button>
            <Button
              disabled={rename.isPending || !editing?.name.trim()}
              form="rename-device"
              type="submit"
            >
              {t("common.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </InsetSection>
  )
}
