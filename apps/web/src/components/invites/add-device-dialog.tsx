import { useEffect, useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { QRCodeSVG } from "qrcode.react"
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ContainerIcon,
  LaptopIcon,
  LinkIcon,
  MonitorIcon,
  RouterIcon,
  SmartphoneIcon,
  SquareTerminalIcon,
  TerminalIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { toast } from "sonner"
import { useQueryClient } from "@tanstack/react-query"

import {
  getGetNetworkQueryKey,
  getListDevicesQueryKey,
  getListInvitesQueryKey,
  getListNetworksQueryKey,
  useApproveDevice,
  useBlockDevice,
  useCreateInvite,
  useListUsers,
  useSetDeviceOwner,
} from "@/api/generated/easyplane"
import type {
  CreateInvite201,
  GetNetwork200,
  ListDevices200Item,
} from "@/api/generated/model"
import { useAuth } from "@/auth/auth-context"
import { CopyButton } from "@/components/copy-button"
import { DeviceIcon } from "@/components/device/device-icon"
import { InsetButtonRow } from "@/components/device/device-inset"
import { AddPhonePanel } from "@/components/invites/add-phone-panel"
import { SettingLine } from "@/components/network/settings-layout"
import { LinkButton } from "@/components/shared/link-button"
import { OptionSelect } from "@/components/shared/option-select"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Segmented } from "@/components/ui/segmented"
import { shortVersion } from "@/lib/client-version"
import { deviceOsSummary } from "@/lib/device-presentation"
import { deviceDisplayName } from "@/lib/device-status"
import { errorText } from "@/lib/error-text"
import { buildInviteUrl, connectCommands } from "@/lib/invite-command"

const MAIN = [
  { id: "windows", icon: MonitorIcon },
  { id: "mac", icon: LaptopIcon },
  { id: "linux", icon: SquareTerminalIcon },
  { id: "openwrt", icon: RouterIcon },
  { id: "android", icon: SmartphoneIcon },
  { id: "iphone", icon: SmartphoneIcon },
] as const

const OTHER = [
  { id: "docker", icon: ContainerIcon },
  { id: "command", icon: TerminalIcon },
  { id: "link", icon: LinkIcon },
] as const

type Kind = (typeof MAIN)[number]["id"] | (typeof OTHER)[number]["id"]
/** Where the window opens: the question, or straight at the QR phone. */
export type AddDeviceStart = "pick" | "iphone"

type Uses = "1" | "5" | "unlimited" | "custom"
type Expiry = "1d" | "7d" | "never" | "custom"

const MAX_EXPIRY_HOURS = 8760
const MAX_USES = 10000
/** How long to wait before suggesting what may have gone wrong. */
const HELP_AFTER_MS = 60_000
const RELEASES = "https://github.com/EasyTier/EasyTier/releases/latest"
const OPENWRT_RELEASES =
  "https://github.com/EasyTier/luci-app-easytier/releases/latest"

