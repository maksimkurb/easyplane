# Handoff: fixes from the panel review

Branch `t3/fix-review-report-findings`, based on `origin/main` 0bb26e6. Not pushed.
Source: review report (claude.ai artifact WwXJxgZKkSW2vnnRQZxKdN), findings 1, 2, 3, 5, 6, 7, 10.
Out of scope (not done here): OpenWrt installer/autostart, selecting manually created exits, the
network-wide config refactor (finding 8), the EasyTier coverage audit (separate branch).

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
| 7a4e8e2 | docs: first version of this file |
| bfaff1d | web: a rollback that appends nothing says so |
| 17e77dc | web: audit page error state with retry; filters wrap on phones |
| 89a3a2a | web: network tabs, approvals and device page on phones |
| fa65858 | web: copy removed from the WireGuard screens |
| 7d4e8b0 | web: hints, legends and summaries removed from the map and Access tab |
| 84b4068 | web: descriptions removed from network settings and security |
| 3d5cba8 | web: add-device wizard without hints, no overflow at 360 px |
| ceb35bb | web: import page without explanations |
| 4cd5a71 | web: translations left unused by the removed copy dropped (en and ru) |
| 2290368 | web: clipped text wraps on phones |

## Status per finding

### 1. Rollback drops the ACL — done
- `activePolicyVersion(network)` (`apps/server/src/domain/revisions.ts`) is the only input for the
  ACL in both `push-service.aclFor` and `revision-service.snapshotFor`; `record()` stores the active
  version; rollback no longer passes one.
- Behaviour change: rollback keeps the active policy. It no longer restores an older ACL.
- A rollback to a revision that differs only by policy appends no revision (`record` returns
  `created: false`). The panel now reports that nothing changed instead of claiming success.
- Tests: `test/integration/rollback-acl.test.ts`, `apps/server/test/unit/revisions.test.ts`,
  `apps/web/tests/device-history-card.test.tsx`.

### 2. Access test dialog — done
### 3. Add-device wizard approves an unrelated device — done

### 5. API error looks like an empty network — done
- Shared `LoadError` / `NotFound`; the audit page now has an error state with retry and keeps already
  loaded entries on screen.

### 6. Pending counters disagree — done
- `deviceCounts.pendingRoutes`, `apps/web/src/lib/pending.ts`, `/pending` page.

### 7. Mobile 360–390 px — done for the listed items
- Network tabs fit in one row (icon + label), filters (`Segmented wrap`) and the settings section nav
  wrap, approval buttons are compact and right-aligned.
- Device page order on phones: error, routes, exit node, history, hub, WireGuard, connections,
  details, access, danger zone (`DeviceSlot` in `pages/device-detail-page.tsx`).
- Add-device sheet no longer renders wider than the screen; pending rows, the invite summary, the
  default-actions line and the access-mode button wrap.

### 10. Routes placement and slop — done for the listed screens
- Routes tab; copy removed from the WireGuard portal and clients, map, Access tab, network settings,
  security, peers and DNS cards, add-device wizard, import and audit pages.
- Kept on purpose: "link is shown only now", consequences in destructive and mode-switch dialogs, a
  short full-tunnel warning while that option is checked, reasons for disabled controls, errors,
  accessible names. A partial matrix cell shows a word in place of the removed legend.
- `SettingsCard` / `SettingsRow` no longer accept a description. The unreachable `NetworkAccessCard`
  was deleted. The `SECTIONS` list in the settings page is unchanged in structure, so an "Advanced"
  section can be added to it.

## Known issues, not fixed

- `push-service.aclFor` swallows ACL compile errors and pushes without an ACL in rules mode;
  `revision-service.snapshotFor` records `acl: null` in the same case. Predates this branch
  (fail-open, worth its own fix).
- Upgrade effect of finding 1: a device whose latest revision was pinned to a stale policy gets the
  ACL on its next push (a re-push restarts the instance). The stored snapshot may show `acl: null`
  until it is recomputed; old rows keep their `policyVersion` in history.
- Push and snapshot builders still duplicate peers/exit/portal compilation
  (`push-service.desiredConfigFor` vs `revision-service.snapshotFor`, finding 8).
- TanStack Query v5 reports `isError` when a refetch fails with cached data. The network header then
  hides its device counts and the Devices tab replaces the cached list with `LoadError` (361a11b).
- At 360 px device names are truncated in device rows and in the device connections card; latency
  labels overlap on the map.
- Russian copy: the pending row on `/devices` reads "хочет подключиться Дом" (missing preposition);
  the audit log has "приглашение для приглашение <id>" and an untranslated "Device wireguard portal
  enabled".

## Checks

Run from the repo root:

```sh
bun run lint
bun run typecheck
bun run test:unit
bun run test:integration        # docker, or EASYPLANE_TEST_DATABASE_URL=postgres://…
bun run --cwd apps/web test
bun run web:build
bun run --cwd apps/web api:check
```

Results on 2290368: lint and typecheck clean; unit 356/356 (44 files); integration 143/143
(21 files, external Postgres 17); web 252/252 (54 files); web build and `api:check` pass;
`openapi:generate` leaves the tree unchanged.

Not run: conformance tests, the Storybook build, checks on a physical phone or against real EasyTier
devices. Layout was checked in headless Chromium at 1440, 390 and 360 px, Russian locale, light
theme. Intermediate commits were not each tested on their own.
