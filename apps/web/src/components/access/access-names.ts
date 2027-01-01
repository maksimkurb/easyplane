import type { TFunction } from "i18next"

import type { AccessSubjects } from "@/lib/access-policy"
import {
  serviceId,
  type AccessResource,
  type AccessSetting,
  type NetworkAccess,
} from "@/lib/access-list"

/** Ids -> the words people know, shared by every part of the access page. */

type Party = Pick<AccessResource, "kind" | "name">

export function partyName(party: Party, t: TFunction): string {
  return party.kind === "lan"
    ? t("accessList.homeNetwork", { device: party.name })
    : party.name
}

export function joinNames(names: readonly string[], language: string): string {
  return new Intl.ListFormat(language, { type: "conjunction" }).format(names)
}

/** One entry of an explicit list: a device, a person's devices or a group. */
export function refName(
  ref: string,
  view: NetworkAccess,
  subjects: AccessSubjects,
  t: TFunction
): string {
  if (ref === "members") return t("accessList.who.members")
  const id = ref.slice(ref.indexOf(":") + 1)
  const gone = t("accessList.gone")
  if (ref.startsWith("device:")) {
    return subjects.devices.find((device) => device.id === id)?.name ?? gone
  }
  if (ref.startsWith("user:")) {
    const person = view.people.find((entry) => entry.id === id)
    return person ? t("accessList.allDevicesOf", { name: person.name }) : gone
  }
  const group = (
    ref.startsWith("tag:") ? subjects.tags : subjects.userGroups
  ).find((entry) => entry.id === id)
  return group ? t("accessList.groupName", { name: group.name }) : gone
}

/** Who may open a resource, as one phrase. */
export function openToText(
  resource: AccessResource,
  view: NetworkAccess,
  subjects: AccessSubjects,
  t: TFunction,
  language: string
): string {
  const { who } = resource.setting
  if (view.mode === "open" || view.automaticRule) return t("accessList.who.all")
  if (who === "members" || who === "everyone") {
    return t(
      view.access.guests.length === 0
        ? "accessList.who.all"
        : `accessList.who.${who}`
    )
  }
  if (who.length === 0) {
    return t(
      resource.explicit || view.configured
        ? "accessList.who.nobody"
        : "accessList.who.byRules"
    )
  }
  return joinNames(
    who.map((ref) => refName(ref, view, subjects, t)),
    language
  )
}

export function servicesText(
  services: AccessSetting["services"],
  t: TFunction
): string {
  if (!services) return t("accessList.service.all")
  return services
    .map((service) => {
      const id = serviceId(service)
      return id
        ? t(`accessList.service.${id}`)
        : `${service.protocol.toUpperCase()} ${service.ports.join(", ")}`
    })
    .join(", ")
}
