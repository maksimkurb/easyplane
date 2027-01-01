import { useState } from "react"
import { useTranslation } from "react-i18next"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import {
  getGetNetworkQueryKey,
  getListNetworksQueryKey,
  useUpdateNetwork,
} from "@/api/generated/easyplane"
import type { GetNetwork200, UpdateNetworkBody } from "@/api/generated/model"
import { OptionSelect } from "@/components/shared/option-select"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import {
  countSettingsChanges,
  type CompressionAlgo,
  type SettingsValues,
} from "@/lib/device-network-settings"
import { errorText } from "@/lib/error-text"

/**
 * Network-level defaults for the inheritable EasyTier settings. Devices follow
 * these unless they override a row on their own "Network and connection" page.
 */
export function NetworkConnectionSettings({
  network,
  canManage,
}: {
  network: GetNetwork200
  canManage: boolean
}) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const saved = network.networkSettings
  const savedKey = JSON.stringify(saved)
  const [state, setState] = useState({ base: savedKey, value: saved })
  const current = state.base === savedKey ? state.value : saved
  const [mtuText, setMtuText] = useState({
    base: savedKey,
    value: String(saved.mtu),
  })
  const mtuValue = mtuText.base === savedKey ? mtuText.value : String(saved.mtu)
  const changes = countSettingsChanges(current, saved)

  const update = useUpdateNetwork({
    mutation: {
      onSuccess: async () => {
        toast.success(t("deviceNetwork.saved"))
        await queryClient.invalidateQueries({
          queryKey: getGetNetworkQueryKey(network.id),
        })
        await queryClient.invalidateQueries({
          queryKey: getListNetworksQueryKey(),
        })
      },
      onError: (error) =>
        toast.error(errorText(t, error)),
    },
  })

  const replace = (value: SettingsValues) =>
    setState({ base: savedKey, value })

  const updateSetting = <K extends keyof SettingsValues>(
    field: K,
    value: SettingsValues[K]
  ) => replace({ ...current, [field]: value })

  const save = () => {
    if (!canManage || changes === 0) return
    const data: UpdateNetworkBody = { networkSettings: { ...current } }
    update.mutate({ networkId: network.id, data })
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-2">
        <h2 className="px-1 text-[13px] font-semibold text-fg-3">
          {t("deviceNetwork.groups.route")}
        </h2>
        <div className="overflow-hidden rounded-xl bg-card shadow-sm ring-1 ring-line">
          <ToggleRow
            checked={current.latencyFirst}
            disabled={!canManage}
            label={t("deviceNetwork.fields.latencyFirst")}
            onChange={(checked) => updateSetting("latencyFirst", checked)}
          />
          <div className="flex flex-col gap-3 border-t border-line px-4 py-3 sm:flex-row sm:items-center sm:px-5">
            <span className="flex-1 text-[13.5px] font-medium">{t("networkUi.experts.path")}</span>
            <OptionSelect
              aria-label={t("networkUi.experts.path")}
              className="sm:w-72"
              disabled={!canManage}
              onValueChange={(value) =>
                replace({
                  ...current,
                  p2pOnly: value === "direct",
                  disableP2p: value === "relay",
                })
              }
              options={(["auto", "direct", "relay"] as const).map((value) => ({
                value,
                label: t(`networkUi.experts.paths.${value}`),
              }))}
              value={
                current.p2pOnly ? "direct" : current.disableP2p ? "relay" : "auto"
              }
            />
          </div>
          {current.p2pOnly ? (
            <p className="border-t border-line px-4 py-2.5 text-[13px] text-warn sm:px-5">
              {t("rendezvous.p2pOnlyWarning")}
            </p>
          ) : null}
          <ToggleRow
            checked={current.relayData}
            disabled={!canManage}
            label={t("deviceNetwork.fields.relayData")}
            onChange={(checked) => updateSetting("relayData", checked)}
          />
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="px-1 text-[13px] font-semibold text-fg-3">
          {t("deviceNetwork.groups.packets")}
        </h2>
        <div className="overflow-hidden rounded-xl bg-card shadow-sm ring-1 ring-line">
          <div className="flex items-center gap-3 border-t border-line px-4 py-3 first:border-t-0 sm:px-5">
            <span className="flex-1 text-[13.5px] font-medium">{t("deviceNetwork.fields.mtu")}</span>
            <Input
              aria-label={t("deviceNetwork.fields.mtu")}
              className="w-28 font-mono"
              disabled={!canManage}
              inputMode="numeric"
              max={9000}
              min={576}
              onChange={(event) => {
                const value = event.target.value
                setMtuText({ base: savedKey, value })
                const parsed = Number(value)
                if (Number.isInteger(parsed) && parsed >= 576 && parsed <= 9000) {
                  updateSetting("mtu", parsed)
                }
              }}
              type="number"
              value={mtuValue}
            />
          </div>
          <div className="flex items-center gap-3 border-t border-line px-4 py-3 sm:px-5">
            <span className="flex-1 text-[13.5px] font-medium">
              {t("deviceNetwork.fields.compression")}
            </span>
            <Select
              disabled={!canManage}
              items={[
                { value: "none", label: t("deviceNetwork.compression.none") },
                { value: "zstd", label: t("deviceNetwork.compression.zstd") },
              ]}
              onValueChange={(value) =>
                value &&
                updateSetting("dataCompressAlgo", value as CompressionAlgo)
              }
              value={current.dataCompressAlgo}
            >
              <SelectTrigger
                aria-label={t("deviceNetwork.fields.compression")}
                className="w-32"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">
                  {t("deviceNetwork.compression.none")}
                </SelectItem>
                <SelectItem value="zstd">
                  {t("deviceNetwork.compression.zstd")}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <ToggleRow
            checked={current.noTun}
            disabled={!canManage}
            label={t("deviceNetwork.fields.noTun")}
            detail={t("deviceNetwork.details.noTun")}
            onChange={(checked) => updateSetting("noTun", checked)}
          />
          <ToggleRow
            checked={current.proxyForwardBySystem}
            disabled={!canManage}
            label={t("deviceNetwork.fields.proxyForwardBySystem")}
            detail={t("deviceNetwork.details.proxyForwardBySystem")}
            onChange={(checked) => updateSetting("proxyForwardBySystem", checked)}
          />
        </div>
      </section>

      {canManage ? (
        <div className="flex flex-col gap-3 rounded-xl bg-card p-4 shadow-sm ring-1 ring-line sm:flex-row sm:items-center">
          <span className="flex-1 text-sm font-medium">
            {changes === 0
              ? t("deviceNetwork.noChanges")
              : `${t("deviceNetwork.changes", { count: changes })}. ${t("networkUi.experts.reconnect")}`}
          </span>
          <div className="flex flex-none gap-2">
            <Button
              disabled={changes === 0 || update.isPending}
              onClick={() => {
                replace(saved)
                setMtuText({ base: savedKey, value: String(saved.mtu) })
              }}
              type="button"
              variant="outline"
            >
              {t("common.undo")}
            </Button>
            <Button
              disabled={changes === 0 || update.isPending}
              onClick={save}
              type="button"
            >
              {update.isPending ? t("common.loading") : t("common.save")}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  )
}

function ToggleRow({
  label,
  checked,
  disabled,
  onChange,
  detail,
}: {
  label: string
  checked: boolean
  disabled: boolean
  onChange: (checked: boolean) => void
  detail?: string
}) {
  return (
    <div className="flex items-center gap-3 border-t border-line px-4 py-3 first:border-t-0 sm:px-5">
      <div className="min-w-0 flex-1">
        <span className="block text-[13.5px] font-medium">{label}</span>
        {detail ? (
          <p className="text-[13px] text-fg-3">{detail}</p>
        ) : null}
      </div>
      <Switch
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
      />
    </div>
  )
}
