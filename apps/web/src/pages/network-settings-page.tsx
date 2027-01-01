import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { ChevronRightIcon } from "lucide-react"
import { Link, useLocation, useSearch } from "wouter"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import {
  getListNetworksQueryKey,
  useDeleteNetwork,
} from "@/api/generated/easyplane"
import type { GetNetwork200 } from "@/api/generated/model"
import { useAuth } from "@/auth/auth-context"
import { InsetSection } from "@/components/device/device-inset"
import { NetworkMagicDnsCard } from "@/components/network-magic-dns-card"
import { NetworkPeersCard } from "@/components/network-peers-card"
import {
  NetworkRendezvousCard,
  RendezvousDetails,
} from "@/components/network-rendezvous-card"
import { BackupPathSetting } from "@/components/network/backup-path-setting"
import { LanGamesSection } from "@/components/network/lan-games-section"
import { NetworkConnectionSettings } from "@/components/network/network-connection-settings"
import { NetworkSecuritySettings } from "@/components/network/network-security-card"
import {
  NetworkShell,
  type NetworkShellData,
} from "@/components/network/network-shell"
import { OwnNamesSection } from "@/components/network/own-names-section"
import {
  SettingLine,
  SettingSwitch,
  UnsavedChangesBar,
} from "@/components/network/settings-layout"
import { SteadyConnectionSetting } from "@/components/network/steady-connection-setting"
import { CopyInline } from "@/components/shared/copy-inline"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { useExportNetwork } from "@/hooks/use-export-network"
import { useNetworkPatch } from "@/hooks/use-network-patch"
import { normalizeDnsName } from "@/lib/device-presentation"
import { derpUrl } from "@/lib/derp-blockers"
import { errorText } from "@/lib/error-text"
import { cn } from "@/lib/utils"

const SECTIONS = [
  "general",
  "connection",
  "names",
  "security",
  "experts",
] as const

type Section = (typeof SECTIONS)[number]

/**
 * Every section has its own address, so a warning on another page, the log or
 * a reload lands on the right one. An unknown section shows the first.
 */
export function NetworkSettingsPage({
  networkId,
  section,
}: {
  networkId: string
  section?: string
}) {
  const current = SECTIONS.find((id) => id === section) ?? "general"
  return (
    <NetworkShell networkId={networkId} tab="settings">
      {(data) => <SettingsTab data={data} section={current} />}
    </NetworkShell>
  )
}

function SettingsTab({
  data,
  section,
}: {
  data: NetworkShellData
  section: Section
}) {
  const { t } = useTranslation()
  const { isAdmin } = useAuth()
  const { network } = data
  const label = (id: Section) => t(`networkUi.sections.${id}`)
  const region = useRef<HTMLDivElement>(null)
  const shown = useRef(section)

  // The list of sections stays; tell keyboard and screen-reader users that
  // the content next to it was replaced.
  useEffect(() => {
    if (shown.current === section) return
    shown.current = section
    region.current?.focus()
  }, [section])

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[200px_minmax(0,1fr)] lg:gap-8">
      <nav
        aria-label={t("settings.navLabel")}
        className="grid min-w-0 grid-cols-2 gap-1 rounded-xl bg-surface-3 p-1 sm:flex sm:flex-wrap lg:sticky lg:top-4 lg:flex-col lg:flex-nowrap lg:rounded-none lg:bg-transparent lg:p-0"
      >
        {SECTIONS.map((id) => (
          <Link
            aria-current={section === id ? "page" : undefined}
            className={cn(
              "flex h-11 min-w-0 items-center justify-center rounded-lg px-3 text-center text-[13px] font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none sm:flex-auto lg:h-10 lg:flex-none lg:justify-start lg:text-left",
              section === id
                ? "bg-card text-foreground shadow-sm ring-1 ring-line lg:bg-surface-2 lg:shadow-none lg:ring-0"
                : "text-fg-2 hover:text-foreground",
              id === "experts" && "max-sm:col-span-2"
            )}
            href={`/networks/${network.id}/settings/${id}`}
            key={id}
          >
            {label(id)}
          </Link>
        ))}
      </nav>

      <div
        aria-label={label(section)}
        className="flex min-w-0 flex-col gap-6 outline-none"
        key={section}
        ref={region}
        role="region"
        tabIndex={-1}
      >
        {isAdmin ? null : (
          <p className="rounded-xl bg-surface-2 px-4 py-3 text-[13px] text-fg-2 ring-1 ring-line">
            {t("networkUi.adminOnly")}
          </p>
        )}
        {section === "general" ? <GeneralSection data={data} /> : null}
        {section === "connection" ? (
          <>
            <NetworkPeersCard networkId={network.id}>
              <NetworkRendezvousCard network={network} />
            </NetworkPeersCard>
            <InsetSection title={t("networkUi.connection.quality")}>
              <SteadyConnectionSetting devices={data.devices} network={network} />
              <BackupPathSetting devices={data.devices} network={network} />
            </InsetSection>
            <LanGamesSection devices={data.devices} />
          </>
        ) : null}
        {section === "names" ? <NamesSection data={data} /> : null}
        {section === "security" ? (
          <NetworkSecuritySettings
            invites={data.invites}
            network={network}
            onAddDevice={() => data.openAddDevice()}
          />
        ) : null}
        {section === "experts" ? <ExpertsSection network={network} /> : null}
      </div>
    </div>
  )
}

