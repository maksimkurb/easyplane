import { useQuery, useQueryClient } from "@tanstack/react-query"

import {
  getGetNetworkAccessQueryKey,
  getGetNetworkPolicyQueryKey,
  getGetNetworkQueryKey,
  getGetPolicySubjectsQueryKey,
  getListNetworkPolicyVersionsQueryKey,
  useGetNetworkAccess,
  useGetNetworkPolicy,
  saveNetworkPolicy,
  useSaveNetworkPolicy,
  validateNetworkPolicy,
} from "@/api/generated/easyplane"
import {
  accessPolicyBody,
  editableDocument,
  type AccessListSettings,
  type NetworkAccess,
} from "@/lib/access-list"

/** The access list of a network, with a preview of unsaved changes. */
export function useAccessList(networkId: string) {
  const queryClient = useQueryClient()
  const access = useGetNetworkAccess(networkId)
  const policy = useGetNetworkPolicy(networkId)
  const mutation = useSaveNetworkPolicy()

  const view = access.data?.data
  const state = policy.data?.data
  // Both answers must describe the same version, or a save would mix them.
  const ready = view && state && view.version === state.version ? view : null

  const refresh = () =>
    Promise.all(
      [
        getGetNetworkAccessQueryKey(networkId),
        getGetNetworkPolicyQueryKey(networkId),
        getListNetworkPolicyVersionsQueryKey(networkId),
        getGetPolicySubjectsQueryKey(networkId),
        getGetNetworkQueryKey(networkId),
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey }))
    )

  return {
    view: view as NetworkAccess | undefined,
    loading: access.isLoading || policy.isLoading,
    failed: access.isError || policy.isError,
    refresh,
    saving: mutation.isPending,
    bodyFor: (next: AccessListSettings) =>
      ready && state ? accessPolicyBody(ready, state, next) : null,
    /** Saves, and returns the way back: exactly the document and mode before. */
    save: async (next: AccessListSettings) => {
      if (!ready || !state) throw new Error("the access list is still loading")
      try {
        const saved = await mutation.mutateAsync({
          networkId,
          data: accessPolicyBody(ready, state, next),
        })
        return async () => {
          try {
            // Refused when somebody changed the rules in between.
            await saveNetworkPolicy(networkId, {
              document: editableDocument(state),
              mode: state.mode,
              expectedVersion: saved.data.policy.version,
            })
          } finally {
            await refresh()
          }
        }
      } finally {
        // After a conflict the newer version has to be shown, too.
        await refresh()
      }
    },
  }
}

export type AccessList = ReturnType<typeof useAccessList>

/**
 * Who would gain or lose access. `changes` is null until the answer for exactly
 * this draft is there; nothing may be saved before that.
 */
export function useAccessPreview(
  networkId: string,
  list: AccessList,
  draft: AccessListSettings | null
) {
  const body = draft ? list.bodyFor(draft) : null
  const query = useQuery({
    queryKey: ["access-preview", networkId, body],
    queryFn: () =>
      validateNetworkPolicy(networkId, {
        document: body!.document,
        mode: body!.mode,
      }),
    enabled: body !== null,
    retry: false,
    staleTime: 0,
    gcTime: 0,
  })
  const changes = body ? (query.data?.data.accessChanges ?? null) : null
  return {
    changes,
    losses: changes?.filter((change) => change.lost) ?? [],
    error: query.error as unknown,
  }
}
