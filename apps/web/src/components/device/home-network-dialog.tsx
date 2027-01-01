import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "wouter"

import { requestDeviceRoute } from "@/api/generated/easyplane"
import type {
  ListDevices200Item,
  ListNetworkRoutes200RoutesItem,
} from "@/api/generated/model"
import { useAuth } from "@/auth/auth-context"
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
import {
  acceptRoute,
  declineRoute,
  useSharingAction,
  type NetworkSharing,
} from "@/hooks/use-network-sharing"
import { deviceDisplayName } from "@/lib/device-status"
import { cidrsOverlap, homeRange, isCidr, rangeLabel } from "@/lib/home-network"

type Props = {
  device: ListDevices200Item
  open: boolean
  onOpenChange: (open: boolean) => void
}

/** Opens a home network from the router's address; a range is the fallback. */
export function AddHomeNetworkDialog({
  device,
  sharing,
  detected,
  onOpened,
  open,
  onOpenChange,
}: Props & {
  sharing: NetworkSharing
  /** The device's own LAN address, when it reported one. */
  detected: string | null
  onOpened: () => void
}) {
  const { t } = useTranslation()
  const { isAdmin } = useAuth()
  const { run, busy } = useSharingAction(device.networkId)
  const known = sharing.subnets.find(
    (route) => route.deviceId === device.id && route.state === "rejected"
  )?.cidr
  const [draft, setDraft] = useState<string | null>(null)
  const [manual, setManual] = useState(false)
  const [rangeDraft, setRangeDraft] = useState<string | null>(null)
  const address = draft ?? detected ?? ""
  // What was open before is a better guess than anything derived.
  const byHand = manual || (known !== undefined && draft === null && !detected)
  const rangeText = rangeDraft ?? known ?? homeRange(address) ?? ""
  const cidr = byHand
    ? isCidr(rangeText) && !/\/0$/.test(rangeText.trim())
      ? rangeText.trim()
      : null
    : homeRange(address)
  const clash = cidr
    ? sharing.subnets.find(
        (route) =>
          route.deviceId !== device.id &&
          route.state !== "rejected" &&
          cidrsOverlap(route.cidr, cidr)
      )
    : undefined
  const clashDevice = clash ? sharing.byId.get(clash.deviceId) : undefined
  const names = {
    device: deviceDisplayName(device),
    other: clashDevice ? deviceDisplayName(clashDevice) : "",
  }

  const close = () => {
    setDraft(null)
    setRangeDraft(null)
    setManual(false)
    onOpenChange(false)
  }
  const submit = async () => {
    if (!cidr || clash) return
    const wasOpen = sharing.subnets.some(
      (route) =>
        route.deviceId === device.id &&
        route.cidr === cidr &&
        route.state === "approved"
    )
    let created: { id: string } | undefined
    const ok = await run(
      async () => {
        created = (await requestDeviceRoute(device.id, { kind: "subnet", cidr })).data
      },
      isAdmin ? t("devicePage.lan.opened") : t("devicePage.sentToAdmin"),
      isAdmin
        ? async () => {
            // A range that was open before stays open.
            if (created && !wasOpen) await declineRoute(created)
          }
        : undefined
    )
    if (!ok) return
    close()
    if (isAdmin) onOpened()
  }

  return (
    <Dialog onOpenChange={(next) => (next ? onOpenChange(true) : close())} open={open}>
      <DialogContent size="sm">
        <form
          className="contents"
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("devicePage.lan.openTitle", names)}</DialogTitle>
            <DialogDescription>{t("devicePage.lan.openText")}</DialogDescription>
          </DialogHeader>
          {byHand ? (
            <label className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium">
                {t("devicePage.lan.rangeLabel")}
              </span>
              <Input
                className="font-mono max-sm:h-11"
                onChange={(event) => {
                  setManual(true)
                  setRangeDraft(event.target.value)
                }}
                placeholder="192.168.50.0/24"
                value={rangeText}
              />
            </label>
          ) : (
            <label className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium">
                {t("devicePage.lan.routerLabel")}
              </span>
              <Input
                className="font-mono max-sm:h-11"
                inputMode="decimal"
                onChange={(event) => setDraft(event.target.value)}
                placeholder="192.168.50.1"
                value={address}
              />
              <span className="text-[13px] text-pretty text-fg-3">
                {detected && draft === null
                  ? t("devicePage.lan.detected")
                  : t("devicePage.lan.sticker")}
              </span>
            </label>
          )}
          {clash ? (
            <div className="rounded-lg bg-warn-soft px-3 py-2.5 ring-1 ring-warn-line" role="alert">
              <p className="text-[13.5px] font-medium">
                {t("devicePage.lan.clashTitle", names)}
              </p>
              <p className="mt-0.5 text-[13px] text-pretty">
                {t("devicePage.lan.clashText", names)}
              </p>
            </div>
          ) : cidr ? (
            <p className="text-[13px] text-fg-2" role="status">
              {t("devicePage.lan.willOpen", { range: rangeLabel(cidr) })}
            </p>
          ) : (byHand ? rangeText : address).trim() ? (
            <p className="text-[13px] text-err" role="alert">
              {byHand
                ? t("devicePage.lan.badRange")
                : t("devicePage.lan.badAddress")}
            </p>
          ) : null}
          <button
            className="min-h-11 cursor-pointer self-start text-[13px] font-medium text-brand-text hover:underline sm:min-h-0"
            onClick={() => {
              setManual(!byHand)
              if (byHand) setDraft(address)
            }}
            type="button"
          >
            {byHand
              ? t("devicePage.lan.byRouter")
              : t("devicePage.lan.byRange")}
          </button>
          <DialogFooter>
            <Button onClick={close} type="button" variant="outline">
              {t("common.cancel")}
            </Button>
            <Button disabled={busy || !cidr || Boolean(clash)} type="submit">
              {isAdmin ? t("devicePage.lan.openButton") : t("devicePage.ask")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** The open ranges of one device, each closable on its own. */
export function HomeNetworkDialog({
  device,
  routes,
  onAdd,
  open,
  onOpenChange,
}: Props & {
  routes: ListNetworkRoutes200RoutesItem[]
  onAdd: () => void
}) {
  const { t } = useTranslation()
  const { isAdmin } = useAuth()
  const { run, busy } = useSharingAction(device.networkId)
  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>
            {t("devicePage.lan.title", { device: deviceDisplayName(device) })}
          </DialogTitle>
        </DialogHeader>
        <ul className="divide-y divide-line rounded-xl ring-1 ring-line">
          {routes.map((route) => (
            <li className="flex min-h-14 items-center gap-3 px-4 py-2" key={route.id}>
              <span className="min-w-0 flex-1">
                <span className="block font-mono text-[13px]">
                  {rangeLabel(route.cidr)}
                </span>
                {route.note ? (
                  <span className="block text-[13px] text-fg-3">{route.note}</span>
                ) : null}
              </span>
              {isAdmin ? (
                <Button
                  className="max-sm:h-11"
                  disabled={busy}
                  onClick={async () => {
                    const ok = await run(
                      () => declineRoute(route),
                      t("devicePage.lan.closed"),
                      () => acceptRoute(route)
                    )
                    if (ok && routes.length === 1) onOpenChange(false)
                  }}
                  size="sm"
                  variant="outline"
                >
                  {t("devicePage.lan.close")}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
        <div className="flex flex-col items-start gap-1">
          <button
            className="min-h-11 cursor-pointer text-[13px] font-medium text-brand-text hover:underline sm:min-h-8"
            onClick={onAdd}
            type="button"
          >
            {t("devicePage.lan.addMore")}
          </button>
          <Link
            className="inline-flex min-h-11 items-center text-[13px] font-medium text-brand-text hover:underline sm:min-h-8"
            href={`/networks/${device.networkId}/settings`}
          >
            {t("devicePage.lan.names")}
          </Link>
        </div>
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)} type="button">
            {t("devicePage.done")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
