import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "wouter"

import {
  useGetDeviceNetworkSettings,
  useGetLanAccess,
} from "@/api/generated/easyplane"
import type {
  GetDevice200,
  ListDeviceRevisions200Item,
} from "@/api/generated/model"
import { useAuth } from "@/auth/auth-context"
import {
  InsetRow,
  InsetSection,
  InsetSetting,
  InsetValueRow,
} from "@/components/device/device-inset"
import { ExitPath } from "@/components/device/exit-path"
import { ExitStepDialog } from "@/components/device/exit-step-dialog"
import { ExitUseDialog } from "@/components/device/exit-use-dialog"
import { Button } from "@/components/ui/button"
import { useNetworkSharing } from "@/hooks/use-network-sharing"
import { deviceDisplayName } from "@/lib/device-status"
import { formatDateTimeShort } from "@/lib/format"
import { rangeLabel } from "@/lib/home-network"
import {
  exitPhase,
  manualStep,
  readExitNote,
  writeExitNote,
  type ExitPhase,
} from "@/lib/internet-exit"
import { cn } from "@/lib/utils"

const TONE: Partial<Record<ExitPhase, string>> = {
  step: "text-warn",
  exitOffline: "text-err",
  notShared: "text-err",
  failed: "text-err",
  unavailable: "text-warn",
}

/** How the device reaches the internet, and what the panel knows about it. */
export function DeviceUsesCard({
  device,
  revisions,
  className,
}: {
  device: GetDevice200
  revisions: ListDeviceRevisions200Item[]
  className?: string
}) {
  const { t, i18n } = useTranslation()
  const { isAdmin } = useAuth()
  const sharing = useNetworkSharing(device.networkId)
  const settings = useGetDeviceNetworkSettings(device.id)
  const [chooseOpen, setChooseOpen] = useState(false)
  const [stepOpen, setStepOpen] = useState(false)
  const [note, setNote] = useState(() => readExitNote(device.id))

  const exitId = device.exitNodeDeviceId
  const exit = exitId ? (sharing.byId.get(exitId) ?? null) : null
  const sharesItself = sharing.sharesInternet(device.id)
  const phase = exitPhase({
    device,
    exit,
    shared: exitId !== null && sharing.sharesInternet(exitId),
    noTun: settings.data?.data.effective.noTun === true,
    note,
  })
  const names = {
    device: deviceDisplayName(device),
    exit: exit ? deviceDisplayName(exit) : "",
  }
  const value = exit ? names.exit : t("devicePage.exit.direct")
  // A device that shares its internet goes out directly; choosing another exit
  // for it would only make a loop. An old selection still has to be fixable.
  const fixed = sharesItself && !exit
  const config = revisions[0]?.config as { acceptRoutes?: unknown } | undefined
  const hidesHomes =
    config !== undefined &&
    config.acceptRoutes !== true &&
    sharing.subnets.some(
      (route) => route.state === "approved" && route.deviceId !== device.id
    )

  // Home networks with this device's own addresses; the server keeps them away.
  const lan = useGetLanAccess(device.networkId).data?.data.devices?.find(
    (entry) => entry.deviceId === device.id && entry.receives
  )

  const remember = (checked: boolean) => {
    if (!exit) return
    const next = {
      exitId: exit.id,
      appliedAt: device.appliedAt,
      checkedAt: checked ? new Date().toISOString() : null,
    }
    writeExitNote(device.id, next)
    setNote(next)
  }

  const canStep = phase === "step" || phase === "unchecked" || phase === "checked" ||
    (phase === "exitOffline" && manualStep(device.os) === "linux")

  return (
    <InsetSection className={className} title={t("devicePage.sections.internet")}>
      {isAdmin && !fixed && sharing.ready ? (
        <InsetValueRow
          label={t(exit ? "devicePage.exit.labelVia" : "devicePage.exit.label")}
          onClick={() => setChooseOpen(true)}
          value={value}
        />
      ) : (
        <InsetSetting
          hint={
            fixed
              ? t("devicePage.exit.sharerHint")
              : isAdmin
                ? undefined
                : t("devicePage.exit.adminChanges")
          }
          label={t(exit ? "devicePage.exit.labelVia" : "devicePage.exit.label")}
        >
          <span className="text-[13.5px] text-fg-2">
            {fixed ? t("devicePage.exit.directShort") : sharing.ready ? value : "…"}
          </span>
        </InsetSetting>
      )}

      {exit && sharing.ready ? (
        <InsetRow className="flex-col items-stretch gap-3 py-4">
          <ExitPath device={device} exit={exit} phase={phase} />
          <div role="status">
            <p className={cn("text-[14px] font-semibold", TONE[phase])}>
              {t(`devicePage.exit.phase.${phase}.title`, {
                ...names,
                time: formatDateTimeShort(note?.checkedAt, i18n.language),
                since: formatDateTimeShort(exit.lastSeenAt, i18n.language),
              })}
            </p>
            <p className="mt-0.5 text-[13px] text-pretty text-fg-2">
              {t(`devicePage.exit.phase.${phase}.text`, names)}
            </p>
          </div>
          {canStep ? (
            <div>
              <Button
                className="max-sm:h-11"
                onClick={() => setStepOpen(true)}
                size="sm"
                variant={phase === "checked" ? "outline" : "default"}
              >
                {t(
                  phase === "step"
                    ? "devicePage.exit.showStep"
                    : phase === "exitOffline"
                      ? "devicePage.exit.showUndo"
                      : phase === "checked"
                        ? "devicePage.exit.checkAgain"
                        : "devicePage.exit.howToCheck"
                )}
              </Button>
            </div>
          ) : phase === "unavailable" ? (
            <Link
              className="text-[13px] font-medium text-brand-text hover:underline"
              href={`/devices/${device.id}/network`}
            >
              {t("devicePage.exit.changeMode")}
            </Link>
          ) : null}
        </InsetRow>
      ) : null}

      {hidesHomes ? (
        <InsetSetting
          hint={t("devicePage.lan.hiddenHint")}
          label={t("devicePage.lan.hiddenHere")}
        >
          <Link
            className="inline-flex min-h-11 items-center text-[13px] font-medium text-brand-text hover:underline sm:min-h-0"
            href={`/devices/${device.id}/network`}
          >
            {t("devicePage.open")}
          </Link>
        </InsetSetting>
      ) : null}

      {(lan?.withheld ?? []).map((cidr) => {
        const from = sharing.subnets.find((route) => route.cidr === cidr)
        const router = from ? sharing.byId.get(from.deviceId) : undefined
        return (
          <InsetSetting
            hint={t("devicePage.lan.withheldHint")}
            key={cidr}
            label={t("devicePage.lan.withheld", {
              device: router ? deviceDisplayName(router) : rangeLabel(cidr),
            })}
          />
        )
      })}

      <ExitUseDialog
        device={device}
        onOpenChange={setChooseOpen}
        open={chooseOpen}
        selectedId={exitId}
        sharing={sharing}
      />
      {exit ? (
        <ExitStepDialog
          device={device}
          exit={exit}
          onChecked={() => {
            remember(true)
            setStepOpen(false)
          }}
          onOpenChange={setStepOpen}
          onRan={() => remember(false)}
          open={stepOpen}
          phase={phase}
          sharing={sharing}
        />
      ) : null}
    </InsetSection>
  )
}
