import { useState } from "react"
import { useTranslation } from "react-i18next"
import { TriangleAlertIcon } from "lucide-react"
import { Link } from "wouter"

import type { GetNetwork200, ListDevices200Item } from "@/api/generated/model"
import { useAuth } from "@/auth/auth-context"
import { CopyButton } from "@/components/copy-button"
import {
  SettingLine,
  SettingSwitch,
} from "@/components/network/settings-layout"
import { LinkButton } from "@/components/shared/link-button"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useNetworkPatch } from "@/hooks/use-network-patch"
import { derpUrl, describeDerpBlockers, settingsDelivery } from "@/lib/derp-blockers"

const SERVER_COMMAND = `DERP_HOSTNAME=derp.example.com \\
  docker compose -f docker-compose.derp.yml --profile derp up -d --build`

/**
 * The backup path via a server (DERP). The panel knows which devices can use
 * it, so a switch that cannot work is off and the rows below say what is in
 * the way, on which device, and what to do about it.
 */
export function BackupPathSetting({
  network,
  devices,
}: {
  network: GetNetwork200
  devices: ListDevices200Item[]
}) {
  const { t } = useTranslation()
  const { isAdmin } = useAuth()
  const { apply, pending } = useNetworkPatch(network.id)
  const [howOpen, setHowOpen] = useState(false)
  const [address, setAddress] = useState("")

  const { derp } = network
  const hasServer = derp.urls.length > 0 || derp.suggestedUrls.length > 0
  const groups = describeDerpBlockers(t, network)
  const behind = derp.enabled
    ? groups.filter((group) => group.key.startsWith("device_version"))
    : []
  const replacesServer = network.useRendezvous
  const ready = groups.length === 0 && hasServer
  const delivery = settingsDelivery(devices)

  const toggle = (enabled: boolean, urls?: string[]) =>
    apply(
      {
        derp: { enabled, ...(urls ? { urls } : {}) },
        ...(enabled && replacesServer ? { useRendezvous: false } : {}),
      },
      {
        derp: { enabled: !enabled },
        ...(enabled && replacesServer ? { useRendezvous: true } : {}),
      }
    )

  return (
    <>
      <SettingSwitch
        canChange={isAdmin}
        checked={derp.enabled}
        detail={t("networkUi.derp.detail")}
        disabled={pending || (!derp.enabled && !ready)}
        onChange={(checked) => toggle(checked)}
        title={t("networkUi.derp.title")}
      />

      {derp.enabled ? (
        <>
          {delivery.applied < delivery.expected ? (
            <SettingLine
              detail={
                <>
                  {t("networkUi.derp.applyingText", {
                    applied: delivery.applied,
                    total: delivery.expected,
                  })}
                  {delivery.offline.length > 0
                    ? ` ${t("networkUi.derp.applyingOffline", {
                        list: delivery.offline.join(", "),
                      })}`
                    : ""}
                </>
              }
              indent
              title={t("networkUi.derp.applying")}
            />
          ) : delivery.expected < delivery.total ? (
            <SettingLine
              indent
              title={t("networkUi.derp.onSome", {
                applied: delivery.applied,
                total: delivery.total,
              })}
            />
          ) : (
            <SettingLine
              detail={t("networkUi.derp.onText")}
              indent
              title={t("networkUi.derp.on")}
            />
          )}
          {behind.map((group) => (
            <BlockerRow
              group={group}
              key={group.key}
              networkId={network.id}
              text={t("networkUi.derp.behindText", { count: group.devices.length })}
              title={t("networkUi.derp.behind", {
                count: group.devices.length,
                list: group.devices.map((device) => device.name).join(", "),
              })}
            />
          ))}
        </>
      ) : isAdmin ? (
        <>
          {groups.map((group) => (
            <BlockerRow
              group={group}
              key={group.key}
              networkId={network.id}
              text={group.text}
              title={group.title}
            />
          ))}
          {hasServer ? null : (
            <SettingLine
              detail={t("networkUi.derp.noServerText")}
              indent
              stack
              title={t("networkUi.derp.noServer")}
            >
              <Button
                aria-expanded={howOpen}
                onClick={() => setHowOpen((open) => !open)}
                size="sm"
                variant="outline"
              >
                {t("networkUi.derp.how")}
              </Button>
            </SettingLine>
          )}
          {!hasServer && howOpen ? (
            <div className="flex flex-col gap-3 px-4 py-4 text-[13px] sm:px-5 sm:pl-10">
              <p className="text-fg-2">{t("networkUi.derp.howText")}</p>
              <pre className="overflow-x-auto rounded-lg bg-surface-2 px-3 py-2.5 font-mono text-xs leading-5 ring-1 ring-line">
                {SERVER_COMMAND}
              </pre>
              <CopyButton className="self-start" value={SERVER_COMMAND} />
              <form
                className="flex flex-col gap-2 sm:flex-row sm:items-end"
                onSubmit={(event) => {
                  event.preventDefault()
                  if (address.trim()) {
                    apply({ derp: { urls: [derpUrl(address)] } })
                  }
                }}
              >
                <label className="flex min-w-0 flex-1 flex-col gap-1.5 font-medium">
                  {t("networkUi.derp.address")}
                  <Input
                    autoComplete="off"
                    className="font-mono"
                    onChange={(event) => setAddress(event.target.value)}
                    placeholder="derp.example.com"
                    value={address}
                  />
                </label>
                <Button disabled={!address.trim() || pending} type="submit">
                  {t("common.save")}
                </Button>
              </form>
            </div>
          ) : null}
          {ready ? (
            <SettingLine
              detail={
                replacesServer
                  ? t("networkUi.derp.readyReplaces")
                  : t("networkUi.derp.readyText")
              }
              indent
              title={t("networkUi.derp.ready")}
            />
          ) : null}
        </>
      ) : null}
    </>
  )
}

function BlockerRow({
  group,
  title,
  text,
  networkId,
}: {
  group: ReturnType<typeof describeDerpBlockers>[number]
  title: string
  text: string
  networkId: string
}) {
  const { t } = useTranslation()
  return (
    <SettingLine
      detail={
        <>
          <p>{text}</p>
          {group.devices.length > 0 ? (
            <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
              {group.devices.map((device) => (
                <li key={device.id}>
                  <Link
                    className="inline-flex min-h-6 items-center font-medium text-brand-text underline-offset-2 hover:underline max-sm:min-h-11"
                    href={`/devices/${device.id}`}
                  >
                    {device.name}
                    {device.version ? ` ${device.version}` : ""}
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      }
      icon={<TriangleAlertIcon aria-hidden="true" className="text-warn" />}
      stack={group.place === "security"}
      title={title}
    >
      {group.place === "security" ? (
        <LinkButton
          href={`/networks/${networkId}/settings/security`}
          size="sm"
          variant="outline"
        >
          {t("networkUi.openSecurity")}
        </LinkButton>
      ) : null}
    </SettingLine>
  )
}
