import { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import {
  ArrowRightIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  PlusIcon,
  XIcon,
} from "lucide-react"

import type { GetNetwork200, ListDevices200Item } from "@/api/generated/model"
import { LinkButton } from "@/components/shared/link-button"
import { Button } from "@/components/ui/button"
import { Chip } from "@/components/ui/chip"

const DISMISS_KEY = "easyplane-setup-dismissed"

function readDismissed(networkId: string): boolean {
  try {
    return window.localStorage.getItem(`${DISMISS_KEY}:${networkId}`) === "1"
  } catch {
    return false
  }
}

function writeDismissed(networkId: string): void {
  try {
    window.localStorage.setItem(`${DISMISS_KEY}:${networkId}`, "1")
  } catch {
    // Private browsing may block storage; the card simply returns next visit.
  }
}

/**
 * Guided "zero to working network" checklist shown above the network tabs.
 *
 * Steps are derived from real data, so the card cannot ask for something that
 * is already done. Once the three required steps are done only the optional
 * ones remain; when every step is done the card disappears on its own. It can
 * also be dismissed, and the dismissal is remembered per network.
 */
export function SetupChecklist({
  network,
  devices,
  openAddDevice,
}: {
  network: GetNetwork200
  devices: ListDevices200Item[]
  openAddDevice: () => void
}) {
  const { t } = useTranslation()
  const [dismissed, setDismissed] = useState(() => readDismissed(network.id))
  const [expanded, setExpanded] = useState(false)

  const approved = devices.filter((device) => device.state === "approved")
  const pending = devices.filter((device) => device.state === "pending")
  const firstApproved = approved[0]

  const steps = useMemo(() => {
    const added = devices.length > 0
    // Done once any device was approved: later requests live in the
    // approvals block and must not reopen the checklist of a settled network.
    const approveDone = approved.length > 0
    const secondDone = approved.length >= 2
    const hubDone = devices.some((device) => device.isHub)
    const accessDone =
      network.policyVersion > 0 || network.policyMode !== "open"
    const requiredDone = added && approveDone && secondDone

    return {
      requiredDone,
      allDone: requiredDone && hubDone && accessDone,
      entries: [
        {
          id: "first",
          done: added,
          optional: false,
          action: !added ? (
            <Button onClick={openAddDevice} size="sm" type="button">
              <PlusIcon className="size-4" />
              {t("setup.steps.first.action")}
            </Button>
          ) : null,
        },
        {
          id: "approve",
          done: approveDone,
          optional: false,
          action:
            approveDone || added === false ? null : (
              <LinkButton
                href={`/networks/${network.id}`}
                size="sm"
                variant="outline"
              >
                {pending.length > 0
                  ? t("setup.steps.approve.action")
                  : t("setup.steps.approve.waiting")}
                <ArrowRightIcon className="size-4" />
              </LinkButton>
            ),
        },
        {
          id: "second",
          done: secondDone,
          optional: false,
          action: !secondDone ? (
            <Button
              onClick={openAddDevice}
              size="sm"
              type="button"
              variant="outline"
            >
              <PlusIcon className="size-4" />
              {t("setup.steps.second.action")}
            </Button>
          ) : null,
        },
        {
          id: "hub",
          done: hubDone,
          optional: true,
          action: !hubDone ? (
            firstApproved ? (
              <LinkButton
                href={`/devices/${firstApproved.id}`}
                size="sm"
                variant="outline"
              >
                {t("setup.steps.hub.action")}
                <ArrowRightIcon className="size-4" />
              </LinkButton>
            ) : (
              <Button
                onClick={openAddDevice}
                size="sm"
                type="button"
                variant="outline"
              >
                {t("setup.steps.hub.action")}
              </Button>
            )
          ) : null,
        },
        {
          id: "access",
          done: accessDone,
          optional: true,
          action: !accessDone ? (
            <LinkButton
              href={`/networks/${network.id}/access`}
              size="sm"
              variant="outline"
            >
              {t("setup.steps.access.action")}
              <ArrowRightIcon className="size-4" />
            </LinkButton>
          ) : null,
        },
      ] as const,
    }
  }, [
    approved.length,
    devices,
    network.id,
    network.policyMode,
    network.policyVersion,
    openAddDevice,
    pending.length,
    t,
    firstApproved,
  ])

  if (dismissed || steps.allDone) return null

  // Only what is left is listed. Once the required path is done the optional
  // steps start collapsed, so the device list stays near the top on a phone.
  const remaining = steps.entries.filter((entry) => !entry.done)
  if (remaining.length === 0) return null
  const collapsible = steps.requiredDone
  const open = !collapsible || expanded

  const doneCount = steps.entries.length - remaining.length
  const total = steps.entries.length

  const dismiss = () => {
    writeDismissed(network.id)
    setDismissed(true)
  }

  const heading = (
    <>
      <span
        className="min-w-0 truncate text-[14px] leading-5 font-semibold tracking-[-0.006em]"
        id="setup-checklist-title"
      >
        {steps.requiredDone ? t("setup.optionalTitle") : t("setup.title")}
      </span>
      <span className="flex-none text-xs text-fg-3 tabular-nums">
        {t("setup.progress", { done: doneCount, total })}
      </span>
    </>
  )

  return (
    <section
      aria-labelledby="setup-checklist-title"
      className="mb-4 overflow-hidden rounded-xl bg-card shadow-sm ring-1 ring-line"
    >
      <div className="flex min-h-11 items-center gap-2 px-4 py-1.5 sm:px-5">
        {collapsible ? (
          <button
            aria-expanded={open}
            className="flex min-h-9 min-w-0 flex-1 items-center gap-2 text-left"
            onClick={() => setExpanded((value) => !value)}
            type="button"
          >
            {open ? (
              <ChevronUpIcon aria-hidden="true" className="size-4 flex-none text-fg-3" />
            ) : (
              <ChevronDownIcon aria-hidden="true" className="size-4 flex-none text-fg-3" />
            )}
            {heading}
          </button>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-2">{heading}</div>
        )}
        <Button
          aria-label={t("setup.dismiss")}
          onClick={dismiss}
          size="icon-sm"
          type="button"
          variant="ghost"
        >
          <XIcon className="size-4" />
        </Button>
      </div>

      {open ? (
        <ol className="divide-y divide-line border-t border-line">
          {remaining.map((entry) => {
            const number =
              steps.entries.findIndex((item) => item.id === entry.id) + 1
            return (
              <li
                className="flex min-h-12 items-center gap-3 px-4 py-2 sm:px-5"
                key={entry.id}
              >
                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-[13px] font-medium">
                    {number}. {t(`setup.steps.${entry.id}.title`)}
                  </span>
                  {entry.optional ? (
                    <Chip className="h-[18px] px-1.5 text-xs">
                      {t("setup.optional")}
                    </Chip>
                  ) : null}
                </span>
                {entry.action ? (
                  <div className="flex flex-none">{entry.action}</div>
                ) : null}
              </li>
            )
          })}
        </ol>
      ) : null}
    </section>
  )
}
