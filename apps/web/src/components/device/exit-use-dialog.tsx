import { useState } from "react"
import { useTranslation } from "react-i18next"

import type { ListDevices200Item } from "@/api/generated/model"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import {
  acceptRoute,
  chooseExit,
  declineRoute,
  shareInternet,
  useSharingAction,
  type NetworkSharing,
} from "@/hooks/use-network-sharing"
import { deviceGroup, deviceKind } from "@/lib/device-presentation"
import { deviceDisplayName } from "@/lib/device-status"
import { manualStep } from "@/lib/internet-exit"

const DIRECT = "__direct"

/** "How does this device reach the internet?", asked from its own side. */
export function ExitUseDialog({
  device,
  sharing,
  selectedId,
  open,
  onOpenChange,
}: {
  device: ListDevices200Item
  sharing: NetworkSharing
  selectedId: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useTranslation()
  const name = deviceDisplayName(device)
  const { run, busy } = useSharingAction(device.networkId)
  const [draft, setDraft] = useState<string | null>(null)
  const value = draft ?? selectedId ?? DIRECT

  const others = sharing.devices.filter((entry) => entry.id !== device.id)
  const ready = others.filter((entry) => sharing.sharesInternet(entry.id))
  // A device that itself goes through another one would only make a loop, and
  // nobody has seen a phone share its internet this way.
  const candidates = others
    .filter(
      (entry) =>
        !sharing.sharesInternet(entry.id) &&
        !entry.exitNodeDeviceId &&
        Boolean(entry.virtualIpv4) &&
        deviceKind(entry.os) !== "phone"
    )
    .sort((a, b) => deviceGroup(a.os).localeCompare(deviceGroup(b.os)))

  const close = () => {
    setDraft(null)
    onOpenChange(false)
  }
  const choose = async (
    exit: ListDevices200Item | null,
    prepare?: () => Promise<unknown>,
    unprepare?: () => Promise<unknown>
  ) => {
    const ok = await run(
      async () => {
        await prepare?.()
        await chooseExit(device.id, exit?.id ?? null)
      },
      exit
        ? t("devicePage.exit.chosen", { exit: deviceDisplayName(exit) })
        : t("devicePage.exit.chosenDirect"),
      async () => {
        await chooseExit(device.id, selectedId)
        await unprepare?.()
      }
    )
    if (ok) close()
  }
  /** Turns sharing on for a device nobody offered, and off again on undo. */
  const shareAndChoose = (entry: ListDevices200Item) => {
    let created: { id: string } | undefined
    return choose(
      entry,
      async () => {
        created = (await shareInternet(entry.id)).data
      },
      async () => {
        if (created) await declineRoute(created)
      }
    )
  }

  const online = (entry: ListDevices200Item) =>
    entry.online === "online"
      ? t("devicePage.online")
      : t("devicePage.offline")
  const target = ready.find((entry) => entry.id === value) ?? null

  return (
    <Dialog onOpenChange={(next) => (next ? onOpenChange(true) : close())} open={open}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("devicePage.exit.useTitle", { device: name })}</DialogTitle>
        </DialogHeader>

        <p className="text-[13px] text-pretty text-fg-2">
          {t("devicePage.exit.limits", { device: name })}
          {manualStep(device.os) === "linux"
            ? ` ${t("devicePage.exit.repeatStep", { device: name })}`
            : null}
        </p>

        <RadioGroup
          aria-label={t("devicePage.exit.useTitle", { device: name })}
          className="gap-0 divide-y divide-line overflow-hidden rounded-xl ring-1 ring-line"
          onValueChange={(next) => setDraft(String(next))}
          value={value}
        >
          <Choice
            hint={t("devicePage.exit.directHint")}
            label={t("devicePage.exit.direct")}
            value={DIRECT}
          />
          {ready.map((entry) => (
            <Choice
              hint={t("devicePage.exit.readyHint", { status: online(entry) })}
              key={entry.id}
              label={deviceDisplayName(entry)}
              value={entry.id}
            />
          ))}
        </RadioGroup>

        {candidates.length > 0 ? (
          <section>
            <h3 className="mb-2 px-1 text-[13px] font-semibold text-fg-3">
              {ready.length > 0
                ? t("devicePage.exit.notYet")
                : t("devicePage.exit.nobody")}
            </h3>
            <ul className="divide-y divide-line rounded-xl ring-1 ring-line">
              {candidates.map((entry) => {
                const route = sharing.exits.get(entry.id)
                const offered = route?.state === "pending"
                const personal = deviceGroup(entry.os) === "personal"
                return (
                  <li
                    className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-3"
                    key={entry.id}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-[13.5px] font-medium">
                        {deviceDisplayName(entry)}
                      </p>
                      <p className="text-[13px] text-pretty text-fg-3">
                        {online(entry)}.{" "}
                        {offered
                          ? route.source === "device_declared"
                            ? t("devicePage.exit.offeredByDevice")
                            : t("devicePage.exit.offeredByMember")
                          : personal
                            ? t("devicePage.exit.personalHint")
                            : t("devicePage.exit.alwaysOnHint")}
                      </p>
                    </div>
                    <Button
                      className="max-sm:h-11"
                      disabled={busy}
                      onClick={() =>
                        void (offered
                          ? choose(
                              entry,
                              () => acceptRoute(route),
                              () => declineRoute(route)
                            )
                          : shareAndChoose(entry))
                      }
                      size="sm"
                      variant="outline"
                    >
                      {offered
                        ? t("devicePage.exit.acceptAndChoose")
                        : t("devicePage.exit.enableAndChoose")}
                    </Button>
                  </li>
                )
              })}
            </ul>
          </section>
        ) : null}

        <DialogFooter>
          <Button onClick={close} type="button" variant="outline">
            {t("common.cancel")}
          </Button>
          <Button
            disabled={busy || value === (selectedId ?? DIRECT)}
            onClick={() => void choose(target)}
            type="button"
          >
            {target
              ? t("devicePage.exit.useVia", { exit: deviceDisplayName(target) })
              : t("devicePage.exit.useDirect")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Choice({
  value,
  label,
  hint,
}: {
  value: string
  label: string
  hint: string
}) {
  return (
    <label className="flex min-h-14 cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-surface-2/60">
      <RadioGroupItem value={value} />
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] font-medium">{label}</span>
        <span className="block text-[13px] text-fg-3">{hint}</span>
      </span>
    </label>
  )
}
