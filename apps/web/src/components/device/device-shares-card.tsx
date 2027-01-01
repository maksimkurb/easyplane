import { useState } from "react"
import { useTranslation } from "react-i18next"
import { useLocation } from "wouter"

import {
  updateDeviceHub,
  updateDeviceWireguardPortal,
  useGetLanAccess,
  useGetNetwork,
} from "@/api/generated/easyplane"
import type {
  GetDevice200,
  ListNetworkRoutes200RoutesItem,
} from "@/api/generated/model"
import { useAuth } from "@/auth/auth-context"
import {
  InsetSection,
  InsetSetting,
  InsetValueRow,
} from "@/components/device/device-inset"
import {
  ExitOffDialog,
  ExitProviderDialog,
} from "@/components/device/exit-provider-dialog"
import {
  AddHomeNetworkDialog,
  HomeNetworkDialog,
} from "@/components/device/home-network-dialog"
import { LanAccessDialog } from "@/components/device/lan-access-dialog"
import { WireguardPortalSettings } from "@/components/device/wireguard-portal-card"
import { AccessValueRow } from "@/components/device/device-access"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Switch } from "@/components/ui/switch"
import {
  acceptRoute,
  declineRoute,
  shareInternet,
  useNetworkSharing,
  useSharingAction,
} from "@/hooks/use-network-sharing"
import { missingCapability } from "@/lib/client-version"
import { deviceGroup } from "@/lib/device-presentation"
import { deviceDisplayName } from "@/lib/device-status"
import { rangeLabel } from "@/lib/home-network"

const DEFAULT_WIREGUARD_PORT = 11013

/**
 * What the device gives the others: its internet, its home network, a way in
 * for phones. A switch is the whole decision. Only an offer that came from the
 * device or from a member asks, and then it asks instead of showing a switch.
 */
