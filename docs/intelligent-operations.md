# Intelligent operations upgrade

## What is available

- **Analytics** (`/analytics`): ten KPIs, five chart groups, date/category/employee filtering, supported previous-period comparisons, rule-based insights, metric definitions, filtered CSV (including daily series and workload), and a print view.
- **Racked AI** (`/racked-ai`): a deterministic operational alert engine, configurable 5–120 minute warning window (30 initially), acknowledgements, recent source-resolved alerts, generated morning briefings and six supported read-only question intents.
- **Bag room map** (`/bag-room-map`): registry-backed slot search/details, assigned/found exception locations, recorded versus physically verified state, zoom/scroll, phone rack browsing, and a supervisor layout draft/preview/publish editor.
- **Kiosk** (`/kiosk`): Bag map and Alerts tabs with links back into the existing shared-tablet pull/clean task controls. Navigating these tabs does not select or renew an acting employee.

## Demonstrating the features

1. Open the app without signing in. It is an explicitly labelled fictional demo, separate for each browser session.
2. Existing demo sessions are not automatically replaced. If needed, use **Reset demo** on any new page, read the warning, and type **RESET DEMO**. This discards only that browser's fictional work.
3. Analytics defaults to the last seven Mountain dates. Try Today/30 days/custom, category and staff filters. Inspect definitions/coverage and compare CSV/print to the same filters. The fictional history spans 64 prior days.
4. Open Racked AI, choose **Generate Briefing**, and try the suggested questions. Acknowledge an alert: it remains active. Follow an outstanding pull to its existing task and mark it Pulled; its pull-risk/new-booking alert should leave the active feed after refresh and enter Recently Resolved.
5. Open the map and search **A-012**. Choose the result to locate its slot and view its member, recorded stage, scheduled task and physical-evidence labels.
6. Search **C-072**, then use the report's **Found C-074** link. Both locations indicate the same unresolved misplaced report, even though C-074 has no assigned registry bag. Merely viewing either location never resolves the report.
7. Use **Edit layout** to rename a rack, move its grid coordinates, create an area/rack or change its label pattern. Preview, save the draft, then publish after the save refresh. Reload to verify. Duplicate normalized labels are rejected; editing never changes registry assignments.
8. Use the existing Reports page to resolve the misplaced report, then revisit the assistant and map. The incident/alert indicators update through the existing five-second refresh.
9. Use Kiosk mode to try Map/Alerts and their task links. Privileged analytics/layout changes remain blocked in kiosk mode, including direct API calls.

Fresh/reset demos have 500 persisted slots in 20 racks and three fictional areas, 16 fictional current member bags, retained historical task/import/incident records, prospective-style evidence, and impending tee times relative to creation/reset. Demo tee times do not silently shift on later reads; reset explicitly when demonstrating on another day.

## Data and historical truth

No relational tables or migrations were required. The existing PostgreSQL `club_operations` JSONB snapshot gains optional fields:

- `evidence`: version, collection start, append-only events.
- `intelligence`: warning threshold, acknowledgements and up to 500 recent resolved alert summaries (30 shown in the feed).
- `storageMap`: revision, draft/published layouts and publish timestamp.

The transaction wrapper compares a source write with its prior snapshot and records structured task transitions/corrections, cleaning/override evidence, actual racking locations, absence/check-in, imports, and report creation/resolution before committing. Source data and its evidence share the same row lock and transaction. GET/HEAD and assistant query/briefing reads do not collect operational changes or renew kiosk selection.

Existing IDs, registry assignments and records are preserved. Legacy display defaults are computed without rewriting bags during reads. New live workspaces start with no invented floor plan or historical events. Registry slots absent from a published layout remain discoverable.

### Metric boundaries

