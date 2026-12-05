import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Link, useLocation } from "wouter"
import {
  DownloadIcon,
  FileUpIcon,
  MonitorSmartphoneIcon,
  MoreHorizontalIcon,
  PlusIcon,
  RouteIcon,
  SettingsIcon,
  ShieldCheckIcon,
  Trash2Icon,
  WaypointsIcon,
} from "lucide-react"
import { toast } from "sonner"

import { exportNetworkConfig } from "@/api/generated/easyplane"
import type { GetNetwork200 } from "@/api/generated/model"
import { useAuth } from "@/auth/auth-context"
import { CopyInline } from "@/components/shared/copy-inline"
import { PageContainer } from "@/components/layout/page-container"
import { Button } from "@/components/ui/button"
import { Chip, Dot } from "@/components/ui/chip"
import { Skeleton } from "@/components/ui/skeleton"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { downloadTextFile } from "@/lib/download"

export type NetworkTab = "devices" | "routes" | "map" | "access" | "settings"

const TABS: {
  id: NetworkTab
  labelKey: string
  /** Shown above the label on phones, where the five tabs share one row. */
  icon: typeof RouteIcon
  path: (id: string) => string
}[] = [
  {
    id: "devices",
    labelKey: "network.tabs.devices",
    icon: MonitorSmartphoneIcon,
    path: (id) => `/networks/${id}`,
  },
  {
    id: "routes",
    labelKey: "network.tabs.routes",
    icon: RouteIcon,
    path: (id) => `/networks/${id}/routes`,
  },
  {
    id: "map",
    labelKey: "network.tabs.map",
    icon: WaypointsIcon,
    path: (id) => `/networks/${id}/map`,
  },
  {
    id: "access",
    labelKey: "network.tabs.access",
    icon: ShieldCheckIcon,
    path: (id) => `/networks/${id}/access`,
  },
  {
    id: "settings",
    labelKey: "network.tabs.settings",
    icon: SettingsIcon,
    path: (id) => `/networks/${id}/settings`,
  },
]

/**
 * The network header: name, copyable EasyTier name, CIDR, online count, one
 * primary action (Add device) and the four sections as tabs. The tabs are
 * links so every section has a URL and the back button works.
 */
