import { useState } from "react"
import { useTranslation } from "react-i18next"
import { ChevronLeftIcon, RouterIcon } from "lucide-react"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import {
  getGetNetworkQueryKey,
  getListDevicesQueryKey,
  getListWireguardClientsQueryKey,
  useCreateWireguardClient,
  useGetWireguardClientConfig,
  useUpdateDeviceHub,
} from "@/api/generated/easyplane"
import type { GetNetwork200, ListDevices200Item } from "@/api/generated/model"
import { useAuth } from "@/auth/auth-context"
import { PhoneCode } from "@/components/device/phone-code"
import { SettingLine } from "@/components/network/settings-layout"
import { LinkButton } from "@/components/shared/link-button"
import { OptionSelect } from "@/components/shared/option-select"
import { Button } from "@/components/ui/button"
import { DialogFooter } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { shortVersion } from "@/lib/client-version"
import { deviceDisplayName } from "@/lib/device-status"
import { errorText } from "@/lib/error-text"
import { phoneHosts } from "@/lib/network-health"

/** First release whose devices can let a phone in with its own QR code. */
const PHONES_SINCE = "2.7.0"
/** Used until the device has its own (server: DEFAULT_WIREGUARD_PORT). */
const PHONE_PORT = 11013
const NAME = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/

const canHost = (device: ListDevices200Item) =>
  device.wgPortalMode === "per-client" && device.wgPortalState !== "unsupported"

/**
 * A phone without an EasyTier app: name, code, done. The panel picks the
 * device it connects through and makes it a meeting point when needed. If no
 * device can do that yet, it says which one is closest and what it lacks.
 */
