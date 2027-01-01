import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import {
  ChevronRightIcon,
  CloudIcon,
  GlobeIcon,
  HouseIcon,
  QrCodeIcon,
} from "lucide-react"
import { Link } from "wouter"

import type {
  GetNetwork200,
  ListDevices200Item,
  ListNetworkRoutes200RoutesItem,
} from "@/api/generated/model"
import { useAuth } from "@/auth/auth-context"
import { InsetSection } from "@/components/device/device-inset"
import { deviceGroup, deviceRole } from "@/lib/device-presentation"
import { deviceDisplayName } from "@/lib/device-status"

/** What the network can do, with the current state and a way to each thing. */
export function NetworkAbilities({
  network,
  devices,
  routes,
  onAddPhone,
}: {
  network: GetNetwork200
  devices: ListDevices200Item[]
  routes: ListNetworkRoutes200RoutesItem[]
  onAddPhone: () => void
}) {
  const { t, i18n } = useTranslation()
  const { isAdmin } = useAuth()
  const approved = devices.filter((device) => device.state === "approved")
  const sharing = (kind: "exit_node" | "subnet") => {
    const ids = new Set(
      routes
        .filter((route) => route.kind === kind && route.state === "approved")
        .map((route) => route.deviceId)
    )
    return approved.filter((device) => ids.has(device.id))
  }
  const names = (list: ListDevices200Item[]) =>
    new Intl.ListFormat(i18n.language).format(
      list.map((device) => deviceDisplayName(device))
    )
  const exits = sharing("exit_node")
  const homes = sharing("subnet")
  const users = approved.filter((device) => device.exitNodeDeviceId).length
  // Both things are turned on on the page of the device that shares them; a
  // router is the usual one.
  const candidate =
    approved.find((device) => deviceRole(device.os) === "router") ??
    approved.find((device) => deviceGroup(device.os) === "infrastructure") ??
    approved[0]
  const target = (list: ListDevices200Item[]) => {
    const device = list[0] ?? candidate
    return device ? `/devices/${device.id}` : undefined
  }

  return (
    <InsetSection title={t("networkUi.abilities.title")}>
      <Ability
        detail={
          exits.length > 0
            ? `${t("networkUi.abilities.exitOn", { list: names(exits), count: exits.length })} ${
                users > 0
                  ? t("networkUi.abilities.exitUsers", { count: users })
                  : t("networkUi.abilities.exitNobody")
              }`
            : t("networkUi.abilities.exitOff")
        }
        href={target(exits)}
        icon={<GlobeIcon />}
        title={t("networkUi.abilities.exit")}
      />
      <Ability
        detail={
          homes.length > 0
            ? t("networkUi.abilities.homeOn", { list: names(homes) })
            : t("networkUi.abilities.homeOff")
        }
        href={target(homes)}
        icon={<HouseIcon />}
        title={t("networkUi.abilities.home")}
      />
      {isAdmin ? (
        <Ability
          detail={t("networkUi.abilities.phoneText")}
          icon={<QrCodeIcon />}
          onClick={onAddPhone}
          title={t("networkUi.abilities.phone")}
        />
      ) : null}
      <Ability
        detail={network.derp.enabled ? t("networkUi.on") : t("networkUi.off")}
        href={`/networks/${network.id}/settings/connection`}
        icon={<CloudIcon />}
        title={t("networkUi.derp.title")}
      />
    </InsetSection>
  )
}

function Ability({
  icon,
  title,
  detail,
  href,
  onClick,
}: {
  icon: ReactNode
  title: string
  detail: string
  href?: string
  onClick?: () => void
}) {
  const className =
    "flex min-h-14 w-full min-w-0 items-center gap-3.5 px-4 py-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none sm:px-5"
  const content = (
    <>
      <span aria-hidden="true" className="flex-none [&_svg]:size-[18px]">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] font-medium">{title}</span>
        <span className="mt-0.5 block text-[13px] text-pretty text-fg-3">
          {detail}
        </span>
      </span>
      {href || onClick ? (
        <ChevronRightIcon
          aria-hidden="true"
          className="size-4 flex-none text-fg-3"
        />
      ) : null}
    </>
  )
  if (href) {
    return (
      <Link className={`${className} hover:bg-surface-2/60`} href={href}>
        {content}
      </Link>
    )
  }
  if (onClick) {
    return (
      <button
        className={`${className} cursor-pointer hover:bg-surface-2/60`}
        onClick={onClick}
        type="button"
      >
        {content}
      </button>
    )
  }
  return <div className={className}>{content}</div>
}