function GeneralSection({ data }: { data: NetworkShellData }) {
  const { t } = useTranslation()
  const { isAdmin } = useAuth()
  const search = useSearch()
  const [location, navigate] = useLocation()
  const { network } = data
  const { apply, pending } = useNetworkPatch(network.id)
  const { exportConfig, exporting } = useExportNetwork(network)
  const [draft, setDraft] = useState<string | null>(null)
  const name = draft ?? network.name
  const dirty = name.trim() !== "" && name.trim() !== network.name
  const save = () => {
    if (!dirty) return
    apply({ name: name.trim() }, { name: network.name }, () => setDraft(null))
  }
  // The dialog has an address too: the network menu links straight to it.
  const deleteOpen =
    isAdmin && new URLSearchParams(search ?? "").get("delete") === "1"

  return (
    <>
      <InsetSection title={t("networkUi.general.network")}>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            save()
          }}
        >
          <SettingLine
            detail={t("networkUi.general.nameHint")}
            htmlFor={isAdmin ? "settings-name" : undefined}
            stack
            title={t("networks.name")}
          >
            {isAdmin ? (
              <Input
                className="sm:w-72"
                id="settings-name"
                maxLength={120}
                onChange={(event) => setDraft(event.target.value)}
                value={name}
              />
            ) : (
              <span className="text-[13px] text-fg-2">{network.name}</span>
            )}
          </SettingLine>
          <UnsavedChangesBar
            onDiscard={() => setDraft(null)}
            onSave={save}
            saving={pending}
            show={dirty && isAdmin}
          />
        </form>
        <SettingLine
          detail={t("networkUi.general.addressesHint")}
          title={t("networkUi.general.addresses")}
        >
          <span className="flex-none font-mono text-[13px] text-fg-2">
            {network.ipv4Cidr}
          </span>
        </SettingLine>
      </InsetSection>

      {isAdmin ? (
        <>
          <InsetSection title={t("networkUi.general.transfer")}>
            <SettingLine
              detail={t("networkUi.general.exportHint")}
              stack
              title={t("networks.actions.export")}
            >
              <Button
                disabled={exporting}
                onClick={exportConfig}
                size="sm"
                variant="outline"
              >
                {t("networkUi.general.download")}
              </Button>
            </SettingLine>
            <Link
              className="flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-2/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none sm:px-5"
              href="/networks/import"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-[13.5px] font-medium">
                  {t("networks.actions.import")}
                </span>
                <span className="mt-0.5 block text-[13px] text-fg-3">
                  {t("networkUi.general.importHint")}
                </span>
              </span>
              <ChevronRightIcon
                aria-hidden="true"
                className="size-4 flex-none text-fg-3"
              />
            </Link>
          </InsetSection>

          <InsetSection title={t("networkUi.general.deletion")}>
            <SettingLine
              detail={t("networkUi.general.deleteHint", {
                count: network.deviceCounts.approved,
              })}
              stack
              title={t("settings.deleteNetwork")}
            >
              <Button
                onClick={() => navigate(`${location}?delete=1`)}
                size="sm"
                type="button"
                variant="destructive"
              >
                {t("networkUi.general.deleteAction")}
              </Button>
            </SettingLine>
          </InsetSection>
          {deleteOpen ? (
            <DeleteNetworkDialog
              network={network}
              onClose={() => navigate(location, { replace: true })}
            />
          ) : null}
        </>
      ) : null}
    </>
  )
}

