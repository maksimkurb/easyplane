import { useState } from "react"
import { useTranslation } from "react-i18next"

import type { ListDevices200Item } from "@/api/generated/model"
import { CopyButton } from "@/components/copy-button"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  acceptRoute,
  chooseExit,
  declineRoute,
  useSharingAction,
  type NetworkSharing,
} from "@/hooks/use-network-sharing"
import { deviceOsSummary } from "@/lib/device-presentation"
import { deviceDisplayName } from "@/lib/device-status"
import { buildExitUndoCommand } from "@/lib/exit-command"
import { manualStep } from "@/lib/internet-exit"

/** The same choice from the other side: who goes out through this device. */
export function ExitProviderDialog({
  device,
  sharing,
  rulesOn,
  open,
  onOpenChange,
}: {
  device: ListDevices200Item
  sharing: NetworkSharing
  /** With access rules on, the server keeps the home network closed to users. */
  rulesOn: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useTranslation()
  const name = deviceDisplayName(device)
  const { run, busy } = useSharingAction(device.networkId)
  const users = new Set(sharing.usersOf(device.id).map((entry) => entry.id))
  const [draft, setDraft] = useState<Set<string> | null>(null)
  const chosen = draft ?? users
  const rows = sharing.devices.filter(
    (entry) =>
      entry.id !== device.id &&
      (users.has(entry.id) || !sharing.sharesInternet(entry.id))
  )
  const changed = rows.filter(
    (entry) => users.has(entry.id) !== chosen.has(entry.id)
  )

  const close = () => {
    setDraft(null)
    onOpenChange(false)
  }
  const save = async () => {
    if (changed.length === 0) return close()
    const ok = await run(
      async () => {
        for (const entry of changed) {
          await chooseExit(entry.id, chosen.has(entry.id) ? device.id : null)
        }
      },
      t("devicePage.saved"),
      async () => {
        for (const entry of changed) {
          await chooseExit(entry.id, entry.exitNodeDeviceId)
        }
      }
    )
    if (ok) close()
  }

  return (
    <Dialog
      onOpenChange={(next) => (next ? onOpenChange(true) : close())}
      open={open}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {t("devicePage.exit.providerTitle", { device: name })}
          </DialogTitle>
          <DialogDescription>
            {t("devicePage.exit.providerText", { device: name })}
          </DialogDescription>
        </DialogHeader>
        {rows.length === 0 ? (
          <p className="text-[13px] text-fg-3">
            {t("devicePage.exit.noOthers")}
          </p>
        ) : (
          <ul className="divide-y divide-line rounded-xl ring-1 ring-line">
            {rows.map((entry) => {
              const other =
                entry.exitNodeDeviceId && entry.exitNodeDeviceId !== device.id
                  ? sharing.byId.get(entry.exitNodeDeviceId)
                  : undefined
              const os = deviceOsSummary(entry.os)
              return (
                <li key={entry.id}>
                  <label className="flex min-h-14 cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-surface-2/60">
                    <Checkbox
                      aria-label={deviceDisplayName(entry)}
                      checked={chosen.has(entry.id)}
                      onCheckedChange={(checked) => {
                        const next = new Set(chosen)
                        if (checked) next.add(entry.id)
                        else next.delete(entry.id)
                        setDraft(next)
                      }}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13.5px] font-medium">
                        {deviceDisplayName(entry)}
                      </span>
                      <span className="block text-[13px] text-pretty text-fg-3">
                        {os === "—" ? "" : `${os}. `}
                        {other
                          ? t("devicePage.exit.nowVia", {
                              exit: deviceDisplayName(other),
                            })
                          : manualStep(entry.os) === "openwrt"
                            ? t("devicePage.exit.needsOpenwrt")
                            : manualStep(entry.os) !== null
                              ? t("devicePage.exit.needsStep")
                              : t("devicePage.exit.needsCheck", { exit: name })}
                      </span>
                    </span>
                  </label>
                </li>
              )
            })}
          </ul>
        )}
        <p className="text-[13px] text-pretty text-fg-3">
          {t("devicePage.exit.sitesSee")}{" "}
          {rulesOn
            ? t("devicePage.exit.lanStaysClosed")
            : t("devicePage.exit.lanOpens")}
        </p>
        {rows.some(
          (entry) => chosen.has(entry.id) && manualStep(entry.os) === "linux"
        ) ? (
          <p className="text-[13px] text-pretty text-fg-2">
            {t("devicePage.exit.repeatStepMany")}
          </p>
        ) : null}
        <DialogFooter>
          <Button onClick={close} type="button" variant="outline">
            {users.size === 0
              ? t("devicePage.exit.nobodyYet")
              : t("common.cancel")}
          </Button>
          <Button disabled={busy} onClick={() => void save()} type="button">
            {t("devicePage.done")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Shown only when somebody would notice: names them and what happens. */
export function ExitOffDialog({
  device,
  sharing,
  open,
  onOpenChange,
}: {
  device: ListDevices200Item
  sharing: NetworkSharing
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useTranslation()
  const { run, busy } = useSharingAction(device.networkId)
  const users = sharing.usersOf(device.id)
  const route = sharing.exits.get(device.id)
  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{t("devicePage.exit.offTitle")}</DialogTitle>
          <DialogDescription>
            {t("devicePage.exit.offText", {
              device: deviceDisplayName(device),
              count: users.length,
            })}
          </DialogDescription>
        </DialogHeader>
        <ul className="divide-y divide-line rounded-xl ring-1 ring-line">
          {users.map((entry) => {
            const step = manualStep(entry.os)
            return (
              <li
                className="flex flex-col items-start gap-2 px-4 py-3"
                key={entry.id}
              >
                <div>
                  <p className="text-[13.5px] font-medium">
                    {deviceDisplayName(entry)}
                  </p>
                  <p className="text-[13px] text-pretty text-fg-3">
                    {step
                      ? t("devicePage.exit.offManual")
                      : t("devicePage.exit.offAutomatic")}
                  </p>
                </div>
                {step === "linux" && entry.virtualIpv4 ? (
                  <CopyButton
                    label={t("devicePage.exit.copyUndo")}
                    value={buildExitUndoCommand(entry.virtualIpv4)}
                  />
                ) : null}
              </li>
            )
          })}
        </ul>
        {users.some((entry) => manualStep(entry.os)) ? (
          <p className="text-[13px] text-pretty text-fg-3">
            {t("devicePage.exit.offOrder")}
          </p>
        ) : null}
        <DialogFooter>
          <Button
            autoFocus
            onClick={() => onOpenChange(false)}
            type="button"
            variant="outline"
          >
            {t("devicePage.exit.keep")}
          </Button>
          <Button
            disabled={busy || !route}
            onClick={async () => {
              if (!route) return
              if (
                await run(
                  () => declineRoute(route),
                  t("devicePage.exit.offDone"),
                  () => acceptRoute(route)
                )
              )
                onOpenChange(false)
            }}
            type="button"
            variant="destructive"
          >
            {t("devicePage.exit.offAnyway")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
