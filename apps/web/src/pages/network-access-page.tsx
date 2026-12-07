import { useState } from "react"
import { useTranslation } from "react-i18next"
import { CheckCircle2Icon } from "lucide-react"

import {
  useGetPolicySubjects,
  useListNetworkPolicyVersions,
  useListUsers,
} from "@/api/generated/easyplane"
import type { GetPolicySubjects200 } from "@/api/generated/model"
import { useAuth } from "@/auth/auth-context"
import {
  NetworkShell,
  type NetworkShellData,
} from "@/components/network/network-shell"
import {
  AccessMoreMenu,
  AccessTestDialog,
  AccessTagsGroups,
} from "@/components/access/access-accordions"
import { AccessJsonEditor } from "@/components/access/access-json-editor"
import {
  AccessModeSwitch,
  ModeChangeDialog,
} from "@/components/access/access-mode-switch"
import {
  AccessRules,
  type RuleEditing,
} from "@/components/access/access-rules"
import { AccessMatrix } from "@/components/access/access-matrix"
import { DefaultActionsRow } from "@/components/access/default-actions"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useAccessPolicy } from "@/hooks/use-access-policy"
import { defaultAccessRule } from "@/lib/access-policy"

const EMPTY_SUBJECTS: GetPolicySubjects200 = {
  devices: [],
  tags: [],
  userGroups: [],
  subnets: [],
  hosts: [],
}

export function NetworkAccessPage({ networkId }: { networkId: string }) {
  return (
    <NetworkShell networkId={networkId} tab="access">
      {(data) => <AccessTab data={data} />}
    </NetworkShell>
  )
}