function localDateTimeValue(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function hoursFromLocal(value: string): number {
  return Math.ceil((Date.parse(value) - Date.now()) / 3_600_000)
}

/**
 * One window from "what are we adding" to "done": the instruction for that
 * system, the wait, the question whether the new device is yours, and what to
 * do next. A device is never let in without the question, one-time links
 * included; if the window is closed, it waits in "Waiting for a decision".
 *
 * The link's token lives only in this window. The parent mounts it when it
 * opens, so nothing is left over from the last time.
 */
export function AddDeviceDialog({
  network,
  devices,
  start = "pick",
  onClose,
}: {
  network: GetNetwork200
  /** The live device list of this network. */
  devices: ListDevices200Item[]
  start?: AddDeviceStart
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const { config } = useAuth()
  const queryClient = useQueryClient()
  const credentialsMode = network.access.mode === "credentials"

  const [kind, setKind] = useState<Kind | null>(start === "pick" ? null : start)
  const [moreOpen, setMoreOpen] = useState(false)
  const [optionsOpen, setOptionsOpen] = useState(false)
  const [label, setLabel] = useState("")
  const [uses, setUses] = useState<Uses>("1")
  const [customUses, setCustomUses] = useState("25")
  const [expiry, setExpiry] = useState<Expiry>("7d")
  const [customExpiry, setCustomExpiry] = useState(() =>
    localDateTimeValue(new Date(Date.now() + 7 * 86_400_000))
  )
  const [role, setRole] = useState<"anchor" | "member">(
    credentialsMode && network.access.anchors === 0 ? "anchor" : "member"
  )
  const [created, setCreated] = useState<CreateInvite201 | null>(null)
  /** The device this window has an answer for; its result stays on screen. */
  const [answeredId, setAnsweredId] = useState<string | null>(null)
  /** Devices of a shared link that are already dealt with. */
  const [doneIds, setDoneIds] = useState<string[]>([])

  const maxUses =
    uses === "unlimited" ? null : Number(uses === "custom" ? customUses : uses)
  const usesInvalid =
    maxUses !== null &&
    (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > MAX_USES)
  const expiresInHours =
    expiry === "never"
      ? null
      : expiry === "1d"
        ? 24
        : expiry === "7d"
          ? 168
          : hoursFromLocal(customExpiry)
  const expiryInvalid =
    expiresInHours !== null &&
    !(expiresInHours >= 1 && expiresInHours <= MAX_EXPIRY_HOURS)

  const createInvite = useCreateInvite({
    mutation: {
      onSuccess: (response) => {
        setCreated(response.data)
        void queryClient.invalidateQueries({
          queryKey: getListInvitesQueryKey(network.id),
        })
      },
      onError: (error) => {
        setKind(null)
        toast.error(errorText(t, error))
      },
    },
  })

  const pick = (next: Kind) => {
    setKind(next)
    // One link per visit: going back to choose another system keeps it.
    if (next === "iphone" || created || createInvite.isPending) return
    createInvite.mutate({
      networkId: network.id,
      data: {
        ...(label.trim() ? { label: label.trim() } : {}),
        maxUses,
        expiresInHours,
        ...(credentialsMode ? { role } : {}),
      },
    })
  }

  const restart = () => {
    setKind(null)
    setCreated(null)
    setAnsweredId(null)
    setDoneIds([])
    setLabel("")
  }

  // The link was created in this window, so every device that carries it
  // arrived just now. The first one without an answer is asked about; if
  // someone else answered first, their answer is shown instead of an error.
  const joined =
    created && kind && kind !== "iphone"
      ? devices.filter(
          (device) =>
            device.inviteId === created.invite.id && !doneIds.includes(device.id)
        )
      : []
  const device =
    joined.find((entry) => entry.id === answeredId) ??
    joined.find((entry) => entry.state === "pending") ??
    joined.at(-1)

  const title = device
    ? device.state === "approved"
      ? t("networkUi.add.acceptedTitle", { name: deviceDisplayName(device) })
      : device.state === "blocked"
        ? t("networkUi.add.declinedTitle")
        : t("networkUi.add.question")
    : kind
      ? t(`networkUi.add.titles.${kind}`)
      : t("networkUi.add.pick")

  // The window changes under the reader: announce the new step.
  const titleRef = useRef<HTMLHeadingElement>(null)
  const firstTitle = useRef(title)
  useEffect(() => {
    if (firstTitle.current === title) return
    firstTitle.current = title
    titleRef.current?.focus()
  }, [title])

  return (
    <Dialog onOpenChange={(open) => (open ? undefined : onClose())} open>
      <DialogContent className="sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle
            className="text-lg outline-none"
            ref={titleRef}
            tabIndex={-1}
          >
            {title}
          </DialogTitle>
        </DialogHeader>

        {device ? (
          <JoinedDevice
            device={device}
            key={device.id}
            network={network}
            onAnswered={() => setAnsweredId(device.id)}
            onClose={onClose}
            onMore={() => {
              // A shared link goes on; a personal one is spent.
              if (created?.invite.maxUses === 1) restart()
              else {
                setDoneIds((ids) => [...ids, device.id])
                setAnsweredId(null)
              }
            }}
            onRestart={restart}
            oneTime={created?.invite.maxUses === 1}
          />
        ) : kind === "iphone" ? (
          <AddPhonePanel
            devices={devices}
            network={network}
            onBack={start === "pick" ? () => setKind(null) : undefined}
            onClose={onClose}
          />
        ) : kind ? (
          <>
            {created ? (
              <Instruction
                base={config?.publicConfigServerUrl ?? window.location.origin}
                kind={kind}
                networkName={network.name}
                onQr={() => setKind("iphone")}
                token={created.token}
              />
            ) : (
              <p className="py-6 text-center text-fg-3">{t("common.loading")}</p>
            )}
            {created ? <Waiting kind={kind} onRestart={restart} /> : null}
            <DialogFooter>
              <Button
                className="sm:mr-auto"
                onClick={() => setKind(null)}
                type="button"
                variant="ghost"
              >
                <ChevronLeftIcon />
                {t("networkUi.add.back")}
              </Button>
              <Button onClick={onClose} type="button" variant="outline">
                {t("common.close")}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {MAIN.map(({ id, icon: Icon }) => (
                <button
                  className="flex min-h-[92px] cursor-pointer flex-col items-center justify-center gap-2.5 rounded-xl border border-line-2 bg-card px-2 text-sm font-medium transition-colors hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-50"
                  disabled={usesInvalid || expiryInvalid}
                  key={id}
                  onClick={() => pick(id)}
                  type="button"
                >
                  <Icon aria-hidden="true" className="size-6" />
                  {t(`networkUi.add.kinds.${id}`)}
                </button>
              ))}
            </div>

            {created ? null : (
              <div>
                <p className="text-[13px] text-fg-3">
                  {t("networkUi.add.linkUses", {
                    count: maxUses ?? 0,
                    context: maxUses === null ? "unlimited" : undefined,
                  })}{" "}
                  {expiry === "never"
                    ? t("networkUi.add.linkForever")
                    : expiry === "custom"
                      ? t("networkUi.add.linkUntil", {
                          date: new Date(customExpiry).toLocaleString(
                            i18n.language,
                            { dateStyle: "medium", timeStyle: "short" }
                          ),
                        })
                      : t("networkUi.add.linkDays", {
                          count: expiry === "1d" ? 1 : 7,
                        })}{" "}
                  <button
                    aria-expanded={optionsOpen}
                    className="cursor-pointer font-medium text-brand-text underline underline-offset-2 max-sm:min-h-11"
                    onClick={() => setOptionsOpen((open) => !open)}
                    type="button"
                  >
                    {t("networkUi.change")}
                  </button>
                </p>
                {optionsOpen ? (
                  <div className="mt-3 flex flex-col gap-4 rounded-xl bg-surface-2 p-4 ring-1 ring-line">
                    <label className="flex flex-col gap-1.5 text-[13px] font-medium">
                      {t("invites.label")}
                      <Input
                        onChange={(event) => setLabel(event.target.value)}
                        placeholder={t("addDevice.labelPlaceholder")}
                        value={label}
                      />
                    </label>
                    <Choice
                      error={usesInvalid ? t("addDevice.customUsesHint") : null}
                      extra={
                        uses === "custom" ? (
                          <Input
                            aria-label={t("addDevice.customUses")}
                            className="w-28"
                            min={1}
                            onChange={(event) => setCustomUses(event.target.value)}
                            type="number"
                            value={customUses}
                          />
                        ) : null
                      }
                      label={t("addDevice.canBeUsed")}
                      onChange={setUses}
                      options={[
                        ["1", "1"],
                        ["5", "5"],
                        ["unlimited", t("addDevice.noLimit")],
                        ["custom", t("addDevice.custom")],
                      ]}
                      value={uses}
                    />
                    <Choice
                      error={
                        expiryInvalid ? t("addDevice.customExpiryHint") : null
                      }
                      extra={
                        expiry === "custom" ? (
                          <Input
                            aria-label={t("addDevice.customExpiry")}
                            onChange={(event) =>
                              setCustomExpiry(event.target.value)
                            }
                            type="datetime-local"
                            value={customExpiry}
                          />
                        ) : null
                      }
                      label={t("addDevice.expires")}
                      onChange={setExpiry}
                      options={[
                        ["1d", t("addDevice.oneDay")],
                        ["7d", t("addDevice.sevenDays")],
                        ["never", t("addDevice.never")],
                        ["custom", t("addDevice.custom")],
                      ]}
                      value={expiry}
                    />
                    {credentialsMode ? (
                      <Choice
                        label={t("access.inviteRole")}
                        onChange={setRole}
                        options={[
                          ["member", t("access.inviteMember")],
                          ["anchor", t("access.inviteAnchor")],
                        ]}
                        value={role}
                      />
                    ) : null}
                  </div>
                ) : null}
              </div>
            )}

            <div className="divide-y divide-line overflow-hidden rounded-xl ring-1 ring-line">
              <InsetButtonRow
                className="min-h-14"
                expanded={moreOpen}
                onClick={() => setMoreOpen((open) => !open)}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] font-medium">
                    {t("networkUi.add.other")}
                  </span>
                  <span className="block text-[13px] text-fg-3">
                    {t("networkUi.add.otherText")}
                  </span>
                </span>
              </InsetButtonRow>
              {moreOpen
                ? OTHER.map(({ id, icon: Icon }) => (
                    <button
                      className="flex min-h-12 w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left text-[13.5px] transition-colors hover:bg-surface-2/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-50 sm:px-5"
                      disabled={usesInvalid || expiryInvalid}
                      key={id}
                      onClick={() => pick(id)}
                      type="button"
                    >
                      <Icon aria-hidden="true" className="size-4 flex-none" />
                      <span className="flex-1">
                        {t(`networkUi.add.kinds.${id}`)}
                      </span>
                      <ChevronRightIcon
                        aria-hidden="true"
                        className="size-4 flex-none text-fg-3"
                      />
                    </button>
                  ))
                : null}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  extra,
  error,
}: {
  label: string
  value: T
  options: Array<[T, string]>
  onChange: (value: T) => void
  extra?: ReactNode
  error?: string | null
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[13px] font-medium">{label}</span>
      <Segmented
        label={label}
        onValueChange={onChange}
        options={options.map(([id, text]) => ({ value: id, label: text }))}
        value={value}
        wrap
      />
      {extra}
      {error ? (
        <span className="text-[13px] text-err" role="alert">
          {error}
        </span>
      ) : null}
    </div>
  )
}

/** A block to copy. Long commands wrap instead of being cut at the edge. */
function Code({ value }: { value: string }) {
  return (
    <div className="mt-2 flex flex-col items-start gap-2">
      <code className="block w-full rounded-lg bg-surface-2 px-3 py-2.5 font-mono text-xs leading-5 break-all ring-1 ring-line">
        {value}
      </code>
      <CopyButton value={value} />
    </div>
  )
}

function ExternalLink({ href, children }: { href: string; children: string }) {
  return (
    <a
      className="font-medium text-brand-text underline underline-offset-2"
      href={href}
      rel="noreferrer"
      target="_blank"
    >
      {children}
    </a>
  )
}

/** What to do on the device. Only the steps its system needs. */
function Instruction({
  kind,
  base,
  token,
  networkName,
  onQr,
}: {
  kind: Exclude<Kind, "iphone">
  base: string
  token: string
  networkName: string
  onQr: () => void
}) {
  const { t } = useTranslation()
  const url = buildInviteUrl(base, token)
  const commands = connectCommands(window.location.origin, url)
  const text = (key: string) => t(`networkUi.add.steps.${key}`, { network: networkName })

  const steps: Record<typeof kind, ReactNode[]> = {
    linux: [
      <>
        {text("linux")}
        <Code value={commands.script} />
        <p className="mt-2 text-[13px] text-fg-3">{text("scriptDoes")}</p>
      </>,
    ],
    mac: [
      text("macTerminal"),
      <>
        {text("macCommand")}
        <Code value={commands.script} />
        <p className="mt-2 text-[13px] text-fg-3">{text("scriptDoes")}</p>
      </>,
    ],
    windows: [
      text("windowsOpen"),
      <>
        {text("windowsInstall")}
        <Code value={commands.windowsInstall} />
      </>,
      <>
        {text("windowsConnect")}
        <Code value={commands.windowsConnect} />
      </>,
    ],
    openwrt: [
      <>
        {text("openwrtPackage")}{" "}
        <ExternalLink href={OPENWRT_RELEASES}>{text("download")}</ExternalLink>
      </>,
      text("openwrtInstall"),
      <>
        {text("openwrtLink")}
        <Code value={url} />
      </>,
    ],
    android: [
      <>
        {text("androidInstall")}{" "}
        <ExternalLink href={RELEASES}>{text("download")}</ExternalLink>
      </>,
      <>
        {text("androidScan")}
        <span
          aria-label={t("addDevice.qrLabel")}
          className="mt-2 block w-fit rounded-xl bg-white p-3 ring-1 ring-line"
          role="img"
        >
          <QRCodeSVG size={148} value={url} />
        </span>
        <Code value={url} />
      </>,
      text("androidServer"),
      text("androidVpn"),
    ],
    docker: [
      <>
        {text("docker")}
        <Code value={commands.docker} />
      </>,
    ],
    command: [
      <>
        {text("command")}
        <Code value={commands.core} />
      </>,
    ],
    link: [
      <>
        {text("link")}
        <Code value={url} />
      </>,
    ],
  }

  return (
    <div className="flex flex-col gap-4">
      <ol className="flex flex-col gap-4">
        {steps[kind].map((step, index) => (
          <li className="flex items-start gap-3" key={index}>
            {steps[kind].length > 1 ? (
              <span
                aria-hidden="true"
                className="grid size-6 flex-none place-items-center rounded-full bg-surface-2 text-xs font-medium text-fg-2 ring-1 ring-line"
              >
                {index + 1}
              </span>
            ) : null}
            <div className="min-w-0 flex-1 pt-0.5">{step}</div>
          </li>
        ))}
      </ol>
      {kind === "android" ? (
        <Button className="self-start" onClick={onQr} size="sm" variant="outline">
          {t("networkUi.add.androidQr")}
        </Button>
      ) : null}
      {kind === "docker" || kind === "command" || kind === "link" ? null : (
        <p className="text-[13px] text-fg-3">
          {t("networkUi.add.untested", { system: t(`networkUi.add.kinds.${kind}`) })}
        </p>
      )}
      <p className="text-[13px] text-fg-3">{t("networkUi.add.linkOnce")}</p>
    </div>
  )
}

/** The wait, and after a minute the things worth checking. */
function Waiting({
  kind,
  onRestart,
}: {
  kind: Kind
  onRestart: () => void
}) {
  const { t } = useTranslation()
  const [long, setLong] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setLong(true), HELP_AFTER_MS)
    return () => window.clearTimeout(timer)
  }, [])
  return (
    <div
      aria-live="polite"
      className="rounded-xl bg-surface-2 px-4 py-3.5 ring-1 ring-line"
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="mt-1.5 size-2.5 flex-none animate-pulse rounded-full bg-brand motion-reduce:animate-none"
        />
        <div className="min-w-0">
          <p className="font-medium">{t("networkUi.add.waiting")}</p>
          <p className="mt-0.5 text-[13px] text-fg-3">
            {t("networkUi.add.waitingText")}
          </p>
        </div>
      </div>
      {long ? (
        <div className="mt-3 border-t border-line pt-3 text-[13px]">
          <p className="font-medium">{t("networkUi.add.longTitle")}</p>
          <ol className="mt-1.5 list-decimal space-y-1 pl-5 text-fg-2">
            <li>{t("networkUi.add.longDone")}</li>
            <li>
              {t("networkUi.add.longPanel", { host: window.location.host })}
            </li>
            <li>{t("networkUi.add.longClock")}</li>
            {kind === "linux" ? (
              <li>
                {t("networkUi.add.longLog")}{" "}
                <code className="font-mono break-all">
                  sudo journalctl -u easytier -n 50
                </code>
              </li>
            ) : null}
          </ol>
          <Button
            className="mt-3"
            onClick={onRestart}
            size="sm"
            type="button"
            variant="outline"
          >
            {t("networkUi.add.newLink")}
          </Button>
        </div>
      ) : null}
    </div>
  )
}

