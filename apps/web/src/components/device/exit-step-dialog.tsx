import { useTranslation } from "react-i18next"

import {
  useGetNetwork,
  useGetNetworkTopology,
  useListNetworkPeers,
} from "@/api/generated/easyplane"
import type { ListDevices200Item } from "@/api/generated/model"
import { useAuth } from "@/auth/auth-context"
import { CopyButton } from "@/components/copy-button"
import { ExitPath } from "@/components/device/exit-path"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Skeleton } from "@/components/ui/skeleton"
import type { NetworkSharing } from "@/hooks/use-network-sharing"
import { deviceDisplayName } from "@/lib/device-status"
import {
  buildExitCommand,
  buildExitUndoCommand,
  endpointHost,
  isPublicIpv4,
} from "@/lib/exit-command"
import { normalizeConfigServerBase } from "@/lib/invite-command"
import { exitPublicIps, manualStep, type ExitPhase } from "@/lib/internet-exit"

/**
 * The step the panel cannot do, and how a person checks the result. There is no
 * automatic check, so the panel only repeats what the person confirmed.
 */
export function ExitStepDialog({
  device,
  exit,
  phase,
  sharing,
  open,
  onOpenChange,
  onRan,
  onChecked,
}: {
  device: ListDevices200Item
  exit: ListDevices200Item
  phase: ExitPhase
  sharing: NetworkSharing
  open: boolean
  onOpenChange: (open: boolean) => void
  onRan: () => void
  onChecked: () => void
}) {
  const { t } = useTranslation()
  const names = {
    device: deviceDisplayName(device),
    exit: deviceDisplayName(exit),
  }
  const step = manualStep(device.os)
  const command = useExitCommand(device, exit, sharing, open && step === "linux")
  const addresses = exitPublicIps(exit)
  const undo = device.virtualIpv4 ? buildExitUndoCommand(device.virtualIpv4) : null

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {phase === "step"
              ? t("devicePage.exit.stepTitle", names)
              : t("devicePage.exit.checkTitle", names)}
          </DialogTitle>
        </DialogHeader>
        <ExitPath device={device} exit={exit} phase={phase} />

        {step === "openwrt" ? (
          <p className="text-[13.5px] text-pretty text-fg-2">
            {t("devicePage.exit.openwrt", names)}
          </p>
        ) : step === "linux" ? (
          <>
            <p className="text-[13.5px] text-pretty text-fg-2">
              {t("devicePage.exit.stepWhy", names)}
            </p>
            {undo ? (
              <details className="rounded-xl px-4 py-3 ring-1 ring-line" open={phase === "exitOffline"}>
                <summary className="cursor-pointer text-[13.5px] font-medium">
                  {t("devicePage.exit.undoTitle")}
                </summary>
                <p className="mt-1 text-[13px] text-pretty text-fg-3">
                  {t("devicePage.exit.undoText", names)}
                </p>
                <pre
                  className="my-2 overflow-auto rounded-lg bg-surface-2 p-3 font-mono text-xs leading-5 ring-1 ring-line"
                  tabIndex={0}
                >
                  {undo}
                </pre>
                <CopyButton value={undo} />
              </details>
            ) : null}
            <Step number={1} title={t("devicePage.exit.stepRun", names)}>
              {command.state === "loading" ? (
                <Skeleton className="h-40 w-full rounded-lg" />
              ) : command.state === "unknown" ? (
                <p className="text-[13px] text-pretty text-warn">
                  {t("devicePage.exit.noAddress", names)}
                </p>
              ) : command.state === "noPanel" ? (
                <p className="text-[13px] text-pretty text-warn">
                  {t("devicePage.exit.noPanelAddress")}
                </p>
              ) : (
                <>
                  <p className="text-[13px] text-pretty text-fg-3">
                    {t("devicePage.exit.stepWhere", names)}
                  </p>
                  <pre
                    className="max-h-60 flex-none overflow-auto rounded-lg bg-surface-2 p-3 font-mono text-xs leading-5 ring-1 ring-line"
                    tabIndex={0}
                  >
                    {command.text}
                  </pre>
                  <div className="flex flex-wrap gap-2">
                    <CopyButton className="max-sm:h-11" value={command.text} />
                    {phase === "step" ? (
                      <Button className="max-sm:h-11" onClick={onRan} size="sm">
                        {t("devicePage.exit.ran")}
                      </Button>
                    ) : null}
                  </div>
                  <p className="text-[13px] text-pretty text-fg-3">
                    {t("devicePage.exit.stepLifetime", names)}
                  </p>
                  <p className="text-[13px] text-pretty text-fg-3">
                    {t("devicePage.exit.stepSsh")}
                  </p>
                </>
              )}
            </Step>
          </>
        ) : (
          <p className="text-[13.5px] text-pretty text-fg-2">
            {t("devicePage.exit.otherSystem")}
          </p>
        )}

        {step === "openwrt" || command.state === "unknown" ||
        command.state === "noPanel" ? null : (
          <Step
            number={step === "linux" ? 2 : 1}
            title={t("devicePage.exit.checkStep", names)}
          >
            <p className="text-[13px] text-pretty text-fg-3">
              {addresses.length > 0
                ? t("devicePage.exit.checkText", {
                    ...names,
                    address: addresses.join(", "),
                  })
                : t("devicePage.exit.checkNoAddress", names)}
            </p>
            {addresses.length > 0 ? (
              <div>
                <Button
                  className="max-sm:h-11"
                  onClick={onChecked}
                  size="sm"
                  variant={phase === "step" ? "outline" : "default"}
                >
                  {t("devicePage.exit.matches")}
                </Button>
              </div>
            ) : null}
          </Step>
        )}
      </DialogContent>
    </Dialog>
  )
}

