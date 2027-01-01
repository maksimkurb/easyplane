import { useState } from "react"
import { useTranslation } from "react-i18next"
import {
  ChevronRightIcon,
  SlidersHorizontalIcon,
  UsersIcon,
} from "lucide-react"
import { Link } from "wouter"

import { useGetPolicySubjects } from "@/api/generated/easyplane"
import { useAuth } from "@/auth/auth-context"
import {
  AccessDefaultDialog,
  AccessEditDialog,
  GuestDialog,
  ReplaceRuleDialog,
  UnguestDialog,
} from "@/components/access/access-dialogs"
import { AccessRows, AccessTable } from "@/components/access/access-list"
import { AccessCheck, GuestSection } from "@/components/access/access-side"
import { GroupsDialog } from "@/components/access/groups-dialog"
import {
  InsetButtonRow,
  InsetRow,
  InsetSection,
} from "@/components/device/device-inset"
import {
  NetworkShell,
  type NetworkShellData,
} from "@/components/network/network-shell"
import { LoadError } from "@/components/shared/load-error"
import { Button } from "@/components/ui/button"
import { Segmented } from "@/components/ui/segmented"
import { Skeleton } from "@/components/ui/skeleton"
import { useAccessList } from "@/hooks/use-access-list"
import type {
  AccessResource,
  AccessSetting,
  NetworkAccess,
} from "@/lib/access-list"

export function NetworkAccessPage({ networkId }: { networkId: string }) {
  return (
    <NetworkShell networkId={networkId} tab="access">
      {(data) => <AccessTab data={data} />}
    </NetworkShell>
  )
}

type Open =
  | { kind: "edit"; resource: AccessResource; initial?: AccessSetting }
  | { kind: "default" | "guest" | "replace" | "groups" }
  | { kind: "unguest"; guest: string }

/** The answer to "who can open what here" in one line. */
function useHeadline(view: NetworkAccess | undefined): string {
  const { t } = useTranslation()
  if (!view) return ""
  const everybody = view.access.guests.length === 0
  if (view.mode === "open") return t("accessList.headline.all")
  if (
    !view.enforced ||
    view.access.default === "none" ||
    view.resources.some((resource) => resource.rules.length > 0)
  ) {
    return t(
      view.automaticRule
        ? "accessList.headline.all"
        : "accessList.headline.custom"
    )
  }
  const limited = view.resources.filter(
    (resource) =>
      resource.setting.services ||
      (resource.setting.who !== "members" &&
        resource.setting.who !== "everyone")
  ).length
  if (limited > 0) {
    return t(
      everybody
        ? "accessList.headline.allExcept"
        : "accessList.headline.membersExcept",
      { count: limited }
    )
  }
  return t(
    everybody ? "accessList.headline.all" : "accessList.headline.members"
  )
}

