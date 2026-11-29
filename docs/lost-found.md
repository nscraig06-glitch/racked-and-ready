# Lost & Found

Lost & Found is an additive part of the existing club workspace, available at
`/lost-found`. It does not replace bag, tee-sheet, staff or import records.

## Persistence and permissions

- The optional `lostFound` field extends the existing PostgreSQL operational
  snapshot. Old real-club snapshots default to empty inventory; fictional demos
  get 20 fictional examples. No relational migration or database reset is needed.
- Snapshot locking makes item-number allocation and record/history updates
  atomic. Item revisions reject conflicting edits instead of overwriting them.
- Signed-in active staff can log, browse, edit, arrange pickup and record returns.
  Donation, discard, retention decisions, threshold settings and removal of
  saved photos require the existing supervisor authorization.
- A shared kiosk can only log items. The server requires a current on-shift staff
  tile selection, including in the demo. Passive config reads do not refresh it.
- Completed item records remain available in historical filters and are
  read-only. There is no normal item-deletion endpoint.
- Suspected member links require an explicit selection. Member-number matching
  and display follow the existing server-side member-number permission; the
  kiosk cannot search member records.

## Photos

Photos use private Replit App Storage. JPEG, PNG and WebP uploads are limited to
5 MiB each and three photos per item. The browser uploads directly to a signed
PUT URL; the backend validates actual bytes and re-encodes images, limits
dimensions, strips image metadata, and stores a separate server-owned JPEG.
Private serving checks the current workspace and session. Object keys and signed
upload URLs are not stored as public inventory URLs. Removing a photo revokes
its serving receipt. Cancelled/abandoned intake uploads are not inventory items.

Keep `@google-cloud/storage` on its compatible v7 release line while using the
standard Replit sidecar credential configuration. The v9 transport attempts to
resolve a Google project ID even for bucket-scoped reads; signed upload URL
creation alone is not sufficient to verify storage compatibility.

## Optional features

- There is no vision provider configured. **Identify with Racked AI** explains
  this without blocking manual intake or making external AI calls. If vision is
  added later, suggestions must remain editable and cannot assign ownership.
- There is no cart registry in the current product. Staff can enter the cart
  number; the form supports a cart list if one is connected later.
- Staff are warned not to upload card numbers, ID documents, phone screens or
  other sensitive contents.
- No item is automatically disposed of. The default review threshold is
  **older than 30 local calendar days**, configurable by supervisors.

## Analytics and assistant definitions

The Lost & Found analytics section uses items **found** in the selected date
range for total found, returned cohort count, return rate and unclaimed count.
The rate is a percentage from 0 to 100. Return trends use actual return dates,
not found dates. This definition is shown beside the metrics.

Rules-based Racked AI reads retained inventory locally. It can report active
unclaimed items, rangefinders found in the last seven local dates, items awaiting
pickup and items returned this month. Kiosk answers expose aggregate counts
only, not inventory details or member suggestions.

## Verification commands

Run the managed API/web workflows before the HTTP checks.

```sh
pnpm run typecheck
pnpm --filter @workspace/api-server run test:lost-found
pnpm --filter @workspace/api-server run test:lost-found-http
PORT=24577 BASE_PATH=/ pnpm --filter @workspace/rackedandready run build
```

Domain checks cover validation, attribution, IDs, history, permissions, aging,
metrics, member-number restrictions and optimistic conflicts. HTTP checks use
a new cookie-isolated fictional demo, real PostgreSQL persistence and a real
private image upload/read. They also verify cross-session photo denial, kiosk
expiry, passive reads, image removal, metrics and demo reset. They never select
or modify the real club namespace. Browser checks are separate from these
commands.
