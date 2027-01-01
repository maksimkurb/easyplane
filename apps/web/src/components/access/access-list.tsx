import { useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import {
  ChevronDownIcon,
  ChevronRightIcon,
  HomeIcon,
  LayersIcon,
  MonitorIcon,
} from "lucide-react"

import type { ListDevices200Item } from "@/api/generated/model"
import {
  joinNames,
  partyName,
  refName,
  servicesText,
} from "@/components/access/access-names"
import { DeviceIcon } from "@/components/device/device-icon"
import { Chip } from "@/components/ui/chip"
import {
  hasOwnRow,
  levelFor,
  type AccessResource,
  type NetworkAccess,
} from "@/lib/access-list"
import type { AccessSubjects } from "@/lib/access-policy"
import { deviceOsSummary } from "@/lib/device-presentation"
import { rangeLabel } from "@/lib/home-network"
import { cn } from "@/lib/utils"

const grid =
  "sm:grid sm:grid-cols-[minmax(0,1.15fr)_minmax(0,1.4fr)_minmax(0,0.9fr)_16px] sm:items-center sm:gap-4"

/** A list this short is shown at once. */
const FEW = 5

/** "What / open to / what they can do", one row per resource. */
export function AccessRows({
  view,
  subjects,
  devices,
  onEdit,
  onEditDefault,
}: {
  view: NetworkAccess
  subjects: AccessSubjects
  devices: ListDevices200Item[]
  /** Absent for people who may only look. */
  onEdit?: (resource: AccessResource) => void
  onEditDefault?: () => void
}) {
  const { t, i18n } = useTranslation()
  const own = view.resources.filter(hasOwnRow)
  const rest = view.resources.filter((resource) => !hasOwnRow(resource))
  const [open, setOpen] = useState(rest.length <= FEW)

  const whoText = (resource: AccessResource): ReactNode => {
    const { who } = resource.setting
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
    return (
      <span className="flex flex-wrap gap-1.5">
        {who.map((ref) => (
          <Chip
            className="h-auto min-h-[22px] max-w-full flex-initial [overflow-wrap:anywhere] whitespace-normal"
            key={ref}
          >
            {refName(ref, view, subjects, t)}
          </Chip>
        ))}
      </span>
    )
  }

  const row = (resource: AccessResource) => {
    const device = devices.find((entry) => entry.id === resource.deviceId)
    const opens = resource.rules.some((rule) => rule.action === "allow")
    const blocks = resource.rules.some((rule) => rule.action === "deny")
    return (
      <Row
        icon={
          resource.kind === "lan" ? (
            <HomeIcon />
          ) : device ? (
            <DeviceIcon
              className="size-4"
              hostname={device.hostname}
              os={device.os}
            />
          ) : (
            <MonitorIcon />
          )
        }
        key={resource.key}
        onClick={onEdit ? () => onEdit(resource) : undefined}
        sub={
          resource.kind === "lan"
            ? rangeLabel(resource.cidr ?? "")
            : device
              ? deviceOsSummary(device.os)
              : null
        }
        title={partyName(resource, t)}
        what={
          Array.isArray(resource.setting.who) &&
          resource.setting.who.length === 0
            ? null
            : servicesText(resource.setting.services, t)
        }
        who={
          <>
            {whoText(resource)}
            {opens || blocks ? (
              <span className="mt-1 block text-[13px] leading-[18px] text-warn">
                {[
                  opens ? t("accessList.alsoOpenedByRule") : null,
                  blocks ? t("accessList.alsoBlockedByRule") : null,
                ]
                  .filter(Boolean)
                  .join(" ")}
              </span>
            ) : null}
          </>
        }
      />
    )
  }

  return (
    <section
      className="min-w-0 divide-y divide-line overflow-hidden rounded-xl bg-card shadow-sm ring-1 ring-line"
      data-testid="access-rows"
    >
      <div
        aria-hidden="true"
        className={cn(
          grid,
          "hidden px-5 py-2.5 text-xs font-medium text-fg-2 sm:grid"
        )}
      >
        <span>{t("accessList.column.what")}</span>
        <span>{t("accessList.column.who")}</span>
        <span>{t("accessList.column.allowed")}</span>
      </div>
      {own.map(row)}
      {rest.length > 0 ? (
        <>
          <Row
            expanded={open}
            icon={<LayersIcon />}
            onClick={() => setOpen((value) => !value)}
            sub={joinNames(
              rest.map((resource) => resource.name),
              i18n.language
            )}
            title={t(
              own.some((resource) => resource.kind === "device")
                ? "accessList.rest"
                : "accessList.devices",
              { count: rest.length }
            )}
            what={
              view.access.default === "members"
                ? t("accessList.service.all")
                : null
            }
            who={whoText(rest[0]!)}
          />
          {open ? (
            <div className="bg-surface-2/50" data-testid="access-rest">
              <div className="divide-y divide-line">{rest.map(row)}</div>
              {onEditDefault ? (
                <button
                  className="flex min-h-12 w-full cursor-pointer items-center border-t border-line px-4 text-left text-sm font-medium text-brand-text hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none focus-visible:ring-inset sm:px-5"
                  onClick={onEditDefault}
                  type="button"
                >
                  {t("accessList.defaultTitle")}
                </button>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  )
}

function Row({
  icon,
  title,
  sub,
  who,
  what,
  onClick,
  expanded,
}: {
  icon: ReactNode
  title: string
  sub: string | null
  who: ReactNode
  what: string | null
  onClick?: () => void
  expanded?: boolean
}) {
  const body = (
    <>
      <span className="flex min-w-0 items-center gap-3">
        <span
          aria-hidden="true"
          className="grid size-9 flex-none place-items-center rounded-lg bg-surface-2 text-fg-2 ring-1 ring-line [&_svg]:size-4"
        >
          {icon}
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="text-sm font-medium [overflow-wrap:anywhere]">
            {title}
          </span>
          {sub ? (
            <span className="line-clamp-2 text-[13px] leading-[18px] [overflow-wrap:anywhere] text-fg-2">
              {sub}
            </span>
          ) : null}
        </span>
      </span>
      <span className="mt-2 block min-w-0 text-sm text-fg-2 max-sm:pl-12 sm:mt-0">
        {who}
      </span>
      <span className="mt-1 block min-w-0 text-sm text-fg-2 max-sm:pl-12 sm:mt-0">
        {what}
      </span>
      {onClick ? (
        <span
          aria-hidden="true"
          className="text-fg-3 max-sm:absolute max-sm:top-5 max-sm:right-4"
        >
          {expanded === undefined ? (
            <ChevronRightIcon className="size-4" />
          ) : (
            <ChevronDownIcon
              className={cn(
                "size-4 transition-transform",
                expanded && "rotate-180"
              )}
            />
          )}
        </span>
      ) : null}
    </>
  )
  const className = cn(
    grid,
    "relative block w-full min-w-0 px-4 py-3 text-left max-sm:pr-10 sm:px-5"
  )
  return onClick ? (
    <button
      aria-expanded={expanded}
      className={cn(
        className,
        "cursor-pointer hover:bg-surface-2/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none focus-visible:ring-inset"
      )}
      onClick={onClick}
      type="button"
    >
      {body}
    </button>
  ) : (
    <div className={className}>{body}</div>
  )
}

/** The same answers as a table: each device against each resource. */
export function AccessTable({
  view,
  subjects,
}: {
  view: NetworkAccess
  subjects: AccessSubjects
}) {
  const { t } = useTranslation()
  const sources = subjects.devices.filter((device) =>
    view.reach.some((entry) => entry.deviceId === device.id)
  )
  const head =
    "sticky left-0 z-10 max-w-40 min-w-32 bg-card px-3 py-2 text-left font-medium text-fg-2 [overflow-wrap:anywhere]"
  return (
    <div
      aria-label={t("accessList.tableTitle")}
      className="min-w-0 overflow-x-auto overscroll-x-contain rounded-xl bg-card py-1 shadow-sm ring-1 ring-line focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
      data-testid="access-table"
      role="region"
      tabIndex={0}
    >
      <table className="w-full border-separate border-spacing-0 text-[13px]">
        <caption className="sr-only">{t("accessList.tableTitle")}</caption>
        <thead>
          <tr>
            <th className={head} scope="col">
              {t("accessList.tableCorner")}
            </th>
            {view.resources.map((resource) => (
              <th
                className="min-w-24 px-2 py-2 text-center align-bottom font-medium [overflow-wrap:anywhere] text-fg-2"
                key={resource.key}
                scope="col"
              >
                {partyName(resource, t)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sources.map((source) => (
            <tr key={source.id}>
              <th className={cn(head, "border-t border-line")} scope="row">
                {source.name}
              </th>
              {view.resources.map((resource) => {
                const level = levelFor(view, source.id, resource.key)
                return (
                  <td
                    className="border-t border-line p-1 text-center"
                    key={resource.key}
                  >
                    {resource.deviceId === source.id ? (
                      <span className="text-fg-3">{t("common.none")}</span>
                    ) : (
                      <span
                        className={cn(
                          "block rounded-md px-2 py-1 font-medium",
                          level === "full" && "bg-ok-soft text-ok",
                          level === "partly" && "bg-warn-soft text-warn",
                          level === "none" && "bg-surface-2 text-fg-2"
                        )}
                      >
                        {t(`accessList.level.${level}`)}
                      </span>
                    )}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
