import { useState } from "react"
import { useTranslation } from "react-i18next"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import {
  getGetDeviceNetworkSettingsQueryKey,
  getGetDeviceQueryKey,
  getListDeviceRevisionsQueryKey,
  getListDevicesQueryKey,
  useUpdateDeviceNetworkSettings,
} from "@/api/generated/easyplane"
import type {
  GetDevice200,
  GetDeviceNetworkSettings200,
  UpdateDeviceNetworkSettingsBody,
} from "@/api/generated/model"
import { useAuth } from "@/auth/auth-context"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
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
  countChanges,
  formatPortForward,
  resetSetting,
  toFormValues,
  validateDraft,
  type CompressionAlgo,
  type FormValues,
  type PortForwardValue,
  type SettingField,
  type SettingsValues,
} from "@/lib/device-network-settings"
import { missingCapability } from "@/lib/client-version"
import { cn } from "@/lib/utils"

export function DeviceNetworkForm({
  device,
  data,
}: {
  device: GetDevice200
  data: GetDeviceNetworkSettings200
}) {
  const { t } = useTranslation()
  const { canManage } = useAuth()
  const queryClient = useQueryClient()

  const saved = toFormValues(data)
  const savedKey = JSON.stringify(saved)
  const [state, setState] = useState({ base: savedKey, value: saved })
  const current = state.base === savedKey ? state.value : saved
  const [mtuText, setMtuText] = useState({
    base: savedKey,
    value: String(saved.settings.mtu),
  })
  const [socksText, setSocksText] = useState({
    base: savedKey,
    value: saved.socks5.port === null ? "" : String(saved.socks5.port),
  })
  const mtuValue = mtuText.base === savedKey ? mtuText.value : String(saved.settings.mtu)
  const socksValue =
    socksText.base === savedKey
      ? socksText.value
      : saved.socks5.port === null
        ? ""
        : String(saved.socks5.port)
  const [note, setNote] = useState("")
  const [forwardOpen, setForwardOpen] = useState(false)
  const changes = countChanges(current, saved)
  const invalid = validateDraft(current)

  const update = useUpdateDeviceNetworkSettings({
    mutation: {
      onSuccess: async () => {
        toast.success(t("deviceNetwork.saved"))
        setNote("")
        await queryClient.invalidateQueries({
          queryKey: getGetDeviceNetworkSettingsQueryKey(device.id),
        })
        await queryClient.invalidateQueries({
          queryKey: getGetDeviceQueryKey(device.id),
        })
        await queryClient.invalidateQueries({
          queryKey: getListDeviceRevisionsQueryKey(device.id),
        })
        await queryClient.invalidateQueries({
          queryKey: getListDevicesQueryKey(),
        })
      },
      onError: (error) =>
        toast.error(error instanceof Error ? error.message : t("common.error")),
    },
  })

  const replace = (value: FormValues) =>
    setState({ base: savedKey, value })

  const updateSetting = <K extends SettingField>(
    field: K,
    value: SettingsValues[K]
  ) => replace({ ...current, settings: { ...current.settings, [field]: value } })

  const reset = (field: SettingField) => {
    const next = resetSetting(current, field, data.network)
    replace(next)
    if (field === "mtu") setMtuText({ base: savedKey, value: String(next.settings.mtu) })
  }

  const save = () => {
    if (!canManage || invalid || changes === 0) return
    const payload: UpdateDeviceNetworkSettingsBody = {
      settings: current.settings,
      portForwards: current.portForwards.map((forward) => ({
        proto: forward.proto,
        bindIp: forward.bindIp,
        bindPort: forward.bindPort,
        dstIp: forward.dstIp,
        dstPort: forward.dstPort,
        ...(forward.label ? { label: forward.label } : {}),
      })),
      socks5: current.socks5,
      ...(note.trim() ? { note: note.trim() } : {}),
    }
    update.mutate({ deviceId: device.id, data: payload })
  }

  /** Why this client cannot use the setting; null when it can. */
  const missing = (
    feature: "relayData" | "compression" | "portForwards" | "socks5"
  ): string | null => {
    const entry = missingCapability(device, feature)
    if (!entry) return null
    return entry.status === "unknown"
      ? t("devicePage.version.unknownBlocked")
      : t("devicePage.version.needs", { version: entry.requiredVersion })
  }

  const toggle = (
    field: SettingField,
    label: string,
    detail?: string,
    blocked: string | null = null
  ) => {
    const value = current.settings[field] as boolean
    const changed = value !== data.network[field]
    return (
      <Row key={field}>
        <div className="min-w-0 flex-1">
          <div>{label}</div>
          <Status
            changed={changed}
            onReset={() => reset(field)}
            value={t("deviceNetwork.sameAsNetwork")}
          />
          {detail ? <p className="text-[13px] text-fg-3">{detail}</p> : null}
          {blocked ? <p className="text-[13px] text-warn">{blocked}</p> : null}
        </div>
        <Switch
          aria-label={label}
          checked={value}
          disabled={!canManage || blocked !== null}
          onCheckedChange={(checked) => updateSetting(field, checked)}
        />
      </Row>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <Section title={t("deviceNetwork.groups.connections")}>
        <Row>
          <span className="flex-1">{t("deviceNetwork.fields.port")}</span>
          <span className="font-mono text-sm">
            {data.connection.listenPort ?? t("common.none")}
          </span>
        </Row>
        <Row>
          <span className="flex-1">{t("deviceNetwork.fields.protocols")}</span>
          <span className="text-sm">
            {data.connection.protocols.length === 0
              ? t("common.none")
              : data.connection.protocols
                  .map((protocol) => protocol.toUpperCase())
                  .join(", ")}
          </span>
        </Row>
        <Row>
          <div className="min-w-0 flex-1">
            <div>{t("deviceNetwork.fields.addresses")}</div>
            <p className="font-mono text-[13px] break-all text-fg-3">
              {data.connection.advertisedEndpoints.length === 0
                ? t("common.none")
                : data.connection.advertisedEndpoints.join(" · ")}
            </p>
          </div>
          <a
            className="flex-none text-[13px] text-brand-text hover:underline"
            href="#role"
          >
            {t("deviceNetwork.openHub")}
          </a>
        </Row>
      </Section>

      <Section title={t("deviceNetwork.groups.route")}>
        {toggle("latencyFirst", t("deviceNetwork.fields.latencyFirst"))}
        {toggle("p2pOnly", t("deviceNetwork.fields.p2pOnly"))}
        {toggle("disableP2p", t("deviceNetwork.fields.disableP2p"))}
        {toggle(
          "relayData",
          t("deviceNetwork.fields.relayData"),
          undefined,
          missing("relayData")
        )}
      </Section>

      <Section title={t("deviceNetwork.groups.packets")}>
        <Row>
          <div className="min-w-0 flex-1">
            <div>{t("deviceNetwork.fields.mtu")}</div>
            <Status
              changed={current.settings.mtu !== data.network.mtu}
              onReset={() => reset("mtu")}
              value={t("deviceNetwork.sameAsNetworkValue", {
                value: data.network.mtu,
              })}
            />
          </div>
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
        </Row>
        <Row>
          <div className="min-w-0 flex-1">
            <div>{t("deviceNetwork.fields.compression")}</div>
            <Status
              changed={current.settings.dataCompressAlgo !== data.network.dataCompressAlgo}
              onReset={() => reset("dataCompressAlgo")}
              value={t("deviceNetwork.sameAsNetworkValue", {
                value: t(
                  `deviceNetwork.compression.${data.network.dataCompressAlgo}`
                ),
              })}
            />
          </div>
          <Select
            disabled={!canManage || !data.supported.compression}
            items={[
              { value: "none", label: t("deviceNetwork.compression.none") },
              { value: "zstd", label: t("deviceNetwork.compression.zstd") },
            ]}
            onValueChange={(value) =>
              value && updateSetting("dataCompressAlgo", value as CompressionAlgo)
            }
            value={current.settings.dataCompressAlgo}
          >
            <SelectTrigger aria-label={t("deviceNetwork.fields.compression")} className="w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">{t("deviceNetwork.compression.none")}</SelectItem>
              <SelectItem value="zstd">{t("deviceNetwork.compression.zstd")}</SelectItem>
            </SelectContent>
          </Select>
        </Row>
        {!data.supported.compression ? (
          <Row>
            <span className="flex-1 text-[13px] text-fg-3">
              {missing("compression") ?? t("deviceNetwork.compressionUnsupported")}
            </span>
          </Row>
        ) : null}
        {toggle(
          "noTun",
          t("deviceNetwork.fields.noTun"),
          t("deviceNetwork.details.noTun")
        )}
        {toggle(
          "proxyForwardBySystem",
          t("deviceNetwork.fields.proxyForwardBySystem"),
          t("deviceNetwork.details.proxyForwardBySystem")
        )}
      </Section>

      <Section title={t("deviceNetwork.groups.forwards")}>
        {missing("portForwards") ? (
          <Row>
            <span className="flex-1 text-[13px] text-warn">
              {missing("portForwards")}
            </span>
          </Row>
        ) : null}
        {current.portForwards.length === 0 ? (
          <Row>
            <span className="flex-1 text-[13px] text-fg-3">
              {t("common.empty")}
            </span>
          </Row>
        ) : (
          current.portForwards.map((forward, index) => (
            <Row key={`${forward.proto}-${forward.bindPort}-${index}`}>
              <span className="min-w-0 flex-1 font-mono text-[13px] break-all">
                {formatPortForward(forward)}
              </span>
              {forward.label ? (
                <span className="text-[13px] text-fg-3">{forward.label}</span>
              ) : null}
              {canManage ? (
                <button
                  className="flex-none text-[13px] text-err hover:underline"
                  onClick={() =>
                    replace({
                      ...current,
                      portForwards: current.portForwards.filter(
                        (_, position) => position !== index
                      ),
                    })
                  }
                  type="button"
                >
                  {t("deviceNetwork.removeForward")}
                </button>
              ) : null}
            </Row>
          ))
        )}
        {canManage && !missing("portForwards") ? (
          <Row>
            <button
              className="text-[13px] font-medium text-brand-text hover:underline"
              onClick={() => setForwardOpen(true)}
              type="button"
            >
              + {t("deviceNetwork.addForward")}
            </button>
          </Row>
        ) : null}
      </Section>

      <Section title={t("deviceNetwork.groups.proxy")}>
        <Row>
          <div className="min-w-0 flex-1">
            <div>{t("deviceNetwork.fields.socks5")}</div>
            {missing("socks5") ? (
              <p className="text-[13px] text-warn">{missing("socks5")}</p>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            {current.socks5.enabled ? (
              <Input
                aria-label={t("deviceNetwork.fields.socksPort")}
                className="w-24 font-mono"
                disabled={!canManage}
                inputMode="numeric"
                max={65535}
                min={1}
                onChange={(event) => {
                  const value = event.target.value
                  setSocksText({ base: savedKey, value })
                  const parsed = Number(value)
                  replace({
                    ...current,
                    socks5: {
                      enabled: true,
                      port:
                        Number.isInteger(parsed) && parsed >= 1 && parsed <= 65535
                          ? parsed
                          : current.socks5.port,
                    },
                  })
                }}
                type="number"
                value={socksValue}
              />
            ) : null}
            <Switch
              aria-label={t("deviceNetwork.fields.socks5")}
              checked={current.socks5.enabled}
              disabled={
                !canManage ||
                (missing("socks5") !== null && !current.socks5.enabled)
              }
              onCheckedChange={(checked) =>
                replace({
                  ...current,
                  socks5: {
                    enabled: checked,
                    port: checked ? current.socks5.port : null,
                  },
                })
              }
            />
          </div>
        </Row>
      </Section>

      {canManage ? (
        <div className="flex flex-col gap-3 rounded-xl bg-card p-4 shadow-sm ring-1 ring-line sm:flex-row sm:flex-wrap sm:items-center">
          <span className="flex-none text-sm font-medium">
            {changes === 0
              ? t("deviceNetwork.noChanges")
              : t("deviceNetwork.changes", { count: changes })}
          </span>
          <Input
            aria-label={t("deviceNetwork.comment")}
            className="min-w-0 flex-1"
            maxLength={500}
            onChange={(event) => setNote(event.target.value)}
            placeholder={t("deviceNetwork.commentPlaceholder")}
            value={note}
          />
          <div className="flex flex-none gap-2">
            <Button
              disabled={changes === 0 || update.isPending}
              onClick={() => {
                replace(saved)
                setMtuText({ base: savedKey, value: String(saved.settings.mtu) })
                setSocksText({
                  base: savedKey,
                  value: saved.socks5.port === null ? "" : String(saved.socks5.port),
                })
                setNote("")
              }}
              type="button"
              variant="outline"
            >
              {t("common.undo")}
            </Button>
            <Button
              disabled={changes === 0 || invalid !== null || update.isPending}
              onClick={save}
              type="button"
            >
              {update.isPending
                ? t("common.loading")
                : t("deviceNetwork.saveAndApply")}
            </Button>
          </div>
          {invalid ? (
            <p className="w-full text-[13px] text-err">
              {t(`deviceNetwork.errors.${invalid}`)}
            </p>
          ) : null}
        </div>
      ) : null}

      <AddForwardDialog
        onAdd={(forward) => {
          replace({ ...current, portForwards: [...current.portForwards, forward] })
          setForwardOpen(false)
        }}
        onOpenChange={setForwardOpen}
        open={forwardOpen}
      />
    </div>
  )
}

function Section({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="px-1 text-[13px] font-semibold text-fg-3">{title}</h2>
      <div className="overflow-hidden rounded-xl bg-card shadow-sm ring-1 ring-line">
        {children}
      </div>
    </section>
  )
}

function Row({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-3 border-t border-line text-sm px-4 py-3 first:border-t-0 sm:px-5",
        className
      )}
    >
      {children}
    </div>
  )
}

function Status({
  changed,
  value,
  onReset,
}: {
  changed: boolean
  value: string
  onReset: () => void
}) {
  const { t } = useTranslation()
  if (!changed) {
    return <p className="text-[13px] text-fg-3">{value}</p>
  }
  return (
    <p className="text-[13px] text-fg-3">
      {t("deviceNetwork.changedForDevice")}
      {" · "}
      <button className="text-brand-text hover:underline" onClick={onReset} type="button">
        {t("deviceNetwork.sameAsNetwork")}
      </button>
    </p>
  )
}

function isIpv4Address(value: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(value.trim()) &&
    value
      .trim()
      .split(".")
      .every((part) => Number(part) >= 0 && Number(part) <= 255)
}

function AddForwardDialog({
  open,
  onOpenChange,
  onAdd,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onAdd: (forward: PortForwardValue) => void
}) {
  const { t } = useTranslation()
  const [proto, setProto] = useState<"tcp" | "udp">("tcp")
  const [localPort, setLocalPort] = useState("")
  const [targetIp, setTargetIp] = useState("")
  const [targetPort, setTargetPort] = useState("")
  const [label, setLabel] = useState("")
  const local = Number(localPort)
  const target = Number(targetPort)
  const localPortInvalid =
    localPort !== "" &&
    !(Number.isInteger(local) && local >= 1 && local <= 65535)
  const targetPortInvalid =
    targetPort !== "" &&
    !(Number.isInteger(target) && target >= 1 && target <= 65535)
  const targetIpInvalid = targetIp !== "" && !isIpv4Address(targetIp)
  const valid =
    localPort !== "" &&
    targetPort !== "" &&
    !localPortInvalid &&
    !targetPortInvalid &&
    !targetIpInvalid

  return (
    <Dialog
      onOpenChange={(next) => {
        if (!next) {
          setProto("tcp")
          setLocalPort("")
          setTargetIp("")
          setTargetPort("")
          setLabel("")
        }
        onOpenChange(next)
      }}
      open={open}
    >
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{t("deviceNetwork.addForward")}</DialogTitle>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3 py-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium">{t("deviceNetwork.forward.proto")}</span>
            <Select
              items={[
                { value: "tcp", label: "TCP" },
                { value: "udp", label: "UDP" },
              ]}
              onValueChange={(value) => value && setProto(value as "tcp" | "udp")}
              value={proto}
            >
              <SelectTrigger aria-label={t("deviceNetwork.forward.proto")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="tcp">TCP</SelectItem>
                <SelectItem value="udp">UDP</SelectItem>
              </SelectContent>
            </Select>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium">{t("deviceNetwork.forward.localPort")}</span>
            <Input
              aria-describedby={
                localPortInvalid ? "forward-local-port-error" : undefined
              }
              aria-invalid={localPortInvalid}
              inputMode="numeric"
              max={65535}
              min={1}
              onChange={(event) => setLocalPort(event.target.value)}
              type="number"
              value={localPort}
            />
            {localPortInvalid ? (
              <span className="text-xs text-err" id="forward-local-port-error">
                {t("deviceNetwork.forward.invalidPort")}
              </span>
            ) : null}
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium">{t("deviceNetwork.forward.targetIp")}</span>
            <Input
              aria-describedby={
                targetIpInvalid ? "forward-target-ip-error" : undefined
              }
              aria-invalid={targetIpInvalid}
              onChange={(event) => setTargetIp(event.target.value)}
              placeholder="192.168.1.10"
              value={targetIp}
            />
            {targetIpInvalid ? (
              <span className="text-xs text-err" id="forward-target-ip-error">
                {t("deviceNetwork.forward.invalidAddress")}
              </span>
            ) : null}
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium">{t("deviceNetwork.forward.targetPort")}</span>
            <Input
              aria-describedby={
                targetPortInvalid ? "forward-target-port-error" : undefined
              }
              aria-invalid={targetPortInvalid}
              inputMode="numeric"
              max={65535}
              min={1}
              onChange={(event) => setTargetPort(event.target.value)}
              type="number"
              value={targetPort}
            />
            {targetPortInvalid ? (
              <span className="text-xs text-err" id="forward-target-port-error">
                {t("deviceNetwork.forward.invalidPort")}
              </span>
            ) : null}
          </label>
          <label className="col-span-2 flex flex-col gap-1.5">
            <span className="text-[13px] font-medium">{t("deviceNetwork.forward.label")}</span>
            <Input
              maxLength={80}
              onChange={(event) => setLabel(event.target.value)}
              value={label}
            />
          </label>
        </div>
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)} type="button" variant="outline">
            {t("common.cancel")}
          </Button>
          <Button
            disabled={!valid}
            onClick={() =>
              onAdd({
                proto,
                bindIp: "0.0.0.0",
                bindPort: local,
                dstIp: targetIp.trim(),
                dstPort: target,
                label: label.trim() || null,
              })
            }
            type="button"
          >
            {t("deviceNetwork.forward.add")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
