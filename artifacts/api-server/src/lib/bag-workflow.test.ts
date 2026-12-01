import { strict as assert } from "node:assert";
import { currentBag, recentChange } from "./bag-workflow";
import { demoState } from "./operation-seed";
import { commit } from "./tee-import";
import { actor, supervisor, hashSecret, verifyPin } from "./operation-store";
import { boardFor, changeStatus } from "../routes/bags";
import type { Context } from "./operation-types";

const state = demoState();
// The redesign must retain actual PIN verification; demo-mode bypass is not proof.
const pinStaff = { ...state.staff[0]!, pinHash: hashSecret("7351"), failedAttempts: 0, lockedUntil: 0 };
assert.throws(() => verifyPin(pinStaff, "7350", false), /Incorrect PIN/);
assert.equal(pinStaff.failedAttempts, 1);
verifyPin(pinStaff, "7351", false);
assert.equal(pinStaff.failedAttempts, 0);
const task = state.tasks[0];
const clock = new Date("2026-11-19T19:00:00Z"); // noon Mountain
task.date = "2026-11-19"; task.teeTime = "14:30"; task.changedAt = "2026-11-18T00:00:00Z";
assert.equal(recentChange(task, clock), true);
task.teeTime = "14:31"; assert.equal(recentChange(task, clock), false);
task.changedAt = "2026-11-19T16:30:00Z"; assert.equal(recentChange(task, clock), true);
task.changedAt = "2026-11-19T16:29:59Z"; assert.equal(recentChange(task, clock), false);
task.oldTeeTime = "13:00"; assert.equal(recentChange(task, clock), true);
const bag = state.bags[0];
task.status = "staged"; task.location = "Cart"; task.date = "2020-01-01"; task.updatedAt = "2030-01-01T00:00:00Z";
assert.equal(currentBag(state, bag).currentStatus, "staged");
bag.currentStatus = "pulled";
assert.equal(currentBag(state, bag).currentStatus, "staged", "the newest task is authoritative over a stale bag snapshot");
bag.takenHome = true; assert.equal(currentBag(state, bag).currentLocation, "With member");
bag.takenHome = false; bag.currentStatus = "racked";
state.evidence!.events.push({ id: "test-reset-boundary", namespace: "test", kind: "reset",
  at: "2040-01-01T00:00:00Z", date: "2040-01-01", staffId: "", bagId: bag.id, taskId: "",
  from: "staged", to: "racked", slot: bag.slot, actualSlot: "", sourceId: "test-reset-boundary",
  cycleId: "", cleaning: "", overrideReason: "" });