function AccessTab({ data }: { data: NetworkShellData }) {
  const { t } = useTranslation()
  const networkId = data.network.id
  const { isAdmin } = useAuth()
  const list = useAccessList(networkId)
  const subjectsQuery = useGetPolicySubjects(networkId)
  const [layout, setLayout] = useState<"list" | "table">("list")
  const [open, setOpen] = useState<Open | null>(null)
  const headline = useHeadline(list.view)

  const view = list.view
  const subjects = subjectsQuery.data?.data
  if (list.loading || subjectsQuery.isLoading) {
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-12 w-80 max-w-full rounded-xl" />
        <Skeleton className="h-72 w-full rounded-xl" />
      </div>
    )
  }
  if (!view || !subjects) {
    return (
      <LoadError
        onRetry={() => {
          void list.refresh()
          void subjectsQuery.refetch()
        }}
      />
    )
  }

  const close = () => setOpen(null)
  const dialog = { networkId, list, view, subjects, onClose: close }
  const ruleCount = view.automaticRule
    ? 0
    : new Set(
        view.resources.flatMap((resource) =>
          resource.rules.map((rule) => rule.index)
        )
      ).size
  const expertHref = `/networks/${networkId}/access/expert`
  const groupCount = subjects.tags.length + subjects.userGroups.length

  return (
    <div className="flex min-w-0 flex-col gap-5" data-testid="access-page">
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="text-[17px] leading-6 font-semibold">{headline}</h2>
          <p className="text-sm text-fg-2">
            {t(
              !isAdmin
                ? "accessList.hintReadOnly"
                : layout === "table"
                  ? "accessList.hintTable"
                  : "accessList.hint"
            )}
          </p>
        </div>
        <Segmented
          className="max-sm:w-full max-sm:[&>button]:h-11 max-sm:[&>button]:flex-1 max-sm:[&>button]:justify-center"
          label={t("accessList.layout.label")}
          onValueChange={setLayout}
          options={[
            { value: "list" as const, label: t("accessList.layout.list") },
            { value: "table" as const, label: t("accessList.layout.table") },
          ]}
          value={layout}
        />
      </div>

      {view.automaticRule && view.mode !== "open" ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl bg-card px-4 py-3.5 shadow-sm ring-1 ring-line">
          <p className="min-w-0 flex-1 basis-64 text-sm text-fg-2">
            {t("accessList.automaticRule")}
          </p>
          {isAdmin ? (
            <Button
              onClick={() => setOpen({ kind: "replace" })}
              size="sm"
              type="button"
              variant="outline"
            >
              {t("accessList.action.replace")}
            </Button>
          ) : null}
        </div>
      ) : null}
      {view.mode !== "open" && !view.enforced ? (
        <p className="rounded-xl bg-warn-soft px-4 py-3.5 text-sm ring-1 ring-warn-line">
          {t("accessList.notEnforced")}{" "}
          <Link
            className="font-medium underline underline-offset-3"
            href={expertHref}
          >
            {t("accessList.openExpert")}
          </Link>
        </p>
      ) : null}

      {view.resources.length === 0 ? (
        <p className="rounded-xl bg-card px-4 py-6 text-sm text-fg-2 shadow-sm ring-1 ring-line">
          {t("accessList.noDevices")}
        </p>
      ) : layout === "table" ? (
        <AccessTable subjects={subjects} view={view} />
      ) : (
        <AccessRows
          devices={data.devices}
          onEdit={
            isAdmin
              ? (resource) => setOpen({ kind: "edit", resource })
              : undefined
          }
          onEditDefault={
            isAdmin ? () => setOpen({ kind: "default" }) : undefined
          }
          subjects={subjects}
          view={view}
        />
      )}

      <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-5">
          <GuestSection
            onAdd={isAdmin ? () => setOpen({ kind: "guest" }) : undefined}
            onRemove={
              isAdmin
                ? (guest) => setOpen({ kind: "unguest", guest })
                : undefined
            }
            subjects={subjects}
            view={view}
          />
          <InsetSection>
            <InsetButtonRow onClick={() => setOpen({ kind: "groups" })}>
              <UsersIcon aria-hidden="true" className="size-[18px] flex-none" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-sm font-medium">
                  {t("accessList.groups.title")}
                </span>
                <span className="text-[13px] leading-[18px] text-fg-2">
                  {t("accessList.groups.hint")}
                </span>
              </span>
              <span className="text-[13px] text-fg-2 tabular-nums">
                {groupCount}
              </span>
            </InsetButtonRow>
          </InsetSection>
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <AccessCheck
            onOpen={
              isAdmin
                ? (resource, initial) =>
                    setOpen({ kind: "edit", resource, initial })
                : undefined
            }
            subjects={subjects}
            view={view}
          />
          <InsetSection>
            <Link
              className="block hover:bg-surface-2/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none focus-visible:ring-inset"
              href={expertHref}
            >
              <InsetRow>
                <SlidersHorizontalIcon
                  aria-hidden="true"
                  className="size-[18px] flex-none"
                />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-sm font-medium">
                    {t("accessList.expert")}
                  </span>
                  <span className="text-[13px] leading-[18px] text-fg-2">
                    {t("accessList.expertHint")}
                    {ruleCount > 0
                      ? ` ${t("accessList.expertRules", { count: ruleCount })}`
                      : null}
                  </span>
                </span>
                <ChevronRightIcon
                  aria-hidden="true"
                  className="size-4 flex-none text-fg-3"
                />
              </InsetRow>
            </Link>
          </InsetSection>
        </div>
      </div>

      {open?.kind === "edit" ? (
        <AccessEditDialog
          {...dialog}
          initial={open.initial}
          resource={open.resource}
        />
      ) : open?.kind === "default" ? (
        <AccessDefaultDialog {...dialog} />
      ) : open?.kind === "guest" ? (
        <GuestDialog {...dialog} />
      ) : open?.kind === "unguest" ? (
        <UnguestDialog {...dialog} guest={open.guest} />
      ) : open?.kind === "replace" ? (
        <ReplaceRuleDialog {...dialog} />
      ) : open?.kind === "groups" ? (
        <GroupsDialog
          canEdit={isAdmin}
          networkId={networkId}
          onClose={close}
          refresh={list.refresh}
          subjects={subjects}
          view={view}
        />
      ) : null}
    </div>
  )
}
