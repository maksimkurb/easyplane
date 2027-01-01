import { useState } from "react"
import { useTranslation } from "react-i18next"
import { useQueryClient } from "@tanstack/react-query"
import { PencilIcon, PlusIcon, Trash2Icon } from "lucide-react"
import { toast } from "sonner"

import {
  getListMagicDnsNamesQueryKey,
  useCreateDnsRecord,
  useDeleteDnsRecord,
  useListMagicDnsNames,
  useUpdateDnsRecord,
} from "@/api/generated/easyplane"
import type {
  GetNetwork200,
  ListDevices200Item,
  ListMagicDnsNames200RecordsItem,
  ListNetworkRoutes200RoutesItem,
} from "@/api/generated/model"
import { useAuth } from "@/auth/auth-context"
import { InsetSection } from "@/components/device/device-inset"
import { SettingLine } from "@/components/network/settings-layout"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { normalizeDnsName } from "@/lib/device-presentation"
import { deviceDisplayName } from "@/lib/device-status"
import { errorText } from "@/lib/error-text"
import { rangeLabel } from "@/lib/home-network"

type OwnName = ListMagicDnsNames200RecordsItem

interface Props {
  network: GetNetwork200
  devices: ListDevices200Item[]
  routes: ListNetworkRoutes200RoutesItem[]
}

/** Names for a printer or a NAS, next to the names of the devices. */
export function OwnNamesSection({ network, devices, routes }: Props) {
  const { t, i18n } = useTranslation()
  const { isAdmin } = useAuth()
  const queryClient = useQueryClient()
  const dns = useListMagicDnsNames(network.id).data?.data
  const [editing, setEditing] = useState<OwnName | "new" | null>(null)
  const remove = useDeleteDnsRecord({
    mutation: {
      onError: (error) => toast.error(errorText(t, error)),
      onSettled: () =>
        queryClient.invalidateQueries({
          queryKey: getListMagicDnsNamesQueryKey(network.id),
        }),
    },
  })
  // A failed load is reported by the list of device names, same request.
  if (!dns) return null
  const capability = network.capabilities.find(
    (entry) => entry.feature === "dnsRecords"
  )
  const older = capability?.blockedBy ?? []
  const phones = devices.some((device) => device.wireguardClientCount > 0)

  const describe = (record: OwnName) => {
    const values = { device: record.deviceName, address: record.address ?? "" }
    if (record.state === "device_inactive") return t("extras.names.inactive", values)
    if (record.state === "lan_closed") return t("extras.names.lanClosed", values)
    return t(record.address ? "extras.names.lan" : "extras.names.device", values)
  }

  return (
    <InsetSection title={t("extras.names.title")}>
      {dns.records.length === 0 ? (
        <SettingLine
          detail={t("extras.names.emptyText")}
          muted
          title={t("extras.names.empty")}
        />
      ) : null}
      {dns.records.map((record) => (
        <SettingLine
          detail={describe(record)}
          key={record.id}
          muted={record.state !== "active"}
          title={<span className="break-all">{normalizeDnsName(record.fqdn)}</span>}
        >
          {isAdmin ? (
            <span className="flex flex-none gap-1">
              <Button
                aria-label={t("extras.names.edit", { name: record.name })}
                onClick={() => setEditing(record)}
                size="icon-sm"
                variant="ghost"
              >
                <PencilIcon className="size-4" />
              </Button>
              <Button
                aria-label={t("extras.names.remove", { name: record.name })}
                disabled={remove.isPending}
                onClick={() =>
                  remove.mutate(
                    { networkId: network.id, recordId: record.id },
                    {
                      onSuccess: () =>
                        toast.success(t("extras.names.removed", { name: record.name })),
                    }
                  )
                }
                size="icon-sm"
                variant="ghost"
              >
                <Trash2Icon className="size-4" />
              </Button>
            </span>
          ) : null}
        </SettingLine>
      ))}
      {older.length > 0 || (phones && dns.records.length > 0) ? (
        <p className="px-4 py-3 text-[13px] text-pretty text-fg-3 sm:px-5">
          {older.length > 0
            ? t("extras.names.older", {
                version: capability?.requiredVersion ?? "",
                list: new Intl.ListFormat(i18n.language).format(
                  older.map((entry) => entry.hostname)
                ),
              })
            : null}{" "}
          {phones ? t("extras.names.phones") : null}
        </p>
      ) : null}
      {isAdmin ? (
        <button
          className="flex min-h-12 w-full cursor-pointer items-center gap-2 px-4 py-2.5 text-left text-[13.5px] font-medium text-brand-text transition-colors hover:bg-surface-2/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none sm:px-5"
          onClick={() => setEditing("new")}
          type="button"
        >
          <PlusIcon aria-hidden="true" className="size-4" />
          {t("extras.names.add")}
        </button>
      ) : null}
      {editing ? (
        <OwnNameDialog
          devices={devices}
          network={network}
          onClose={() => setEditing(null)}
          record={editing === "new" ? null : editing}
          routes={routes}
        />
      ) : null}
    </InsetSection>
  )
}

const LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/i

function OwnNameDialog({
  network,
  devices,
  routes,
  record,
  onClose,
}: Props & { record: OwnName | null; onClose: () => void }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const approved = devices.filter((device) => device.state === "approved")
  const ranges = (deviceId: string) =>
    routes.flatMap((route) =>
      route.deviceId === deviceId &&
      route.kind === "subnet" &&
      route.state === "approved"
        ? [route.cidr]
        : []
    )
  // Home networks first: a printer is what people come here for.
  const targets = [
    ...approved
      .filter((device) => ranges(device.id).length > 0)
      .map((device) => ({
        value: `lan:${device.id}`,
        label: t("extras.names.targetLan", { device: deviceDisplayName(device) }),
      })),
    ...approved.map((device) => ({
      value: `device:${device.id}`,
      label: deviceDisplayName(device),
    })),
  ]
  const [name, setName] = useState(record?.name ?? "")
  const [target, setTarget] = useState(() => {
    const saved = record && `${record.address ? "lan" : "device"}:${record.deviceId}`
    return (targets.find((entry) => entry.value === saved) ?? targets[0])?.value ?? ""
  })
  const [address, setAddress] = useState(record?.address ?? "")
  const separator = target.indexOf(":")
  const deviceId = target.slice(separator + 1)
  const inLan = target.startsWith("lan:")
  const range = ranges(deviceId).map(rangeLabel).join(", ")
  const nameOk = LABEL.test(name.trim())

  const mutation = {
    onSuccess: async () => {
      toast.success(t("extras.names.saved", { name: name.trim().toLowerCase() }))
      onClose()
      await queryClient.invalidateQueries({
        queryKey: getListMagicDnsNamesQueryKey(network.id),
      })
    },
  }
  const create = useCreateDnsRecord({ mutation })
  const update = useUpdateDnsRecord({ mutation })
  const error = create.error ?? update.error
  const pending = create.isPending || update.isPending
  const submit = () => {
    const data = {
      name: name.trim(),
      deviceId,
      address: inLan ? address.trim() : null,
    }
    if (record) {
      update.mutate({ networkId: network.id, recordId: record.id, data })
    } else {
      create.mutate({ networkId: network.id, data })
    }
  }

  return (
    <Dialog onOpenChange={(open) => (open ? undefined : onClose())} open>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>
            {t(record ? "extras.names.editTitle" : "extras.names.addTitle")}
          </DialogTitle>
        </DialogHeader>
        <form
          className="flex flex-col gap-4 text-[13px]"
          id="own-name"
          onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}
        >
          <div>
            <label className="flex flex-col gap-1.5 font-medium">
              {t("extras.names.name")}
              <Input
                aria-describedby="own-name-hint"
                aria-invalid={name.trim() !== "" && !nameOk}
                autoCapitalize="none"
                autoComplete="off"
                autoFocus
                maxLength={63}
                onChange={(event) => setName(event.target.value)}
                placeholder="printer"
                value={name}
              />
            </label>
            <p
              className={nameOk || name.trim() === "" ? "mt-1.5 text-fg-3" : "mt-1.5 text-err"}
              id="own-name-hint"
            >
              {nameOk
                ? normalizeDnsName(
                    `${name.trim().toLowerCase()}.${network.magicDnsZone}`
                  )
                : t("extras.names.nameHint")}
            </p>
          </div>
          <div>
            <p className="mb-1.5 font-medium" id="own-name-target">
              {t("extras.names.target")}
            </p>
            <Select
              items={targets}
              onValueChange={(value) => value && setTarget(value)}
              value={target}
            >
              <SelectTrigger aria-labelledby="own-name-target" className="max-w-none">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {targets.map((entry) => (
                  <SelectItem key={entry.value} value={entry.value}>
                    {entry.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {targets.some((entry) => entry.value.startsWith("lan:")) ? null : (
              <p className="mt-1.5 text-fg-3">{t("extras.names.noLan")}</p>
            )}
          </div>
          {inLan ? (
            <div>
              <label className="flex flex-col gap-1.5 font-medium">
                {t("extras.names.address")}
                <Input
                  aria-describedby="own-name-range"
                  autoComplete="off"
                  className="font-mono"
                  inputMode="decimal"
                  onChange={(event) => setAddress(event.target.value)}
                  value={address}
                />
              </label>
              <p className="mt-1.5 text-fg-3" id="own-name-range">
                {t("extras.names.addressHint", { range })}
              </p>
            </div>
          ) : null}
          {error ? (
            <p className="text-err" role="alert">
              {errorText(t, error)}
            </p>
          ) : null}
        </form>
        <DialogFooter>
          <Button onClick={onClose} type="button" variant="outline">
            {t("common.cancel")}
          </Button>
          <Button
            disabled={
              pending || !nameOk || !deviceId || (inLan && address.trim() === "")
            }
            form="own-name"
            type="submit"
          >
            {t("common.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
