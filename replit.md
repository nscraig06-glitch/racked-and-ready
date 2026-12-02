# Racked & Ready

A responsive, shared backshop operations app for preparing, cleaning, and putting away members' golf bags.

## Run & Operate

- Managed workflows: `artifacts/rackedandready: web` and `artifacts/api-server: API Server`.
- `pnpm run typecheck` — typecheck all packages.
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and validation schemas.
- `pnpm --filter @workspace/db run push` — apply development database schema.
- Authentication uses Replit-managed Clerk. Do not commit, print, or hardcode credentials.

## Source of truth

- User's requirements: `attached_assets/Racked_and_Ready_PRD_1793894022782.md`.
- API contract: `lib/api-spec/openapi.yaml`.
- Database schema: `lib/db/src/schema/`.
- Backend domains: `artifacts/api-server/src/routes/`.
- Workflow/matching logic: `artifacts/api-server/src/lib/`.
- Frontend pages: `artifacts/rackedandready/src/pages/`.
- Frontend theme: `artifacts/rackedandready/src/index.css`.

## Architecture

- API uses PostgreSQL-backed operational snapshots with row-level transaction locks. Imports, bag tasks, and accountability events commit together so concurrent device updates do not overwrite each other.
- Staff PINs and club access codes use salted scrypt hashes; opaque device session tokens are stored hashed. PIN failures lock an account for five minutes after five failures.
- Application roles are stored in the database and checked on the server. Privileged real-club actions require a Clerk account, not merely a staff phone PIN.
- The first authenticated user explicitly creates the single-club workspace. Subsequent users must match a verified email entered by the administrator.
- Browser clients use generated API hooks with cookie authentication. No explicit Clerk token handling in web requests.
- Operational dates use the club's saved IANA time zone, defaulting to Mountain Time for legacy snapshots. Tee sheet calendar dates remain YYYY-MM-DD strings and tee times remain local HH:mm values; event and shift timestamps stay UTC.
- Development database schema is applied with Drizzle; never add production startup-time DDL. Publishing manages the production schema.

## User-facing surface

The app includes the tee-time ordered pull list, CSV/Excel/paste import preview and changes, manual tee entries, bag registry, requests, cleaning and slot-confirmed racking, misplaced and cleaning reports, activity, settings, staff phone access, and shared-tablet kiosk mode.

Intelligent operations adds supervisor Analytics, rules-based Racked AI and a registry-backed Bag room map with versioned layout drafts/publishing. Kiosk Map/Alerts stay within controlled task surfaces. See `docs/intelligent-operations.md` for metric definitions, API/data boundaries, demo instructions, files and verification commands.

Operational evidence, alert metadata and map layouts are additive optional JSONB fields; no relational schema migration is required. New source writes and structured evidence commit atomically. Missing history and unknown physical location must remain explicit. No external LLM is configured or required.

At `/`, visitors see a labeled fictional demo isolated from real-club data. Sign in or create an account to set up the live club workspace. No default real staff PINs or club access codes are seeded.

Lost & Found adds a searchable inventory, private App Storage photos, staff-attributed item history and returns, supervisor retention/disposal decisions, simple kiosk intake, analytics and local Racked AI queries. It extends the existing transactional snapshot without replacing records or requiring a relational migration. See `docs/lost-found.md` for permissions, metric definitions, optional-feature boundaries and regression commands.

## Verification

Daily workflows pass the workspace TypeScript check and `pnpm --filter @workspace/api-server run test:workflows`.
An isolated-demo browser pass exercised CSV preview/commit/move/cancellation, staging preferences and custom locations, On Course, Taken Home/check-in/clean/rack, Range Only, EOD ordering, kiosk CSV attribution and registry cross-tab sync. Real-club phone and kiosk PIN entry were not exercised.

Workflow additions are optional fields in the existing transactional JSONB snapshot, with backward-compatible defaults; no relational schema migration or record reset is needed. Bag absence is independent of administrative activation. Current whereabouts persist across tee-sheet dates; import change timestamps are separate from physical status timestamps. Registry and operational board queries poll every five seconds.

Backward corrections Staged → Pulled, On course → Staged, and Returned → On course use `StatusInput.correctionFrom` to distinguish deliberate reversals from delayed forward clicks. The source status must still match both the task and current bag whereabouts. Corrections preserve cancellation/absence guards, require a staging location when returning to Staged, and audit the source/target with staff and device. Route regressions cover these rules and unchanged state after rejection. A focused isolated-demo browser pass verified all three menu actions, custom/standard staging locations, reload persistence, audit entries, pull-first rejection and stale correction rejection; real staff PIN verification remains separate.

Club appearance is an optional `appearance: { primaryColor, accentColor }` JSONB snapshot field. The dedicated `/appearance` endpoint permits supervisors/admins outside kiosk mode; `/settings` and `/staff` remain admin-only. Six-digit hex values are validated and changes audited. Missing appearance keeps the original CSS palette. Workspace themes are cleared on authentication changes rather than retained in browser storage. Workspace polling applies saved colors within five seconds; dirty appearance drafts are preserved.

`pnpm --filter @workspace/api-server run test:appearance` covers roles, hex validation, old-snapshot defaults, audit and unrelated-record preservation. The demo browser pass verified saves/reload, invalid input, dirty drafts, phone rendering, cross-tab sync, fresh-workspace isolation, kiosk rejection and restoring defaults. A contrast defect in accent buttons was corrected by pairing accent fills with accent foreground tokens.

Location & Regional Settings lives in Management → Settings & staff. Regional preferences are an optional snapshot field returned with legacy defaults by `/workspace`, saved through admin-only `/settings`, and distributed through workspace polling. The frontend uses workspace-scoped React context, not browser-persisted formatting preferences. IANA zones drive operational day boundaries, alert windows, analytics/comparisons/exports, and instant displays. Language is English only. Weekly hours support unset/closed/overnight days; seasonal dates are full local calendar dates. Hours and seasons are reference settings and do not gate existing workflows. Settings writes are audited but do not synthesize operational evidence or resolved alerts. No record reset or relational migration is required.

`pnpm --filter @workspace/api-server run test:regional` covers legacy defaults, DST (including gaps/repeats), UTC/fractional zones, formats, roles, validation, unchanged history and timezone-aware projections. `test:regional-http` verifies server persistence, independent demos, real-setting preservation, denied edits, and club-local board/overview/analytics/activity dates using disposable test demos only.

A focused regional-settings browser pass in an isolated demo verified character-by-character typing across polling, every new dropdown, all seven operating-hour pairs, closed/overnight behavior, seasonal validation, save/reload persistence, and configured dates/times on pull list/overview/activity/analytics/kiosk. The 390px phone layout had no horizontal overflow. Original demo preferences were restored. Real-club signed-in UI was not exercised.
