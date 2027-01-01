import { useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import {
  getGetDeviceQueryKey,
  getGetNetworkQueryKey,
  getListDevicesQueryKey,
  getListWireguardClientsQueryKey,
  useGetWireguardClientConfig,
  useUpdateDeviceWireguardPortal,
} from "@/api/generated/easyplane"
import type {
  GetDevice200,
  ListWireguardClients200Item,
} from "@/api/generated/model"
import { errorText } from "@/lib/error-text"

/** Fetches config on demand for the currently opened client. */
export function useWireguardConfigDialogState() {
  const [target, setTarget] = useState<ListWireguardClients200Item | null>(null)
  const open = target !== null
  const configQuery = useGetWireguardClientConfig(target?.id ?? "", {
    query: { enabled: open, retry: false, gcTime: 0, staleTime: 0 },
  })
  const close = () => setTarget(null)
  return {
    target,
    open,
    show: (client: ListWireguardClients200Item) => setTarget(client),
    close,
    onOpenChange: (next: boolean) => {
      if (!next) close()
    },
    config: configQuery.data?.data.config ?? null,
    loading: configQuery.isLoading,
    error: (configQuery.error as Error | null) ?? null,
    retry: () => void configQuery.refetch(),
  }
}

export function useInvalidateWireguardClients(networkId: string) {
  const queryClient = useQueryClient()
  return async () => {
    await queryClient.invalidateQueries({
      queryKey: getListWireguardClientsQueryKey(networkId),
    })
  }
}

/** The portal switch and its save mutation, shared by the card and the role row. */
export function useWireguardPortal(device: GetDevice200) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const invalidate = async () => {
    await queryClient.invalidateQueries({
      queryKey: getListWireguardClientsQueryKey(device.networkId),
    })
    await queryClient.invalidateQueries({
      queryKey: getGetDeviceQueryKey(device.id),
    })
    await queryClient.invalidateQueries({ queryKey: getListDevicesQueryKey() })
    await queryClient.invalidateQueries({
      queryKey: getGetNetworkQueryKey(device.networkId),
    })
  }
  const update = useUpdateDeviceWireguardPortal({
    mutation: {
      onSuccess: async (_response, variables) => {
        toast.success(
          variables.data.enabled
            ? t("wireguard.portal.enabled")
            : t("wireguard.portal.disabled")
        )
        await invalidate()
      },
      onError: (error) =>
        toast.error(errorText(t, error)),
    },
  })
  return { update, invalidate, perClient: device.wgPortalMode === "per-client" }
}
