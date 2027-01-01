import { useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import {
  CheckIcon,
  TagIcon,
  UserRoundIcon,
  UsersIcon,
  XIcon,
} from "lucide-react"
import { toast } from "sonner"

import { AccessError, AccessLosses } from "@/components/access/access-changes"
import { partyName, refName } from "@/components/access/access-names"
import { SubjectDeviceIcon } from "@/components/device/subject-device-icon"
import { LinkButton } from "@/components/shared/link-button"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Segmented } from "@/components/ui/segmented"
import { useAccessPreview, type AccessList } from "@/hooks/use-access-list"
import {
  ACCESS_SERVICES,
  serviceId,
  toggleService,
  withSetting,
  type AccessListSettings,
  type AccessResource,
  type AccessSetting,
  type NetworkAccess,
} from "@/lib/access-list"
import type { AccessSubjects } from "@/lib/access-policy"
import { errorText } from "@/lib/error-text"
import { cn } from "@/lib/utils"

type DialogProps = {
  networkId: string
  list: AccessList
  view: NetworkAccess
  subjects: AccessSubjects
  onClose: () => void
}

/**
 * Frame of every dialog that changes who may open what: the form, what the
 * current draft would take away, and one button that says what it does. It
 * stays disabled until the preview of exactly this draft has arrived.
 */