export function DeviceSharesCard({
  device,
  className,
}: {
  device: GetDevice200
  className?: string
}) {
  const { t, i18n } = useTranslation()
  const { isAdmin, canManage, me } = useAuth()
  // The server takes an offer only from the device's owner.
  const canAsk =
    isAdmin || (canManage && device.ownerUserId !== null && device.ownerUserId === me?.user.id)
  const [, navigate] = useLocation()
  const sharing = useNetworkSharing(device.networkId)
  const network = useGetNetwork(device.networkId).data?.data
  const lanAccess = useGetLanAccess(device.networkId).data?.data
  const { run, busy } = useSharingAction(device.networkId)
  const [dialog, setDialog] = useState<
    "users" | "off" | "addLan" | "lan" | "lanAccess" | "phones" | null
  >(null)
  const show = (name: NonNullable<typeof dialog>) => ({
    open: dialog === name,
    onOpenChange: (open: boolean) => setDialog(open ? name : null),
  })

  const name = deviceDisplayName(device)
  const rulesOn = network?.policyMode === "rules"
  const personal = deviceGroup(device.os) === "personal"
  const list = (names: string[]) =>
    new Intl.ListFormat(i18n.language, { type: "conjunction" }).format(names)

  // ---- internet
  const exitRoute = sharing.exits.get(device.id)
  const exitOn = exitRoute?.state === "approved"
  const users = sharing.usersOf(device.id)
  const through = device.exitNodeDeviceId
    ? sharing.byId.get(device.exitNodeDeviceId)
    : undefined
  const toggleExit = async (on: boolean) => {
    if (on) {
      const ok = await run(
        () => shareInternet(device.id),
        isAdmin ? undefined : t("devicePage.sentToAdmin")
      )
      if (ok && isAdmin) setDialog("users")
      return
    }
    if (users.length > 0) return setDialog("off")
    if (exitRoute) {
      await run(
        () => declineRoute(exitRoute),
        t("devicePage.exit.offDone"),
        () => shareInternet(device.id)
      )
    }
  }

  // ---- home network
  const subnets = sharing.subnets.filter((route) => route.deviceId === device.id)
  const open = subnets.filter((route) => route.state === "approved")
  const offers = subnets.filter((route) => route.state === "pending")
  const others = (lanAccess?.devices ?? []).filter(
    (entry) => entry.deviceId !== device.id
  )
  const hidden = others.filter((entry) => !entry.receives)
  const askOnce = isAdmin && lanAccess?.asked === false && hidden.length > 0
  const closeLan = () =>
    run(
      async () => {
        for (const route of open) await declineRoute(route)
      },
      t("devicePage.lan.closed"),
      async () => {
        for (const route of open) await acceptRoute(route)
      }
    )

  // ---- phones
  const phonesOn = device.wgListenPort !== null
  const phonesMissing = missingCapability(device, "wireguardClients")
  const togglePhones = (on: boolean) =>
    run(
      async () => {
        // The phone dials this device, so it has to accept connections.
        if (on && !device.isHub) await updateDeviceHub(device.id, { isHub: true })
        await updateDeviceWireguardPortal(
          device.id,
          on ? { enabled: true, port: DEFAULT_WIREGUARD_PORT } : { enabled: false }
        )
      },
      on ? t("devicePage.phones.on") : t("devicePage.phones.offDone")
    )

  const showLan = !personal || subnets.some((route) => route.state !== "rejected")
  const showPhones = !personal || phonesOn

  return (
    <InsetSection className={className} title={t("devicePage.sections.shares")}>
      {exitRoute?.state === "pending" ? (
        <Offer
          busy={busy}
          label={t("devicePage.exit.share")}
          onAccept={() =>
            void run(
              () => acceptRoute(exitRoute),
              t("devicePage.accepted"),
              () => declineRoute(exitRoute)
            )
          }
          onDecline={() =>
            void run(
              () => declineRoute(exitRoute),
              t("devicePage.declined"),
              () => acceptRoute(exitRoute)
            )
          }
          route={exitRoute}
        />
      ) : (
        <InsetSetting
          hint={
            through && !exitOn
              ? t("devicePage.exit.shareBlocked", {
                  exit: deviceDisplayName(through),
                })
              : exitOn
                ? t("devicePage.exit.sitesSee")
                : personal
                  ? t("devicePage.exit.personalHint")
                  : t("devicePage.exit.alwaysOnHint")
          }
          label={t("devicePage.exit.share")}
        >
          <Control
            busy={busy || !sharing.ready || device.state !== "approved"}
            blocked={Boolean(through) && !exitOn}
            canAsk={canAsk}
            isAdmin={isAdmin}
            label={t("devicePage.exit.share")}
            on={exitOn}
            onChange={(on) => void toggleExit(on)}
          />
        </InsetSetting>
      )}
      {exitOn ? (
        isAdmin ? (
          <InsetValueRow
            label={t("devicePage.exit.who")}
            nested
            onClick={() => setDialog("users")}
            value={
              users.length > 0
                ? list(users.map(deviceDisplayName))
                : t("devicePage.exit.nobodyYet")
            }
          />
        ) : (
          <InsetSetting label={t("devicePage.exit.who")} nested>
            <span className="text-[13.5px] text-fg-2">
              {users.length > 0
                ? list(users.map(deviceDisplayName))
                : t("devicePage.exit.nobodyYet")}
            </span>
          </InsetSetting>
        )
      ) : null}

      {offers.map((route) => (
        <Offer
          busy={busy}
          key={route.id}
          label={t("devicePage.lan.offer", { range: rangeLabel(route.cidr) })}
          onAccept={() =>
            void run(
              () => acceptRoute(route),
              t("devicePage.accepted"),
              () => declineRoute(route)
            )
          }
          onDecline={() =>
            void run(
              () => declineRoute(route),
              t("devicePage.declined"),
              () => acceptRoute(route)
            )
          }
          route={route}
        />
      ))}
      {showLan && (open.length > 0 || offers.length === 0) ? (
        <InsetSetting
          hint={t("devicePage.lan.hint")}
          label={t("devicePage.lan.label")}
        >
          <Control
            busy={busy || !sharing.ready || device.state !== "approved"}
            canAsk={canAsk}
            isAdmin={isAdmin}
            label={t("devicePage.lan.label")}
            on={open.length > 0}
            onChange={(on) => (on ? setDialog("addLan") : void closeLan())}
          />
        </InsetSetting>
      ) : null}
      {open.length > 0 ? (
        <>
          {hidden.length > 0 || open.length > 1 ? (
            <InsetValueRow
              label={t("devicePage.lan.who")}
              nested
              onClick={() =>
                isAdmin && hidden.length > 0
                  ? setDialog("lanAccess")
                  : navigate(`/networks/${device.networkId}/access`)
              }
              value={
                hidden.length > 0
                  ? t("devicePage.lan.some", {
                      shown: others.length - hidden.length,
                      total: others.length,
                    })
                  : rulesOn
                    ? t("devicePage.byRules")
                    : t("devicePage.everyone")
              }
            />
          ) : (
            <AccessValueRow
              label={t("devicePage.lan.who")}
              nested
              networkId={device.networkId}
              resourceKey={`lan:${device.id}:${open[0]!.cidr}`}
            />
          )}
          {canManage ? (
            <InsetValueRow
              label={t("devicePage.lan.manage")}
              nested
              onClick={() => setDialog("lan")}
              value={open.map((route) => rangeLabel(route.cidr)).join(", ")}
            />
          ) : null}
          {askOnce ? (
            <InsetSetting
              hint={t("devicePage.lan.askHint")}
              label={t("devicePage.lan.askTitle")}
              nested
            >
              <Button
                className="max-sm:h-11"
                onClick={() => setDialog("lanAccess")}
                size="sm"
              >
                {t("devicePage.lan.askButton")}
              </Button>
            </InsetSetting>
          ) : null}
        </>
      ) : null}

      {showPhones ? (
        <>
          <InsetSetting
            hint={
              phonesMissing && !phonesOn
                ? phonesMissing.status === "unknown"
                  ? t("devicePage.version.unknownBlocked")
                  : t("devicePage.version.needs", {
                      version: phonesMissing.requiredVersion,
                    })
                : phonesOn && device.wireguardClientCount > 0
                  ? t("devicePage.phones.removeFirst")
                  : t("devicePage.phones.hint")
            }
            label={t("devicePage.phones.label")}
            muted={Boolean(phonesMissing) && !phonesOn}
          >
            {isAdmin ? (
              <Switch
                aria-label={t("devicePage.phones.label")}
                checked={phonesOn}
                disabled={
                  busy ||
                  device.state !== "approved" ||
                  (phonesOn
                    ? device.wireguardClientCount > 0
                    : Boolean(phonesMissing))
                }
                onCheckedChange={(on) => void togglePhones(on)}
              />
            ) : (
              <span className="text-[13.5px] text-fg-2">
                {phonesOn ? t("devicePage.on") : t("devicePage.off")}
              </span>
            )}
          </InsetSetting>
          {phonesOn ? (
            <InsetValueRow
              label={t("devicePage.phones.list")}
              nested
              onClick={() => setDialog("phones")}
              value={t("devicePage.phones.count", {
                count: device.wireguardClientCount,
              })}
            />
          ) : null}
        </>
      ) : null}

      <ExitProviderDialog
        {...show("users")}
        device={device}
        rulesOn={rulesOn}
        sharing={sharing}
      />
      <ExitOffDialog {...show("off")} device={device} sharing={sharing} />
      <AddHomeNetworkDialog
        {...show("addLan")}
        detected={
          lanAccess?.devices.find((entry) => entry.deviceId === device.id)
            ?.lanAddresses[0] ?? null
        }
        device={device}
        onOpened={() => {
          if (askOnce) setDialog("lanAccess")
        }}
        sharing={sharing}
      />
      <HomeNetworkDialog
        {...show("lan")}
        device={device}
        onAdd={() => setDialog("addLan")}
        routes={open}
      />
      <LanAccessDialog
        {...show("lanAccess")}
        asked={lanAccess?.asked ?? true}
        devices={hidden}
        networkId={device.networkId}
      />
      <Dialog {...show("phones")}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("devicePage.phones.title", { device: name })}</DialogTitle>
          </DialogHeader>
          <WireguardPortalSettings device={device} />
        </DialogContent>
      </Dialog>
    </InsetSection>
  )
}

