import { useState } from "react"
import { useTranslation } from "react-i18next"
import { PlusIcon, UsersIcon } from "lucide-react"

import { joinNames, partyName, refName } from "@/components/access/access-names"
import {
  InsetButtonRow,
  InsetRow,
  InsetSection,
} from "@/components/device/device-inset"
import { SubjectDeviceIcon } from "@/components/device/subject-device-icon"
import { OptionSelect } from "@/components/shared/option-select"
import { Button } from "@/components/ui/button"
import {
  levelFor,
  type AccessResource,
  type AccessSetting,
  type NetworkAccess,
} from "@/lib/access-list"
import type { AccessSubjects } from "@/lib/access-policy"

/** Guests, and everything each of them can open. */
export function GuestSection({
  view,
  subjects,
  onAdd,
  onRemove,
}: {
  view: NetworkAccess
  subjects: AccessSubjects
  onAdd?: () => void
  onRemove?: (ref: string) => void
}) {
  const { t, i18n } = useTranslation()
  const { guests } = view.access
  const groups = guests.filter((ref) => !ref.startsWith("device:"))
  const sees = (deviceId: string) => {
    const names = view.resources
      .filter((resource) => levelFor(view, deviceId, resource.key) !== "none")
      .map((resource) => partyName(resource, t))
    if (names.length === 0) return t("accessList.seesNothing")
    if (view.mode === "open") return t("accessList.seesAll")
    return t("accessList.seesOnly", { list: joinNames(names, i18n.language) })
  }
  const remove = (ref: string) =>
    onRemove ? (
      <Button
        aria-label={t("accessList.unguestTitle", {
          name: refName(ref, view, subjects, t),
        })}
        className="flex-none"
        onClick={() => onRemove(ref)}
        size="sm"
        type="button"
        variant="outline"
      >
        {t("accessList.takeOut")}
      </Button>
    ) : null

  return (
    <InsetSection title={t("accessList.guests")}>
      {groups.map((ref) => (
        <InsetRow key={ref}>
          <UsersIcon
            aria-hidden="true"
            className="size-[18px] flex-none text-fg-2"
          />
          <span className="min-w-0 flex-1 text-sm font-medium [overflow-wrap:anywhere]">
            {refName(ref, view, subjects, t)}
          </span>
          {remove(ref)}
        </InsetRow>
      ))}
      {view.guestDeviceIds.map((id) => (
        <InsetRow key={id}>
          <SubjectDeviceIcon
            className="size-[18px] flex-none text-fg-2"
            device={subjects.devices.find((device) => device.id === id)}
          />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-sm font-medium [overflow-wrap:anywhere]">
              {refName(`device:${id}`, view, subjects, t)}
            </span>
            <span className="text-[13px] leading-[18px] [overflow-wrap:anywhere] text-fg-2">
              {sees(id)}
            </span>
          </span>
          {guests.includes(`device:${id}`) ? remove(`device:${id}`) : null}
        </InsetRow>
      ))}
      {onAdd ? (
        <InsetButtonRow onClick={onAdd}>
          <PlusIcon aria-hidden="true" className="size-[18px] flex-none" />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-sm font-medium">
              {t("accessList.addGuest")}
            </span>
            <span className="text-[13px] leading-[18px] text-fg-2">
              {t("accessList.guestHint")}
            </span>
          </span>
        </InsetButtonRow>
      ) : guests.length === 0 ? (
        <InsetRow>
          <span className="text-sm text-fg-2">{t("accessList.noGuests")}</span>
        </InsetRow>
      ) : null}
    </InsetSection>
  )
}

/** "Can pc-lev open nas?" */
export function AccessCheck({
  view,
  subjects,
  onOpen,
}: {
  view: NetworkAccess
  subjects: AccessSubjects
  /** Starts an edit that opens the resource to one more device. */
  onOpen?: (resource: AccessResource, setting: AccessSetting) => void
}) {
  const { t, i18n } = useTranslation()
  const [from, setFrom] = useState("")
  const [to, setTo] = useState("")
  const resource = view.resources.find((entry) => entry.key === to)
  const source = subjects.devices.find((device) => device.id === from)
  const asked = resource && source && resource.deviceId !== source.id
  const level = asked ? levelFor(view, source.id, resource.key) : null
  const who = resource?.setting.who
  // A rule closes it although the list opens it; adding the device won't help.
  const included =
    who === "everyone" ||
    (source !== undefined &&
      (Array.isArray(who)
        ? who.includes(`device:${source.id}`)
        : !view.guestDeviceIds.includes(source.id)))

  return (
    <InsetSection title={t("accessList.check.title")}>
      <div className="flex flex-col gap-3 px-4 py-3.5 sm:px-5">
        <div className="flex flex-col gap-1.5 text-sm text-fg-2">
          <span>{t("accessList.check.can")}</span>
          <OptionSelect
            aria-label={t("accessList.check.from")}
            onValueChange={setFrom}
            options={subjects.devices.map((device) => ({
              value: device.id,
              label: device.name,
            }))}
            placeholder={t("accessList.check.from")}
            triggerClassName="max-w-none"
            value={from}
          />
          <span>{t("accessList.check.open")}</span>
          <OptionSelect
            aria-label={t("accessList.check.to")}
            onValueChange={setTo}
            options={view.resources.map((entry) => ({
              value: entry.key,
              label: partyName(entry, t),
            }))}
            placeholder={t("accessList.check.to")}
            triggerClassName="max-w-none"
            value={to}
          />
        </div>
        {asked && level ? (
          <div className="flex flex-col items-start gap-2.5" role="status">
            <p className="text-sm [overflow-wrap:anywhere]">
              <span className="font-semibold">
                {t(`accessList.check.${level}`)}
              </span>{" "}
              {level === "none" && Array.isArray(who) && who.length > 0 ? (
                <span className="text-fg-2">
                  {t("accessList.check.onlyFor", {
                    target: partyName(resource, t),
                    list: joinNames(
                      who.map((ref) => refName(ref, view, subjects, t)),
                      i18n.language
                    ),
                  })}
                </span>
              ) : level === "none" &&
                view.guestDeviceIds.includes(source.id) ? (
                <span className="text-fg-2">
                  {t("accessList.check.isGuest", { name: source.name })}
                </span>
              ) : null}
            </p>
            {level === "none" && onOpen && !included ? (
              <Button
                onClick={() =>
                  onOpen(resource, {
                    ...resource.setting,
                    who: [
                      ...(Array.isArray(who) ? who : [who!]),
                      `device:${source.id}`,
                    ],
                  })
                }
                size="sm"
                type="button"
                variant="outline"
              >
                {t("accessList.check.openFor", { name: source.name })}
              </Button>
            ) : null}
          </div>
        ) : asked === false ? (
          <p className="text-sm text-fg-2">{t("accessList.check.same")}</p>
        ) : null}
      </div>
    </InsetSection>
  )
}