function AccessTab({ data }: { data: NetworkShellData }) {
  const { t } = useTranslation()
  const networkId = data.network.id
  const { isAdmin, canManage } = useAuth()
  const editor = useAccessPolicy(networkId)
  const subjectsQuery = useGetPolicySubjects(networkId)
  const versionsQuery = useListNetworkPolicyVersions(networkId)
  const usersQuery = useListUsers({ query: { enabled: isAdmin } })

  const subjects = subjectsQuery.data?.data ?? EMPTY_SUBJECTS
  const versions = versionsQuery.data?.data ?? []
  const users = usersQuery.data?.data ?? []
  const canEdit = isAdmin

  const [highlightIndex, setHighlightIndex] = useState<number | null>(null)
  const [jsonConfirm, setJsonConfirm] = useState(false)
  const [editing, setEditing] = useState<RuleEditing | null>(null)
  const [testOpen, setTestOpen] = useState(false)
  const [defaultsOpen, setDefaultsOpen] = useState(false)
  const [defaultsAdvanced, setDefaultsAdvanced] = useState(false)

  if (editor.loading || (subjectsQuery.isLoading && !subjectsQuery.data)) {
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-20 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    )
  }

  if (subjectsQuery.isError && !subjectsQuery.data) {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-xl bg-card p-4 shadow-sm ring-1 ring-line">
        <p className="text-sm text-fg-2">{t("common.error")}</p>
        <Button
          onClick={() => void subjectsQuery.refetch()}
          size="sm"
          variant="outline"
        >
          {t("common.retry")}
        </Button>
      </div>
    )
  }

  const jsonMode = editor.mode === "json"

  const toggleJson = () => {
    if (jsonMode) {
      void editor.changeMode("rules")
      return
    }
    if (editor.mode === "open") {
      setJsonConfirm(true)
      return
    }
    void editor.changeMode("json")
  }

  const addRule = () => {
    setEditing({ index: null, rule: defaultAccessRule() })
  }

  return (
    <div
      className="flex min-w-0 flex-col gap-3 max-sm:-mx-1"
      data-testid="access-page"
    >
      <div
        className="flex min-w-0 flex-wrap items-center gap-2"
        data-testid="access-toolbar"
      >
        <AccessModeSwitch
          disabled={!canEdit || editor.saving}
          onChange={(next) => void editor.changeMode(next)}
          value={editor.mode}
        />
        <span className="hidden flex-1 sm:block" />
        <div className="flex min-w-0 flex-wrap items-center gap-2 max-sm:w-full">
          <Button
            className="max-sm:h-11 max-sm:flex-1"
            onClick={() => setTestOpen(true)}
            size="sm"
            type="button"
            variant="outline"
          >
            {t("accessRedesign.toolbar.check")}
          </Button>
          {!jsonMode && canEdit ? (
            <Button
              className="max-sm:h-11 max-sm:flex-1"
              data-testid="access-add-rule"
              disabled={editor.saving}
              onClick={addRule}
              size="sm"
              type="button"
            >
              {t("accessRedesign.toolbar.addRule")}
            </Button>
          ) : null}
          <AccessMoreMenu
            canAdmin={canEdit}
            jsonMode={jsonMode}
            networkId={networkId}
            onToggleJson={toggleJson}
            refresh={editor.refresh}
            subjects={subjects}
            users={users}
            versions={versions}
          />
        </div>
      </div>

      {editor.generalError ? (
        <p
          aria-live="assertive"
          className="rounded-lg bg-err-soft px-3 py-2 text-[12.5px] leading-[18px] text-err ring-1 ring-err-line"
          role="alert"
        >
          {editor.generalError}
        </p>
      ) : null}

      {editor.mode === "open" ? (
        <section
          className="flex min-w-0 items-start gap-2 rounded-xl bg-ok-soft/60 px-3 py-2.5 text-[13px] leading-[18px] text-fg-2 ring-1 ring-line"
          data-testid="access-open-note"
        >
          <CheckCircle2Icon
            aria-hidden="true"
            className="mt-0.5 size-4 flex-none text-ok"
          />
          <p className="min-w-0">
            <span className="font-medium text-foreground">
              {t("accessA.open.nothingBlocked")}
            </span>
            {" · "}
            {t("accessA.open.rulesKept")}
          </p>
        </section>
      ) : null}

      {jsonMode ? (
        <AccessJsonEditor
          canEdit={canEdit}
          document={editor.document}
          key={editor.version}
          networkId={networkId}
          onSaved={() => editor.refresh()}
        />
      ) : (
        <>
          <AccessRules
            busy={editor.saving}
            canEdit={canEdit}
            editing={editing}
            errors={editor.ruleErrors}
            generalError={editor.generalError}
            highlightIndex={highlightIndex}
            networkId={networkId}
            onChangeRule={editor.updateRule}
            onCreateRule={editor.addRule}
            onDeleteRule={editor.deleteRule}
            onDuplicateRule={editor.duplicateRule}
            onEditingChange={setEditing}
            onMoveRule={editor.moveRule}
            onReorderRule={editor.reorderRule}
            onSaveRule={editor.saveWholeRule}
            onUndoDelete={editor.insertRule}
            rules={editor.document.rules}
            subjects={subjects}
          />

          <section className="min-w-0 rounded-xl bg-card px-3 pt-2 pb-1 shadow-sm ring-1 ring-line">
            <DefaultActionsRow
              advancedExpanded={defaultsAdvanced}
              chains={editor.document.chains}
              disabled={!canEdit || editor.saving}
              expanded={defaultsOpen}
              onChange={editor.changeChain}
              onToggleAdvanced={() =>
                setDefaultsAdvanced((current) => !current)
              }
              onToggleExpanded={() => {
                const next = !defaultsOpen
                setDefaultsOpen(next)
                if (!next) setDefaultsAdvanced(false)
              }}
            />
          </section>

          <AccessMatrix
            chains={editor.document.chains}
            enforced={editor.mode !== "open"}
            rules={editor.document.rules}
            subjects={subjects}
          />

          <AccessTagsGroups
            canEdit={canEdit}
            refresh={editor.refresh}
            subjects={subjects}
          />
        </>
      )}

      <AccessTestDialog
        canTest={canManage}
        networkId={networkId}
        onOpenChange={setTestOpen}
        onResult={setHighlightIndex}
        open={testOpen}
        rules={editor.document.rules}
        subjects={subjects}
      />

      <ModeChangeDialog
        onConfirm={() => {
          setJsonConfirm(false)
          void editor.changeMode("json")
        }}
        onOpenChange={setJsonConfirm}
        open={jsonConfirm}
        target="rules"
      />
    </div>
  )
}
