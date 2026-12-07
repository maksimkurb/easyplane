import { useState } from "react"
import { useTranslation } from "react-i18next"
import type { TFunction } from "i18next"
import { ChevronRightIcon } from "lucide-react"

import type { AccessChain, AccessChainName } from "@/lib/access-policy"
import { ACCESS_CHAINS } from "@/lib/access-policy"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Segmented } from "@/components/ui/segmented"
import { Switch } from "@/components/ui/switch"

type Chains = Record<AccessChainName, AccessChain>

export function ChainDefaultsForm({
  chains,
  onChange,
  disabled = false,
  only,
}: {
  chains: Chains
  onChange: (name: AccessChainName, patch: Partial<AccessChain>) => void
  disabled?: boolean
  /** Edit a single direction instead of all three. */
  only?: AccessChainName
}) {
  const { t } = useTranslation()
  const names = only ? [only] : ACCESS_CHAINS
  return (
    <div className="grid min-w-0 gap-2 sm:grid-cols-2 xl:grid-cols-3">
      {names.map((name) => {
        const chain = chains[name]
        return (
          <div
            className="flex min-w-0 flex-col gap-2 rounded-[10px] bg-card p-2.5 shadow-[inset_0_0_0_1px_var(--line)]"
            key={name}
          >
            <div className="flex min-w-0 items-center justify-between gap-2">
              <span className="min-w-0 text-sm font-medium">
                {t(`accessRedesign.defaults.${name}`)}
              </span>
              <Segmented
                className="[&>button]:h-6 [&>button]:min-w-14 [&>button]:px-2.5 [&>button]:text-[12.5px] max-sm:[&>button]:h-11"
                label={t("accessA.defaults.defaultLabel", {
                  chain: t(`accessRedesign.defaults.${name}`),
                })}
                onValueChange={(value) => onChange(name, { default: value })}
                options={[
                  {
                    value: "block" as const,
                    label: t("accessA.defaults.block"),
                    disabled,
                  },
                  {
                    value: "allow" as const,
                    label: t("accessA.defaults.allow"),
                    disabled,
                  },
                ]}
                size="sm"
                value={chain.default}
              />
            </div>
            <div className="flex min-h-8 items-center gap-2 max-sm:min-h-12">
              <span className="min-w-0 flex-1 text-sm">
                {t("accessA.defaults.enabled")}
              </span>
              <Switch
                aria-label={`${t(`accessRedesign.defaults.${name}`)}: ${t(
                  "accessA.defaults.enabled"
                )}`}
                checked={chain.enabled}
                disabled={disabled}
                onCheckedChange={(enabled) => onChange(name, { enabled })}
                size="sm"
              />
            </div>
            <input
              aria-label={t("accessA.defaults.nameLabel", {
                chain: t(`accessRedesign.defaults.${name}`),
              })}
              className="h-8 w-full min-w-0 rounded-lg border-0 bg-card px-2.5 text-[13px] text-foreground shadow-[inset_0_0_0_1px_var(--line-2)] outline-0 focus:shadow-[inset_0_0_0_1.5px_var(--brand),0_0_0_3px_var(--brand-soft)] disabled:cursor-not-allowed disabled:bg-surface-2 max-sm:h-11 max-sm:text-base"
              disabled={disabled}
              onChange={(event) => onChange(name, { name: event.target.value })}
              placeholder={t("accessA.defaults.name")}
              value={chain.name ?? ""}
            />
          </div>
        )
      })}
    </div>
  )
}

function chainState(
  name: AccessChainName,
  chains: Chains,
  t: TFunction
): { allowed: boolean; label: string } {
  // A disabled chain is omitted from the compiled ACL, and the client falls
  // back to allow for that direction.
  const allowed =
    chains[name].enabled === false || chains[name].default === "allow"
  const key =
    name === "forward"
      ? allowed
        ? "forwardAllowed"
        : "forwardBlocked"
      : allowed
        ? "allowed"
        : "blocked"
  return { allowed, label: t(`accessRedesign.defaults.${key}`) }
}

/**
 * "Everything else": one row per direction with the effective default, each
 * opening the existing editor for that chain. No summary line to parse.
 */
export function AccessDefaults({
  chains,
  onChange,
  disabled = false,
}: {
  chains: Chains
  onChange: (name: AccessChainName, patch: Partial<AccessChain>) => void
  disabled?: boolean
}) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState<AccessChainName | null>(null)

  return (
    <section
      className="flex min-w-0 flex-col gap-2"
      data-testid="access-defaults"
    >
      <h2 className="px-1 text-[13px] leading-[18px] font-semibold text-fg-2">
        {t("accessRedesign.defaults.title")}
      </h2>
      <div className="min-w-0 divide-y divide-line overflow-hidden rounded-xl bg-card shadow-sm ring-1 ring-line">
        {ACCESS_CHAINS.map((name) => {
          const state = chainState(name, chains, t)
          return (
            <button
              className="flex min-h-12 w-full cursor-pointer items-center gap-3 px-3 py-2.5 text-left hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none focus-visible:ring-inset max-sm:min-h-14"
              data-testid={`default-row-${name}`}
              key={name}
              onClick={() => setEditing(name)}
              type="button"
            >
              <span className="min-w-0 flex-1 text-sm">
                {t(`accessRedesign.defaults.${name}`)}
              </span>
              <span
                className={
                  state.allowed
                    ? "flex-none text-[13px] font-medium text-ok"
                    : "flex-none text-[13px] font-medium text-err"
                }
              >
                {state.label}
              </span>
              <ChevronRightIcon
                aria-hidden="true"
                className="size-4 flex-none text-fg-3"
              />
            </button>
          )
        })}
      </div>

      <Dialog
        onOpenChange={(open) => {
          if (!open) setEditing(null)
        }}
        open={editing !== null}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>
              {editing
                ? t("accessRedesign.defaults.editTitle", {
                    chain: t(`accessRedesign.defaults.${editing}`),
                  })
                : null}
            </DialogTitle>
          </DialogHeader>
          {editing ? (
            <ChainDefaultsForm
              chains={chains}
              disabled={disabled}
              onChange={onChange}
              only={editing}
            />
          ) : null}
          <DialogFooter>
            <Button
              autoFocus
              onClick={() => setEditing(null)}
              type="button"
              variant="outline"
            >
              {t("accessRedesign.defaults.done")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
