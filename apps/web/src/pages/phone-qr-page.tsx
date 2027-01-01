import { useState } from "react"
import { useTranslation } from "react-i18next"
import { ChevronRightIcon, SmartphoneIcon } from "lucide-react"
import { Link, useLocation } from "wouter"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import {
  getGetWireguardClientQueryKey,
  getListWireguardClientsQueryKey,
  useDeleteWireguardClient,
  useGetDevice,
  useGetWireguardClient,
  useListUsers,
} from "@/api/generated/easyplane"
import { useAuth } from "@/auth/auth-context"
import { ConfirmDialog } from "@/components/device/confirm-dialog"
import { InsetButtonRow, InsetSection } from "@/components/device/device-inset"
import {
  RenameDialog,
  TagsDialog,
} from "@/components/device/wireguard-client-list"
import { WireguardConfigDialog } from "@/components/device/wireguard-config-dialog"
import { PageContainer } from "@/components/layout/page-container"
import { SettingLine } from "@/components/network/settings-layout"
import { LoadError } from "@/components/shared/load-error"
import { NotFound } from "@/components/shared/not-found"
import { Button } from "@/components/ui/button"
import { Dot } from "@/components/ui/chip"
import { Skeleton } from "@/components/ui/skeleton"
import { useWireguardConfigDialogState } from "@/hooks/use-wireguard"
import { deviceDisplayName, tagLabel } from "@/lib/device-status"
import { errorText } from "@/lib/error-text"