function AccessDraftDialog({
  networkId,
  list,
  view,
  title,
  description,
  draft,
  action,
  children,
  after,
  onClose,
}: {
  networkId: string
  list: AccessList
  view: NetworkAccess
  title: string
  description?: string
  /** Null while there is nothing to save yet. */
  draft: AccessListSettings | null
  action: string
  children?: ReactNode
  /** Less important settings, below what the draft would take away. */
  after?: ReactNode
  onClose: () => void
}) {
  const { t } = useTranslation()
  const preview = useAccessPreview(networkId, list, draft)
  const [error, setError] = useState<unknown>()

  const save = async () => {
    if (!draft) return
    setError(undefined)
    try {
      const undo = await list.save(draft)
      toast.success(t("accessList.saved"), {
        action: {
          label: t("common.undo"),
          onClick: () =>
            void undo().then(
              () => toast.success(t("settings.undone")),
              (cause: unknown) => toast.error(errorText(t, cause))
            ),
        },
      })
      onClose()
    } catch (cause) {
      setError(cause)
    }
  }

  return (
    <Dialog onOpenChange={(open) => (open ? null : onClose())} open>
      <DialogContent className="sm:max-w-xl" size="sm">
        <DialogHeader>
          <DialogTitle className="[overflow-wrap:anywhere]">
            {title}
          </DialogTitle>
          {description ? (
            <DialogDescription>{description}</DialogDescription>
          ) : null}
        </DialogHeader>
        {children}
        {draft && view.automaticRule ? (
          <p className="text-[13px] leading-[18px] text-fg-2">
            {t("accessList.replacesAutomatic")}
          </p>
        ) : null}
        {draft && view.mode === "open" ? (
          <p className="text-[13px] leading-[18px] text-fg-2">
            {t("accessList.startsFiltering")}
          </p>
        ) : null}
        <AccessLosses losses={preview.losses} />
        {draft && preview.changes && preview.losses.length === 0 ? (
          <p className="text-[13px] leading-[18px] text-fg-2" role="status">
            {t("accessList.noLosses")}
          </p>
        ) : null}
        <AccessError error={error ?? preview.error} />
        {after}
        <DialogFooter>
          <Button onClick={onClose} type="button" variant="outline">
            {t("common.cancel")}
          </Button>
          <Button
            disabled={!draft || !preview.changes || list.saving}
            onClick={() => void save()}
            type="button"
          >
            {draft && !preview.changes && !preview.error
              ? t("accessList.checking")
              : action}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function PickRow({
  icon,
  title,
  hint,
  checked,
  onToggle,
}: {
  icon: ReactNode
  title: string
  hint?: string
  checked: boolean
  onToggle: () => void
}) {
  return (
    <button
      aria-checked={checked}
      className="flex min-h-12 w-full cursor-pointer items-center gap-3 px-3.5 py-2 text-left hover:bg-surface-2/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none focus-visible:ring-inset"
      onClick={onToggle}
      role="checkbox"
      type="button"
    >
      <span
        aria-hidden="true"
        className={cn(
          "grid size-5 flex-none place-items-center rounded-[5px]",
          checked
            ? "bg-brand text-brand-foreground"
            : "ring-[1.5px] ring-line-2 ring-inset"
        )}
      >
        {checked ? <CheckIcon className="size-3.5" /> : null}
      </span>
      <span
        aria-hidden="true"
        className="flex-none text-fg-2 [&>svg]:size-[18px]"
      >
        {icon}
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="text-sm [overflow-wrap:anywhere]">{title}</span>
        {hint ? (
          <span className="text-[13px] leading-[18px] text-fg-2">{hint}</span>
        ) : null}
      </span>
    </button>
  )
}

const SHOWN = 6

/** People, groups and devices that can be listed for a resource. */
function WhoPicker({
  view,
  subjects,
  except,
  value,
  onChange,
}: {
  view: NetworkAccess
  subjects: AccessSubjects
  /** The resource itself needs no access to itself. */
  except: string
  value: string[]
  onChange: (next: string[]) => void
}) {
  const { t } = useTranslation()
  const [all, setAll] = useState(false)
  const options = [
    // Everybody plus one guest. Without guests "everyone" says it already.
    ...(view.access.guests.length > 0
      ? [{ ref: "members", icon: <UsersIcon />, hint: undefined }]
      : []),
    ...(view.people.length > 1
      ? view.people.map((person) => ({
          ref: `user:${person.id}`,
          icon: <UserRoundIcon />,
          hint: t("accessList.futureToo"),
        }))
      : []),
    ...subjects.devices
      .filter((device) => device.id !== except)
      .map((device) => ({
        ref: `device:${device.id}`,
        icon: <SubjectDeviceIcon device={device} />,
        hint: view.guestDeviceIds.includes(device.id)
          ? t("accessList.guest")
          : undefined,
      })),
    ...subjects.userGroups.map((group) => ({
      ref: `group:${group.id}`,
      icon: <UsersIcon />,
      hint: t("accessList.groupHint", { count: group.deviceCount }),
    })),
    ...subjects.tags.map((tag) => ({
      ref: `tag:${tag.id}`,
      icon: <TagIcon />,
      hint: t("accessList.groupHint", { count: tag.deviceCount }),
    })),
  ]
  // What is already chosen must not hide behind "show more".
  const shown =
    all || options.length <= SHOWN + 2
      ? options
      : options.filter(
          (option, index) => index < SHOWN || value.includes(option.ref)
        )
  const toggle = (ref: string) =>
    onChange(
      value.includes(ref)
        ? value.filter((entry) => entry !== ref)
        : [...value, ref]
    )

  return (
    <div className="flex min-w-0 flex-col gap-2">
      {value.length > 0 ? (
        <div className="flex min-w-0 flex-wrap gap-1.5">
          {value.map((ref) => {
            const name = refName(ref, view, subjects, t)
            return (
              <button
                aria-label={t("accessList.removeWho", { name })}
                className="inline-flex min-h-9 max-w-full cursor-pointer items-center gap-1.5 rounded-lg bg-brand-soft px-2.5 text-[13px] font-medium text-brand-text focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none max-sm:min-h-11"
                key={ref}
                onClick={() => toggle(ref)}
                type="button"
              >
                <span className="min-w-0 truncate">{name}</span>
                <XIcon aria-hidden="true" className="size-3.5 flex-none" />
              </button>
            )
          })}
        </div>
      ) : null}
      <div className="divide-y divide-line overflow-hidden rounded-xl ring-1 ring-line">
        {shown.map((option) => (
          <PickRow
            checked={value.includes(option.ref)}
            hint={option.hint}
            icon={option.icon}
            key={option.ref}
            onToggle={() => toggle(option.ref)}
            title={refName(option.ref, view, subjects, t)}
          />
        ))}
        {shown.length < options.length ? (
          <button
            className="flex min-h-12 w-full cursor-pointer items-center px-3.5 text-left text-sm text-brand-text hover:bg-surface-2/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none focus-visible:ring-inset"
            onClick={() => setAll(true)}
            type="button"
          >
            {t("accessList.showMore", { count: options.length - shown.length })}
          </button>
        ) : null}
      </div>
    </div>
  )
}

type WhoMode = "members" | "everyone" | "list"

/** "Who can open nas?" */
export function AccessEditDialog({
  resource,
  initial,
  ...props
}: DialogProps & {
  resource: AccessResource
  /** Starts from this setting instead of the stored one. */
  initial?: AccessSetting
}) {
  const { t } = useTranslation()
  const { view } = props
  const start = initial ?? resource.setting
  const [mode, setMode] = useState<WhoMode>(
    Array.isArray(start.who) ? "list" : start.who
  )
  const [refs, setRefs] = useState<string[]>(
    Array.isArray(start.who) ? start.who : []
  )
  const [services, setServices] = useState(start.services)

  const setting: AccessSetting = {
    who: mode === "list" ? refs : mode,
    ...(services ? { services } : {}),
  }
  const changed = JSON.stringify(setting) !== JSON.stringify(resource.setting)
  const name = partyName(resource, t)
  const custom = (services ?? []).filter((service) => !serviceId(service))

  return (
    <AccessDraftDialog
      {...props}
      action={
        mode !== "list"
          ? t(`accessList.action.${mode}`)
          : refs.length === 0
            ? t("accessList.action.nobody")
            : t("accessList.action.list")
      }
      after={
        mode === "list" && refs.length === 0 ? null : (
          <div className="flex flex-col gap-2">
            <h3 className="text-[13px] font-semibold text-fg-2">
              {t("accessList.allowed")}
            </h3>
            <div className="flex flex-wrap gap-1.5">
              <ServiceChip
                label={t("accessList.service.all")}
                on={!services}
                onClick={() => setServices(undefined)}
              />
              {ACCESS_SERVICES.map(({ id }) => (
                <ServiceChip
                  key={id}
                  label={t(`accessList.service.${id}`)}
                  on={(services ?? []).some((entry) => serviceId(entry) === id)}
                  onClick={() => setServices(toggleService(services, id))}
                />
              ))}
              {custom.map((service) => (
                <ServiceChip
                  key={`${service.protocol}-${service.ports.join()}`}
                  label={`${service.protocol.toUpperCase()} ${service.ports.join(", ")}`}
                  on
                  onClick={() => {
                    const rest = services!.filter((entry) => entry !== service)
                    setServices(rest.length > 0 ? rest : undefined)
                  }}
                />
              ))}
              <LinkButton
                className="h-9 px-3 text-[13px] max-sm:h-11"
                href={`/networks/${props.networkId}/access/expert`}
                variant="outline"
              >
                {t("accessList.service.other")}
              </LinkButton>
            </div>
          </div>
        )
      }
      draft={changed ? withSetting(view.access, resource.key, setting) : null}
      title={t("accessList.editTitle", { name })}
    >
      <Segmented
        label={t("accessList.editTitle", { name })}
        onValueChange={setMode}
        options={[
          { value: "members" as const, label: t("accessList.who.members") },
          // Without guests this is the same thing as "members".
          ...(view.access.guests.length > 0 || mode === "everyone"
            ? [
                {
                  value: "everyone" as const,
                  label: t("accessList.who.everyone"),
                },
              ]
            : []),
          { value: "list" as const, label: t("accessList.who.list") },
        ]}
        value={mode}
        wrap
      />
      {mode === "list" ? (
        <WhoPicker
          except={resource.kind === "device" ? resource.deviceId : ""}
          onChange={setRefs}
          subjects={props.subjects}
          value={refs}
          view={view}
        />
      ) : null}
      {resource.rules.length > 0 ? (
        <p className="text-[13px] leading-[18px] text-fg-2">
          {t("accessList.rulesStay")}
        </p>
      ) : null}
    </AccessDraftDialog>
  )
}

function ServiceChip({
  label,
  on,
  onClick,
}: {
  label: string
  on: boolean
  onClick: () => void
}) {
  return (
    <button
      aria-pressed={on}
      className={cn(
        "inline-flex h-9 cursor-pointer items-center rounded-lg px-3 text-[13px] font-medium focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none max-sm:h-11",
        on
          ? "bg-brand-soft text-brand-text"
          : "bg-card ring-1 ring-line-2 ring-inset"
      )}
      onClick={onClick}
      type="button"
    >
      {label}
    </button>
  )
}

/** Who may open everything that has no row of its own. */
export function AccessDefaultDialog(props: DialogProps) {
  const { t } = useTranslation()
  const { access } = props.view
  const [value, setValue] = useState(access.default)
  return (
    <AccessDraftDialog
      {...props}
      action={t(
        value === "members"
          ? "accessList.action.members"
          : "accessList.action.nobody"
      )}
      description={t("accessList.defaultHint")}
      draft={value === access.default ? null : { ...access, default: value }}
      title={t("accessList.defaultTitle")}
    >
      <Segmented
        label={t("accessList.defaultTitle")}
        onValueChange={setValue}
        options={[
          { value: "members" as const, label: t("accessList.who.members") },
          { value: "none" as const, label: t("accessList.who.nobody") },
        ]}
        value={value}
        wrap
      />
    </AccessDraftDialog>
  )
}

/** Devices and groups that open nothing unless a row names them. */
export function GuestDialog(props: DialogProps) {
  const { t } = useTranslation()
  const { view, subjects } = props
  const [refs, setRefs] = useState<string[]>([])
  const options = [
    ...subjects.devices
      .filter((device) => !view.guestDeviceIds.includes(device.id))
      .map((device) => ({
        ref: `device:${device.id}`,
        icon: <SubjectDeviceIcon device={device} />,
      })),
    ...subjects.tags.map((tag) => ({
      ref: `tag:${tag.id}`,
      icon: <TagIcon />,
    })),
    ...subjects.userGroups.map((group) => ({
      ref: `group:${group.id}`,
      icon: <UsersIcon />,
    })),
  ].filter((option) => !view.access.guests.includes(option.ref))
  return (
    <AccessDraftDialog
      {...props}
      action={t("accessList.action.guest")}
      description={t("accessList.guestHint")}
      draft={
        refs.length > 0
          ? { ...view.access, guests: [...view.access.guests, ...refs] }
          : null
      }
      title={t("accessList.addGuest")}
    >
      <div className="divide-y divide-line overflow-hidden rounded-xl ring-1 ring-line">
        {options.map(({ ref, icon }) => (
          <PickRow
            checked={refs.includes(ref)}
            icon={icon}
            key={ref}
            onToggle={() =>
              setRefs((current) =>
                current.includes(ref)
                  ? current.filter((entry) => entry !== ref)
                  : [...current, ref]
              )
            }
            title={refName(ref, view, subjects, t)}
          />
        ))}
      </div>
    </AccessDraftDialog>
  )
}

/** The same for one known device, from its own page. */
export function MakeGuestDialog({
  guest,
  ...props
}: DialogProps & { guest: string }) {
  const { t } = useTranslation()
  const { view, subjects } = props
  return (
    <AccessDraftDialog
      {...props}
      action={t("accessList.action.guest")}
      description={t("accessList.guestHint")}
      draft={{ ...view.access, guests: [...view.access.guests, guest] }}
      title={t("accessList.makeGuestTitle", {
        name: refName(guest, view, subjects, t),
      })}
    />
  )
}

/** A guest becomes an ordinary device again. */
export function UnguestDialog({
  guest,
  ...props
}: DialogProps & { guest: string }) {
  const { t } = useTranslation()
  const { view, subjects } = props
  return (
    <AccessDraftDialog
      {...props}
      action={t("accessList.action.unguest")}
      description={t("accessList.unguestHint")}
      draft={{
        ...view.access,
        guests: view.access.guests.filter((entry) => entry !== guest),
      }}
      title={t("accessList.unguestTitle", {
        name: refName(guest, view, subjects, t),
      })}
    />
  )
}

/** Replaces the automatic "everyone may open everything" rule with the list. */
export function ReplaceRuleDialog(props: DialogProps) {
  const { t } = useTranslation()
  return (
    <AccessDraftDialog
      {...props}
      action={t("accessList.action.replace")}
      draft={props.view.access}
      title={t("accessList.replaceTitle")}
    />
  )
}