export function AddPhonePanel({
  network,
  devices,
  onBack,
  onClose,
}: {
  network: GetNetwork200
  devices: ListDevices200Item[]
  onBack?: () => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { isAdmin } = useAuth()
  const queryClient = useQueryClient()
  const [name, setName] = useState("")
  const [chosenId, setChosenId] = useState<string | null>(null)
  const [client, setClient] = useState<{ id: string; name: string } | null>(null)

  const all = phoneHosts(devices)
  const hosts = all.filter(canHost)
  const host = hosts.find((device) => device.id === chosenId) ?? hosts[0]

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({
        queryKey: getListWireguardClientsQueryKey(network.id),
      }),
      queryClient.invalidateQueries({ queryKey: getListDevicesQueryKey() }),
      queryClient.invalidateQueries({
        queryKey: getGetNetworkQueryKey(network.id),
      }),
    ])
  const onError = (error: unknown) => {
    toast.error(errorText(t, error))
    void refresh()
  }
  const makeHub = useUpdateDeviceHub({ mutation: { onError } })
  const create = useCreateWireguardClient({
    mutation: {
      onSuccess: (response) => {
        const created = response.data as unknown as { id: string; name: string }
        setClient({ id: created.id, name: created.name })
        void refresh()
      },
      onError,
    },
  })
  // The host gets its new settings a moment after the phone is created; until
  // then it has no code to give.
  const code = useGetWireguardClientConfig(client?.id ?? "", {
    query: {
      enabled: client !== null,
      retry: 6,
      retryDelay: 2_000,
      gcTime: 0,
      staleTime: 0,
    },
  })

  const clean = name.trim().toLowerCase()
  const invalid = clean !== "" && !NAME.test(clean)
  const busy = makeHub.isPending || create.isPending
  const submit = () => {
    if (!host || !NAME.test(clean) || busy) return
    const createClient = () =>
      create.mutate({
        networkId: network.id,
        data: { name: clean, hubDeviceId: host.id },
      })
    if (host.isHub) createClient()
    else {
      makeHub.mutate(
        { deviceId: host.id, data: { isHub: true } },
        { onSuccess: createClient }
      )
    }
  }

  const back = onBack ? (
    <Button className="sm:mr-auto" onClick={onBack} type="button" variant="ghost">
      <ChevronLeftIcon />
      {t("networkUi.add.back")}
    </Button>
  ) : null
  const close = (
    <Button onClick={onClose} type="button" variant="outline">
      {t("common.close")}
    </Button>
  )

  // Only an administrator may read the code, so do not start what cannot end.
  if (!isAdmin) {
    return (
      <>
        <p className="text-fg-2">{t("networkUi.phone.askAdmin")}</p>
        <DialogFooter>
          {back}
          {close}
        </DialogFooter>
      </>
    )
  }

  if (!host) {
    const closest = all[0]
    return (
      <>
        <p className="text-pretty text-fg-2">
          {t("networkUi.phone.needsHost")}{" "}
          {closest
            ? t("networkUi.phone.needsClosest", { name: deviceDisplayName(closest) })
            : t("networkUi.phone.needsAny")}
        </p>
        {closest ? (
          <div className="overflow-hidden rounded-xl ring-1 ring-line">
            <SettingLine
              detail={
                closest.wgPortalState === "unsupported"
                  ? t("networkUi.phone.needsBuild")
                  : closest.wgPortalMode === "unknown"
                    ? t("networkUi.phone.needsVersionUnknown", {
                        version: PHONES_SINCE,
                      })
                    : t("networkUi.phone.needsVersion", {
                        current: shortVersion(closest.easytierVersion),
                        version: PHONES_SINCE,
                      })
              }
              icon={<RouterIcon aria-hidden="true" />}
              stack
              title={t("networkUi.phone.needsUpdate", {
                name: deviceDisplayName(closest),
              })}
            >
              <LinkButton
                href={`/devices/${closest.id}`}
                onClick={onClose}
                size="sm"
                variant="outline"
              >
                {t("networkUi.add.open")}
              </LinkButton>
            </SettingLine>
          </div>
        ) : null}
        <DialogFooter>
          {back}
          {close}
        </DialogFooter>
      </>
    )
  }

  const hostName = deviceDisplayName(host)

  if (client) {
    return (
      <>
        <ol className="list-decimal space-y-1.5 pl-5 text-fg-2">
          <li>{t("networkUi.phone.stepApp")}</li>
          <li>{t("networkUi.phone.stepScan")}</li>
          <li>{t("networkUi.phone.stepOn")}</li>
        </ol>
        <PhoneCode
          config={code.data?.data.config ?? null}
          error={code.error}
          internetVia={host.exitNode === "approved" ? hostName : null}
          loading={code.isFetching && !code.data}
          name={client.name}
          onRetry={() => void code.refetch()}
        />
        <p className="text-[13px] text-pretty text-fg-3">
          {t("networkUi.phone.port", { port: host.wgListenPort ?? PHONE_PORT, name: hostName })}{" "}
          {t("networkUi.phone.again")}
        </p>
        <DialogFooter>
          <LinkButton
            href={`/devices/wg/${client.id}`}
            onClick={onClose}
            variant="outline"
          >
            {t("networkUi.phone.openPage")}
          </LinkButton>
          <Button onClick={onClose} type="button">
            {t("common.done")}
          </Button>
        </DialogFooter>
      </>
    )
  }

  return (
    <>
      <form
        className="flex flex-col gap-4"
        id="add-phone"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <label className="flex flex-col gap-1.5 text-[13px] font-medium">
          {t("networkUi.phone.name")}
          <Input
            aria-describedby="phone-name-hint"
            aria-invalid={invalid}
            autoCapitalize="none"
            autoComplete="off"
            autoFocus
            onChange={(event) => setName(event.target.value)}
            placeholder="my-iphone"
            value={name}
          />
          <span
            className={invalid ? "font-normal text-err" : "font-normal text-fg-3"}
            id="phone-name-hint"
          >
            {t("networkUi.phone.nameHint")}
          </span>
        </label>
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium">
            {t("networkUi.phone.through")}
          </span>
          {hosts.length > 1 ? (
            <OptionSelect
              aria-label={t("networkUi.phone.through")}
              onValueChange={setChosenId}
              options={hosts.map((device) => ({
                value: device.id,
                label: deviceDisplayName(device),
              }))}
              value={host.id}
            />
          ) : (
            <span>{hostName}</span>
          )}
          <span className="text-[13px] text-fg-3">
            {t("networkUi.phone.throughHint")}
          </span>
        </div>
      </form>
      <DialogFooter>
        {back}
        <Button
          disabled={busy || !NAME.test(clean)}
          form="add-phone"
          type="submit"
        >
          {t("networkUi.phone.show")}
        </Button>
      </DialogFooter>
    </>
  )
}
