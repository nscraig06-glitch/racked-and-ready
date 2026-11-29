# Racked & Ready 2.0 audit

## Scope and safety

This is an in-place interface upgrade, not a second application or database.
A safety branch was recorded before implementation. Existing operational
snapshots, member registry, staff/PIN credentials, map layouts, Lost & Found
photo receipts, imports and audit history must remain intact.

## Route-to-category map

| Category | Destination | Existing URL / access |
| --- | --- | --- |
| Overview | New operational overview | `/overview`, regular-mode staff |
| Overview | Racked AI | `/racked-ai`, existing read-only permission checks |
| Operations | Pull list and bag requests | `/pull-list`, existing staff workflows |
| Operations | Clean & rack | `/cleaning`, existing staff workflows |
| Operations | Tee sheet and import history | `/tee-sheet`, existing CSV/import permissions |
| Bag Room | Interactive map / saved layout | `/bag-room-map`, existing edit authorization |
| Bag Room | Bag registry | `/registry`, existing edit authorization |
| Bag Room | Storage issues | `/reports?type=misplaced`, reuse existing report page |
| Equipment & Reports | Lost & Found | `/lost-found`, existing roles |
| Equipment & Reports | Incident reports | `/reports`, existing report workflows |
| Equipment & Reports | Cleaning complaints | `/reports?type=cleaning`, reuse existing report page |
| Management | Analytics | `/analytics`, supervisors/admins |
| Management | Activity | `/activity`, preserve existing staff access |
| Management | Club identity / appearance | `/settings?section=appearance`, existing supervisor-only appearance save |
| Management | Staff management / settings | `/settings`, admins only |
| Separate launcher | Staff kiosk | `/kiosk`, preserve server entry/exit checks |

Do not create cart, equipment-maintenance, or duplicate map modules: the current
repository has no functional cart registry or maintenance subsystem.

## Integration risks and controls

- Preserve existing route paths and query parameters, including focused bag,
  map slot, date and filter links.
- Keep component declarations and query keys stable. Removing unnecessary shell
  remounts must not remove the route-reset behavior of the error boundary.
- Navigation visibility is not authorization. Existing server checks stay in
  force; the Overview response excludes management metrics for ordinary staff
  and is unavailable to a true shared-kiosk session.
- A management category is only organizational: Activity remains available to
  staff, while settings, appearance and analytics keep their different roles.
- Use semantic branding variables without making danger/warning/success colors
  depend on a club-selected accent.
- Dashboard counts are from retained operational records. Missing historical
  cleaning evidence is unavailable, not fabricated compliance.
- Use the existing request, report, import, map, and Lost & Found components.
  Do not copy or recreate their domain logic to simplify presentation.
- Kiosk remains a dedicated shared-device surface with recent staff selection,
  on-shift checks, PIN verification, supervisor exit, and no normal management
  sidebar. Authorized personal-device workflows remain available.

## Verification scope

Run existing unit and route regressions, TypeScript and production builds.
Use an isolated fictional demo for browser navigation, overview drilldowns,
actual form typing, import comparison, corrections, cleaning/racking, map/registry,
Lost & Found, and shared-kiosk workflows. Use separately isolated real-namespace
test fixtures for staff-PIN and supervisor exit checks if supported without
touching existing club records. Record exact coverage and limitations; never
claim a workflow was tested merely because its control renders.

## Delivered interface and data definitions

- Five expandable navigation groups, role-filtered management links, matching
  breadcrumbs, a focus-trapped mobile drawer, and mobile operational shortcuts.
- `/overview` is the regular-mode landing page; previous URLs remain valid.
- Overview polls a validated, read-only projection of actual records every
  fifteen seconds. It does not create tasks or evidence, renew kiosk identity,
  send member records to an external AI provider, or fabricate history.
- Six numbers show today's pending, pulled and racked task states; active
  returned bags across dates; future Mountain-time tee groups; and unresolved
  reports. These definitions are available on the page.
- Upcoming groups combine accepted import rows and timed manual/request tasks.
  Bag identity deduplicates overlapping sources; cancellations and range-only
  requests cannot add scheduled groups. Guests remain visible in totals.
- Management values are omitted from staff responses, and the endpoint rejects
  true kiosk sessions. Event completions remain distinct from present task
  states. Missing compliance history displays as unavailable.
- The existing rules-based briefing, alerts, map, requests, reporting and Lost &
  Found workflows are reused, rather than copied or replaced.
- Kiosk Home prioritizes six frontline destinations and retains check-in,
  recent employee selection, shift expiry, protected exit and idle return.
- Kiosk batch pulling, staging and cleaning use the existing TaskOps checks,
  PIN flow, staging-preference dialog and feedback. Racking stays per bag so
  confirmation of each slot cannot be skipped.
- Ordinary staff and kiosks can file misplaced-bag reports; only the existing
  supervisor path can file cleaning complaints. The server permissions are
  unchanged.
- Pull-list search, time order and sorting remain primary controls. Racked/chime
  preferences are under More options without unmounting their state.
- The shared headings, metrics, panels and empty states were made calmer. Club
  appearance variables and the established status palette were retained.

## Verification completed

- Workspace TypeScript check passed.
- Frontend production build and API build passed. Vite still reports existing
  UI source-map warnings and a large JavaScript chunk; these are not failures.
- All existing backend suites passed: workflows/corrections, optional member
  numbers/imports, appearance, intelligence, intelligence HTTP/PostgreSQL, Lost &
  Found domain, and Lost & Found HTTP/private-image storage.
- New Overview checks passed for read-only behavior, totals, source
  deduplication, guests, cancellations, carry-over cleaning, absent bags,
  local-time scheduling, staff/supervisor/admin separation and missing history.