/** A phone that joined with a QR code. It runs no EasyTier of its own. */
export function PhoneQrPage({ clientId }: { clientId: string }) {
  const { t } = useTranslation()
  const { isAdmin, canManage } = useAuth()
  const queryClient = useQueryClient()
  const [, navigate] = useLocation()
  const [dialog, setDialog] = useState<"name" | "groups" | "delete" | null>(null)
  const clientQuery = useGetWireguardClient(clientId)
  const client = clientQuery.data?.data
  const hostQuery = useGetDevice(client?.hubDeviceId ?? "", {
    query: { enabled: Boolean(client) },
  })
  const users = useListUsers({ query: { enabled: isAdmin } })
  const code = useWireguardConfigDialogState()

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: getGetWireguardClientQueryKey(clientId),
      }),
      queryClient.invalidateQueries({
        queryKey: getListWireguardClientsQueryKey(client?.networkId ?? ""),
      }),
    ])
  }
  const remove = useDeleteWireguardClient({
    mutation: {
      onSuccess: () => {
        toast.success(t("networkUi.phone.deleted"))
        navigate(`/networks/${client?.networkId ?? ""}`)
        void queryClient.invalidateQueries({
          queryKey: getListWireguardClientsQueryKey(client?.networkId ?? ""),
        })
      },
      onError: (error) => {
        toast.error(errorText(t, error))
      },
    },
  })

  if (clientQuery.isLoading) {
    return (
      <PageContainer className="py-6 sm:py-8">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="mt-6 h-64 w-full rounded-xl" />
      </PageContainer>
    )
  }
  if (!client) {
    const status = (clientQuery.error as { status?: number } | null)?.status
    return status === 404 ? (
      <NotFound backHref="/networks" backLabel={t("nav.items.networks")} />
    ) : (
      <PageContainer className="py-8">
        <LoadError
          onRetry={() => void clientQuery.refetch()}
          pending={clientQuery.isFetching}
        />
      </PageContainer>
    )
  }

  const host = hostQuery.data?.data
  const hostName = host ? deviceDisplayName(host) : client.hubHostname
  const owner = Array.isArray(users.data?.data)
    ? users.data.data.find((user) => user.id === client.ownerUserId)
    : undefined

  return (
    <PageContainer className="py-6 sm:py-8">
      <Link
        className="text-[13px] text-fg-3 hover:text-foreground hover:underline max-lg:hidden"
        href={`/networks/${client.networkId}`}
      >
        {host?.networkName ?? t("nav.items.networks")}
      </Link>
      <header className="mb-6 flex items-center gap-3.5 lg:mt-2">
        <span className="grid size-11 flex-none place-items-center rounded-[11px] bg-card text-fg-2 ring-1 ring-line">
          <SmartphoneIcon aria-hidden="true" className="size-5" />
        </span>
        <div className="min-w-0">
          <h1
            className="truncate text-2xl leading-8 font-semibold tracking-[-0.018em]"
            id="page-title"
          >
            {client.name}
          </h1>
          <p className="flex flex-wrap items-center gap-2 text-[13px] text-fg-3">
            <Dot online={client.state === "online"} />
            {t(`networkUi.phone.status.${client.state}`)}.{" "}
            {t("networkUi.phone.kind")}
          </p>
        </div>
      </header>

      {client.state === "error" && client.error ? (
        <details className="mb-6 rounded-xl bg-warn-soft px-4 py-3 text-[13px] ring-1 ring-warn-line">
          <summary className="cursor-pointer font-medium">
            {t("networkUi.phone.failed", { name: hostName })}
          </summary>
          <p className="mt-2 font-mono text-xs break-words text-fg-2">
            {client.error}
          </p>
        </details>
      ) : null}

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <InsetSection title={t("networkUi.phone.connection")}>
          {isAdmin ? (
            <InsetButtonRow className="min-h-14" onClick={() => code.show(client)}>
              <span className="min-w-0 flex-1">
                <span className="block text-[13.5px] font-medium">
                  {t("networkUi.phone.show")}
                </span>
                <span className="mt-0.5 block text-[13px] text-fg-3">
                  {t("networkUi.phone.showText")}
                </span>
              </span>
            </InsetButtonRow>
          ) : (
            <SettingLine
              detail={t("networkUi.phone.askAdmin")}
              title={t("networkUi.phone.show")}
            />
          )}
          <Link
            className="flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-2/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none sm:px-5"
            href={`/devices/${client.hubDeviceId}`}
          >
            <span className="flex-1 text-[13.5px] font-medium">
              {t("networkUi.phone.through")}
            </span>
            <span className="min-w-0 truncate text-[13px] text-fg-2">
              {hostName}
            </span>
            <ChevronRightIcon
              aria-hidden="true"
              className="size-4 flex-none text-fg-3"
            />
          </Link>
        </InsetSection>

        <InsetSection title={t("networkUi.phone.about")}>
          <SettingLine
            detail={t("networkUi.phone.nameChange")}
            stack
            title={t("networkUi.phone.name")}
          >
            <span className="min-w-0 truncate text-[13px] text-fg-2">
              {client.name}
            </span>
            {canManage ? (
              <Button
                aria-label={`${t("networkUi.change")}: ${t("networkUi.phone.name")}`}
                className="flex-none"
                onClick={() => setDialog("name")}
                size="sm"
                variant="outline"
              >
                {t("networkUi.change")}
              </Button>
            ) : null}
          </SettingLine>
          <SettingLine
            detail={
              client.tags.map(tagLabel).join(", ") || t("networkUi.phone.noGroups")
            }
            title={t("networkUi.phone.groups")}
          >
            {canManage ? (
              <Button
                aria-label={`${t("networkUi.change")}: ${t("networkUi.phone.groups")}`}
                className="flex-none"
                onClick={() => setDialog("groups")}
                size="sm"
                variant="outline"
              >
                {t("networkUi.change")}
              </Button>
            ) : null}
          </SettingLine>
          {owner ? (
            <SettingLine title={t("networkUi.add.owner")}>
              <span className="text-[13px] text-fg-2">
                {owner.displayName || owner.email}
              </span>
            </SettingLine>
          ) : null}
          <SettingLine title="EasyTier">
            <span className="text-[13px] text-fg-2">
              {t("networkUi.phone.notNeeded")}
            </span>
          </SettingLine>
          <SettingLine title={t("networkUi.phone.address")}>
            <span className="font-mono text-[13px] text-fg-2">
              {client.virtualIpv4}
            </span>
          </SettingLine>
        </InsetSection>
      </div>

      {canManage ? (
        <Button
          className="mt-6"
          onClick={() => setDialog("delete")}
          size="sm"
          variant="destructive"
        >
          {t("networkUi.phone.delete")}
        </Button>
      ) : null}

      <WireguardConfigDialog
        client={code.target}
        config={code.config}
        error={code.error}
        internetVia={host?.exitNode === "approved" ? hostName : null}
        loading={code.loading}
        onOpenChange={code.onOpenChange}
        onRetry={code.retry}
        open={code.open}
      />
      {dialog === "name" ? (
        <RenameDialog
          client={client}
          onDone={refresh}
          onOpenChange={() => setDialog(null)}
          open
        />
      ) : null}
      {dialog === "groups" ? (
        <TagsDialog
          client={client}
          onDone={refresh}
          onOpenChange={() => setDialog(null)}
          open
        />
      ) : null}
      <ConfirmDialog
        confirmLabel={t("common.delete")}
        description={t("networkUi.phone.deleteText")}
        destructive
        onConfirm={() => remove.mutate({ clientId: client.id })}
        onOpenChange={(open) => setDialog(open ? "delete" : null)}
        open={dialog === "delete"}
        pending={remove.isPending}
        title={t("networkUi.phone.deleteTitle", { name: client.name })}
      />
    </PageContainer>
  )
}
