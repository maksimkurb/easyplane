import { useState } from "react"
import { useTranslation } from "react-i18next"
import { useLocation } from "wouter"
import { SparklesIcon } from "lucide-react"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import {
  getListNetworksQueryKey,
  useCreateNetwork,
  useListNetworks,
} from "@/api/generated/easyplane"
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
import { errorText } from "@/lib/error-text"

type FieldError =
  | "nameRequired"
  | "rangeRequired"
  | "rangeInvalid"
  | "rangeNotPrivate"
  | "rangeTooSmall"
  | "rangeOverlap"

type ParsedRange = {
  start: number
  end: number
}

function parseRange(value: string): ParsedRange | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/.exec(
    value.trim()
  )
  if (!match) return null
  const octets = match.slice(1, 5).map(Number)
  const prefix = Number(match[5])
  if (octets.some((octet) => octet > 255) || prefix < 0 || prefix > 32) {
    return null
  }
  const base =
    ((octets[0]! << 24) |
      (octets[1]! << 16) |
      (octets[2]! << 8) |
      octets[3]!) >>>
    0
  const size = 2 ** (32 - prefix)
  const start = base - (base % size)
  return { start, end: start + size - 1 }
}

function isPrivateRange(start: number): boolean {
  const first = start >>> 24
  const second = (start >>> 16) & 0xff
  return (
    first === 10 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168)
  )
}

/** A /24 that no existing network uses, in a private range. */
function suggestRange(existing: string[], avoid?: string): string {
  const candidates: string[] = []
  for (let third = 144; third <= 254; third += 1) {
    candidates.push(`10.${third}.144.0/24`)
  }
  for (let third = 0; third <= 254; third += 1) {
    candidates.push(`192.168.${third}.0/24`)
  }
  const used = existing
    .map((cidr) => parseRange(cidr))
    .filter((range): range is ParsedRange => range !== null)

  return (
    candidates.find((candidate) => {
      if (candidate === avoid) return false
      const range = parseRange(candidate)
      if (!range) return false
      return !used.some(
        (entry) => range.start <= entry.end && entry.start <= range.end
      )
    }) ?? "10.144.144.0/24"
  )
}

function validateRange(
  value: string,
  existing: Array<{ name: string; ipv4Cidr: string }>
): FieldError | null {
  if (value.trim() === "") return "rangeRequired"
  const range = parseRange(value)
  if (!range) return "rangeInvalid"
  if (32 - Math.log2(range.end - range.start + 1) > 30) {
    return "rangeTooSmall"
  }
  if (!isPrivateRange(range.start)) return "rangeNotPrivate"
  for (const network of existing) {
    const other = parseRange(network.ipv4Cidr)
    if (!other) continue
    if (range.start <= other.end && other.start <= range.end) {
      return "rangeOverlap"
    }
  }
  return null
}

