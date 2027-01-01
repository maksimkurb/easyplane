import { useState } from "react"
import { useTranslation } from "react-i18next"
import { ArrowLeftIcon } from "lucide-react"

import {
  useGetNetworkAccess,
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
} from "@/components/access/access-accordions"
import { AccessJsonEditor } from "@/components/access/access-json-editor"
import {
  AccessModeSwitch,
  ModeChangeDialog,
} from "@/components/access/access-mode-switch"
import { AccessRules, type RuleEditing } from "@/components/access/access-rules"
import { AccessMatrix } from "@/components/access/access-matrix"
import { AccessDefaults } from "@/components/access/default-actions"
import { GroupsDialog } from "@/components/access/groups-dialog"
import {
  InsetButtonRow,
  InsetRow,
  InsetSection,
} from "@/components/device/device-inset"
import { LinkButton } from "@/components/shared/link-button"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useAccessPolicy } from "@/hooks/use-access-policy"
import { defaultAccessRule, type AccessRule } from "@/lib/access-policy"
import { buildRuleSentence } from "@/lib/access-sentence"

const EMPTY_SUBJECTS: GetPolicySubjects200 = {
  devices: [],
  tags: [],
  userGroups: [],
  subnets: [],
  hosts: [],
}

/** Chains, ports, order and JSON. The access page itself needs none of it. */
export function NetworkAccessExpertPage({ networkId }: { networkId: string }) {
  return (
    <NetworkShell networkId={networkId} tab="access">
      {(data) => <ExpertTab data={data} />}
    </NetworkShell>
  )
}

function ExpertTab({ data }: { data: NetworkShellData }) {
  const { t } = useTranslation()
  const networkId = data.network.id
  const { isAdmin, canManage } = useAuth()
  const editor = useAccessPolicy(networkId)
  const subjectsQuery = useGetPolicySubjects(networkId)
  const versionsQuery = useListNetworkPolicyVersions(networkId)
  const accessQuery = useGetNetworkAccess(networkId)
  const usersQuery = useListUsers({ query: { enabled: isAdmin } })

  const subjects = subjectsQuery.data?.data ?? EMPTY_SUBJECTS
  const versions = versionsQuery.data?.data ?? []
  const users = usersQuery.data?.data ?? []
  const canEdit = isAdmin
  const view = accessQuery.data?.data
  // What the access list adds after the rules written here.
  const listRules = (view?.rules ?? []) as AccessRule[]
  const allRules = [...editor.document.rules, ...listRules]

  const [highlightIndex, setHighlightIndex] = useState<number | null>(null)
  const [jsonConfirm, setJsonConfirm] = useState(false)
  const [editing, setEditing] = useState<RuleEditing | null>(null)
  const [testOpen, setTestOpen] = useState(false)
  const [groupsOpen, setGroupsOpen] = useState(false)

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
      data-testid="access-expert-page"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        <LinkButton
          className="-ml-3"
          href={`/networks/${networkId}/access`}
          size="sm"
          variant="ghost"
        >
          <ArrowLeftIcon aria-hidden="true" />
          {t("accessList.backToList")}
        </LinkButton>
        <h2 className="text-[17px] leading-6 font-semibold">
          {t("accessList.expertTitle")}
        </h2>
      </div>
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

      {jsonMode ? (
        <AccessJsonEditor
          canEdit={canEdit}
          document={editor.document}
          key={editor.version}
          networkId={networkId}
          version={editor.version}
          onSaved={() => editor.refresh()}
        />
      ) : (
        <>
          <AccessRules
            busy={editor.saving}
            canEdit={canEdit}
            editing={editing}
            errors={editor.ruleErrors}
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

          {listRules.length > 0 ? (
            <InsetSection title={t("accessList.fromList")}>
              {listRules.map((rule, index) => (
                <InsetRow key={index}>
                  <span className="min-w-0 text-sm [overflow-wrap:anywhere]">
                    {buildRuleSentence(rule, subjects, t).text}
                  </span>
                </InsetRow>
              ))}
            </InsetSection>
          ) : null}

          <AccessDefaults
            chains={editor.document.chains}
            disabled={!canEdit || editor.saving}
            onChange={editor.changeChain}
          />

          <AccessMatrix
            chains={editor.document.chains}
            enforced={editor.mode !== "open"}
            guestIds={view?.guestDeviceIds}
            rules={allRules}
            subjects={subjects}
          />

          {view ? (
            <InsetSection>
              <InsetButtonRow onClick={() => setGroupsOpen(true)}>
                <span className="flex-1 text-sm font-medium">
                  {t("accessList.groups.title")}
                </span>
                <span className="text-[13px] text-fg-2 tabular-nums">
                  {subjects.tags.length + subjects.userGroups.length}
                </span>
              </InsetButtonRow>
            </InsetSection>
          ) : null}
        </>
      )}

      <AccessTestDialog
        canTest={canManage}
        networkId={networkId}
        onOpenChange={setTestOpen}
        onResult={setHighlightIndex}
        open={testOpen}
        rules={allRules}
        subjects={subjects}
      />

      {groupsOpen && view ? (
        <GroupsDialog
          canEdit={canEdit}
          networkId={networkId}
          onClose={() => setGroupsOpen(false)}
          refresh={editor.refresh}
          subjects={subjects}
          view={view}
        />
      ) : null}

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