/** The question about a new device, and the result of the answer. */
function JoinedDevice({
  device,
  network,
  oneTime,
  onAnswered,
  onMore,
  onRestart,
  onClose,
}: {
  device: ListDevices200Item
  network: GetNetwork200
  oneTime: boolean
  onAnswered: () => void
  onMore: () => void
  onRestart: () => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { isAdmin } = useAuth()
  const queryClient = useQueryClient()
  const name = deviceDisplayName(device)
  const mutation = {
    onSuccess: async () => {
      onAnswered()
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: getListDevicesQueryKey() }),
        queryClient.invalidateQueries({ queryKey: getListNetworksQueryKey() }),
        queryClient.invalidateQueries({
          queryKey: getGetNetworkQueryKey(network.id),
        }),
        queryClient.invalidateQueries({
          queryKey: getListInvitesQueryKey(network.id),
        }),
      ])
    },
    onError: (error: unknown) => {
      toast.error(errorText(t, error))
      // The refusal may be news: reload what the question is based on.
      void queryClient.invalidateQueries({ queryKey: getListDevicesQueryKey() })
      void queryClient.invalidateQueries({
        queryKey: getGetNetworkQueryKey(network.id),
      })
    },
  }
  const approve = useApproveDevice({ mutation })
  const block = useBlockDevice({ mutation })
  const users = useListUsers({ query: { enabled: isAdmin } })
  const setOwner = useSetDeviceOwner({
    mutation: {
      onSuccess: () =>
        queryClient.invalidateQueries({ queryKey: getListDevicesQueryKey() }),
      onError: (error) => {
        toast.error(errorText(t, error))
      },
    },
  })
  const busy = approve.isPending || block.isPending

  if (device.state === "blocked") {
    return (
      <>
        <p className="text-pretty text-fg-2">
          {t("networkUi.add.declinedText", { name })}{" "}
          {oneTime ? t("networkUi.add.declinedLink") : ""}{" "}
          {t("networkUi.add.declinedUndo")}
        </p>
        <DialogFooter>
          <Button onClick={onClose} type="button" variant="outline">
            {t("common.close")}
          </Button>
          <Button onClick={onRestart} type="button">
            {t("networkUi.add.newLink")}
          </Button>
        </DialogFooter>
      </>
    )
  }

  if (device.state === "approved") {
    return (
      <>
        <p className="text-fg-2">{t("networkUi.add.acceptedText")}</p>
        <div className="divide-y divide-line overflow-hidden rounded-xl ring-1 ring-line">
          {isAdmin ? (
            <SettingLine stack title={t("networkUi.add.owner")}>
              <OptionSelect
                aria-label={t("networkUi.add.owner")}
                className="sm:w-56"
                disabled={setOwner.isPending}
                onValueChange={(userId) =>
                  setOwner.mutate({ deviceId: device.id, data: { userId } })
                }
                options={(Array.isArray(users.data?.data) ? users.data.data : []).map(
                  (user) => ({
                    value: user.id,
                    label: user.displayName || user.email,
                  })
                )}
                placeholder={t("networkUi.meeting.choose")}
                value={device.ownerUserId ?? ""}
              />
            </SettingLine>
          ) : null}
          <SettingLine
            detail={t("networkUi.add.openDeviceText")}
            stack
            title={t("networkUi.add.openDevice")}
          >
            <LinkButton
              href={`/devices/${device.id}`}
              onClick={onClose}
              size="sm"
              variant="outline"
            >
              {t("networkUi.add.open")}
            </LinkButton>
          </SettingLine>
        </div>
        <DialogFooter>
          <Button onClick={onMore} type="button" variant="outline">
            {t("networkUi.add.more")}
          </Button>
          <Button onClick={onClose} type="button">
            {t("common.done")}
          </Button>
        </DialogFooter>
      </>
    )
  }

  // With the backup path on, the server refuses a device that cannot use it.
  // The panel knows the version already, so it says so before the click.
  const derp = device.capabilities.find((entry) => entry.feature === "derp")
  const held = network.derp.enabled && derp?.status !== "supported"

  return (
    <>
      <div className="divide-y divide-line overflow-hidden rounded-xl ring-1 ring-line">
        <SettingLine
          detail={`${deviceOsSummary(device.os)}. ${t("networkUi.add.justJoined")}`}
          icon={<DeviceIcon hostname={device.hostname} os={device.os} />}
          title={name}
        />
        <SettingLine
          detail={t("networkUi.add.fromText")}
          title={t("networkUi.add.from")}
        >
          <span className="flex-none text-[13px] break-all text-fg-2">
            {device.sourceIp || t("common.none")}
          </span>
        </SettingLine>
        <SettingLine title="EasyTier">
          <span className="flex-none text-[13px] text-fg-2">
            {shortVersion(device.easytierVersion) || t("networkUi.home.versionUnknown")}
          </span>
        </SettingLine>
      </div>
      {held ? (
        <div className="flex items-start gap-3 rounded-xl bg-warn-soft px-4 py-3.5 ring-1 ring-warn-line">
          <TriangleAlertIcon
            aria-hidden="true"
            className="mt-0.5 size-4 flex-none text-warn"
          />
          <div className="min-w-0 text-[13px] text-pretty text-fg-2">
            <p className="text-sm font-medium text-foreground">
              {derp?.status === "unknown"
                ? t("networkUi.home.versionUnknown")
                : t("networkUi.home.outdated")}
            </p>
            {t("networkUi.add.held", { version: derp?.requiredVersion ?? "" })}
          </div>
        </div>
      ) : (
        <p className="text-fg-2">{t("networkUi.add.seesNobody")}</p>
      )}
      <DialogFooter>
        <Button
          disabled={busy}
          onClick={() =>
            block.mutate({
              deviceId: device.id,
              data: { acknowledgeAnchorRisk: device.effectiveRole === "anchor" },
            })
          }
          type="button"
          variant="outline"
        >
          {t("networkUi.add.notMine")}
        </Button>
        {held ? (
          <Button
            nativeButton={false}
            render={<a href={RELEASES} rel="noreferrer" target="_blank" />}
          >
            {t("networkUi.add.newVersion")}
          </Button>
        ) : (
          <Button
            disabled={busy}
            onClick={() => approve.mutate({ deviceId: device.id, data: {} })}
            type="button"
          >
            {t("networkUi.add.accept")}
          </Button>
        )}
      </DialogFooter>
    </>
  )
}