export function NetworkHero({
  network,
  active,
  online,
  total,
  waiting,
  deviceCount,
  devicesLoading = false,
  devicesFailed = false,
  onAddDevice,
}: {
  network: GetNetwork200
  active: NetworkTab
  online: number
  total: number
  waiting: number
  deviceCount: number
  /** While the device list loads, counts show a placeholder instead of 0. */
  devicesLoading?: boolean
  /** The device list failed to load: show no counts rather than zeros. */
  devicesFailed?: boolean
  onAddDevice: () => void
}) {
  const { t } = useTranslation()
  const { canManage, isAdmin } = useAuth()
  const [, navigate] = useLocation()
  const [exporting, setExporting] = useState(false)

  const copy = (value: string, message: string) => {
    void navigator.clipboard
      .writeText(value)
      .then(() => toast.success(message))
      .catch(() => toast.error(t("common.copyFailed")))
  }

  const exportConfig = async () => {
    setExporting(true)
    try {
      const response = await exportNetworkConfig(network.id, { format: "toml" })
      downloadTextFile(
        `${network.networkName}.toml`,
        response.data.content,
        "application/toml;charset=utf-8"
      )
      toast.success(t("networks.actions.exported"))
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : t("networks.actions.exportFailed")
      )
    } finally {
      setExporting(false)
    }
  }

  const openDangerZone = () => {
    navigate(`/networks/${network.id}/settings?danger=1`)
    window.setTimeout(() => {
      window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" })
    }, 150)
  }

  return (
    <section className="border-b border-line bg-card">
      <PageContainer className="pt-6 sm:pt-7">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3 sm:flex-nowrap">
          <div className="min-w-0 flex-1">
            <h1
              className="truncate text-[22px] leading-7 font-semibold tracking-[-0.018em] sm:text-2xl sm:leading-8"
              id="page-title"
            >
              {network.name}
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-fg-3">
              {network.networkName !== network.name ? (
                <CopyInline
                  label={t("network.copyName", { name: network.networkName })}
                  value={network.networkName}
                />
              ) : null}
              <span className="font-mono text-xs whitespace-nowrap">
                {network.ipv4Cidr}
              </span>
              {devicesFailed ? null : devicesLoading ? (
                <Skeleton className="h-4 w-24" />
              ) : (
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <Dot online={online > 0} />
                  {t("networks.onlineOf", { online, total })}
                </span>
              )}
            </div>
          </div>

          <div className="flex w-full gap-2 sm:w-auto sm:flex-none">
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    aria-label={t("network.actions")}
                    className="flex-none"
                    size="icon"
                    variant="outline"
                  />
                }
              >
                <MoreHorizontalIcon className="size-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuItem
                  onClick={() =>
                    copy(network.networkName, t("network.nameCopied"))
                  }
                >
                  {t("network.copyNameAction")}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() =>
                    copy(network.ipv4Cidr, t("network.cidrCopied"))
                  }
                >
                  {t("network.copyCidr")}
                </DropdownMenuItem>
                {isAdmin ? (
                  <>
                    <MenuSeparator />
                    <DropdownMenuItem
                      disabled={exporting}
                      onClick={() => void exportConfig()}
                    >
                      <DownloadIcon />
                      {t("networks.actions.export")}
                    </DropdownMenuItem>
                    <DropdownMenuItem render={<Link href="/networks/import" />}>
                      <FileUpIcon />
                      {t("networks.actions.import")}
                    </DropdownMenuItem>
                    <MenuSeparator />
                    <DropdownMenuItem destructive onClick={openDangerZone}>
                      <Trash2Icon />
                      {t("networks.actions.delete")}
                    </DropdownMenuItem>
                  </>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
            {canManage ? (
              <Button
                className="flex-1 justify-center sm:flex-none"
                onClick={onAddDevice}
              >
                <PlusIcon className="size-4" />
                {t("network.addDevice")}
              </Button>
            ) : null}
          </div>
        </div>

        <nav
          aria-label={t("network.tabs.label")}
          className="-mx-2 mt-3 grid grid-cols-5 sm:mx-0 sm:mt-5 sm:flex sm:gap-1"
        >
          {TABS.map((tab) => {
            const current = tab.id === active
            return (
              <Link
                aria-current={current ? "page" : undefined}
                className={`relative flex h-14 min-w-0 flex-col items-center justify-center gap-1 border-b-2 text-[11px] font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none sm:h-11 sm:flex-none sm:flex-row sm:gap-2 sm:px-3 sm:text-base ${
                  current
                    ? "border-foreground text-foreground"
                    : "border-transparent text-fg-3 hover:text-foreground"
                }`}
                href={tab.path(network.id)}
                key={tab.id}
              >
                <tab.icon aria-hidden="true" className="size-[18px] sm:hidden" />
                {t(tab.labelKey)}
                {tab.id === "devices" && !devicesFailed ? (
                  devicesLoading ? (
                    <Skeleton className="h-5 w-6 rounded-[10px] max-sm:hidden" />
                  ) : waiting > 0 ? (
                    <Chip
                      className="max-sm:absolute max-sm:top-1 max-sm:left-1/2 max-sm:ml-1.5 max-sm:h-4 max-sm:min-w-4 max-sm:justify-center max-sm:px-1 max-sm:text-[10px]"
                      variant="warn"
                    >
                      {/* Phones show the number; the words stay readable. */}
                      <span className="max-sm:sr-only">
                        {t("network.waiting", { count: waiting })}
                      </span>
                      <span aria-hidden="true" className="sm:hidden">
                        {waiting}
                      </span>
                    </Chip>
                  ) : (
                    <span className="inline-grid h-5 min-w-5 place-items-center rounded-[10px] bg-surface-2 px-1.5 text-xs font-medium text-fg-2 max-sm:hidden">
                      {deviceCount}
                    </span>
                  )
                ) : null}
              </Link>
            )
          })}
        </nav>
      </PageContainer>
    </section>
  )
}

function MenuSeparator() {
  return <div aria-hidden="true" className="-mx-1.5 my-1.5 h-px bg-line" />
}