- Stage counts are unique recorded completions per task operation cycle, by Mountain event date. Backward corrections, repeated clicks, location reconfirmations and restaging do not create extra completions.
- Scheduled/awaiting counts reflect the latest retained eligible tasks for selected **play dates**, not an invented past snapshot. Range-only requests are excluded from scheduled/timed demand but remain eligible outstanding tasks.
- The workload chart includes only timed tasks still awaiting pulling with future tee times inside the selected play dates. Overdue tasks remain operational alerts, not future demand.
- Cleaning compliance includes preceding same-cycle cleaning **or** an authorized override, with those categories displayed separately. Unverified preceding evidence makes the percentage unavailable. Nothing measures actual cleaning quality.
- Incident bars count reports created in the selected local dates. Open-incident history uses structured resolution evidence; unsupported historical values remain unavailable. The open misplaced KPI counts currently unresolved reports created in the filtered range.
- Staff filters use stable event actor IDs only. Unattributed legacy records are excluded and disclosed, never assigned to an employee by matching a display name.
- Equivalent-period event comparisons require coverage for both periods. A report ending today compares only through the equivalent Mountain time on the prior final date. Future/unrecorded stage history is null, not zero.
- An assigned slot, a fallback “Racked” display, or resolving a misplaced report does not confirm physical occupancy. Explicit rack confirmations are dated evidence; later physical movements or contradictory reports invalidate a current in-slot assertion.

## Permissions and privacy

Analytics/CSV, warning preferences, layout drafts and publishing require the existing supervisor/admin authorization, a privileged real-club Clerk session, and non-kiosk mode. Operational alerts, read-only assistant intents and published map projections use existing operational read permissions. Slot activity exposes safe bag-scoped event summaries, not privileged raw employee accountability notes.

Racked AI currently uses **rules-based generation only**. No AI provider, extra API key or new environment variable is required. Questions are limited to 500 characters; generation is limited to 12 requests per minute per operational namespace/actor on this server instance. Unsupported intents are declined, and historical management questions remain role-restricted. No member records, raw questions or private prompts are sent to any external service. No arbitrary SQL, code, tools or AI-driven task mutation is allowed.

External model wording is optional and deliberately not configured. Adding it later must retain a strict aggregate/intent whitelist, server-side credentials, timeouts, bounded cost, validated factual output, safe logs and deterministic fallback. Do not forward raw questions or records.

## API

All contracts are defined in `lib/api-spec/openapi.yaml`, with regenerated React Query and Zod clients.

- `GET /api/analytics/summary`, `/series`, `/insights`, `/export` — shared validated from/to/category/staffId filters; export returns CSV.
- `GET /api/intelligence/alerts`
- `POST /api/intelligence/briefing`, `/questions`, `/acknowledge`, `/preferences`
- `GET /api/bag-room/layout`, `/search?q=…`, `/slot?slot=…`
- `PUT /api/bag-room/layout/draft` — `{ revision, layout }`
- `POST /api/bag-room/layout/publish` — `{ revision }`
- `POST /api/demo/reset` — `{ confirmation: "RESET DEMO" }`, restricted to that caller's demo namespace.

Revisions are checked before both save and publish. An editor keeps its original revision while dirty; another supervisor's saved changes produce a warning, retain local edits and block overwriting. Loading the newer layout explicitly discards local edits. Acknowledgement records awareness; only changes in the underlying task/report/eligibility resolve operational alerts.

## Files

New backend modules under `artifacts/api-server/src/lib/`: `operational-evidence.ts`, `club-analytics.ts`, `operational-alerts.ts`, `racked-assistant.ts`, `storage-map.ts`, `intelligence-demo.ts`, `intelligence.test.ts`, `intelligence-http.test.ts`.

New backend router: `artifacts/api-server/src/routes/intelligent-operations.ts`.

Changed backend: `operation-store.ts`, `operation-types.ts`, `operation-seed.ts`, `bag-workflow.ts`, `tee-import.ts`, `bag-workflow.test.ts`, `routes/bags.ts`, `routes/index.ts`, and the API server's `package.json`.

New frontend under `artifacts/rackedandready/src/`: `pages/analytics.tsx`, `pages/racked-ai.tsx`, `pages/bag-room-map.tsx`, `components/intel-kit.tsx`, `components/bag-room-canvas.tsx`, `components/bag-room-editor.tsx`, and `lib/intel.ts`.

