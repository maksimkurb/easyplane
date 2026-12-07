import { useState } from "react"
import { useTranslation } from "react-i18next"
import { useLocation } from "wouter"
import {
  KeyRoundIcon,
  LinkIcon,
  PlusIcon,
  TrashIcon,
} from "lucide-react"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import {
  getGetNetworkQueryKey,
  getListInvitesQueryKey,
  getListNetworksQueryKey,
  useDeleteNetwork,
  useRevokeInvite,
  useUpdateNetwork,
} from "@/api/generated/easyplane"
import type {
  ListInvites200Item,
  UpdateNetworkBody,
} from "@/api/generated/model"
import { useAuth } from "@/auth/auth-context"
import { CopyInline } from "@/components/shared/copy-inline"
import { NetworkMagicDnsCard } from "@/components/network-magic-dns-card"
import { NetworkConnectionSettings } from "@/components/network/network-connection-settings"
import { NetworkPeersCard } from "@/components/network-peers-card"
import { NetworkRendezvousCard } from "@/components/network-rendezvous-card"
import { NetworkSecuritySettings } from "@/components/network/network-security-card"
import {
  NetworkShell,
  type NetworkShellData,
} from "@/components/network/network-shell"
import {
  SettingsCard,
  SettingsRow,
  SwitchRowBody,
  UnsavedChangesBar,
} from "@/components/network/settings-layout"
import { Button } from "@/components/ui/button"
import { Chip } from "@/components/ui/chip"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { formatDateTimeShort } from "@/lib/format"
import { cn } from "@/lib/utils"

const SECTIONS = [
  "general",
  "connectivity",
  "network",
  "dns",
  "security",
  "invites",
  "danger",
] as const

type Section = (typeof SECTIONS)[number]

export function NetworkSettingsPage({ networkId }: { networkId: string }) {
  return (
    <NetworkShell networkId={networkId} tab="settings">
      {(data) => <SettingsTab data={data} />}
    </NetworkShell>
  )
}

