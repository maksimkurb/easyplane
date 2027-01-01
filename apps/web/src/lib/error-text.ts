import type { TFunction } from "i18next"

import i18n from "@/i18n"

/**
 * A failed request in the user's language. The server's own message is English
 * prose for logs, so it is never shown: the error code picks the sentence and
 * the HTTP status is the fallback.
 */
export function errorText(t: TFunction, error: unknown): string {
  const { code, status } = (error ?? {}) as { code?: string; status?: number }
  if (code && i18n.exists(`networkUi.errors.${code}`)) {
    return t(`networkUi.errors.${code}`)
  }
  // `fetch` rejects with a TypeError when the panel cannot be reached at all.
  if (status === undefined) {
    return t(error instanceof TypeError ? "networkUi.errors.unreachable" : "common.error")
  }
  if (status === 403) return t("networkUi.errors.forbidden")
  if (status === 404) return t("networkUi.errors.not_found")
  if (status === 409) return t("networkUi.errors.conflict")
  if (status === 429) return t("networkUi.errors.rate_limited")
  if (status >= 500) return t("networkUi.errors.server")
  return t("common.error")
}
