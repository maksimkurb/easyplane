import { useTranslation } from "react-i18next"
import { Link, useParams } from "wouter"
import { ChevronRightIcon } from "lucide-react"

import { useGetDevice, useGetDeviceNetworkSettings } from "@/api/generated/easyplane"
import { DeviceNetworkForm } from "@/components/device/device-network-form"
import { PageContainer } from "@/components/layout/page-container"
import { LoadError } from "@/components/shared/load-error"
import { NotFound } from "@/components/shared/not-found"
import { Skeleton } from "@/components/ui/skeleton"
import { deviceDisplayName } from "@/lib/device-status"

export function DeviceNetworkPage() {
  const { t } = useTranslation()
  const { id = "" } = useParams<{ id: string }>()
  const deviceQuery = useGetDevice(id)
  const settingsQuery = useGetDeviceNetworkSettings(id, {
    query: { enabled: Boolean(id) },
  })
  const device = deviceQuery.data?.data
  const settings = settingsQuery.data?.data

  if (deviceQuery.isLoading || settingsQuery.isLoading) {
    return (
      <PageContainer className="py-6">
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="mt-5 h-96 w-full rounded-xl" />
      </PageContainer>
    )
  }
  if (!device || !settings) {
    const status = (deviceQuery.error as { status?: number } | null)?.status
    if (
      (deviceQuery.isError && status !== 404) ||
      settingsQuery.isError
    ) {
      return (
        <PageContainer className="py-10">
          <LoadError
            onRetry={() => {
              void deviceQuery.refetch()
              void settingsQuery.refetch()
            }}
            pending={deviceQuery.isFetching || settingsQuery.isFetching}
          />
        </PageContainer>
      )
    }
    return (
      <NotFound
        backHref={device ? `/devices/${device.id}` : "/devices"}
        backLabel={device ? deviceDisplayName(device) : t("nav.items.devices")}
      />
    )
  }

  const name = deviceDisplayName(device)
  return (
    <>
      <section className="border-b border-line bg-card">
        <PageContainer className="py-4 sm:py-5">
          <nav
            aria-label={t("devices.breadcrumbs")}
            className="mb-2 flex min-w-0 items-center gap-1.5 text-[13px] text-fg-3"
          >
            <Link
              className="inline-flex min-h-11 max-w-full min-w-0 items-center truncate rounded-md hover:text-foreground hover:underline sm:min-h-0"
              href={`/networks/${device.networkId}`}
              title={device.networkName}
            >
              {device.networkName}
            </Link>
            <ChevronRightIcon aria-hidden="true" className="size-3.5 flex-none" />
            <Link
              className="inline-flex min-h-11 min-w-0 items-center truncate rounded-md hover:text-foreground hover:underline sm:min-h-0"
              href={`/devices/${device.id}`}
              title={name}
            >
              {name}
            </Link>
            <ChevronRightIcon aria-hidden="true" className="size-3.5 flex-none" />
            <span aria-current="page" className="min-w-0 truncate font-medium text-fg-2">
              {t("deviceNetwork.title")}
            </span>
          </nav>
          <h1
            className="text-[22px] leading-7 font-semibold tracking-[-0.018em] sm:text-2xl sm:leading-8"
            id="page-title"
          >
            {t("deviceNetwork.title")}
          </h1>
        </PageContainer>
      </section>

      <PageContainer className="py-5">
        <div className="max-w-[860px]">
          <DeviceNetworkForm data={settings} device={device} />
        </div>
      </PageContainer>
    </>
  )
}
