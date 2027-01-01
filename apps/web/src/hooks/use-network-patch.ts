import { useQueryClient } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import {
  getGetNetworkQueryKey,
  getListNetworksQueryKey,
  useUpdateNetwork,
} from "@/api/generated/easyplane"
import type { UpdateNetworkBody } from "@/api/generated/model"
import { errorText } from "@/lib/error-text"

/**
 * Saves a network setting at once. With `undo` the toast offers to write the
 * previous value back, so a mis-tap is always recoverable. A refusal reloads
 * the network: the reason usually changed since the page was opened.
 */
export function useNetworkPatch(networkId: string) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({
        queryKey: getGetNetworkQueryKey(networkId),
      }),
      queryClient.invalidateQueries({ queryKey: getListNetworksQueryKey() }),
    ])
  const update = useUpdateNetwork({
    mutation: {
      onError: (error) => {
        toast.error(errorText(t, error))
        void refresh()
      },
    },
  })
  const apply = (
    patch: UpdateNetworkBody,
    undo?: UpdateNetworkBody,
    /** Runs once the value is saved, e.g. to drop a form draft. */
    onSaved?: () => void
  ) =>
    update.mutate(
      { networkId, data: patch },
      {
        onSuccess: async () => {
          await refresh()
          onSaved?.()
          toast.success(t("settings.saved"), {
            action: undo
              ? {
                  label: t("common.undo"),
                  onClick: () =>
                    update.mutate(
                      { networkId, data: undo },
                      {
                        onSuccess: async () => {
                          await refresh()
                          toast.success(t("settings.undone"))
                        },
                      }
                    ),
                }
              : undefined,
          })
        },
      }
    )
  return { apply, refresh, pending: update.isPending }
}