assert.equal(currentBag(state, bag).currentStatus, "racked", "the reset boundary supersedes retained older task states");
const ctx = { state, demo: true, clerkId: "", actor: state.staff[0], session: {
  namespace: "test", userId: "", kiosk: false, selectedStaffId: state.staff[0].id, selectedAt: Date.now(), expiresAt: Date.now() + 999999,
} } as Context;
const originalCount = state.bags.length, date = "2026-11-20";
const originalImports = state.imports.filter(i => i.date === date).length;
bag.takenHome = false;
commit(ctx, { date, source: "csv", rows: [{ playerName: bag.name, teeTime: "12:00", bagId: bag.id }] });
const created = state.tasks.find(t => t.date === date && t.bagId === bag.id)!;
commit(ctx, { date, source: "csv", rows: [{ playerName: "Guest", teeTime: "12:00" }] });
assert.equal(created.cancelled, true); assert.ok(created.changedAt);
bag.takenHome = true;
commit(ctx, { date, source: "csv", rows: [{ playerName: bag.name, teeTime: "14:00", bagId: bag.id }] });
assert.equal(created.cancelled, true); assert.equal(bag.takenHome, true);
assert.equal(state.bags.length, originalCount); assert.equal(state.imports.filter(i => i.date === date).length - originalImports, 3);
// Check-in creates a new return task. Reimports must not reuse the old absent task.
created.status = "taken_home";
bag.takenHome = false;
const returning = { ...created, id: "checked-in-task", cancelled: false, status: "returned" as const, teeTime: "", updatedAt: "2032-01-01T00:00:00Z" };
state.tasks.push(returning);
commit(ctx, { date, source: "csv", rows: [{ playerName: bag.name, teeTime: "15:00", bagId: bag.id }] });
assert.equal(returning.teeTime, "15:00"); assert.equal(returning.status, "returned");
assert.equal(created.status, "taken_home");
ctx.demo = false; ctx.actor = { ...state.staff[0], role: "staff" }; ctx.clerkId = "";
assert.ok(actor(ctx)); assert.throws(() => supervisor(ctx));
commit(ctx, { date, source: "csv", rows: [{ playerName: bag.name, teeTime: "15:30", bagId: bag.id }] });
assert.equal(state.imports.at(-1)?.importedBy, ctx.actor.name);
// Exercise the actual functions installed on the GET board / POST status routes.
ctx.session.kiosk = true;
ctx.session.selectedStaffId = "";
ctx.session.selectedAt = 0;
assert.ok(boardFor(ctx, { date }).tasks);
assert.equal(ctx.session.selectedAt, 0);
ctx.session.selectedStaffId = state.staff[0].id;
state.staff[0].onShift = true;
state.staff[0].expiresAt = "2050-01-01T00:00:00Z";
const expiredAt = Date.now() - 61000;
ctx.session.selectedAt = expiredAt;
for (let n = 0; n < 15; n++) boardFor(ctx, { date });
assert.equal(ctx.session.selectedAt, expiredAt);
assert.throws(() => actor(ctx), /Tap your on-shift name/);
ctx.session.kiosk = false;
ctx.state.pinEveryAction = false;
const staged = { ...returning, id: "restage-test", status: "staged" as const, location: "Cart", bagId: state.bags[1].id };
const pulled = { ...returning, id: "batch-stage-test", status: "pulled" as const, bagId: state.bags[2].id };
const unpulled = { ...returning, id: "no-skip-test", status: "to_pull" as const, bagId: state.bags[3].id };
state.tasks.push(staged, pulled, unpulled);
changeStatus(ctx, { taskIds: [staged.id], status: "staged", alternateLocation: true, location: "Starter hut" });
assert.equal(staged.location, "Starter hut"); assert.equal(staged.alternateLocation, true);
changeStatus(ctx, { taskIds: [staged.id, pulled.id], status: "staged", usePreferences: true });
assert.equal(staged.status, "staged"); assert.equal(pulled.status, "staged");
assert.equal(staged.location, state.bags[1].stagingPreference || "On Rack");
assert.equal(pulled.location, state.bags[2].stagingPreference || "On Rack");
assert.throws(() => changeStatus(ctx, { taskIds: [unpulled.id], status: "staged", location: "Cart" }), /Pulled/);
// Corrections use the real route, including current whereabouts, staff and audit.
function correctionFixture(status: "staged" | "on_course" | "returned") {
  const state = demoState();
  state.pinEveryAction = false;
  const task = state.tasks[0], bag = state.bags.find(b => b.id === task.bagId)!;
  state.tasks = [task];
  task.status = status; task.cancelled = false; task.alternateLocation = true;
  task.updatedAt = "2000-01-01T00:00:00Z";
  task.location = status === "staged" ? "Starter hut" : status === "on_course" ? "On course" : "Return area";
  bag.active = true; bag.takenHome = false; bag.currentStatus = status; bag.currentLocation = task.location;
  const ctx = { state, demo: false, clerkId: "", actor: { ...state.staff[0], role: "staff", active: true },
    session: { namespace: "correction-test", userId: "", kiosk: false, selectedStaffId: "", selectedAt: 0,
      expiresAt: Date.now() + 999999 } } as Context;
  return { ctx, task, bag };
}
const corrections = [
  { from: "staged", to: "pulled", location: "Pulled · awaiting staging" },
  { from: "on_course", to: "staged", location: "Push Cart" },
  { from: "returned", to: "on_course", location: "On course" },
] as const;
for (const { from, to, location } of corrections) {
  const { ctx, task, bag } = correctionFixture(from);
  const originalSlot = bag.slot, originalPreference = bag.stagingPreference;
  const untouched = JSON.stringify(ctx.state);
  assert.throws(() => changeStatus(ctx, { taskIds: [task.id], status: to, location }),
    "A stale forward click must not become a correction");
  assert.equal(JSON.stringify(ctx.state), untouched);
  changeStatus(ctx, { taskIds: [task.id], status: to, correctionFrom: from, location, device: "phone" });
  assert.equal(task.status, to); assert.equal(task.location, location);
  assert.equal(bag.currentStatus, to); assert.equal(bag.currentLocation, location);
  assert.equal(task.alternateLocation, false);
  assert.equal(task.updatedBy, ctx.actor!.name);
  assert.notEqual(task.updatedAt, "2000-01-01T00:00:00Z");
  assert.equal(bag.slot, originalSlot); assert.equal(bag.stagingPreference, originalPreference);
  const event = ctx.state.activity.at(-1)!;
  assert.equal(event.action, "Bag status corrected");
  assert.equal(event.user, ctx.actor!.name); assert.equal(event.device, "phone");
  assert.equal(event.bagId, bag.id); assert.equal(event.status, to);
  assert.ok(event.details.includes(`${from.replace("_", " ")} → ${to.replace("_", " ")}`));
  // Reversing a mistake must not prevent normal progression afterward.
  changeStatus(ctx, { taskIds: [task.id], status: from, location: "Cart" });
  assert.equal(task.status, from); assert.equal(bag.currentStatus, from);

  for (const guard of ["cancelled", "takenHome", "inactive", "stale", "absentTask"] as const) {
    const f = correctionFixture(from);
    if (guard === "cancelled") f.task.cancelled = true;
    if (guard === "takenHome") f.bag.takenHome = true;
    if (guard === "inactive") f.bag.active = false;
    if (guard === "stale") {
      f.bag.currentStatus = "cleaned";
      f.ctx.state.tasks.push({ ...f.task, id: "newer-stale-task", status: "cleaned", updatedAt: "2099-01-01T00:00:00Z" });
    }
    if (guard === "absentTask") f.task.status = "taken_home";
    const before = JSON.stringify(f.ctx.state);
    assert.throws(() => changeStatus(f.ctx, { taskIds: [f.task.id], status: to, correctionFrom: from, location }));
    assert.equal(JSON.stringify(f.ctx.state), before, `Rejected ${guard} correction must not mutate state`);
  }
}
for (const options of [
  { location: "  Starter hut  ", alternateLocation: true },
  { usePreferences: true },
]) {
  const { ctx, task, bag } = correctionFixture("on_course");
  changeStatus(ctx, { taskIds: [task.id], status: "staged", correctionFrom: "on_course", ...options });
  assert.equal(task.location, options.usePreferences ? bag.stagingPreference || "On Rack" : "Starter hut");
  assert.equal(bag.currentLocation, task.location);
  assert.equal(task.alternateLocation, options.alternateLocation ?? false);
}
{
  const { ctx, task } = correctionFixture("on_course");
  const before = JSON.stringify(ctx.state);
  assert.throws(() => changeStatus(ctx, { taskIds: [task.id], status: "staged", correctionFrom: "on_course" }), /Choose Cart/);
  assert.equal(JSON.stringify(ctx.state), before);
  // A failed batch must not partially change locations or alternate-location markers.
  const cancelled = { ...task, id: "cancelled-correction", cancelled: true };
  ctx.state.tasks.push(cancelled);
  const batchBefore = JSON.stringify(ctx.state);
  assert.throws(() => changeStatus(ctx, { taskIds: [task.id, cancelled.id], status: "staged", correctionFrom: "on_course", location: "Cart" }), /cancelled/);
  assert.equal(JSON.stringify(ctx.state), batchBefore);
  assert.throws(() => changeStatus(ctx, { taskIds: [task.id], status: "pulled" }), /already in use/);
  assert.throws(() => changeStatus(ctx, { taskIds: [task.id], status: "pulled", correctionFrom: "on_course" }), /previous operational step/);
  assert.throws(() => changeStatus(ctx, { taskIds: [task.id], status: "staged", correctionFrom: "staged", location: "Cart" }), /moved/);
}
console.log("Correction routes passed: all three reversals, location selection, audit attribution, forward progression and safety guards.");
console.log("Route checks passed: unselected and idle kiosk reads, attribution expiry, location correction, mixed staging and pull-first guard.");
console.log("Workflow regressions passed: time boundaries, cross-day whereabouts, cancellation/history preservation, absence and staff guard.");

