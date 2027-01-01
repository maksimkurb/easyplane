import { useTranslation } from "react-i18next"
import { Link } from "wouter"

import type {
  GetDevice200,
  ListDeviceRevisions200Item,
} from "@/api/generated/model"
import { InsetSection, InsetSetting } from "@/components/device/device-inset"
import { formatRelativeTime } from "@/lib/format"
import { groupRevisions, revisionLabel } from "@/lib/revision-history"

const SHOWN = 3

/** The last few changes in words; versions and comparing live with the experts. */
export function DeviceChangesCard({
  device,
  revisions,
  className,
}: {
  device: GetDevice200
  revisions: ListDeviceRevisions200Item[]
  className?: string
}) {
  const { t, i18n } = useTranslation()
  const rows = groupRevisions(revisions).slice(0, SHOWN)
  if (rows.length === 0) return null
  return (
    <InsetSection className={className} title={t("devicePage.sections.changes")}>
      {rows.map((row) => {
        const revision = row.kind === "policy" ? row.revisions[0]! : row.revision
        return (
          <InsetSetting
            hint={[
              formatRelativeTime(revision.createdAt, i18n.language),
              revision.createdByEmail,
            ]
              .filter(Boolean)
              .join(", ")}
            key={revision.id}
            label={
              row.kind === "policy"
                ? t("redesign.history.policy", { count: row.count })
                : revisionLabel(t, revision)
            }
          />
        )
      })}
      <Link
        className="flex min-h-12 items-center px-4 py-2.5 text-[13.5px] font-medium text-brand-text hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none sm:px-5"
        href={`/devices/${device.id}/network#history`}
      >
        {t("devicePage.allChanges")}
      </Link>
    </InsetSection>
  )
}
