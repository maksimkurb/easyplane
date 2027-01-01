import { useState } from "react"
import { useTranslation } from "react-i18next"

import { useGetPolicySubjects } from "@/api/generated/easyplane"
import type { GetDevice200 } from "@/api/generated/model"
import { useAuth } from "@/auth/auth-context"
import {
  AccessEditDialog,
  MakeGuestDialog,
  UnguestDialog,
} from "@/components/access/access-dialogs"
import { openToText, refName } from "@/components/access/access-names"
import {
  InsetSection,
  InsetSetting,
  InsetValueRow,
} from "@/components/device/device-inset"
import { Switch } from "@/components/ui/switch"
import { useAccessList } from "@/hooks/use-access-list"

/** Who may open one device or home network, in words; a click changes it here. */
export function AccessValueRow({
  networkId,
  resourceKey,
  label,
  nested,
}: {
  networkId: string
  resourceKey: string
  label: string
  nested?: boolean
}) {
  const { t, i18n } = useTranslation()
  const { isAdmin } = useAuth()
  const list = useAccessList(networkId)
  const subjects = useGetPolicySubjects(networkId).data?.data
  const [open, setOpen] = useState(false)
  const view = list.view
  const resource = view?.resources?.find((entry) => entry.key === resourceKey)
  const value =
    view && resource && subjects
      ? openToText(resource, view, subjects, t, i18n.language)
      : list.failed
        ? t("common.none")
        : "…"

  return (
    <>
      {isAdmin && resource && subjects ? (
        <InsetValueRow
          label={label}
          nested={nested}
          onClick={() => setOpen(true)}
          value={value}
        />
      ) : (
        <InsetSetting label={label} nested={nested}>
          <span className="text-[13.5px] text-fg-2">{value}</span>
        </InsetSetting>
      )}
      {open && view && resource && subjects ? (
        <AccessEditDialog
          list={list}
          networkId={networkId}
          onClose={() => setOpen(false)}
          resource={resource}
          subjects={subjects}
          view={view}
        />
      ) : null}
    </>
  )
}

/** Who can connect to the device, and whether it is a guest itself. */
export function DeviceAccessCard({
  device,
  className,
}: {
  device: GetDevice200
  className?: string
}) {
  const { t } = useTranslation()
  const { isAdmin } = useAuth()
  const list = useAccessList(device.networkId)
  const subjects = useGetPolicySubjects(device.networkId).data?.data
  const [open, setOpen] = useState(false)
  if (device.state !== "approved") return null

  const view = list.view
  const ref = `device:${device.id}`
  const guest = view?.guestDeviceIds?.includes(device.id) ?? false
  const ownMark = view?.access?.guests.includes(ref) ?? false
  const groups =
    view && subjects && guest && !ownMark
      ? view.access.guests
          .filter((entry) => !entry.startsWith("device:"))
          .map((entry) => refName(entry, view, subjects, t))
          .join(", ")
      : ""
  const close = () => setOpen(false)
  const dialog =
    open && view && subjects
      ? { networkId: device.networkId, list, view, subjects, onClose: close }
      : null

  return (
    <InsetSection className={className} title={t("devicePage.sections.access")}>
      <AccessValueRow
        label={t("devicePage.canConnect")}
        networkId={device.networkId}
        resourceKey={ref}
      />
      {isAdmin ? (
        <InsetSetting
          hint={
            groups
              ? t("devicePage.guest.byGroup", { groups })
              : t("accessList.guestHint")
          }
          label={t("devicePage.guest.label")}
        >
          <Switch
            aria-label={t("devicePage.guest.label")}
            checked={guest}
            disabled={!view || !subjects || (guest && !ownMark)}
            onCheckedChange={() => setOpen(true)}
          />
        </InsetSetting>
      ) : guest ? (
        <InsetSetting
          hint={t("accessList.guestHint")}
          label={t("devicePage.guest.label")}
        />
      ) : null}
      {dialog ? (
        guest ? (
          <UnguestDialog {...dialog} guest={ref} />
        ) : (
          <MakeGuestDialog {...dialog} guest={ref} />
        )
      ) : null}
    </InsetSection>
  )
}