// Older operational tasks remain visible as warnings but never block a new day's pull.
{
  const state = demoState();
  const bag = state.bags[0]!, old = state.tasks[0]!;
  old.date = "2026-11-30"; old.status = "returned"; old.cancelled = false; old.location = "Return area";
  bag.currentStatus = "returned"; bag.currentLocation = "Return area"; bag.takenHome = false;
  const ctx = { state, demo: true, clerkId: "", actor: state.staff[0], session: {
    namespace: "stale-task-test", userId: "", kiosk: false, selectedStaffId: state.staff[0]!.id,
    selectedAt: Date.now(), expiresAt: Date.now() + 999999,
  } } as Context;
  const date = "2026-12-01";
  commit(ctx, { date, source: "csv", rows: [{ playerName: bag.name, teeTime: "08:10", bagId: bag.id }] });
  const todayTask = state.tasks.find(t => t.date === date && t.bagId === bag.id)!;
  const board = boardFor(ctx, { date });
  const displayed = board.tasks.find(t => t.id === todayTask.id)!;
  assert.equal(displayed.status, "to_pull");
  assert.equal(displayed.previousStatus, "returned");
  assert.equal(displayed.previousDate, "2026-11-30");
  changeStatus(ctx, { taskIds: [todayTask.id], status: "pulled" });
  assert.equal(todayTask.status, "pulled");
  assert.equal(old.status, "racked");
  assert.equal(old.location, bag.slot);
  assert.ok(state.activity.some(e => e.action === "Earlier task closed" && e.details.includes("Closed by next day's pull") && e.user === ctx.actor!.name));
  assert.equal(bag.currentStatus, "pulled");
  assert.equal(currentBag(state, bag).currentStatus, "pulled");
}

