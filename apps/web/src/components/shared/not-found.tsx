import { useTranslation } from "react-i18next"
import { ArrowLeftIcon } from "lucide-react"

import { PageContainer } from "@/components/layout/page-container"
import { LinkButton } from "@/components/shared/link-button"

/** A missing page with a way back, instead of a bare "Not found". */
export function NotFound({
  backHref,
  backLabel,
}: {
  backHref: string
  backLabel: string
}) {
  const { t } = useTranslation()
  return (
    <PageContainer className="flex flex-col items-start gap-3 py-10">
      <p className="text-sm text-fg-3">{t("common.notFound")}</p>
      <LinkButton href={backHref} size="sm" variant="outline">
        <ArrowLeftIcon className="size-4" />
        {backLabel}
      </LinkButton>
    </PageContainer>
  )
}