- Existing workflow tests now also verify real (non-demo) correct/incorrect PIN
  hashing, rather than relying only on the demo PIN bypass.
- HTTP/PostgreSQL checks additionally verify Overview leaves bags, tasks,
  imports, staff, reports, history, layout and Lost & Found unchanged and denies
  true kiosk access.
- All 13 existing Chromium input/focus/dropdown interaction checks passed with
  zero console errors, failed requests or HTTP errors. No tests were deleted.
- Four additional Chromium checks now cover phone kiosk bounds, kiosk-specific
  reporting and exit to Overview, phone report-dialog bounds with normal
  supervisor permissions, and tablet task-card wrapping. All 17 checks passed
  after the browser findings were fixed.
- Desktop Overview, phone Overview and tablet Kiosk were visually checked.
- Demo browser testing is not proof of real Clerk or real-PIN login.

### End-to-end browser result

The browser used a fresh, signed-out context and verified `demo: true` before
writes. No real club records or global resets were used.

Passed:

- Overview values matched the API; all five groups expanded, active navigation
  was correct, quick actions worked, and map/report/appearance deep links worked.
- A uniquely named fictional registry bag was created and survived reload.
- An Overview request went through Pulled, Staged, correction back to Pulled,
  Staged again, Returned, Cleaned and individually confirmed Racked. Its slot
  identity and final state survived refresh.
- Two CSV imports auto-mapped, showed the Added/Moved/Removed comparison, and
  retained the already-pulled cancelled player's return instruction without the
  obsolete cancellation summary box.
- Kiosk check-in/selection, batch pulling, the staging dialog, misplaced-report
  submission, Lost & Found photo intake and saved-item lookup worked.
- Phone drawer focus stayed inside, Escape closed it, selecting a destination
  closed it, and every group was reachable.
- Pull-list search retained focus, secondary options appeared, Earliest/Latest
  reversed groups, sort options remained available, and request/report drafts
  survived polling.

The first pass found phone kiosk/header and report-dialog overflow, tablet
task-card overlap, demo kiosk complaint visibility and an exit-to-Settings
destination. These were fixed. The targeted Chromium assertions and subsequent
phone/tablet screenshots confirmed the corrections; the long journey was not
unnecessarily rerun.

Remaining verification limits:

- Real Clerk sign-in, real shared-device check-in and real supervisor-PIN exit
  were not browser-tested. Existing server guards stayed unchanged; non-demo
  PIN hashing and kiosk attribution/expiry/permission checks passed separately.
- The long journey's final To pull view was empty after its imports, so it did
  not observe nonempty numeric and lettered sections. The grouping logic was
  not changed by this redesign; dropdown selection and time-order behavior
  passed.
- The generated Lost & Found fixture photo appeared dark. Upload, save and
  retrieval passed; the tiny synthetic image is not a photo-quality test.

## Files changed

Frontend, relative to `artifacts/rackedandready/`:

- `src/App.tsx`
- `src/components/app-shell.tsx`
- `src/components/kit.tsx`
- `src/components/intel-kit.tsx`
- `src/components/task-card.tsx`
- `src/components/ui/dialog.tsx`
- `src/pages/overview.tsx` (new)
- `src/pages/kiosk.tsx`
- `src/pages/pull-list.tsx`
- `src/pages/reports.tsx`
- `src/pages/settings.tsx`
- `src/pages/access.tsx`
- `tests/input-interactions.mjs`

Server, relative to `artifacts/api-server/`:

- `package.json`
- `src/routes/index.ts`
- `src/routes/overview.ts` (new)
- `src/lib/operations-overview.ts` (new)
- `src/lib/operations-overview.test.ts` (new)
- `src/lib/bag-workflow.test.ts`
- `src/lib/intelligence-http.test.ts`

Contract and generated files:

- `lib/api-spec/openapi.yaml`
- `lib/api-client-react/src/generated/api.ts`
- `lib/api-client-react/src/generated/api.schemas.ts`
- `lib/api-zod/src/generated/api.ts`
- `lib/api-zod/src/generated/types/index.ts`
- `lib/api-zod/src/generated/types/operationsOverview.ts` (new)
- `lib/api-zod/src/generated/types/overviewManagement.ts` (new)
- `lib/api-zod/src/generated/types/overviewStats.ts` (new)
- `lib/api-zod/src/generated/types/upcomingOperation.ts` (new)

Documentation:

- `docs/redesign-audit.md` (this file)
- `.agents/memory/pilot-operating-constraints.md` (shared-kiosk product boundary)

No database migrations, deployment configuration, artifact routing, external AI
integration, UI dependencies, existing map module, or existing Lost & Found
implementation were replaced.

## Demonstrating the redesign

1. Open `/overview` signed out to use the visibly marked, isolated fictional
   demo. Counts and alerts come from its saved records.
2. Expand each navigation group. Open the map, registry, Lost & Found, reports,
   analytics and appearance through the existing pages.
3. Request a bag from Overview, then use Operations to pull and stage it.
   Return, clean and individually confirm its rack slot through Clean & rack.
4. Use More options on the Pull list for secondary preferences; To pull still
   exposes the remembered tee-time/numbered/lettered grouping and time order.
5. Launch Staff Kiosk, select an on-shift name, and try the large Home actions.
   Select waiting/returned bags for safe batch updates, then return Home.
6. On a phone, use Today/Pull/Clean/Find bag or More for the complete menu.
7. For real operation, sign in through the existing account/PIN flow. A
   supervisor opens a shared kiosk; employee actions require a current
   selection, and exiting it still requires the supervisor flow.