// One-tap rack confirmation closes the earlier cycle in its assigned slot.
{
  const state = demoState();
  const bag = state.bags[1]!, old = state.tasks[1]!;
  old.date = "2026-11-30"; old.status = "staged"; old.cancelled = false;
  bag.currentStatus = "staged"; bag.currentLocation = "Cart";
  const ctx = { state, demo: true, clerkId: "", actor: state.staff[0], session: {
    namespace: "rack-confirm-test", userId: "", kiosk: false, selectedStaffId: state.staff[0]!.id,
    selectedAt: Date.now(), expiresAt: Date.now() + 999999,
  } } as Context;
  const date = "2026-12-01";
  commit(ctx, { date, source: "csv", rows: [{ playerName: bag.name, teeTime: "08:20", bagId: bag.id }] });
  const todayTask = state.tasks.find(t => t.date === date && t.bagId === bag.id)!;
  changeStatus(ctx, { taskIds: [todayTask.id], status: "racked", closePreviousTasks: true, device: "phone" });
  assert.equal(old.status, "racked");
  assert.equal(old.location, bag.slot);
  assert.equal(todayTask.status, "to_pull");
  assert.equal(bag.currentStatus, "racked");
  assert.equal(currentBag(state, bag).currentStatus, "racked");
  assert.ok(state.activity.some(e => e.action === "Earlier task confirmed racked" && e.device === "phone" && e.user === ctx.actor!.name));
}

