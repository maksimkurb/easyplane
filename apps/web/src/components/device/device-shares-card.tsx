import { useState } from "react"
import { useTranslation } from "react-i18next"
import { useQueryClient } from "@tanstack/react-query"
import { PlusIcon } from "lucide-react"
import { toast } from "sonner"

import {
  getGetDeviceQueryKey,
  getListDeviceRoutesQueryKey,
  getListDeviceRevisionsQueryKey,
  getListDevicesQueryKey,
  getListNetworkRoutesQueryKey,
  useDecideDeviceRoute,
  useRequestDeviceRoute,
} from "@/api/generated/easyplane"
import type {
  GetDevice200,
  ListDeviceRoutes200Item,
} from "@/api/generated/model"
import { useAuth } from "@/auth/auth-context"
import { InsetRow, InsetSection } from "@/components/device/device-inset"
import { Button } from "@/components/ui/button"
import { Chip } from "@/components/ui/chip"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"

/**
 * What the device gives the mesh: its subnets and an internet exit. Each row
 * has exactly one switch, and a request still waiting for a decision shows the
 * decision instead of a switch that would silently do nothing.
 */
export function DeviceSharesCard({
  device,
  routes,
  className,
}: {
  device: GetDevice200
  routes: ListDeviceRoutes200Item[]
  className?: string
}) {
  const { t } = useTranslation()
  const { canManage, isAdmin } = useAuth()
  const queryClient = useQueryClient()
  const [addOpen, setAddOpen] = useState(false)
  const [cidr, setCidr] = useState("")
  const [note, setNote] = useState("")

  const invalidate = async () => {
    await queryClient.invalidateQueries({
      queryKey: getListDeviceRoutesQueryKey(device.id),
    })
    await queryClient.invalidateQueries({
      queryKey: getListDeviceRevisionsQueryKey(device.id),
    })
    await queryClient.invalidateQueries({
      queryKey: getGetDeviceQueryKey(device.id),
    })
    await queryClient.invalidateQueries({ queryKey: getListDevicesQueryKey() })
    await queryClient.invalidateQueries({
      queryKey: getListNetworkRoutesQueryKey(device.networkId),
    })
  }

  const decide = useDecideDeviceRoute({
    mutation: {
      onSuccess: async () => {
        toast.success(t("routes.decided"))
        await invalidate()
      },
      onError: (error) =>
        toast.error(error instanceof Error ? error.message : t("common.error")),
    },
  })
  const request = useRequestDeviceRoute({
    mutation: {
      onSuccess: async ({ data: route }) => {
        toast.success(
          route.state === "approved"
            ? t("routes.approvedToast", { cidr: route.cidr })
            : t("routes.requested")
        )
        setCidr("")
        setNote("")
        setAddOpen(false)
        await invalidate()
      },
      onError: (error) =>
        toast.error(error instanceof Error ? error.message : t("common.error")),
    },
  })

  const ordered = [...routes].sort((a, b) =>
    a.kind === b.kind ? 0 : a.kind === "exit_node" ? 1 : -1
  )

  const decideRoute = (
    route: ListDeviceRoutes200Item,
    state: "approved" | "rejected"
  ) => decide.mutate({ routeId: route.id, data: { state } })

  return (
    <InsetSection className={className} title={t("redesign.device.share")}>
      {ordered.length === 0 ? (
        <p className="px-4 py-3 text-[13px] text-fg-3 sm:px-5">
          {t("redesign.device.nothingShared")}
        </p>
      ) : null}

      {ordered.map((route) => {
        const exitNode = route.kind === "exit_node"
        const pending = route.state === "pending"
        return (
          <InsetRow key={route.id}>
            <div className="min-w-0 flex-1">
              <p className="text-[13.5px] font-medium break-words">
                {exitNode
                  ? t("redesign.device.exitForOthers")
                  : route.cidr || t("routes.subnet")}
              </p>
              <p className="mt-0.5 text-[13px] break-words text-fg-3">
                {exitNode
                  ? t("redesign.device.exitForOthersVia")
                  : route.note ||
                    (route.source === "device_declared"
                      ? t("routes.declaredByDevice")
                      : t("routes.subnet"))}
                {!exitNode && route.state === "rejected"
                  ? ` · ${t("routes.state.rejected")}`
                  : null}
              </p>
            </div>

            {pending && isAdmin ? (
              <div className="flex flex-none gap-2">
                <Button
                  disabled={decide.isPending}
                  onClick={() => decideRoute(route, "rejected")}
                  size="sm"
                  variant="outline"
                >
                  {t("redesign.device.reject")}
                </Button>
                <Button
                  disabled={decide.isPending}
                  onClick={() => decideRoute(route, "approved")}
                  size="sm"
                >
                  {t("redesign.device.approve")}
                </Button>
              </div>
            ) : pending ? (
              <Chip variant="warn">{t("redesign.status.pending")}</Chip>
            ) : isAdmin ? (
              <Switch
                aria-label={
                  exitNode
                    ? t("redesign.device.exitForOthers")
                    : t("routes.allowFor", {
                        route: route.cidr || t("routes.subnet"),
                      })
                }
                checked={route.state === "approved"}
                disabled={decide.isPending}
                onCheckedChange={(checked) =>
                  decideRoute(route, checked ? "approved" : "rejected")
                }
              />
            ) : (
              <Chip variant={route.state === "approved" ? "ok" : "neutral"}>
                {t(`routes.state.${route.state}`)}
              </Chip>
            )}
          </InsetRow>
        )
      })}

      {canManage ? (
        addOpen ? (
          <form
            className="flex flex-col gap-3 px-4 py-3 sm:px-5"
            onSubmit={(event) => {
              event.preventDefault()
              request.mutate({
                deviceId: device.id,
                data: {
                  kind: "subnet",
                  cidr: cidr.trim(),
                  ...(note.trim() ? { note: note.trim() } : {}),
                },
              })
            }}
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <label className="flex min-w-0 flex-1 flex-col gap-1.5">
                <span className="text-[13px] font-medium">
                  {t("routes.cidr")}
                </span>
                <Input
                  autoFocus
                  className="font-mono"
                  onChange={(event) => setCidr(event.target.value)}
                  placeholder="192.168.50.0/24"
                  required
                  value={cidr}
                />
              </label>
              <label className="flex min-w-0 flex-1 flex-col gap-1.5">
                <span className="text-[13px] font-medium">
                  {t("routes.noteLabel")}
                </span>
                <Input
                  onChange={(event) => setNote(event.target.value)}
                  value={note}
                />
              </label>
            </div>
            <div className="flex gap-2">
              <Button
                disabled={request.isPending || cidr.trim() === ""}
                size="sm"
                type="submit"
              >
                {request.isPending
                  ? t("common.loading")
                  : t("redesign.device.addSubnet")}
              </Button>
              <Button
                onClick={() => setAddOpen(false)}
                size="sm"
                type="button"
                variant="ghost"
              >
                {t("common.cancel")}
              </Button>
            </div>
          </form>
        ) : (
          <button
            className="flex min-h-12 w-full cursor-pointer items-center gap-2 px-4 py-2.5 text-left text-[13.5px] font-medium text-brand-text transition-colors hover:bg-surface-2/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none sm:px-5"
            onClick={() => setAddOpen(true)}
            type="button"
          >
            <PlusIcon aria-hidden="true" className="size-4" />
            {t("redesign.device.addSubnet")}
          </button>
        )
      ) : null}
    </InsetSection>
  )
}
