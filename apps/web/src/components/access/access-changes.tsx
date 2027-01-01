import { useTranslation } from "react-i18next"
import { AlertTriangleIcon } from "lucide-react"

import { apiErrorMessage } from "@/api/client"
import { joinNames } from "@/components/access/access-names"
import { groupChanges, type AccessChange } from "@/lib/access-list"

/** Who loses what, in words. Shown before the button that makes it happen. */
export function AccessLosses({ losses }: { losses: AccessChange[] }) {
  const { t, i18n } = useTranslation()
  if (losses.length === 0) return null
  return (
    <div
      className="flex items-start gap-2.5 rounded-xl bg-warn-soft px-3.5 py-3 ring-1 ring-warn-line"
      data-testid="access-losses"
      role="status"
    >
      <AlertTriangleIcon
        aria-hidden="true"
        className="mt-0.5 size-4 flex-none text-warn"
      />
      <ul className="flex min-w-0 flex-col gap-1.5 text-[13.5px] leading-5">
        {groupChanges(losses).map((group) => (
          <li
            className="[overflow-wrap:anywhere]"
            key={`${group.partly}-${group.targets[0]!.key}`}
          >
            {t(group.partly ? "accessList.loseSome" : "accessList.lose", {
              targets: joinNames(
                group.targets.map((target) =>
                  target.kind === "lan"
                    ? t("accessList.toHomeNetwork", { device: target.name })
                    : target.name
                ),
                i18n.language
              ),
            })}{" "}
            <span className="font-medium">
              {joinNames(
                group.sources.map((source) =>
                  source.kind === "lan"
                    ? t("accessList.lanHosts", { device: source.name })
                    : source.name
                ),
                i18n.language
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** A failed preview or save, in the reader's words where the cause is known. */
export function AccessError({ error }: { error: unknown }) {
  const { t } = useTranslation()
  if (!error) return null
  const code = (error as { code?: string }).code
  return (
    <p
      className="rounded-lg bg-err-soft px-3 py-2 text-[13px] leading-[18px] text-err ring-1 ring-err-line"
      role="alert"
    >
      {code === "policy_conflict" || code === "group_marks_guests"
        ? t(`accessList.error.${code}`)
        : code === "policy_invalid_reference"
          ? t("accessList.error.policy_invalid_reference", {
              detail: apiErrorMessage(error, ""),
            })
          : apiErrorMessage(error, t("common.error"))}
    </p>
  )
}
