# Handoff: fixes from the panel review

Branch `t3/fix-review-report-findings`, based on `origin/main` 0bb26e6. Not pushed.
Source: review report (claude.ai artifact WwXJxgZKkSW2vnnRQZxKdN), findings 1, 2, 3, 5, 6, 7, 10.
Out of scope (do not do here): OpenWrt installer/autostart, selecting manually created exits, a large
config-builder refactor.

## Commits

| SHA | What |
| --- | --- |
| c05822d | server: ACL always compiled from the network's active policy (push, snapshot, rollback) |
| a1a1d85 | web: rollback confirmation dialog |
| ddca2f2 | web: access test dialog stays open and shows the verdict |
| 7af47ec | web: add-device wizard matches the pending device by `inviteId` |
| 339bbd6 | server: `deviceCounts.pendingRoutes` (openapi + orval regenerated) |
| 361a11b | web: load errors instead of empty lists, one pending count, `/pending` page |
| 282b17b | web: compact setup checklist, wrapping rule rows |
| 121d01a | web: network Routes tab (`/networks/:id/routes`), routes removed from Settings |
| 537a9f0 | web: hub card without hints/info tooltip |

## Status per finding

### 1. Rollback drops the ACL — done
- Confirmed: `device-service.rollback` pinned `target.policyVersion`; rolling back to a pre-policy
  revision pinned 0, `push-service.aclFor` then sent no ACL; `revision-service.record` inherited the
  stale pin on later recomputes.
- Fix: `activePolicyVersion(network)` (`apps/server/src/domain/revisions.ts`) is the only input for the
  ACL in both `push-service.aclFor` and `revision-service.snapshotFor`; `record()` stores the active
  version; rollback no longer passes a version. `compileForVersion` comment updated.
- Push vs snapshot builders: both duplicate peers/exit/portal compilation, but the bug was the pin, not
  the duplication. Only the ACL input was unified. Remaining divergence (not fixed, report finding 8):
  `push-service.desiredConfigFor` (~487–605) vs `revision-service.snapshotFor` (~290–410), e.g. exit
  nodes (push uses deviation-effective values, snapshot uses panel targets — intentional), credentials,
  portal. No DB transactions around policy save.
- Behaviour change: `test/integration/m2-policy.test.ts` now expects rollback to keep the active version
  (2), not restore v1. The old "restore an older ACL on rollback" behaviour is gone on purpose.
- Tests: `test/integration/rollback-acl.test.ts` (fails without the fix), unit
  `apps/server/test/unit/revisions.test.ts`, web `apps/web/tests/device-history-card.test.tsx`.
- Risk: existing DB revisions already pinned to 0 are harmless now (the pin is ignored for the ACL), but
  their `policyVersion` column still shows 0 in history.

### 2. Access test dialog — done
- `apps/web/src/components/access/access-accordions.tsx`: dialog no longer closes from `onResult`; hints
  removed. Test `apps/web/tests/access-test-dialog.test.tsx` (fails without the fix).

### 3. Add-device wizard approves an unrelated device — done
- `apps/web/src/components/invites/add-device-dialog.tsx`: match `device.inviteId === created.invite.id`.
  The DTO already had `inviteId`; no API change. Test in `apps/web/tests/add-device-dialog.test.tsx`.

### 5. API error looks like an empty network — done (minor gap)
- New `apps/web/src/components/shared/load-error.tsx` and `not-found.tsx`. Used in network shell
  (network load error vs 404), network Devices tab, `/devices`, `/networks`, `/pending`, device detail,
  network routes card. Tests in `devices-page`, `networks-page`, `network-devices-page`, `pending-page`.
- Not done: `audit-page.tsx` still has no error state for `auditQuery`; the network header keeps cached
  counts when a refetch fails (counts are hidden only when the device list never loaded).

### 6. Pending counters disagree — done
- Server: `networkDeviceCounts` also returns `pendingRoutes`. Web: `apps/web/src/lib/pending.ts`
  (`pendingDecisionCount`) used by sidebar, networks list and network header.