function Step({
  number,
  title,
  children,
}: {
  number: number
  title: string
  children: React.ReactNode
}) {
  return (
    <section className="flex gap-3">
      <span
        aria-hidden="true"
        className="grid size-7 flex-none place-items-center rounded-full bg-surface-3 text-[13px] font-semibold"
      >
        {number}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <h3 className="pt-1 text-[13.5px] font-medium">{title}</h3>
        {children}
      </div>
    </section>
  )
}

/**
 * Every address EasyTier on this device may dial has to stay outside the
 * tunnel: the panel, meeting points, the backup server and the other devices.
 */
function useExitCommand(
  device: ListDevices200Item,
  exit: ListDevices200Item,
  sharing: NetworkSharing,
  enabled: boolean
): { state: "loading" | "unknown" | "noPanel" | "ready"; text: string } {
  const { config } = useAuth()
  const network = useGetNetwork(device.networkId, { query: { enabled } })
  const peers = useListNetworkPeers(device.networkId, { query: { enabled } })
  const topology = useGetNetworkTopology(device.networkId, undefined, {
    query: { enabled },
  })
  if (!enabled) return { state: "loading", text: "" }
  const unknown = { state: "unknown" as const, text: "" }
  // Without the full list the command could cut the device off.
  if (network.isError || peers.isError || topology.isError) return unknown
  const info = network.data?.data
  if (!config || !info || !peers.data || !topology.data) {
    return { state: "loading", text: "" }
  }
  const nodeIps = topology.data.data.nodes
    .filter((node) => node.deviceId !== device.id)
    .flatMap((node) => node.publicIps)
  const exitIps = [
    ...exitPublicIps(exit),
    ...(topology.data.data.nodes.find((node) => node.deviceId === exit.id)
      ?.publicIps ?? []),
  ].filter(isPublicIpv4)
  const panel = endpointHost(
    normalizeConfigServerBase(
      config.publicConfigServerUrl ?? window.location.origin
    )
  )
  // Waiting for the devices would never help here.
  if (!panel) return { state: "noPanel", text: "" }
  if (exitIps.length === 0 || !device.virtualIpv4) return unknown
  const urls = [
    ...peers.data.data.peers.flatMap((peer) => [
      ...(peer.url ? [peer.url] : []),
      ...peer.endpoints,
    ]),
    ...(info.useRendezvous ? info.rendezvous.endpoints : []),
    ...(info.derp?.enabled ? info.derp.urls : []),
  ]
  const hosts = [
    panel,
    ...exitIps,
    ...urls.flatMap((url) => endpointHost(url) ?? []),
    ...nodeIps.filter(isPublicIpv4),
    ...sharing.devices
      .filter((entry) => entry.id !== device.id)
      .flatMap((entry) => [...(entry.publicIps ?? []), entry.sourceIp])
      .filter(isPublicIpv4),
  ]
  return {
    state: "ready",
    text: buildExitCommand({ address: device.virtualIpv4, hosts }),
  }
}
