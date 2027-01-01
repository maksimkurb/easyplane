import { useState } from "react"
import { useTranslation } from "react-i18next"
import { useQueryClient } from "@tanstack/react-query"
import { LinkIcon, PlusIcon } from "lucide-react"
import { toast } from "sonner"

import {
  getListInvitesQueryKey,
  useListDevices,
  useRevealNetworkSecret,
  useRevokeInvite,
  useRotateNetworkSecret,
} from "@/api/generated/easyplane"
import type { GetNetwork200, ListInvites200Item } from "@/api/generated/model"
import { useAuth } from "@/auth/auth-context"
import { CopyButton } from "@/components/copy-button"
import { ConfirmDialog } from "@/components/device/confirm-dialog"
import { InsetButtonRow, InsetSection } from "@/components/device/device-inset"
import { DeviceKeysSetting } from "@/components/network-access-card"
import { SettingLine } from "@/components/network/settings-layout"
import { Button } from "@/components/ui/button"
import { useNetworkPatch } from "@/hooks/use-network-patch"
import { deviceDisplayName } from "@/lib/device-status"
import { errorText } from "@/lib/error-text"
import { formatDate } from "@/lib/format"

/** Lost devices, the network key and the links that let devices in. */
export function NetworkSecuritySettings({
  network,
  invites,
  onAddDevice,
}: {
  network: GetNetwork200
  invites: ListInvites200Item[]
  onAddDevice: () => void
}) {
  const { t } = useTranslation()
  const { isAdmin, canManage } = useAuth()

  return (
    <div className="flex flex-col gap-6">
      <InsetSection title={t("networkUi.security.lost")}>
        <DeviceKeysSetting network={network} />
        {network.access.mode === "credentials"
          ? network.access.warnings.map((warning) => (
              <SettingLine
                indent
                key={warning}
                title={t(`access.warning.${warning}`)}
              />
            ))
          : null}
      </InsetSection>

      {isAdmin ? <NetworkKeySettings network={network} /> : null}

      <InsetSection title={t("networkUi.security.links")}>
        <InviteList canRevoke={isAdmin} invites={invites} networkId={network.id} />
        {canManage ? (
          <InsetButtonRow className="min-h-14" onClick={onAddDevice}>
            <PlusIcon aria-hidden="true" className="size-4 flex-none" />
            <span className="flex-1 text-[13.5px] font-medium">
              {t("network.addDevice")}
            </span>
          </InsetButtonRow>
        ) : null}
      </InsetSection>
    </div>
  )
}

function NetworkKeySettings({ network }: { network: GetNetwork200 }) {
  const { t, i18n } = useTranslation()
  const { refresh } = useNetworkPatch(network.id)
  const [secret, setSecret] = useState<string | null>(null)
  const [changeOpen, setChangeOpen] = useState(false)
  const devicesQuery = useListDevices(
    { networkId: network.id },
    { query: { enabled: changeOpen } }
  )
  // Offline holders of the key keep the old one until they reach the panel.
  const offline = (devicesQuery.data?.data ?? []).filter(
    (device) =>
      device.state === "approved" &&
      device.online !== "online" &&
      (network.access.mode === "shared_secret" || device.knowsSecret)
  )
  const onError = (error: unknown) => {
    toast.error(errorText(t, error))
  }
  const reveal = useRevealNetworkSecret({
    mutation: {
      onSuccess: (response) => setSecret(response.data.secret),
      onError,
    },
  })
  const rotate = useRotateNetworkSecret({
    mutation: {
      onSuccess: async () => {
        setSecret(null)
        setChangeOpen(false)
        toast.success(t("settings.rotated"))
        await refresh()
      },
      onError,
    },
  })

  return (
    <InsetSection title={t("settings.secretRow")}>
      <SettingLine
        detail={
          <>
            <p>
              {network.access.mode === "credentials"
                ? t("networkUi.security.keyOnSome")
                : t("networkUi.security.keyEverywhere")}{" "}
              {t("networkUi.security.keyLogged")}
            </p>
            <code className="mt-1.5 block font-mono text-sm break-all text-fg-2">
              {secret ?? "••••••••••••"}
            </code>
          </>
        }
        stack
        title={t("networkUi.security.key")}
      >
        {secret ? (
          <CopyButton value={secret} />
        ) : (
          <Button
            className="flex-none"
            disabled={reveal.isPending}
            onClick={() => reveal.mutate({ networkId: network.id })}
            size="sm"
            type="button"
            variant="outline"
          >
            {t("settings.reveal")}
          </Button>
        )}
      </SettingLine>
      {/* The EasyPlane server admits one key only, so the API refuses a change
          while it is on. Say so instead of offering a button that fails. */}
      <SettingLine
        detail={
          network.useRendezvous
            ? t("networkUi.security.changeBlocked")
            : t("networkUi.security.changeText")
        }
        muted={network.useRendezvous}
        stack
        title={t("networkUi.security.change")}
      >
        {network.useRendezvous ? null : (
          <Button
            className="flex-none"
            onClick={() => setChangeOpen(true)}
            size="sm"
            type="button"
            variant="outline"
          >
            {t("settings.rotate")}
          </Button>
        )}
      </SettingLine>

      <ConfirmDialog
        confirmLabel={t("settings.rotateConfirm")}
        description={[
          t("settings.rotateBody"),
          offline.length > 0
            ? t("networkUi.security.changeOffline", {
                count: offline.length,
                list: new Intl.ListFormat(i18n.language).format(
                  offline.map((device) => deviceDisplayName(device))
                ),
              })
            : "",
          t("networkUi.security.changeFinal"),
        ]
          .filter(Boolean)
          .join(" ")}
        destructive
        onConfirm={() => rotate.mutate({ networkId: network.id })}
        onOpenChange={setChangeOpen}
        open={changeOpen}
        pending={rotate.isPending || devicesQuery.isLoading}
        title={t("settings.rotateTitle")}
      />
    </InsetSection>
  )
}