- `/pending` is `apps/web/src/pages/pending-page.tsx`: per network the same `ApprovalsPanel` (devices +
  route/exit requests). `DevicesPage` lost `pendingOnly`.
- `/devices` counts online only for approved devices and uses the network list's "needs attention" rule.
- Realtime: `route.updated` now also invalidates the networks list and network detail
  (`apps/web/src/realtime/apply-event.ts`).
- Tests: sidebar, networks-page, pending-page, devices-page, `test/integration/declared-routes.test.ts`.

### 7. Mobile — partial
- Done: `setup-checklist.tsx` (only remaining steps, no body sentences, optional steps collapsed, a later
  pending device no longer reopens "approve"); `rule-row.tsx` wraps source → destination.
- Not done: approvals panel rows still stack full-width buttons on phones
  (`components/network/approvals-panel.tsx`); device page card order (History/Danger zone far down,
  `pages/device-detail-page.tsx`); truncated Settings tab / sub-tabs / filters at 360–390 px.

### 10. Routes placement and slop — partial
- Done: Routes tab (`pages/network-routes-page.tsx`, tab in `components/network/network-hero.tsx`,
  route in `App.tsx`); removed from Settings → Connectivity; device routes card links to it.
  Slop removed in: setup checklist, access test dialog, routes card, device routes card, hub card,
  `/networks` and `/devices` subtitles.
- Not started (report table, paths from `apps/web/src`):
  - `components/device/wireguard-portal-card.tsx` 176, 231, 368–369, 376, 380, 446, 450
  - `components/device/device-history-card.tsx` (`device.history.hint` subtitle), `components/device-access-card.tsx` 107,
    `components/device/device-connections-card.tsx` 44, `pages/device-detail-page.tsx` ~369, ~479
  - `components/network/approvals-panel.tsx`, `components/device/wireguard-clients-card.tsx` 93
  - `pages/network-map-page.tsx` 215–221 (legend), 258–274
  - `components/access/access-mode-switch.tsx` 93–94, 146; `access-matrix.tsx` 157, 295;
    `access-accordions.tsx` (tags/groups hints ~652/671, history hint ~1177, compiled dialog hint);
    `default-actions.tsx` 117; `access-rules.tsx` ("Rules are checked top to bottom", asserted in
    `tests/access-test-highlight.test.tsx`), `rule-sheet.tsx`
  - `pages/network-settings-page.tsx`: `description` on every `SettingsCard`/`SettingsRow`, `hubHint`
    paragraph, `zoneChangeHint`; `components/network/network-security-card.tsx`. Keep the `SECTIONS`
    list structure: a separate audit (branch `t3/easytier-config-coverage-audit`,
    `docs/EASYTIER-COVERAGE.md`) plans an "Advanced" settings section later — do not implement it.
  - `components/invites/add-device-dialog.tsx` 380–552, 558, 590, 682–692, 790;
    `components/shared/option-select.tsx` 125
  - `pages/audit-page.tsx` 409; `pages/network-import-page.tsx` 161–199, 263–420, 590
  - Keep: "link is shown once", deletion consequences in the confirmation dialog, errors, accessible names.
  - Unused i18n keys left behind (e.g. `devices.detail.hub.*.hint`, `routes.*Hint`, `networks.summary`):
    remove from both `en.ts` and `ru.ts` together.
- Tests may assert removed copy; update them with the change.

## Not done at all
- Before/after screenshots (desktop and ~390 px) with demo data.
- Full runs of `test:unit`, `test:integration`, web build, `api:check` on the final tree (see below).

## Checks

Run from the repo root:

```sh
bun run typecheck
bun run lint
bun run test:unit
bun run test:integration        # uses docker container easyplane-test-postgres (port 22090)
bun run --cwd apps/web test
bun run web:build
bun run --cwd apps/web api:check  # needs `bun run openapi:generate` first if server schemas changed
```

Last results on 537a9f0: typecheck and lint clean; web tests 249/249. Earlier in the session the
touched integration files passed (rollback-acl, m2-policy, device-config-revisions, api,
declared-routes); the full unit/integration suites, web build and `api:check` were not re-run on the
final tree.
