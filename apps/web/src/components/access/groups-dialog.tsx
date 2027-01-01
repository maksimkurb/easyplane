import { useState } from "react"
import { useTranslation } from "react-i18next"
import {
  ArrowLeftIcon,
  PlusIcon,
  TagIcon,
  UserRoundIcon,
  UsersIcon,
} from "lucide-react"

import {
  useAddUserGroupMember,
  useAssignTagDevices,
  useCreateTag,
  useCreateUserGroup,
  useDeleteTag,
  useDeleteUserGroup,
  useRemoveUserGroupMember,
} from "@/api/generated/easyplane"
import { AccessError } from "@/components/access/access-changes"
import { joinNames, partyName } from "@/components/access/access-names"
import {
  InsetButtonRow,
  InsetRow,
  InsetSection,
} from "@/components/device/device-inset"
import { SubjectDeviceIcon } from "@/components/device/subject-device-icon"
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
import { Segmented } from "@/components/ui/segmented"
import type { NetworkAccess } from "@/lib/access-list"
import type { AccessSubjects } from "@/lib/access-policy"

type Group = {
  /** The reference the access list uses. */
  ref: string
  id: string
  name: string
  kind: "devices" | "people" | "signin"
  members: Array<{ id: string; name: string; fixed?: boolean }>
}

type Place = NetworkAccess["groupUses"][number]["places"][number]

function groupsOf(subjects: AccessSubjects): Group[] {
  return [
    ...subjects.userGroups.map((group) => ({
      ref: `group:${group.id}`,
      id: group.id,
      name: group.name,
      kind: group.readOnly ? ("signin" as const) : ("people" as const),
      members: group.members.map((member) => ({
        id: member.email,
        name: member.email,
      })),
    })),
    ...subjects.tags.map((tag) => ({
      ref: `tag:${tag.id}`,
      id: tag.id,
      name: tag.name,
      kind: "devices" as const,
      members: tag.devices.map((device) => ({
        id: device.id,
        name: device.name,
        // A QR phone carries its groups itself; its own page changes them.
        fixed: device.kind === "wireguard",
      })),
    })),
  ]
}

const kindIcon = { devices: TagIcon, people: UsersIcon, signin: UsersIcon }