// Taken-home history is warned about but still permits a new-day pull after confirmation.
{
  const state = demoState();
  const bag = state.bags[2]!, old = state.tasks[2]!;
  old.date = "2026-11-30"; old.status = "taken_home"; old.cancelled = true;
  bag.currentStatus = "taken_home"; bag.currentLocation = "With member"; bag.takenHome = true;
  const ctx = { state, demo: true, clerkId: "", actor: state.staff[0], session: {
    namespace: "taken-home-new-day-test", userId: "", kiosk: false, selectedStaffId: state.staff[0]!.id,
    selectedAt: Date.now(), expiresAt: Date.now() + 999999,
  } } as Context;
  const date = "2026-12-01";
  commit(ctx, { date, source: "csv", rows: [{ playerName: bag.name, teeTime: "08:30", bagId: bag.id }] });
  const todayTask = state.tasks.find(t => t.date === date && t.bagId === bag.id)!;
  const displayed = boardFor(ctx, { date }).tasks.find(t => t.id === todayTask.id)!;
  assert.equal(displayed.previousStatus, "taken_home");
  changeStatus(ctx, { taskIds: [todayTask.id], status: "pulled" });
  assert.equal(todayTask.status, "pulled");
  assert.equal(old.status, "racked");
  assert.equal(bag.takenHome, false);
}

// Members with old Pulled and Returned work from different days both appear on a third date.
{
  const state = demoState();
  const firstBag = state.bags[4]!, secondBag = state.bags[5]!;
  const firstOld = state.tasks[4]!, secondOld = state.tasks[5]!;
  firstOld.date = "2026-12-01"; firstOld.status = "pulled"; firstOld.cancelled = false;
  secondOld.date = "2026-12-02"; secondOld.status = "returned"; secondOld.cancelled = false;
  firstBag.currentStatus = "pulled"; secondBag.currentStatus = "returned";
  const ctx = { state, demo: true, clerkId: "", actor: state.staff[0], session: {
    namespace: "multi-day-pull-test", userId: "", kiosk: false, selectedStaffId: state.staff[0]!.id,
    selectedAt: Date.now(), expiresAt: Date.now() + 999999,
  } } as Context;
  const date = "2026-12-03";
  commit(ctx, { date, source: "csv", rows: [
    { playerName: firstBag.name, teeTime: "07:10", bagId: firstBag.id },
    { playerName: secondBag.name, teeTime: "07:20", bagId: secondBag.id },
  ] });
  const board = boardFor(ctx, { date });
  const firstTask = state.tasks.find(t => t.date === date && t.bagId === firstBag.id)!;
  const secondTask = state.tasks.find(t => t.date === date && t.bagId === secondBag.id)!;
  assert.deepEqual(board.tasks.filter(t => t.id === firstTask.id || t.id === secondTask.id)
    .map(t => [t.status, t.previousStatus, t.previousDate]), [
    ["to_pull", "pulled", "2026-12-01"], ["to_pull", "returned", "2026-12-02"],
  ]);
  changeStatus(ctx, { taskIds: [firstTask.id], status: "pulled" });
  changeStatus(ctx, { taskIds: [secondTask.id], status: "racked", closePreviousTasks: true });
  assert.equal(firstOld.status, "racked");
  assert.equal(secondOld.status, "racked");
  assert.ok(state.activity.filter(e => ["Earlier task closed", "Earlier task confirmed racked"].includes(e.action)).length >= 2);
}
