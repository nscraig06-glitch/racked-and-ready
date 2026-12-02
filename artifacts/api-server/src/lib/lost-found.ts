import type { z } from "zod";
import type * as V from "@workspace/api-zod";
import type { Context } from "./operation-types";
import type { LostRecord } from "./lost-found-types";
import { actor, assert, canViewMemberNumbers, log, readAccess, supervisor } from "./operation-store";
import { emptyLostStore, seedLostFound } from "./lost-found-demo";
import { localDate, shiftDate } from "./operational-evidence";
import { uid } from "./operation-seed";
import { DEFAULT_CLOCK } from "@workspace/club-regional";
import { clubZone } from "./regional-settings";

export const activeLost = (item: LostRecord) => ["available", "awaiting_pickup"].includes(item.status);
export function lostActor(ctx: Context) {
  if (ctx.session.kiosk) {
    const selected = ctx.state.staff.find(s => s.id === ctx.session.selectedStaffId && s.active && s.onShift);
    assert(selected && Date.parse(selected.expiresAt ?? "") > Date.now() && ctx.session.selectedAt > 0 &&
      Date.now() - ctx.session.selectedAt < 60000, "Tap your staff tile before logging an item.", 403);
  }
  return actor(ctx);
}
export function lostStore(ctx: Context) {
  if (!ctx.state.lostFound && ctx.demo) seedLostFound(ctx.state);
  return ctx.state.lostFound ??= emptyLostStore();
}
export function lostBrowse(ctx: Context) {
  readAccess(ctx);
  assert(!ctx.session.kiosk, "Inventory management is unavailable in kiosk mode. Use Log Found Item.", 403);
}
export function lostAge(date: string, clock = new Date(), zone = DEFAULT_CLOCK.timeZone) {
  return Math.max(0, Math.floor((Date.parse(`${localDate(clock, zone)}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86400000));
}
export function validLostDate(value: string, allowFuture = false, zone = DEFAULT_CLOCK.timeZone) {
  const instant = new Date(`${value}T12:00:00Z`);
  assert(/^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(instant.getTime()) && instant.toISOString().slice(0, 10) === value, "Choose a valid date.");
  assert(allowFuture || value <= localDate(new Date(), zone), "Date found cannot be in the future.");
}
export function lostConfig(ctx: Context) {
  readAccess(ctx);
  return {
    retentionDays: lostStore(ctx).retentionDays,
    canManage: !ctx.session.kiosk && !!ctx.actor && ctx.actor.role !== "staff" && (ctx.demo || !!ctx.clerkId),
    canBrowse: !ctx.session.kiosk,
    visionAvailable: false, storageAvailable: !!process.env.PRIVATE_OBJECT_DIR,
    visionMessage: "Image identification is not configured. Enter and review item details manually. No image or member data is sent to external AI.",
    carts: [] as string[],
  };
}
export function lostItem(ctx: Context, id: string) {
  const item = lostStore(ctx).items.find(i => i.id === id);
  assert(item, "Lost item not found.", 404);
  return item;
}
export function lostView(ctx: Context, item: LostRecord) {
  const photos = lostStore(ctx).photos.filter(p => p.itemId === item.id && item.photoIds?.includes(p.id))
    .map(({ id, name, url, size, contentType }) => ({ id, name, url, size, contentType }));
  return { ...item, ageDays: lostAge(item.dateFound, new Date(), clubZone(ctx.state)), photos };
}
export function lostInventory(ctx: Context, clock = new Date()) {
  lostBrowse(ctx);
  const store = lostStore(ctx), zone = clubZone(ctx.state), date = localDate(clock, zone);
  return {
    items: [...store.items].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(i => lostView(ctx, i)),
    active: store.items.filter(activeLost).length,
    foundToday: store.items.filter(i => i.dateFound === date).length,
    returnedThisMonth: store.items.filter(i => i.returnRecord && localDate(new Date(i.returnRecord.at), zone).slice(0, 7) === date.slice(0, 7)).length,
    awaitingPickup: store.items.filter(i => i.status === "awaiting_pickup").length,
    aging: store.items.filter(i => activeLost(i) && lostAge(i.dateFound, clock, zone) > store.retentionDays).length,
    retentionDays: store.retentionDays,
  };
}
function details(ctx: Context, input: z.infer<typeof V.CreateLostItemBody>, old?: LostRecord) {
  validLostDate(input.dateFound, false, clubZone(ctx.state));
  const description = input.description.trim(), locationFound = input.locationFound.trim();
  assert(description && locationFound, "Description and location found are required.");
  const memberId = input.memberId?.trim() ?? "";
  assert(!ctx.session.kiosk || !memberId, "Member matching is unavailable on the shared kiosk.", 403);
  const member = memberId ? ctx.state.bags.find(b => b.id === memberId) : undefined;
  assert(!memberId || member, "Choose a member from this club's registry.");
  const user = lostActor(ctx), store = lostStore(ctx);
  const photoIds = [...new Set(input.photoIds ?? old?.photoIds ?? [])];
  assert(photoIds.length <= 3, "Add at most three photographs.");
  for (const id of photoIds) {
    const photo = store.photos.find(p => p.id === id);
    assert(photo && (old && photo.itemId === old.id || !photo.itemId && photo.staffId === user.id), "Photo is not available for this record.", 403);
  }
  if (old?.photoIds?.some(id => !photoIds.includes(id))) supervisor(ctx);
  const clean = (s?: string) => (s ?? "").trim();
  return {
    category: input.category, description, locationFound, dateFound: input.dateFound,
    brand: clean(input.brand), colour: clean(input.colour), identifyingMarks: clean(input.identifyingMarks),
    cartNumber: clean(input.cartNumber), suspectedOwner: member?.name ?? clean(input.suspectedOwner), memberId,
    notes: clean(input.notes), storageLocation: clean(input.storageLocation), photoIds,
  };
}
export function createLost(ctx: Context, input: z.infer<typeof V.CreateLostItemBody>) {
  const user = lostActor(ctx), store = lostStore(ctx), data = details(ctx, input);
  assert(store.items.length < 25000, "Inventory limit reached. Contact your club administrator.");
  const id = `LF-${String(store.nextNumber++).padStart(4, "0")}`, at = new Date().toISOString();
  const item: LostRecord = { ...data, id, revision: 1, status: "available", createdAt: at, updatedAt: at,
    loggedBy: user.name, loggedById: user.id,
    history: [{ id: uid(), action: "Item logged", at, staffId: user.id, staffName: user.name, note: "Found item recorded." }] };
  store.items.push(item);
  store.photos.filter(p => data.photoIds.includes(p.id)).forEach(p => { p.itemId = id; });
  log(ctx, "Lost item logged", `${id} · ${item.category}`);
  return lostView(ctx, item);
}
export function updateLost(ctx: Context, id: string, input: z.infer<typeof V.UpdateLostItemBody>) {
  lostBrowse(ctx);
  const user = actor(ctx), item = lostItem(ctx, id);
  assert(activeLost(item), "Completed records cannot be edited. Their history is retained.", 409);
  assert(item.revision === input.revision, "This item changed on another device. Reopen the latest record before saving.", 409);
  const data = details(ctx, input, item), at = new Date().toISOString();
  const removed = item.photoIds?.filter(p => !data.photoIds.includes(p)) ?? [];
  Object.assign(item, data, { updatedAt: at, revision: item.revision + 1 });
  lostStore(ctx).photos.filter(p => data.photoIds.includes(p.id)).forEach(p => { p.itemId = id; });
  // Removed images are no longer served, even if a browser retained their old URL.
  lostStore(ctx).photos = lostStore(ctx).photos.filter(p => !removed.includes(p.id));
  item.history.push({ id: uid(), action: "Details edited", at, staffId: user.id, staffName: user.name,
    note: removed.length ? `${removed.length} photograph(s) removed by supervisor.` : "Item details updated." });
  log(ctx, "Lost item edited", id);
  return lostView(ctx, item);
}
export function changeLost(ctx: Context, id: string, input: z.infer<typeof V.ChangeLostItemStatusBody>) {
  lostBrowse(ctx);
  const user = actor(ctx), item = lostItem(ctx, id);
  assert(input.confirmed, "Confirm this action before continuing.");
  assert(item.revision === input.revision, "This item changed on another device. Reopen it before continuing.", 409);
  assert(activeLost(item), "This item is already completed. The retained record cannot be changed.", 409);
  if (["donated", "discarded", "retain"].includes(input.action)) {
    supervisor(ctx);
    assert(input.notes?.trim(), "Record the reason for this club-policy decision.");
  }
  const at = new Date().toISOString();
  if (input.action === "returned") {
    const member = input.memberId ? ctx.state.bags.find(b => b.id === input.memberId) : undefined;
    assert(!input.memberId || member, "Member reference does not belong to this club.");
    const recipient = input.recipient?.trim() || member?.name;
    assert(recipient, "Record the recipient name or select an authorized member.");
    item.returnRecord = { recipient, memberId: member?.id, at, staffId: user.id, staffName: user.name, notes: input.notes?.trim() ?? "" };
  }
  const action = input.action === "retain" ? "Retained by club policy" : `Marked ${input.action.replace("_", " ")}`;
  if (input.action !== "retain") item.status = input.action;
  item.updatedAt = at; item.revision++;
  item.history.push({ id: uid(), action, at, staffId: user.id, staffName: user.name, note: input.notes?.trim() ?? "" });
  log(ctx, `Lost item ${input.action}`, id);
  return lostView(ctx, item);
}
export function lostMembers(ctx: Context, q: string) {
  lostBrowse(ctx);
  const term = q.trim().toLowerCase();
  if (term.length < 2) return [];
  const numbers = canViewMemberNumbers(ctx);
  return ctx.state.bags.filter(b => b.active && (b.name.toLowerCase().includes(term) || numbers && b.memberNumber?.toLowerCase().includes(term)))
    .slice(0, 8).map(b => ({ id: b.id, name: b.name, slot: b.slot, ...(numbers && b.memberNumber ? { memberNumber: b.memberNumber } : {}) }));
}
export function lostMetrics(ctx: Context, from = "", to = "", clock = new Date()) {
  supervisor(ctx);
  if (from) validLostDate(from, true);
  if (to) validLostDate(to, true);
  assert(!from || !to || from <= to, "Start date must precede end date.");
  const all = lostStore(ctx).items, items = all.filter(i => (!from || i.dateFound >= from) && (!to || i.dateFound <= to));
  const counts = (values: string[]) => {
    const map = new Map<string, number>();
    for (const label of values) map.set(label, (map.get(label) ?? 0) + 1);
    return [...map].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  };
  const returned = items.filter(i => i.returnRecord).length;
  return { totalFound: items.length, totalReturned: returned, returnRate: items.length ? returned / items.length * 100 : 0,
    unclaimed: items.filter(activeLost).length, categories: counts(items.map(i => i.category)),
    locations: counts(items.map(i => i.locationFound)),
    trends: counts(all.filter(i => i.returnRecord && (!from || localDate(new Date(i.returnRecord.at), clubZone(ctx.state)) >= from) &&
      (!to || localDate(new Date(i.returnRecord.at), clubZone(ctx.state)) <= to)).map(i => localDate(new Date(i.returnRecord!.at), clubZone(ctx.state)).slice(0, 7))).sort((a, b) => a.label.localeCompare(b.label)),
    definition: `Found counts, return rate and unclaimed counts use items found within the selected dates. Return rate is the percentage of that cohort returned so far. Return trends use actual return dates. Data as of ${localDate(clock, clubZone(ctx.state))}; no missing history is inferred.` };
}
export function lostAnswer(ctx: Context, q: string, clock: Date) {
  readAccess(ctx);
  const items = lostStore(ctx).items, zone = clubZone(ctx.state), date = localDate(clock, zone);
  let matching = items, label = "retained lost items";
  if (/rangefinder/.test(q)) { matching = matching.filter(i => i.category === "Rangefinders"); label = "rangefinders"; }
  if (/week/.test(q)) { matching = matching.filter(i => i.dateFound >= shiftDate(date, -6) && i.dateFound <= date); label += " found in the last 7 local dates"; }
  if (/pickup|pick.up/.test(q)) { matching = matching.filter(i => i.status === "awaiting_pickup"); label = "items awaiting pickup"; }
  else if (/returned/.test(q)) {
    matching = matching.filter(i => i.returnRecord && (!/month/.test(q) || localDate(new Date(i.returnRecord.at), zone).slice(0, 7) === date.slice(0, 7)));
    label = /month/.test(q) ? "items returned this month" : "returned items";
  } else if (/unclaimed|lost items|lost and found|lost & found/.test(q)) { matching = matching.filter(activeLost); label = "active unclaimed items"; }
  return {
    answer: `${matching.length} ${label} are recorded.`,
    facts: ctx.session.kiosk ? ["Detailed inventory and ownership suggestions are available outside kiosk mode."] :
      matching.slice(0, 8).map(i => `${i.id} · ${i.description} · ${i.locationFound} · ${i.dateFound} · ${i.status.replace("_", " ")}`),
    actions: ctx.session.kiosk ? [] : [{ label: "Open Lost & Found", href: "/lost-found" }],
  };
}