/** Device groups and people groups in one place, with where each is used. */
export function GroupsDialog({
  networkId,
  view,
  subjects,
  canEdit,
  refresh,
  onClose,
}: {
  networkId: string
  view: NetworkAccess
  subjects: AccessSubjects
  canEdit: boolean
  refresh: () => Promise<unknown>
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const [openRef, setOpenRef] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const groups = groupsOf(subjects)
  const group = groups.find((entry) => entry.ref === openRef)
  const placesOf = (ref: string): Place[] =>
    view.groupUses.find((use) => use.ref === ref)?.places ?? []

  return (
    <Dialog onOpenChange={(open) => (open ? null : onClose())} open>
      <DialogContent className="sm:max-w-xl" size="sm">
        {group ? (
          <GroupDetail
            canEdit={canEdit}
            group={group}
            key={group.ref}
            networkId={networkId}
            onBack={() => setOpenRef(null)}
            places={placesOf(group.ref)}
            refresh={refresh}
            subjects={subjects}
            view={view}
          />
        ) : creating ? (
          <NewGroup onBack={() => setCreating(false)} refresh={refresh} />
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{t("accessList.groups.title")}</DialogTitle>
              <DialogDescription>
                {t("accessList.groups.hint")}
              </DialogDescription>
            </DialogHeader>
            <InsetSection>
              {groups.map((entry) => {
                const Icon = kindIcon[entry.kind]
                const count = placesOf(entry.ref).length
                return (
                  <InsetButtonRow
                    key={entry.ref}
                    onClick={() => setOpenRef(entry.ref)}
                  >
                    <Icon
                      aria-hidden="true"
                      className="size-[18px] flex-none text-fg-2"
                    />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="text-sm font-medium [overflow-wrap:anywhere]">
                        {entry.name}
                      </span>
                      <span className="text-[13px] leading-[18px] [overflow-wrap:anywhere] text-fg-2">
                        {entry.kind === "signin"
                          ? t("accessList.groups.fromSignIn")
                          : entry.members.length === 0
                            ? t("accessList.groups.empty")
                            : joinNames(
                                entry.members.map((member) => member.name),
                                i18n.language
                              )}
                      </span>
                    </span>
                    <span className="flex-none text-[13px] text-fg-2">
                      {count === 0
                        ? t("accessList.groups.unused")
                        : t("accessList.groups.places", { count })}
                    </span>
                  </InsetButtonRow>
                )
              })}
              {canEdit ? (
                <InsetButtonRow onClick={() => setCreating(true)}>
                  <PlusIcon
                    aria-hidden="true"
                    className="size-[18px] flex-none"
                  />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-sm font-medium">
                      {t("accessList.groups.add")}
                    </span>
                    <span className="text-[13px] leading-[18px] text-fg-2">
                      {t("accessList.groups.addHint")}
                    </span>
                  </span>
                </InsetButtonRow>
              ) : groups.length === 0 ? (
                <InsetRow>
                  <span className="text-sm text-fg-2">
                    {t("accessList.groups.none")}
                  </span>
                </InsetRow>
              ) : null}
            </InsetSection>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

function BackTitle({ title, onBack }: { title: string; onBack: () => void }) {
  const { t } = useTranslation()
  return (
    <DialogHeader className="flex-row items-center">
      <Button
        aria-label={t("accessList.groups.back")}
        className="-ml-2"
        onClick={onBack}
        size="icon-sm"
        type="button"
        variant="ghost"
      >
        <ArrowLeftIcon aria-hidden="true" />
      </Button>
      <DialogTitle className="min-w-0 [overflow-wrap:anywhere]">
        {title}
      </DialogTitle>
    </DialogHeader>
  )
}

function NewGroup({
  onBack,
  refresh,
}: {
  onBack: () => void
  refresh: () => Promise<unknown>
}) {
  const { t } = useTranslation()
  const [kind, setKind] = useState<"people" | "devices">("devices")
  const [name, setName] = useState("")
  const [error, setError] = useState<unknown>()
  const createTag = useCreateTag()
  const createGroup = useCreateUserGroup()
  const valid = /^[a-z0-9][a-z0-9-]{0,62}$/i.test(name.trim())

  const create = async () => {
    setError(undefined)
    try {
      if (kind === "devices") {
        await createTag.mutateAsync({ data: { name: name.trim() } })
      } else {
        await createGroup.mutateAsync({
          data: { name: name.trim(), source: "manual" },
        })
      }
      await refresh()
      onBack()
    } catch (cause) {
      setError(cause)
    }
  }

  return (
    <form
      className="contents"
      onSubmit={(event) => {
        event.preventDefault()
        void create()
      }}
    >
      <BackTitle onBack={onBack} title={t("accessList.groups.add")} />
      <Segmented
        label={t("accessList.groups.kind")}
        onValueChange={setKind}
        options={[
          {
            value: "devices" as const,
            label: t("accessList.groups.ofDevices"),
          },
          { value: "people" as const, label: t("accessList.groups.ofPeople") },
        ]}
        value={kind}
        wrap
      />
      <label className="flex flex-col gap-1.5 text-[13px] font-medium text-fg-2">
        {t("common.name")}
        <Input
          aria-describedby="group-name-hint"
          autoFocus
          onChange={(event) => setName(event.target.value)}
          value={name}
        />
        <span className="font-normal" id="group-name-hint">
          {t("accessList.groups.nameHint")}
        </span>
      </label>
      <AccessError error={error} />
      <DialogFooter>
        <Button onClick={onBack} type="button" variant="outline">
          {t("common.cancel")}
        </Button>
        <Button
          disabled={!valid || createTag.isPending || createGroup.isPending}
          type="submit"
        >
          {t("common.create")}
        </Button>
      </DialogFooter>
    </form>
  )
}

function GroupDetail({
  networkId,
  group,
  places,
  view,
  subjects,
  canEdit,
  refresh,
  onBack,
}: {
  networkId: string
  group: Group
  places: Place[]
  view: NetworkAccess
  subjects: AccessSubjects
  canEdit: boolean
  refresh: () => Promise<unknown>
  onBack: () => void
}) {
  const { t, i18n } = useTranslation()
  const [confirm, setConfirm] = useState(false)
  const [adding, setAdding] = useState(false)
  const [email, setEmail] = useState("")
  const [error, setError] = useState<unknown>()
  const assign = useAssignTagDevices()
  const addMember = useAddUserGroupMember()
  const removeMember = useRemoveUserGroupMember()
  const deleteTag = useDeleteTag()
  const deleteGroup = useDeleteUserGroup()
  const busy = [assign, addMember, removeMember, deleteTag, deleteGroup].some(
    (mutation) => mutation.isPending
  )
  const editable = canEdit && group.kind !== "signin"

  const run = async (action: () => Promise<unknown>) => {
    setError(undefined)
    try {
      await action()
      await refresh()
    } catch (cause) {
      setError(cause)
    }
  }
  const setDevices = (deviceIds: string[]) =>
    run(() => assign.mutateAsync({ tagId: group.id, data: { deviceIds } }))
  const ownIds = group.members
    .filter((member) => !member.fixed)
    .map((member) => member.id)
  const remove = (id: string) =>
    group.kind === "devices"
      ? setDevices(ownIds.filter((entry) => entry !== id))
      : run(() => removeMember.mutateAsync({ groupId: group.id, email: id }))

  const placeName = (place: Place) => {
    const where = place.networkId === networkId ? "" : ` (${place.networkName})`
    if (place.kind === "guests") return t("accessList.guests") + where
    if (place.kind === "rule") {
      return t("accessList.groups.rule", { name: place.target }) + where
    }
    const resource = view.resources.find((entry) => entry.key === place.target)
    return (resource ? partyName(resource, t) : t("accessList.gone")) + where
  }
  const opened = places.filter((place) => place.kind === "resource")
  // Guests would turn into members, and a rule would stop meaning what it says.
  const blocking = places.filter((place) => place.kind !== "resource")

  if (confirm) {
    return (
      <>
        <DialogHeader>
          <DialogTitle className="[overflow-wrap:anywhere]">
            {t("accessList.groups.deleteTitle", { name: group.name })}
          </DialogTitle>
          <DialogDescription>
            {t("accessList.groups.deleteHint")}
            {opened.length > 0 && group.members.length > 0
              ? ` ${t("accessList.groups.deleteLoses", {
                  members: joinNames(
                    group.members.map((member) => member.name),
                    i18n.language
                  ),
                  targets: joinNames(opened.map(placeName), i18n.language),
                })}`
              : null}
          </DialogDescription>
        </DialogHeader>
        <AccessError error={error} />
        <DialogFooter>
          <Button
            autoFocus
            onClick={() => setConfirm(false)}
            type="button"
            variant="outline"
          >
            {t("common.cancel")}
          </Button>
          <Button
            disabled={busy}
            onClick={() =>
              void run(async () => {
                if (group.kind === "devices") {
                  await deleteTag.mutateAsync({ tagId: group.id })
                } else {
                  await deleteGroup.mutateAsync({ groupId: group.id })
                }
                onBack()
              })
            }
            type="button"
            variant="destructive"
          >
            {t("common.delete")}
          </Button>
        </DialogFooter>
      </>
    )
  }

  return (
    <>
      <BackTitle onBack={onBack} title={group.name} />
      {group.kind === "signin" ? (
        <p className="text-sm text-fg-2">{t("accessList.groups.signInHint")}</p>
      ) : null}
      <InsetSection title={t("accessList.groups.members")}>
        {group.members.length === 0 && !editable ? (
          <InsetRow>
            <span className="text-sm text-fg-2">
              {t("accessList.groups.empty")}
            </span>
          </InsetRow>
        ) : null}
        {group.members.map((member) => (
          <InsetRow key={member.id}>
            {group.kind === "devices" ? (
              <SubjectDeviceIcon
                className="size-[18px] flex-none text-fg-2"
                device={subjects.devices.find(
                  (device) => device.id === member.id
                )}
              />
            ) : (
              <UserRoundIcon
                aria-hidden="true"
                className="size-[18px] flex-none text-fg-2"
              />
            )}
            <span className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">
              {member.name}
            </span>
            {editable && !member.fixed ? (
              <Button
                aria-label={t("accessList.groups.removeMember", {
                  name: member.name,
                })}
                disabled={busy}
                onClick={() => void remove(member.id)}
                size="sm"
                type="button"
                variant="outline"
              >
                {t("accessList.takeOut")}
              </Button>
            ) : null}
          </InsetRow>
        ))}
        {editable && adding && group.kind === "devices"
          ? subjects.devices
              .filter(
                (device) =>
                  device.kind !== "wireguard" && !ownIds.includes(device.id)
              )
              .map((device) => (
                <InsetRow key={device.id}>
                  <SubjectDeviceIcon
                    className="size-[18px] flex-none text-fg-2"
                    device={device}
                  />
                  <span className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere] text-fg-2">
                    {device.name}
                  </span>
                  <Button
                    aria-label={t("accessList.groups.addMember", {
                      name: device.name,
                    })}
                    disabled={busy}
                    onClick={() => void setDevices([...ownIds, device.id])}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    {t("common.add")}
                  </Button>
                </InsetRow>
              ))
          : null}
        {editable && adding && group.kind === "people" ? (
          <form
            className="flex gap-2 px-4 py-3 sm:px-5"
            onSubmit={(event) => {
              event.preventDefault()
              void run(async () => {
                await addMember.mutateAsync({
                  groupId: group.id,
                  data: { email: email.trim() },
                })
                setEmail("")
              })
            }}
          >
            <Input
              aria-label={t("accessList.groups.email")}
              autoFocus
              onChange={(event) => setEmail(event.target.value)}
              placeholder={t("accessList.groups.email")}
              type="email"
              value={email}
            />
            <Button disabled={busy || email.trim() === ""} type="submit">
              {t("common.add")}
            </Button>
          </form>
        ) : null}
        {editable && !adding ? (
          <InsetButtonRow onClick={() => setAdding(true)}>
            <PlusIcon aria-hidden="true" className="size-[18px] flex-none" />
            <span className="flex-1 text-sm font-medium">
              {t(
                group.kind === "devices"
                  ? "accessList.groups.addDevice"
                  : "accessList.groups.addPerson"
              )}
            </span>
          </InsetButtonRow>
        ) : null}
      </InsetSection>

      <InsetSection title={t("accessList.groups.usedIn")}>
        {places.length === 0 ? (
          <InsetRow>
            <span className="text-sm text-fg-2">
              {t("accessList.groups.unused")}
            </span>
          </InsetRow>
        ) : (
          places.map((place, index) => (
            <InsetRow key={index}>
              <span className="min-w-0 text-sm [overflow-wrap:anywhere]">
                {placeName(place)}
              </span>
            </InsetRow>
          ))
        )}
      </InsetSection>
      <AccessError error={error} />
      {editable && blocking.length > 0 ? (
        <p className="text-[13px] leading-[18px] text-fg-2">
          {t("accessList.groups.deleteBlocked", {
            places: joinNames(blocking.map(placeName), i18n.language),
          })}
        </p>
      ) : null}
      {editable ? (
        <DialogFooter className="sm:justify-start">
          <Button
            disabled={blocking.length > 0}
            onClick={() => setConfirm(true)}
            type="button"
            variant="destructive"
          >
            {t("accessList.groups.delete")}
          </Button>
        </DialogFooter>
      ) : null}
    </>
  )
}