function NewNetworkWizard({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useTranslation()
  const { config } = useAuth()
  const queryClient = useQueryClient()
  const [, navigate] = useLocation()
  const networksQuery = useListNetworks()
  const existing = networksQuery.data?.data ?? []

  // `null` means "use the best suggestion", so the suggestion can follow the
  // network list when it finishes loading without a setState-in-effect.
  const [nameInput, setNameInput] = useState<string | null>(null)
  const [cidrInput, setCidrInput] = useState<string | null>(null)
  const [rangeOpen, setRangeOpen] = useState(false)

  const suggestedName = config?.orgName
    ? t("newNetwork.suggestion", { org: config.orgName })
    : t("newNetwork.defaultSuggestion")
  const name = nameInput ?? suggestedName
  const cidr =
    cidrInput ?? suggestRange(existing.map((network) => network.ipv4Cidr))

  const rangeError = validateRange(cidr, existing)
  const nameError = name.trim() === "" ? "nameRequired" : null
  const canCreate = nameError === null && rangeError === null

  const overlappingName =
    rangeError === "rangeOverlap"
      ? existing.find((network) => {
          const range = parseRange(cidr)
          const other = parseRange(network.ipv4Cidr)
          return (
            range !== null &&
            other !== null &&
            range.start <= other.end &&
            other.start <= range.end
          )
        })?.name
      : undefined

  const createNetwork = useCreateNetwork({
    mutation: {
      onSuccess: async (response) => {
        toast.success(t("newNetwork.created"))
        await queryClient.invalidateQueries({
          queryKey: getListNetworksQueryKey(),
        })
        onOpenChange(false)
        navigate(`/networks/${response.data.id}?addDevice=1`)
      },
      onError: (error) => {
        toast.error(errorText(t, error))
      },
    },
  })

  const errorTextFor = (error: FieldError) =>
    t(`newNetwork.error.${error}`, { name: overlappingName ?? "" })

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{t("newNetwork.title")}</DialogTitle>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          id="new-network"
          onSubmit={(event) => {
            event.preventDefault()
            if (canCreate && !createNetwork.isPending) {
              createNetwork.mutate({
                data: { name: name.trim(), ipv4Cidr: cidr.trim() },
              })
            }
          }}
        >
          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] font-medium" htmlFor="new-network-name">
              {t("newNetwork.name")}
            </label>
            <Input
              aria-describedby="new-network-name-hint"
              aria-invalid={nameError !== null}
              autoFocus
              id="new-network-name"
              maxLength={120}
              onChange={(event) => setNameInput(event.target.value)}
              placeholder={t("newNetwork.namePlaceholder")}
              value={name}
            />
            <span
              className={`text-[13px] ${nameError ? "text-err" : "text-fg-3"}`}
              id="new-network-name-hint"
              role={nameError ? "alert" : undefined}
            >
              {nameError ? errorTextFor(nameError) : t("newNetwork.nameHint")}
            </span>
          </div>

          {rangeOpen ? (
            <div className="flex flex-col gap-1.5">
              <label
                className="text-[13px] font-medium"
                htmlFor="new-network-range"
              >
                {t("newNetwork.range")}
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  aria-describedby="new-network-range-hint"
                  aria-invalid={rangeError !== null}
                  className="font-mono sm:flex-1"
                  id="new-network-range"
                  onChange={(event) => setCidrInput(event.target.value)}
                  value={cidr}
                />
                <Button
                  onClick={() =>
                    setCidrInput(
                      suggestRange(
                        existing.map((network) => network.ipv4Cidr),
                        cidr
                      )
                    )
                  }
                  type="button"
                  variant="outline"
                >
                  <SparklesIcon className="size-4" />
                  {t("newNetwork.suggest")}
                </Button>
              </div>
              <span
                className={`text-[13px] ${rangeError ? "text-err" : "text-fg-3"}`}
                id="new-network-range-hint"
                role={rangeError ? "alert" : undefined}
              >
                {rangeError ? errorTextFor(rangeError) : t("newNetwork.rangeHint")}
              </span>
            </div>
          ) : (
            <p className="text-[13px] text-fg-3">
              {t("newNetwork.auto")}{" "}
              <button
                className="cursor-pointer font-medium text-brand-text underline underline-offset-2 max-sm:min-h-11"
                onClick={() => setRangeOpen(true)}
                type="button"
              >
                {t("networkUi.change")}
              </button>
            </p>
          )}
        </form>
        <DialogFooter>
          <Button
            onClick={() => onOpenChange(false)}
            type="button"
            variant="outline"
          >
            {t("common.cancel")}
          </Button>
          <Button
            disabled={createNetwork.isPending || !canCreate}
            form="new-network"
            type="submit"
          >
            {t("newNetwork.create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// Suggestion needs the organisation name from /api/config; the wizard reads
// it from the auth context once when it mounts.
export function NewNetworkDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  // Mounting only while open resets the wizard and lets suggestions use the
  // network list that is already in the cache.
  if (!open) return null
  return <NewNetworkWizard onOpenChange={onOpenChange} open={open} />
}
