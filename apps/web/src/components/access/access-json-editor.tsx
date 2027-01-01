import { useState } from "react"
import { useTranslation } from "react-i18next"

import { apiErrorMessage } from "@/api/client"
import type { AccessDocument } from "@/lib/access-policy"
import {
  useSaveNetworkPolicy,
  useValidateNetworkPolicy,
} from "@/api/generated/easyplane"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"

type Draft = { version: number; text: string }

const draftKey = (networkId: string) => `easyplane.access-json.${networkId}`

function readDraft(networkId: string): Draft | null {
  try {
    const draft = JSON.parse(
      sessionStorage.getItem(draftKey(networkId)) ?? "null"
    ) as Draft | null
    return typeof draft?.text === "string" ? draft : null
  } catch {
    return null
  }
}

function writeDraft(networkId: string, draft: Draft | null): void {
  try {
    if (draft)
      sessionStorage.setItem(draftKey(networkId), JSON.stringify(draft))
    else sessionStorage.removeItem(draftKey(networkId))
  } catch {
    // Storage can be off; then the text lives only as long as the editor.
  }
}

/**
 * Unsaved text survives leaving the editor, whichever way: back to the rules,
 * another page, a reload, or a newer version arriving from somebody else.
 */
export function AccessJsonEditor({
  networkId,
  version,
  document,
  canEdit,
  onSaved,
}: {
  networkId: string
  /** The version `document` is. */
  version: number
  document: AccessDocument
  canEdit: boolean
  onSaved: (version: number) => Promise<void> | void
}) {
  const { t } = useTranslation()
  const saved = JSON.stringify({ ...document, mode: "json" }, null, 2)
  const [draft, setDraft] = useState(() =>
    canEdit ? readDraft(networkId) : null
  )
  const [restored, setRestored] = useState(draft !== null)
  const text = draft?.text ?? saved
  const edit = (next: string | null) => {
    const value =
      next === null || next === saved
        ? null
        : { version: draft?.version ?? version, text: next }
    setDraft(value)
    writeDraft(networkId, value)
    if (!value) setRestored(false)
  }
  const [error, setError] = useState<string>()
  const [warnings, setWarnings] = useState<string[]>([])
  const [valid, setValid] = useState(false)
  const validate = useValidateNetworkPolicy()
  const save = useSaveNetworkPolicy()

  const runValidate = () => {
    setError(undefined)
    setValid(false)
    validate.mutate(
      { networkId, data: { text } },
      {
        onSuccess: (response) => {
          setWarnings(response.data.warnings)
          setValid(true)
        },
        onError: (cause) => setError(apiErrorMessage(cause, t("common.error"))),
      }
    )
  }

  const saveNow = () => {
    setError(undefined)
    save.mutate(
      {
        networkId,
        data: {
          text,
          mode: "json",
          expectedVersion: draft?.version ?? version,
        },
      },
      {
        onSuccess: async (response) => {
          setValid(false)
          setWarnings([])
          edit(null)
          await onSaved(response.data.policy.version)
        },
        onError: (cause) => setError(apiErrorMessage(cause, t("common.error"))),
      }
    )
  }

  return (
    <section
      className="flex min-w-0 flex-col gap-2 rounded-xl bg-card p-3 shadow-sm ring-1 ring-line"
      data-testid="json-editor"
    >
      {restored ? (
        <div
          className="flex flex-wrap items-center gap-2 rounded-lg bg-surface-2 px-3 py-2 text-[13px] leading-[18px]"
          role="status"
        >
          <span className="min-w-0 flex-1 basis-60">
            {t(
              draft && draft.version !== version
                ? "accessList.json.restoredOld"
                : "accessList.json.restored"
            )}
          </span>
          <Button
            onClick={() => {
              setError(undefined)
              setValid(false)
              edit(null)
            }}
            size="sm"
            type="button"
            variant="outline"
          >
            {t("accessList.json.discard")}
          </Button>
        </div>
      ) : null}
      <Textarea
        aria-invalid={error ? true : undefined}
        aria-label={t("policy.jsonMode")}
        className="[field-sizing:fixed] max-h-[60dvh] min-h-80 overflow-auto font-mono text-xs leading-5"
        onChange={(event) => {
          edit(event.target.value)
          setError(undefined)
          setValid(false)
        }}
        readOnly={!canEdit}
        spellCheck={false}
        value={text}
      />
      {error ? (
        <p
          aria-live="assertive"
          className="text-[12.5px] leading-[18px] text-err"
          role="alert"
        >
          {error}
        </p>
      ) : null}
      {valid ? (
        <p aria-live="polite" className="text-[12.5px] leading-[18px] text-ok">
          {t("accessA.json.valid")}
        </p>
      ) : null}
      {warnings.length > 0 ? (
        <ul className="list-disc pl-4 text-[12.5px] leading-[18px] text-fg-2">
          {warnings.map((warning, index) => (
            <li className="[overflow-wrap:anywhere]" key={index}>
              {warning}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={!canEdit || validate.isPending}
          onClick={runValidate}
          size="sm"
          type="button"
          variant="outline"
        >
          {t("accessA.json.validate")}
        </Button>
        {canEdit ? (
          <Button
            disabled={save.isPending}
            onClick={saveNow}
            size="sm"
            type="button"
          >
            {save.isPending ? t("common.loading") : t("accessA.json.save")}
          </Button>
        ) : null}
      </div>
    </section>
  )
}