function DeleteNetworkDialog({
  network,
  onClose,
}: {
  network: GetNetwork200
  onClose: () => void
}) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [, navigate] = useLocation()
  const [typed, setTyped] = useState("")
  const remove = useDeleteNetwork({
    mutation: {
      onSuccess: async () => {
        toast.success(t("settings.deleted"))
        navigate("/networks")
        await queryClient.invalidateQueries({
          queryKey: getListNetworksQueryKey(),
        })
      },
      onError: (error) => {
        toast.error(errorText(t, error))
      },
    },
  })
  const matches = typed.trim() === network.name
  return (
    <Dialog onOpenChange={(open) => (open ? undefined : onClose())} open>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>
            {t("networkUi.general.deleteTitle", { name: network.name })}
          </DialogTitle>
          <DialogDescription>
            {t("settings.deleteBody", { count: network.deviceCounts.approved })}
          </DialogDescription>
        </DialogHeader>
        <form
          id="delete-network"
          onSubmit={(event) => {
            event.preventDefault()
            if (matches) remove.mutate({ networkId: network.id })
          }}
        >
          <label className="flex flex-col gap-1.5 text-[13px] font-medium">
            {t("networkUi.general.deleteType")}
            <Input
              autoComplete="off"
              autoFocus
              onChange={(event) => setTyped(event.target.value)}
              placeholder={network.name}
              value={typed}
            />
          </label>
        </form>
        <DialogFooter>
          <Button onClick={onClose} type="button" variant="outline">
            {t("common.cancel")}
          </Button>
          <Button
            disabled={remove.isPending || !matches}
            form="delete-network"
            type="submit"
            variant="destructive"
          >
            {t("settings.deleteNetwork")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const ZONE = /^[a-z0-9-]+(\.[a-z0-9-]+)+\.?$/i

function NamesSection({ data }: { data: NetworkShellData }) {
  const { network } = data
  const { t, i18n } = useTranslation()
  const { isAdmin } = useAuth()
  const { apply, pending } = useNetworkPatch(network.id)
  const [draft, setDraft] = useState<string | null>(null)
  const saved = normalizeDnsName(network.magicDnsZone)
  const zone = draft ?? saved
  const dirty = normalizeDnsName(zone.trim()) !== saved
  const valid = ZONE.test(zone.trim())
  const save = () => {
    if (!dirty || !valid) return
    apply(
      { magicDnsZone: zone.trim() },
      { magicDnsZone: network.magicDnsZone },
      () => setDraft(null)
    )
  }
  const capability = network.capabilities.find(
    (entry) => entry.feature === "dnsDomain"
  )
  const older = capability?.blockedBy ?? []

  return (
    <>
      <InsetSection title={t("networkUi.sections.names")}>
        <SettingSwitch
          canChange={isAdmin}
          checked={network.magicDnsEnabled}
          detail={t("networkUi.names.detail", { zone: saved })}
          disabled={pending}
          onChange={(checked) =>
            apply({ magicDnsEnabled: checked }, { magicDnsEnabled: !checked })
          }
          title={t("networkUi.names.open")}
        />
        <form
          onSubmit={(event) => {
            event.preventDefault()
            save()
          }}
        >
          <SettingLine
            detail={
              <>
                {valid ? null : (
                  <p className="text-err" id="settings-zone-error" role="alert">
                    {t("settings.zoneMinHint")}
                  </p>
                )}
                {older.length > 0 && saved !== "et.net"
                  ? t("networkUi.names.older", {
                      count: older.length,
                      version: capability?.requiredVersion ?? "",
                      list: new Intl.ListFormat(i18n.language).format(
                        older.map((entry) => entry.hostname)
                      ),
                    })
                  : t("networkUi.names.endingHint")}
              </>
            }
            htmlFor={isAdmin ? "settings-zone" : undefined}
            stack
            title={t("settings.zoneRow")}
          >
            {isAdmin ? (
              <Input
                aria-describedby={valid ? undefined : "settings-zone-error"}
                aria-invalid={!valid}
                className="font-mono sm:w-56"
                id="settings-zone"
                maxLength={200}
                onChange={(event) => setDraft(event.target.value)}
                value={zone}
              />
            ) : (
              <span className="text-[13px] text-fg-2">{saved}</span>
            )}
          </SettingLine>
          <UnsavedChangesBar
            disabled={!valid}
            onDiscard={() => setDraft(null)}
            onSave={save}
            saving={pending}
            show={dirty && isAdmin}
          />
        </form>
      </InsetSection>
      {network.magicDnsEnabled ? (
        <>
          <OwnNamesSection
            devices={data.devices}
            network={network}
            routes={data.routes}
          />
          <NetworkMagicDnsCard networkId={network.id} />
        </>
      ) : null}
    </>
  )
}

function ExpertsSection({ network }: { network: GetNetwork200 }) {
  const { t } = useTranslation()
  const { isAdmin } = useAuth()
  const { apply, pending } = useNetworkPatch(network.id)
  const { derp } = network
  const saved = (derp.urls.length > 0 ? derp.urls : derp.suggestedUrls).join("\n")
  const [draft, setDraft] = useState<string | null>(null)
  const servers = draft ?? saved
  const list = servers.split(/[\s,]+/).filter(Boolean)
  // The API refuses an empty list while the backup path is on.
  const valid = list.length > 0 || !derp.enabled

  return (
    <>
      <NetworkConnectionSettings canManage={isAdmin} network={network} />
      <InsetSection title={t("networkUi.derp.title")}>
        <SettingLine
          detail={t("networkUi.experts.serversHint")}
          htmlFor={isAdmin ? "settings-derp" : undefined}
          stack
          title={t("networkUi.experts.servers")}
        >
          {isAdmin ? (
            <textarea
              className="min-h-20 w-full rounded-lg border border-line-2 bg-card px-3 py-2 font-mono text-[13px] outline-none focus-visible:border-brand focus-visible:ring-3 focus-visible:ring-brand-soft sm:w-72"
              id="settings-derp"
              onChange={(event) => setDraft(event.target.value)}
              placeholder="derp://derp.example.com"
              value={servers}
            />
          ) : (
            <span className="font-mono text-[13px] break-all text-fg-2">
              {list.join(", ") || t("common.none")}
            </span>
          )}
        </SettingLine>
        <UnsavedChangesBar
          disabled={!valid}
          onDiscard={() => setDraft(null)}
          onSave={() =>
            apply(
              { derp: { urls: list.map(derpUrl) } },
              { derp: { urls: derp.urls } },
              () => setDraft(null)
            )
          }
          saving={pending}
          show={isAdmin && draft !== null && draft !== saved}
        />
      </InsetSection>
      <RendezvousDetails network={network} />
      <InsetSection title={t("networkUi.experts.identity")}>
        <SettingLine title={t("networks.networkName")}>
          <CopyInline
            label={t("network.copyName", { name: network.networkName })}
            value={network.networkName}
          />
        </SettingLine>
      </InsetSection>
    </>
  )
}
