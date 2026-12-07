import { useState } from "react"
import { useTranslation } from "react-i18next"
import { useQueryClient } from "@tanstack/react-query"
import {
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  Columns2Icon,
  HistoryIcon,
  PlusIcon,
  RotateCcwIcon,
} from "lucide-react"
import { toast } from "sonner"

import {
  getGetDeviceQueryKey,
  getListDeviceRevisionsQueryKey,
  getListDevicesQueryKey,
  useCreateDeviceRevision,
  useRollbackDeviceRevision,
} from "@/api/generated/easyplane"
import type {
  GetDevice200,
  ListDeviceRevisions200Item,
} from "@/api/generated/model"
import { useAuth } from "@/auth/auth-context"
import { ConfirmDialog } from "@/components/device/confirm-dialog"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Chip } from "@/components/ui/chip"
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
import { formatDateTime, formatRelativeTime } from "@/lib/format"
import { diffRevisions, formatDiffValue } from "@/lib/revision-diff"
import { groupRevisions } from "@/lib/revision-history"

const INITIAL_REVISIONS = 5

/**
 * Revision history. Each saved config is a revision; the chip only marks the
 * two that matter operationally (the one the device runs and the one queued for
 * the next push). Older rows are a quiet log a beginner can ignore.
 */
export function DeviceHistoryCard({
  device,
  revisions,
  className,
}: {
  device: GetDevice200
  revisions: ListDeviceRevisions200Item[]
  className?: string
}) {
  const { t, i18n } = useTranslation()
  const { canManage } = useAuth()
  const queryClient = useQueryClient()
  const [newOpen, setNewOpen] = useState(false)
  const [diffOpen, setDiffOpen] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [policyOpen, setPolicyOpen] = useState<Record<string, boolean>>({})
  const [rollbackTarget, setRollbackTarget] = useState<number | null>(null)
  const latest = revisions[0]
  const shown = expanded ? revisions : revisions.slice(0, INITIAL_REVISIONS)
  const refresh = async () => {
    await queryClient.invalidateQueries({
      queryKey: getGetDeviceQueryKey(device.id),
    })
    await queryClient.invalidateQueries({
      queryKey: getListDeviceRevisionsQueryKey(device.id),
    })
    await queryClient.invalidateQueries({ queryKey: getListDevicesQueryKey() })
  }

  const rollback = useRollbackDeviceRevision({
    mutation: {
      onSuccess: async (response, variables) => {
        setRollbackTarget(null)
        // The server appends nothing when the result equals what the device
        // already has; the current revision comes back instead.
        const saved = response.data.revision
        if (
          saved.source === "rollback" &&
          saved.rollbackOfRevision === variables.revision
        ) {
          toast.success(
            t("devices.detail.rolledBack", { revision: variables.revision })
          )
        } else {
          toast.info(t("devices.detail.rollbackNoChange"))
        }
        await refresh()
      },
      onError: (error) =>
        toast.error(error instanceof Error ? error.message : t("common.error")),
    },
  })

  const changeLabel = (revision: ListDeviceRevisions200Item) => {
    if (revision.source === "approval")
      return t("device.history.change.approval")
    if (revision.source === "rollback") {
      return t("device.history.change.rollback", {
        revision: revision.rollbackOfRevision ?? "?",
      })
    }
    if (revision.source === "system") {
      return revision.note?.trim() || t("device.history.change.system")
    }
    const note = revision.note?.trim()
    if (revision.source === "settings" && note) {
      const [code, ...args] = note.replace(/^settings:/, "").split("|")
      return t(`device.history.settings.${code}`, {
        defaultValue: t("device.history.change.manual"),
        a: args[0] ?? "",
        b: args[1] ?? "",
      })
    }
    if (!note) return t("device.history.change.manual")
    // The policy compiler used to write raw "policy vN" notes; describe them.
    const policy = /^policy\b(?:\s*v?(\d+))?/i.exec(note)
    if (policy) {
      return policy[1]
        ? t("device.history.change.policy", { version: policy[1] })
        : t("device.history.change.policyShort")
    }
    return note
  }

  return (
    <section
      className={`min-w-0 rounded-xl bg-card shadow-sm ring-1 ring-line ${className ?? ""}`}
    >
      <div className="flex flex-col gap-2 px-4 py-4 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3 sm:px-5">
        <div className="min-w-0 flex-1">
          <h2 className="text-base leading-6 font-semibold tracking-[-0.006em]">
            {t("devices.detail.history")}
          </h2>
        </div>
        {revisions.length >= 2 ? (
          <Button
            className="max-sm:w-full max-sm:justify-center"
            onClick={() => setDiffOpen(true)}
            size="sm"
            variant="outline"
          >
            <Columns2Icon className="size-4" />
            {t("device.history.compare")}
          </Button>
        ) : null}
        {canManage && device.state === "approved" ? (
          <Button
            className="max-sm:w-full max-sm:justify-center"
            onClick={() => setNewOpen(true)}
            size="sm"
            variant="outline"
          >
            <PlusIcon className="size-4" />
            {t("device.history.new")}
          </Button>
        ) : null}
      </div>

      {revisions.length === 0 ? (
        <p className="border-t border-line px-4 py-5 text-[13px] text-fg-3 sm:px-5">
          {t("common.empty")}
        </p>
      ) : (
        <div>
          <div
            aria-hidden="true"
            className="hidden h-10 grid-cols-[56px_minmax(0,1fr)_minmax(120px,160px)_110px_120px] items-center gap-4 border-t border-line px-5 text-xs font-medium text-fg-3 md:grid"
          >
            <span>{t("device.history.revision")}</span>
            <span>{t("device.history.changeLabel")}</span>
            <span>{t("devices.detail.createdBy")}</span>
            <span>{t("audit.when")}</span>
            <span />
          </div>
          {groupRevisions(shown).map((group) => {
            if (group.kind === "policy") {
              const revision = group.revisions[0]
              const open = policyOpen[revision.id] === true
              return (
                <div className="border-t border-line" key={`policy-${revision.id}`}>
                  <button
                    aria-expanded={open}
                    className="flex min-h-14 w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-surface-2/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none md:px-5"
                    onClick={() =>
                      setPolicyOpen((state) => ({
                        ...state,
                        [revision.id]: !open,
                      }))
                    }
                    type="button"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-medium">
                        {t("redesign.history.policy", {
                          count: group.count,
                        })}
                      </p>
                      <p className="text-xs break-words text-fg-3">
                        {revision.createdByEmail ?? t("devices.detail.system")}
                        {" · "}
                        {formatRelativeTime(revision.createdAt, i18n.language)}
                      </p>
                    </div>
                    {open ? (
                      <ChevronDownIcon
                        aria-hidden="true"
                        className="size-4 flex-none text-fg-3"
                      />
                    ) : (
                      <ChevronRightIcon
                        aria-hidden="true"
                        className="size-4 flex-none text-fg-3"
                      />
                    )}
                  </button>
                  {open ? (
                    <div className="bg-surface-2/40">
                      {group.revisions.map((entry) => (
                        <div
                          className="flex min-h-10 items-center gap-3 border-t border-line px-4 py-1.5 text-xs md:px-5"
                          key={entry.id}
                        >
                          <span className="font-medium">{entry.revision}</span>
                          <span className="min-w-0 flex-1 truncate text-fg-3">
                            {entry.createdByEmail ?? t("devices.detail.system")}
                          </span>
                          <span
                            className="whitespace-nowrap text-fg-3"
                            title={formatDateTime(
                              entry.createdAt,
                              i18n.language
                            )}
                          >
                            {formatRelativeTime(
                              entry.createdAt,
                              i18n.language
                            )}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              )
            }

            const revision = group.revision
            const running = device.appliedRevision === revision.revision
            const notApplied =
              !running &&
              device.desiredRevision === revision.revision &&
              device.desiredRevision !== device.appliedRevision
            return (
              <div
                className="grid min-h-14 grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-t border-line px-4 py-2.5 md:grid-cols-[56px_minmax(0,1fr)_minmax(120px,160px)_110px_120px] md:gap-4 md:px-5"
                key={revision.id}
              >
                <span className="font-medium">{revision.revision}</span>
                <div className="min-w-0">
                  <p className="flex min-w-0 flex-wrap items-center gap-1.5 text-[13px] break-words">
                    <span>{changeLabel(revision)}</span>
                  </p>
                  <p
                    className="text-xs break-words text-fg-3 md:hidden"
                    title={formatDateTime(revision.createdAt, i18n.language)}
                  >
                    {revision.createdByEmail ?? t("devices.detail.system")}
                    {" · "}
                    {formatRelativeTime(revision.createdAt, i18n.language)}
                  </p>
                </div>
                <span className="hidden truncate text-[13px] text-fg-2 md:block">
                  {revision.createdByEmail ?? t("devices.detail.system")}
                </span>
                <span
                  className="hidden text-[13px] whitespace-nowrap text-fg-3 md:block"
                  title={formatDateTime(revision.createdAt, i18n.language)}
                >
                  {formatRelativeTime(revision.createdAt, i18n.language)}
                </span>
                <span className="flex justify-end">
                  {running ? (
                    <Chip variant="ok">{t("devices.detail.running")}</Chip>
                  ) : notApplied ? (
                    <Chip variant="warn">{t("devices.detail.notApplied")}</Chip>
                  ) : canManage ? (
                    <Button
                      className="text-fg-3 hover:text-foreground"
                      disabled={rollback.isPending}
                      onClick={() => setRollbackTarget(revision.revision)}
                      size="sm"
                      variant="ghost"
                    >
                      <RotateCcwIcon className="size-4" />
                      {t("devices.detail.rollback")}
                    </Button>
                  ) : null}
                </span>
              </div>
            )
          })}

          {revisions.length > INITIAL_REVISIONS ? (
            <div className="border-t border-line px-4 py-2 sm:px-5">
              <Button
                onClick={() => setExpanded((value) => !value)}
                size="sm"
                variant="ghost"
              >
                {expanded ? (
                  <ChevronUpIcon className="size-4" />
                ) : (
                  <ChevronDownIcon className="size-4" />
                )}
                {expanded
                  ? t("device.history.showFewer")
                  : t("device.history.showAll", { count: revisions.length })}
              </Button>
            </div>
          ) : null}
        </div>
      )}

      {latest ? (
        <details className="border-t border-line px-4 py-2.5 text-xs text-fg-3 sm:px-5">
          <summary className="flex cursor-pointer items-center gap-2">
            <HistoryIcon aria-hidden="true" className="size-3.5" />
            {t("device.history.technical")}
          </summary>
          <pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-surface-2 p-3 text-xs whitespace-pre-wrap">
            {JSON.stringify(latest.config, null, 2)}
          </pre>
        </details>
      ) : null}

      <ConfirmDialog
        confirmLabel={t("devices.detail.rollback")}
        onConfirm={() => {
          if (rollbackTarget === null) return
          rollback.mutate({ deviceId: device.id, revision: rollbackTarget })
        }}
        onOpenChange={(open) => {
          if (!open) setRollbackTarget(null)
        }}
        open={rollbackTarget !== null}
        pending={rollback.isPending}
        title={t("devices.detail.rollbackConfirm", {
          revision: rollbackTarget ?? "",
        })}
      />

      <RevisionDiffDialog
        key={revisions[0]?.revision ?? 0}
        onOpenChange={setDiffOpen}
        open={diffOpen}
        revisions={revisions}
      />

      <NewRevisionDialog
        deviceId={device.id}
        initial={latest?.config}
        onOpenChange={setNewOpen}
        onSaved={refresh}
        open={newOpen}
      />
    </section>
  )
}

function NewRevisionDialog({
  deviceId,
  initial,
  open,
  onOpenChange,
  onSaved,
}: {
  deviceId: string
  initial?: Record<string, unknown>
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved: () => Promise<void>
}) {
  const { t } = useTranslation()
  const [noTun, setNoTun] = useState(initial?.noTun === true)
  const [note, setNote] = useState("")

  const createRevision = useCreateDeviceRevision({
    mutation: {
      onSuccess: async () => {
        toast.success(t("devices.detail.revisionCreated"))
        setNote("")
        onOpenChange(false)
        await onSaved()
      },
      onError: (error) =>
        toast.error(error instanceof Error ? error.message : t("common.error")),
    },
  })

  return (
    <Dialog
      onOpenChange={(next) => {
        if (next) {
          setNoTun(initial?.noTun === true)
          setNote("")
        }
        onOpenChange(next)
      }}
      open={open}
    >
      <DialogContent size="sm">
        <form
          onSubmit={(event) => {
            event.preventDefault()
            createRevision.mutate({
              deviceId,
              data: {
                config: { ...(initial ?? {}), noTun },
                note: note || undefined,
              },
            })
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("device.history.new")}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3 py-4">
            <label className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium">
                {t("devices.detail.note")}
              </span>
              <Input
                onChange={(event) => setNote(event.target.value)}
                placeholder={t("device.history.notePlaceholder")}
                value={note}
              />
            </label>
            <label className="flex items-center gap-2.5 text-sm">
              <Checkbox
                checked={noTun}
                onCheckedChange={(checked) => setNoTun(checked === true)}
              />
              {t("devices.detail.noTun")}
            </label>
          </div>
          <DialogFooter>
            <Button
              onClick={() => onOpenChange(false)}
              type="button"
              variant="outline"
            >
              {t("common.cancel")}
            </Button>
            <Button disabled={createRevision.isPending} type="submit">
              {createRevision.isPending
                ? t("common.loading")
                : t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}


function RevisionDiffDialog({
  revisions,
  open,
  onOpenChange,
}: {
  revisions: ListDeviceRevisions200Item[]
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t, i18n } = useTranslation()
  const older = revisions[1]?.revision ?? revisions[0]?.revision ?? 0
  const newer = revisions[0]?.revision ?? 0
  const [from, setFrom] = useState(older)
  const [to, setTo] = useState(newer)

  const left = revisions.find((entry) => entry.revision === from)
  const right = revisions.find((entry) => entry.revision === to)
  const entries = diffRevisions(
    (left?.snapshot as Record<string, unknown> | null) ?? left?.config,
    (right?.snapshot as Record<string, unknown> | null) ?? right?.config
  )
  const fieldLabel = (key: string) =>
    t(`device.history.fields.${key}`, {
      defaultValue: key.replace(/\./g, " · "),
    })

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>{t("device.history.compareTitle")}</DialogTitle>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-2 py-2 sm:gap-3">
          {[
            { value: from, set: setFrom, label: t("device.history.from") },
            { value: to, set: setTo, label: t("device.history.to") },
          ].map((entry) => (
            <div className="min-w-0" key={entry.label}>
              <p className="mb-1 text-xs text-fg-3">{entry.label}</p>
              <Select
                items={revisions.map((revision) => ({
                  value: String(revision.revision),
                  label: `${revision.revision}`,
                }))}
                onValueChange={(value) => value && entry.set(Number(value))}
                value={String(entry.value)}
              >
                <SelectTrigger
                  aria-label={entry.label}
                  className="h-9 w-full"
                  size="sm"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {revisions.map((revision) => (
                    <SelectItem
                      key={revision.revision}
                      value={String(revision.revision)}
                    >
                      {revision.revision}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-1 text-xs text-fg-3 sm:grid-cols-2">
          <span className="truncate">
            {left?.createdByEmail ?? t("devices.detail.system")}
            {left
              ? ` · ${formatDateTime(left.createdAt, i18n.language)}`
              : null}
          </span>
          <span className="truncate sm:text-right">
            {right?.createdByEmail ?? t("devices.detail.system")}
            {right
              ? ` · ${formatDateTime(right.createdAt, i18n.language)}`
              : null}
          </span>
        </div>
        <div className="max-h-[60vh] overflow-auto rounded-lg border border-line">
          {entries.length === 0 ? (
            <p className="px-3 py-4 text-[13px] text-fg-3">
              {t("device.history.noDiff")}
            </p>
          ) : (
            entries.map((entry) => (
              <div
                className="grid gap-1 border-b border-line px-3 py-2 last:border-b-0 sm:grid-cols-[180px_minmax(0,1fr)] sm:gap-3"
                key={entry.key}
              >
                <span className="text-xs font-medium text-fg-2">
                  {fieldLabel(entry.key)}
                </span>
                <p className="min-w-0 font-mono text-xs break-words">
                  <span className="text-fg-3 line-through">
                    {formatDiffValue(entry.before)}
                  </span>
                  {" → "}
                  <span>{formatDiffValue(entry.after)}</span>
                </p>
              </div>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