function InviteList({
  invites,
  networkId,
  canRevoke,
}: {
  invites: ListInvites200Item[]
  networkId: string
  canRevoke: boolean
}) {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  const [target, setTarget] = useState<ListInvites200Item | null>(null)
  const revoke = useRevokeInvite({
    mutation: {
      onSuccess: async () => {
        setTarget(null)
        toast.success(t("settings.revoked"))
        await queryClient.invalidateQueries({
          queryKey: getListInvitesQueryKey(networkId),
        })
      },
      onError: (error) => {
        toast.error(errorText(t, error))
      },
    },
  })
  const name = (invite: ListInvites200Item) =>
    invite.label || t("networkUi.security.linkUnnamed")
  const active = invites.filter(
    (invite) =>
      invite.status === "active" &&
      (invite.maxUses === null || invite.uses < invite.maxUses)
  )
  // Links that stopped working stay in the log; here they would only be noise.
  const ended = invites.length - active.length

  return (
    <>
      {active.length === 0 ? (
        <SettingLine muted title={t("networkUi.security.noLinks")} />
      ) : null}
      {active.map((invite) => (
        <SettingLine
          detail={[
            invite.maxUses === 1
              ? t("networkUi.security.linkOne")
              : invite.maxUses === null
                ? t("networkUi.security.linkAny", { count: invite.uses })
                : t("networkUi.security.linkShared", {
                    used: invite.uses,
                    max: invite.maxUses,
                  }),
            invite.expiresAt
              ? t("networkUi.security.linkUntil", {
                  date: formatDate(invite.expiresAt, i18n.language),
                })
              : t("networkUi.security.linkForever"),
          ].join(" ")}
          icon={<LinkIcon aria-hidden="true" />}
          key={invite.id}
          title={name(invite)}
        >
          {canRevoke ? (
            <Button
              aria-label={`${t("invites.revoke")}: ${name(invite)}`}
              className="flex-none"
              onClick={() => setTarget(invite)}
              size="sm"
              type="button"
              variant="outline"
            >
              {t("invites.revoke")}
            </Button>
          ) : null}
        </SettingLine>
      ))}
      {ended > 0 ? (
        <SettingLine
          muted
          title={t("networkUi.security.endedLinks", { count: ended })}
        />
      ) : null}
      <ConfirmDialog
        confirmLabel={t("invites.revoke")}
        description={t("settings.revokeBody")}
        destructive
        onConfirm={() => target && revoke.mutate({ inviteId: target.id })}
        onOpenChange={(open) => (open ? undefined : setTarget(null))}
        open={target !== null}
        pending={revoke.isPending}
        title={t("networkUi.security.revokeTitle", {
          name: target ? name(target) : "",
        })}
      />
    </>
  )
}