/** A switch for the admin, a request for a member, plain words for the rest. */
function Control({
  on,
  label,
  busy,
  blocked = false,
  isAdmin,
  canAsk,
  onChange,
}: {
  on: boolean
  label: string
  busy: boolean
  blocked?: boolean
  isAdmin: boolean
  canAsk: boolean
  onChange: (on: boolean) => void
}) {
  const { t } = useTranslation()
  if (isAdmin) {
    return (
      <Switch
        aria-label={label}
        checked={on}
        disabled={busy || blocked}
        onCheckedChange={onChange}
      />
    )
  }
  if (!on && canAsk && !blocked) {
    return (
      <Button
        aria-label={`${t("devicePage.ask")}: ${label}`}
        className="max-sm:h-11"
        disabled={busy}
        onClick={() => onChange(true)}
        size="sm"
        variant="outline"
      >
        {t("devicePage.ask")}
      </Button>
    )
  }
  return (
    <span className="text-[13.5px] text-fg-2">
      {on ? t("devicePage.onByAdmin") : t("devicePage.off")}
    </span>
  )
}

/** Something the admin did not start themselves, so it waits for an answer. */
function Offer({
  route,
  label,
  busy,
  onAccept,
  onDecline,
}: {
  route: ListNetworkRoutes200RoutesItem
  label: string
  busy: boolean
  onAccept: () => void
  onDecline: () => void
}) {
  const { t } = useTranslation()
  const { isAdmin } = useAuth()
  const declared = route.source === "device_declared"
  return (
    <InsetSetting
      hint={
        declared
          ? t("devicePage.offeredByDevice")
          : isAdmin
            ? t("devicePage.offeredByMember")
            : t("devicePage.sentHint")
      }
      label={label}
    >
      {isAdmin ? (
        <div className="flex gap-2 max-sm:w-full">
          <Button
            className="max-sm:h-11 max-sm:flex-1"
            disabled={busy}
            onClick={onDecline}
            size="sm"
            variant="outline"
          >
            {t("devicePage.decline")}
          </Button>
          <Button
            className="max-sm:h-11 max-sm:flex-1"
            disabled={busy}
            onClick={onAccept}
            size="sm"
          >
            {t("devicePage.accept")}
          </Button>
        </div>
      ) : (
        <span className="text-[13.5px] text-fg-2">
          {t("devicePage.waitingAdmin")}
        </span>
      )}
    </InsetSetting>
  )
}