Changed frontend: `App.tsx`, `components/app-shell.tsx`, `pages/kiosk.tsx`, `pages/pull-list.tsx`, `pages/cleaning.tsx`, `pages/registry.tsx`, `pages/reports.tsx`.

Shared changes: `lib/api-spec/openapi.yaml` and its generated outputs in `lib/api-client-react/src/generated/` and `lib/api-zod/src/generated/`. No new runtime dependencies.

Documentation/context: this file, `replit.md`, and `.agents/memory/operational-evidence-and-ai-privacy.md` (product constraints only).

## Verification commands

```sh
pnpm --filter @workspace/api-spec run codegen
pnpm --filter @workspace/api-server run test:intelligence
pnpm --filter @workspace/api-server run test:intelligence-http
pnpm --filter @workspace/api-server run test:workflows
pnpm --filter @workspace/api-server run test:appearance
pnpm run typecheck
BASE_PATH=/ PORT=80 pnpm run build
```

The HTTP test requires the managed API workflow and proxy to be running. It creates a fresh cookie-isolated demo, checks persisted PostgreSQL state and permissions, then resets only its own fictional data. It never selects the live-club namespace.

The build-only BASE_PATH/PORT values above provide valid configuration while compiling all workspace artifacts; managed workflows continue to supply the actual runtime routing/ports.

### Executed results

- OpenAPI generation, all 10 intelligence test groups, workflow regressions, appearance checks, workspace type checks/builds, and HTTP/PostgreSQL integration checks passed. After the final editor-only change, its frontend type check and production build also passed.
- HTTP checks confirmed unchanged registry data after new read/report/layout operations, persisted evidence and layouts, stale-revision rejection, actual filter/export values, source-driven alert resolution, acknowledgement semantics, demo-only reset, and kiosk permission/idle-attribution guards.
- The coordinated fictional-demo browser checks confirmed 500 slots/20 racks with zero overlapping rack boxes, member and assigned/found-slot search, no incident resolution from viewing, duplicate-label rejection, preserved unsaved preview edits, publish status, and persistence across both page reload and an actual managed API restart.
- A final two-page concurrent-edit check passed: polling retained one page's unsaved edits, detected the other page's save, blocked stale overwrites, loaded the latest draft only after explicit discard, and saved the next change with the correct revision. Both pages converged without errors.
- Desktop, tablet 1024×768 and phone 390×844 checks passed without horizontal page overflow. The tablet map uses its full available width; phones use grouped rack browsing.
- The connected browser journey generated a rules-based briefing/question, followed a risk alert to its existing pull task, marked it Pulled, saw the alert in Recently Resolved, saw the same map slot recorded as Pulled with unverified physical whereabouts, and confirmed Today's recorded pulls increased **10 → 11** and awaiting pulls decreased **6 → 5**.
- Analytics date/custom/category/staff requests changed displayed data. CSV downloaded metrics plus daily/workload series and generation time. The print action invoked `window.print`. Kiosk alert/workflow/map links stayed inside the controlled kiosk surface with no management controls.
- The connected browser journey captured **zero console errors, page errors or HTTP responses >=400** after the clean restart. Earlier development-only HMR errors during code generation were cleared by the managed workflow restart; they were not production build failures.
- Acknowledgement behavior was verified by unit/HTTP checks, not by a browser click. Real Clerk sign-in, real staff PIN/lockout and production member data were deliberately outside these fictional-demo browser checks.

## Known boundaries

- The existing live model is still one club plus isolated demos, not a newly implemented production multi-club tenancy system.
- No historical live data was fabricated. Older stage/compliance/as-of incident statistics may remain unavailable permanently.
- An external LLM is not connected; all current assistant output is explicitly rules-based.
- Operational evidence remains in the existing JSONB snapshot. Full-season volume/concurrent-tablet load should be measured before substantially expanding deployment size.
- The production build succeeds with Vite's advisory large-chunk warning; reporting/chart code can be lazy-loaded later. Existing UI helper sourcemap diagnostics are also non-fatal.
- The new browser checks use fictional demos. Separate real staff PIN/lockout rollout verification remains its own existing project work.