function SettingsTab({ data }: { data: NetworkShellData }) {
  const { t } = useTranslation()
  const { isAdmin } = useAuth()
  const queryClient = useQueryClient()
  const [, navigate] = useLocation()
  const network = data.network

  const [section, setSection] = useState<Section>("general")
  const [name, setName] = useState(network.name)
  const [zone, setZone] = useState(network.magicDnsZone)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteName, setDeleteName] = useState("")
  const [revokeTarget, setRevokeTarget] = useState<ListInvites200Item | null>(
    null
  )

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: getGetNetworkQueryKey(network.id),
      }),
      queryClient.invalidateQueries({ queryKey: getListNetworksQueryKey() }),
      queryClient.invalidateQueries({
        queryKey: getListInvitesQueryKey(network.id),
      }),
    ])
  }
  const onError = (error: unknown) =>
    toast.error(error instanceof Error ? error.message : t("common.error"))

  const update = useUpdateNetwork({
    mutation: {
      onError,
    },
  })
  const revokeInvite = useRevokeInvite({
    mutation: {
      onSuccess: async () => {
        setRevokeTarget(null)
        toast.success(t("settings.revoked"))
        await refresh()
      },
      onError,
    },
  })
  const remove = useDeleteNetwork({
    mutation: {
      onSuccess: async () => {
        toast.success(t("settings.deleted"))
        await queryClient.invalidateQueries({
          queryKey: getListNetworksQueryKey(),
        })
        navigate("/networks")
      },
      onError,
    },
  })

  // Switches and other single-value changes apply immediately. The toast's
  // Undo writes the previous value back, so a mis-tap is always recoverable.
  const applyPatch = (patch: UpdateNetworkBody, undo?: UpdateNetworkBody) => {
    update.mutate(
      { networkId: network.id, data: patch },
      {
        onSuccess: async () => {
          await refresh()
          toast.success(t("settings.saved"), {
            action: undo
              ? {
                  label: t("common.undo"),
                  onClick: () =>
                    update.mutate(
                      { networkId: network.id, data: undo },
                      {
                        onSuccess: async () => {
                          await refresh()
                          toast.success(t("settings.undone"))
                        },
                      }
                    ),
                }
              : undefined,
          })
        },
      }
    )
  }

  const nameDirty = name.trim() !== network.name && name.trim() !== ""
  const zoneDirty = zone.trim() !== network.magicDnsZone
  const zoneValid = zone.trim().length >= 3

  const saveName = () =>
    update.mutate(
      { networkId: network.id, data: { name: name.trim() } },
      {
        onSuccess: async () => {
          await refresh()
          toast.success(t("settings.saved"))
        },
      }
    )

  const saveZone = () =>
    update.mutate(
      { networkId: network.id, data: { magicDnsZone: zone.trim() } },
      {
        onSuccess: async () => {
          await refresh()
          toast.success(t("settings.saved"))
        },
      }
    )

  const label = (id: Section) =>
    id === "network" ? t("deviceNetwork.title") : t(`settings.sections.${id}`)

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[190px_minmax(0,1fr)] lg:gap-6">
      <nav
        aria-label={t("settings.navLabel")}
        className="grid min-w-0 grid-cols-3 gap-1 rounded-xl bg-surface-3 p-1 sm:flex sm:flex-wrap lg:sticky lg:top-4 lg:flex-col lg:flex-nowrap lg:rounded-none lg:bg-transparent lg:p-0"
      >
        {SECTIONS.map((id) => {
          const current = section === id
          return (
            <button
              aria-current={current ? "page" : undefined}
              className={cn(
                "flex h-11 min-w-0 items-center justify-center rounded-lg px-1 text-center text-[13px] leading-4 font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none sm:flex-auto sm:px-3 lg:h-9 lg:flex-none lg:justify-start lg:text-left",
                current
                  ? "bg-card text-foreground shadow-sm ring-1 ring-line lg:bg-surface-2 lg:shadow-none"
                  : "text-fg-2 hover:text-foreground",
                id === "danger" && "text-err hover:text-err"
              )}
              key={id}
              onClick={() => setSection(id)}
              type="button"
            >
              {label(id)}
            </button>
          )
        })}
      </nav>

      <div
        aria-label={label(section)}
        className="min-w-0"
        key={section}
        role="region"
      >
        {section === "general" ? (
          <SettingsCard
            title={t("settings.general")}
          >
            <form
              onSubmit={(event) => {
                event.preventDefault()
                if (nameDirty) saveName()
              }}
            >
              <SettingsRow
                htmlFor="settings-name"
                label={t("networks.name")}
              >
                <Input
                  disabled={!isAdmin}
                  id="settings-name"
                  maxLength={120}
                  onChange={(event) => setName(event.target.value)}
                  value={name}
                />
              </SettingsRow>
              <UnsavedChangesBar
                onDiscard={() => setName(network.name)}
                onSave={saveName}
                saving={update.isPending}
                show={nameDirty && isAdmin}
              />
            </form>
            <SettingsRow
              label={t("networks.networkName")}
            >
              <div className="flex h-10 items-center gap-2 rounded-lg bg-surface-2 px-3 ring-1 ring-line">
                <CopyInline
                  label={t("network.copyName", { name: network.networkName })}
                  value={network.networkName}
                />
              </div>
            </SettingsRow>
            <SettingsRow
              label={t("networks.table.range")}
            >
              <div className="flex h-10 items-center rounded-lg bg-surface-2 px-3 font-mono text-sm ring-1 ring-line">
                {network.ipv4Cidr}
              </div>
            </SettingsRow>
          </SettingsCard>
        ) : null}

        {section === "connectivity" ? (
          <SettingsCard
            title={t("settings.sections.connectivity")}
          >
            <SettingsRow
              label={t("settings.hubsRow")}
            >
              <NetworkPeersCard embedded networkId={network.id} />
            </SettingsRow>

            <SettingsRow
              label={t("settings.relayRow")}
            >
              <NetworkRendezvousCard embedded network={network} />
            </SettingsRow>

            <SettingsRow
              label={t("settings.directOnlyRow")}
            >
              <div className="flex flex-col gap-2">
                <SwitchRowBody
                  checked={network.p2pOnly}
                  disabled={!isAdmin || update.isPending}
                  label={t("settings.directOnlyRow")}
                  offLabel={t("settings.directOnlyOff")}
                  onCheckedChange={(checked) =>
                    applyPatch(
                      { p2pOnly: checked },
                      { p2pOnly: network.p2pOnly }
                    )
                  }
                  onLabel={t("settings.directOnlyOn")}
                />
                {network.p2pOnly ? (
                  <p className="rounded-lg bg-warn-soft px-3 py-2 text-xs text-fg-2 ring-1 ring-warn-line">
                    {t("rendezvous.p2pOnlyWarning")}
                  </p>
                ) : null}
              </div>
            </SettingsRow>

          </SettingsCard>
        ) : null}

        {section === "network" ? (
          <NetworkConnectionSettings
            canManage={isAdmin}
            network={network}
          />
        ) : null}

        {section === "dns" ? (
          <SettingsCard
            title={t("settings.sections.dns")}
          >
            <SettingsRow
              label={t("settings.magicDnsRow")}
            >
              <SwitchRowBody
                checked={network.magicDnsEnabled}
                disabled={!isAdmin || update.isPending}
                label={t("settings.magicDnsRow")}
                offLabel={t("magicDns.off")}
                onCheckedChange={(checked) =>
                  applyPatch(
                    { magicDnsEnabled: checked },
                    { magicDnsEnabled: network.magicDnsEnabled }
                  )
                }
                onLabel={t("magicDns.on")}
              />
            </SettingsRow>

            <form
              onSubmit={(event) => {
                event.preventDefault()
                if (zoneDirty && zoneValid) saveZone()
              }}
            >
              <SettingsRow
                htmlFor="settings-zone"
                label={t("settings.zoneRow")}
              >
                <div className="flex flex-col gap-2">
                  <Input
                    aria-describedby={
                      zoneValid ? undefined : "settings-zone-error"
                    }
                    aria-invalid={!zoneValid}
                    aria-label={t("settings.zoneRow")}
                    className="max-w-72 font-mono"
                    disabled={!isAdmin}
                    id="settings-zone"
                    maxLength={200}
                    onChange={(event) => setZone(event.target.value)}
                    value={zone}
                  />
                  {!zoneValid ? (
                    <p
                      className="text-xs text-err"
                      id="settings-zone-error"
                      role="alert"
                    >
                      {t("settings.zoneMinHint")}
                    </p>
                  ) : null}
                </div>
              </SettingsRow>
              <UnsavedChangesBar
                disabled={!zoneValid}
                onDiscard={() => setZone(network.magicDnsZone)}
                onSave={saveZone}
                saving={update.isPending}
                show={zoneDirty && isAdmin}
              />
            </form>

            <SettingsRow
              label={t("settings.namesRow")}
            >
              <NetworkMagicDnsCard embedded networkId={network.id} />
            </SettingsRow>
          </SettingsCard>
        ) : null}

        {section === "security" ? (
          <NetworkSecuritySettings network={network} />
        ) : null}

        {section === "invites" ? (
          <SettingsCard
            title={t("settings.sections.invites")}
          >
            <SettingsRow
              label={t("invites.listTitle")}
            >
              <div className="flex flex-col gap-3">
                {data.invites.length === 0 ? (
                  <p className="text-[13px] text-fg-3">
                    {t("settings.invitesEmpty")}
                  </p>
                ) : (
                  <div className="overflow-hidden rounded-lg ring-1 ring-line">
                    {data.invites.map((invite) => (
                      <InviteRow
                        invite={invite}
                        key={invite.id}
                        onRevoke={
                          isAdmin ? () => setRevokeTarget(invite) : undefined
                        }
                      />
                    ))}
                  </div>
                )}
                <div>
                  <Button
                    onClick={data.openAddDevice}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    <PlusIcon className="size-4" />
                    {t("settings.inviteCreate")}
                  </Button>
                </div>
              </div>
            </SettingsRow>
          </SettingsCard>
        ) : null}

        {section === "danger" ? (
          isAdmin ? (
            <SettingsCard
              title={t("settings.sections.danger")}
              tone="danger"
            >
              <SettingsRow
                label={t("settings.danger")}
              >
                <Button
                  onClick={() => setDeleteOpen(true)}
                  type="button"
                  variant="destructive"
                >
                  <TrashIcon className="size-4" />
                  {t("settings.deleteNetwork")}
                </Button>
              </SettingsRow>
            </SettingsCard>
          ) : (
            <SettingsCard
              title={t("settings.sections.danger")}
            >
              <SettingsRow label={t("settings.danger")}>
                <p className="text-[13px] text-fg-3">{t("common.forbidden")}</p>
              </SettingsRow>
            </SettingsCard>
          )
        ) : null}
      </div>

      <Dialog
        onOpenChange={(open) => {
          setDeleteOpen(open)
          if (!open) setDeleteName("")
        }}
        open={deleteOpen}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>{t("settings.deleteTitle")}</DialogTitle>
            <DialogDescription>
              {t("settings.deleteBody", {
                count: network.deviceCounts.approved,
              })}
            </DialogDescription>
          </DialogHeader>
          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium">
              {t("settings.deleteTypeLabel", { name: network.name })}
            </span>
            <Input
              autoFocus
              onChange={(event) => setDeleteName(event.target.value)}
              placeholder={network.name}
              value={deleteName}
            />
          </label>
          <DialogFooter>
            <Button onClick={() => setDeleteOpen(false)} variant="outline">
              {t("common.cancel")}
            </Button>
            <Button
              disabled={remove.isPending || deleteName.trim() !== network.name}
              onClick={() => remove.mutate({ networkId: network.id })}
              variant="destructive"
            >
              <TrashIcon className="size-4" />
              {remove.isPending
                ? t("common.loading")
                : t("settings.deleteNetwork")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        onOpenChange={(open) => (open ? undefined : setRevokeTarget(null))}
        open={revokeTarget !== null}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>{t("settings.revokeTitle")}</DialogTitle>
            <DialogDescription>{t("settings.revokeBody")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button onClick={() => setRevokeTarget(null)} variant="outline">
              {t("common.cancel")}
            </Button>
            <Button
              disabled={revokeInvite.isPending}
              onClick={() =>
                revokeTarget &&
                revokeInvite.mutate({ inviteId: revokeTarget.id })
              }
              variant="destructive"
            >
              {revokeInvite.isPending
                ? t("common.loading")
                : t("invites.revoke")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function InviteRow({
  invite,
  onRevoke,
}: {
  invite: ListInvites200Item
  onRevoke?: () => void
}) {
  const { t, i18n } = useTranslation()
  const exhausted =
    invite.maxUses !== null && invite.uses >= invite.maxUses
  const expiry = exhausted
    ? t("invites.usedUpHint")
    : invite.status !== "active"
      ? t(`invites.status.${invite.status}`)
      : invite.expiresAt
        ? t("settings.inviteExpires", {
            when: formatDateTimeShort(invite.expiresAt, i18n.language),
          })
        : t("settings.inviteNoExpiry")
  return (
    <div className="flex items-center gap-3 border-t border-line px-3.5 py-2.5 first:border-t-0">
      <span className="grid size-9 flex-none place-items-center rounded-[9px] bg-surface-2 text-fg-2 ring-1 ring-line">
        <LinkIcon aria-hidden="true" className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate font-medium">
            {invite.label || t("invites.title")}
          </span>
          <Chip
            variant={
              invite.status === "active" && !exhausted
                ? "ok"
                : invite.status === "revoked"
                  ? "err"
                  : "warn"
            }
          >
            {exhausted
              ? t("invites.status.exhausted")
              : t(`invites.status.${invite.status}`)}
          </Chip>
        </div>
        <p className="mt-0.5 text-xs text-fg-3">
          {invite.maxUses === null
            ? t("settings.inviteUsesUnlimited", { used: invite.uses })
            : t("settings.inviteUses", {
                used: invite.uses,
                max: invite.maxUses,
              })}
          {" · "}
          {expiry}
        </p>
      </div>
      {onRevoke && invite.status !== "revoked" ? (
        <Button
          className="flex-none max-sm:size-11 max-sm:px-0"
          onClick={onRevoke}
          size="sm"
          type="button"
          variant="ghost"
        >
          <KeyRoundIcon className="size-4" />
          <span className="max-sm:sr-only">{t("invites.revoke")}</span>
        </Button>
      ) : null}
    </div>
  )
}
