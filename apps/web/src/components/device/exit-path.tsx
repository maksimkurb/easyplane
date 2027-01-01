import { Fragment } from "react"
import { useTranslation } from "react-i18next"
import {
  CheckIcon,
  GlobeIcon,
  PlusIcon,
  RefreshCwIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react"

import type { ListDevices200Item } from "@/api/generated/model"
import { DeviceIcon } from "@/components/device/device-icon"
import { deviceDisplayName } from "@/lib/device-status"
import type { ExitPhase } from "@/lib/internet-exit"
import { cn } from "@/lib/utils"

type Device = Pick<
  ListDevices200Item,
  "os" | "hostname" | "dnsName" | "machineId"
>
type Link = "plain" | "busy" | "todo" | "broken" | "confirmed"

const LINKS: Record<Link, { line: string; icon: typeof CheckIcon | null }> = {
  plain: { line: "border-line-2", icon: null },
  busy: { line: "border-dashed border-brand-text text-brand-text", icon: RefreshCwIcon },
  todo: { line: "border-dashed border-warn text-warn", icon: TriangleAlertIcon },
  broken: { line: "border-dotted border-err text-err", icon: XIcon },
  confirmed: { line: "border-ok text-ok", icon: CheckIcon },
}

/** Only a state a person confirmed gets a green line. */
const FIRST: Record<ExitPhase, Link> = {
  direct: "plain",
  notShared: "broken",
  unavailable: "broken",
  offline: "busy",
  failed: "broken",
  applying: "busy",
  exitOffline: "broken",
  step: "todo",
  unchecked: "plain",
  checked: "confirmed",
}

/** Device, the device in between, internet. The words below carry the meaning. */
export function ExitPath({
  device,
  exit,
  phase,
}: {
  device: Device
  exit: Device | null
  phase: ExitPhase
}) {
  const { t } = useTranslation()
  const second: Link =
    phase === "checked"
      ? "confirmed"
      : phase === "exitOffline" || phase === "notShared"
        ? "broken"
        : "plain"
  const nodes = [
    {
      name: deviceDisplayName(device),
      icon: <DeviceIcon className="size-5" hostname={device.hostname} os={device.os} />,
    },
    {
      name: exit ? deviceDisplayName(exit) : t("devicePage.exit.chooseShort"),
      icon: exit ? (
        <DeviceIcon className="size-5" hostname={exit.hostname} os={exit.os} />
      ) : (
        <PlusIcon className="size-5" />
      ),
    },
    { name: t("devicePage.exit.internet"), icon: <GlobeIcon className="size-5" /> },
  ]
  return (
    <div aria-hidden="true" className="mx-auto flex w-full max-w-sm items-start">
      {nodes.map((node, index) => {
        const link = LINKS[index === 0 ? FIRST[phase] : second]
        return (
          <Fragment key={index}>
            <div className="flex w-20 flex-none flex-col items-center gap-1.5">
              <span className="grid size-11 place-items-center rounded-xl bg-surface-2 text-fg-2 ring-1 ring-line">
                {node.icon}
              </span>
              <span className="w-full truncate text-center text-xs font-medium">
                {node.name}
              </span>
            </div>
            {index < 2 ? (
              <div className={cn("-mx-3 flex h-11 flex-1 items-center gap-1", link.line)}>
                <span className={cn("flex-1 border-t-2", link.line)} />
                {link.icon ? <link.icon className="size-4 flex-none" /> : null}
                <span className={cn("flex-1 border-t-2", link.line)} />
              </div>
            ) : null}
          </Fragment>
        )
      })}
    </div>
  )
}
