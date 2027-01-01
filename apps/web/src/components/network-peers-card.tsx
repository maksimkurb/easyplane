import { useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { useQueryClient } from "@tanstack/react-query"
import {
  GlobeIcon,
  Link2Icon,
  PlusIcon,
  RouterIcon,
  Trash2Icon,
} from "lucide-react"
import { Link } from "wouter"
import { toast } from "sonner"

import {
  getGetNetworkQueryKey,
  getListDevicesQueryKey,
  getListNetworkPeersQueryKey,
  useCreateNetworkPeer,
  useDeleteNetworkPeer,
  useLinkNetworkPeer,
  useListDevices,
  useListNetworkPeers,
  useUpdateDeviceHub,
} from "@/api/generated/easyplane"
import type { ListNetworkPeers200PeersItem } from "@/api/generated/model"
import { useAuth } from "@/auth/auth-context"
import { ConfirmDialog } from "@/components/device/confirm-dialog"
import { InsetButtonRow, InsetSection } from "@/components/device/device-inset"
import { SettingLine } from "@/components/network/settings-layout"
import { LoadError } from "@/components/shared/load-error"
import { OptionSelect } from "@/components/shared/option-select"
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
import { deviceDisplayName } from "@/lib/device-status"
import { errorText } from "@/lib/error-text"

/**
 * Meeting points: where the devices of a network find each other. An entry is
 * either one of the network's own devices or the address of another EasyTier
 * node. An address that matches a known device is offered as that device.
 */
export function NetworkPeersCard({
  networkId,
  children,
}: {
  networkId: string
  /** More meeting points, shown between the list and "Add". */
  children?: ReactNode
}) {
  const { t } = useTranslation()
  const { isAdmin } = useAuth()
  const queryClient = useQueryClient()
  const peersQuery = useListNetworkPeers(networkId)
  const devicesQuery = useListDevices({ networkId })
  const [addOpen, setAddOpen] = useState(false)
  const [url, setUrl] = useState("")
  const [deviceId, setDeviceId] = useState("")
  const [linking, setLinking] = useState<ListNetworkPeers200PeersItem | null>(null)
  const [linkTarget, setLinkTarget] = useState("")
  const [removing, setRemoving] = useState<ListNetworkPeers200PeersItem | null>(null)

  const options = (done: string, close: () => void) => ({
    mutation: {
      onSuccess: async () => {
        close()
        toast.success(t(done))
        await Promise.all([
          queryClient.invalidateQueries({
            queryKey: getListNetworkPeersQueryKey(networkId),
          }),
          queryClient.invalidateQueries({ queryKey: getListDevicesQueryKey() }),
          queryClient.invalidateQueries({
            queryKey: getGetNetworkQueryKey(networkId),
          }),
        ])
      },
      onError: (error: unknown) => {
        toast.error(errorText(t, error))
      },
    },
  })
  const closeAdd = () => {
    setAddOpen(false)
    setUrl("")
    setDeviceId("")
  }
  const createPeer = useCreateNetworkPeer(options("networks.peers.added", closeAdd))
  const updateHub = useUpdateDeviceHub(options("networks.peers.added", closeAdd))
  const deletePeer = useDeleteNetworkPeer(
    options("networks.peers.removed", () => setRemoving(null))
  )
  const linkPeer = useLinkNetworkPeer(
    options("networks.peers.linked", () => setLinking(null))
  )
  const busy =
    createPeer.isPending ||
    updateHub.isPending ||
    deletePeer.isPending ||
    linkPeer.isPending

  const peers = peersQuery.data?.data.peers ?? []
  const devices = (devicesQuery.data?.data ?? []).filter(
    (device) => device.state === "approved"
  )
  const used = new Set(
    peers.flatMap((peer) => (peer.kind === "device" ? (peer.deviceId ?? []) : []))
  )
  const deviceOptions = (list: typeof devices) =>
    list.map((device) => ({ value: device.id, label: deviceDisplayName(device) }))
  const peerName = (peer: ListNetworkPeers200PeersItem) =>
    peer.kind === "device"
      ? peer.deviceDnsName || peer.deviceHostname || t("common.none")
      : (peer.url ?? "")

  return (
    <InsetSection title={t("networkUi.meeting.title")}>
      {peersQuery.isError ? (
        <LoadError
          onRetry={() => void peersQuery.refetch()}
          pending={peersQuery.isFetching}
        />
      ) : null}
      {peers.map((peer) => {
        const remove = isAdmin ? (
          <Button
            aria-label={t("networkUi.meeting.remove", { name: peerName(peer) })}
            className="flex-none"
            disabled={busy}
            onClick={() => setRemoving(peer)}
            size="icon-sm"
            type="button"
            variant="ghost"
          >
            <Trash2Icon />
          </Button>
        ) : null
        if (peer.kind === "device") {
          const device = devices.find((entry) => entry.id === peer.deviceId)
          return (
            <SettingLine
              detail={
                peer.endpoints.length === 0 ? (
                  <span className="text-warn">
                    {t("networkUi.meeting.noAddress")}
                  </span>
                ) : (device?.publicIps?.length ?? 0) > 0 ? (
                  t("networkUi.meeting.reachable")
                ) : (
                  t("networkUi.meeting.hasAddress")
                )
              }
              icon={<RouterIcon aria-hidden="true" />}
              key={peer.id}
              title={
                <Link className="hover:underline" href={`/devices/${peer.deviceId}`}>
                  {peerName(peer)}
                </Link>
              }
            >
              {remove}
            </SettingLine>
          )
        }
        return (
          <SettingLine
            detail={
              peer.suggestedDeviceId
                ? t("networks.peers.suggestion", {
                    name: peer.suggestedDeviceHostname ?? "",
                  })
                : t("networkUi.meeting.external")
            }
            icon={<GlobeIcon aria-hidden="true" />}
            key={peer.id}
            title={<span className="break-all">{peer.url}</span>}
          >
            {isAdmin ? (
              <Button
                aria-label={t("networks.peers.linkTo")}
                className="flex-none"
                disabled={busy}
                onClick={() => {
                  setLinkTarget(peer.suggestedDeviceId ?? "")
                  setLinking(peer)
                }}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <Link2Icon />
              </Button>
            ) : null}
            {remove}
          </SettingLine>
        )
      })}
      {children}
      {isAdmin ? (
        <InsetButtonRow className="min-h-14" onClick={() => setAddOpen(true)}>
          <PlusIcon aria-hidden="true" className="size-4 flex-none" />
          <span className="flex-1 text-[13.5px] font-medium">
            {t("networkUi.meeting.add")}
          </span>
        </InsetButtonRow>
      ) : null}

      <Dialog
        onOpenChange={(open) => (open ? setAddOpen(true) : closeAdd())}
        open={addOpen}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>{t("networkUi.meeting.add")}</DialogTitle>
            <DialogDescription>{t("networkUi.meeting.addHint")}</DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col gap-4"
            id="add-meeting-point"
            onSubmit={(event) => {
              event.preventDefault()
              if (deviceId) {
                updateHub.mutate({ deviceId, data: { isHub: true } })
              } else if (url.trim()) {
                createPeer.mutate({ networkId, data: { url: url.trim() } })
              }
            }}
          >
            <div className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium">
                {t("networks.peers.device")}
              </span>
              <OptionSelect
                aria-label={t("networks.peers.device")}
                empty={t("networks.peers.noDevices")}
                onValueChange={(value) => {
                  setDeviceId(value)
                  setUrl("")
                }}
                options={deviceOptions(devices.filter((device) => !used.has(device.id)))}
                placeholder={t("networkUi.meeting.choose")}
                value={deviceId}
              />
            </div>
            <label className="flex flex-col gap-1.5 text-[13px] font-medium">
              {t("networkUi.meeting.orAddress")}
              <Input
                className="font-mono"
                onChange={(event) => {
                  setUrl(event.target.value)
                  setDeviceId("")
                }}
                placeholder="tcp://hub.example.com:11010"
                value={url}
              />
            </label>
          </form>
          <DialogFooter>
            <Button onClick={closeAdd} type="button" variant="outline">
              {t("common.cancel")}
            </Button>
            <Button
              disabled={busy || (!deviceId && !url.trim())}
              form="add-meeting-point"
              type="submit"
            >
              {t("common.add")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        onOpenChange={(open) => (open ? undefined : setLinking(null))}
        open={linking !== null}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>{t("networks.peers.linkTo")}</DialogTitle>
            <DialogDescription>{t("networkUi.meeting.linkHint")}</DialogDescription>
          </DialogHeader>
          <OptionSelect
            aria-label={t("networks.peers.device")}
            empty={t("networks.peers.noLinkDevices")}
            onValueChange={setLinkTarget}
            options={deviceOptions(devices)}
            placeholder={t("networkUi.meeting.choose")}
            value={linkTarget}
          />
          <DialogFooter>
            <Button onClick={() => setLinking(null)} type="button" variant="outline">
              {t("common.cancel")}
            </Button>
            <Button
              disabled={busy || !linkTarget}
              onClick={() =>
                linking &&
                linkPeer.mutate({
                  networkId,
                  peerId: linking.id,
                  data: { deviceId: linkTarget },
                })
              }
              type="button"
            >
              {t("networkUi.meeting.link")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        confirmLabel={t("common.remove")}
        description={t("networkUi.meeting.removeBody")}
        destructive
        onConfirm={() =>
          removing && deletePeer.mutate({ networkId, peerId: removing.id })
        }
        onOpenChange={(open) => (open ? undefined : setRemoving(null))}
        open={removing !== null}
        pending={deletePeer.isPending}
        title={t("networkUi.meeting.removeTitle", {
          name: removing ? peerName(removing) : "",
        })}
      />
    </InsetSection>
  )
}
