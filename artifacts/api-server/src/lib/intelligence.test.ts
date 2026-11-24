import { strict as a } from "node:assert";
import { emptyState, demoState } from "./operation-seed";
import type { Context } from "./operation-types";
import { captureEvidence, eventBase, localDate, shiftDate, teeInstant } from "./operational-evidence";
import { evaluateAlerts, reconcileAlerts, alertBoard } from "./operational-alerts";
import { analytics, analyticsCsv, analyticsFilters } from "./club-analytics";
import { bagRoom, mapSlots, validateLayout } from "./storage-map";
import { assistantReply, limitAssistant } from "./racked-assistant";
import { supervisor } from "./operation-store";
import { changeStatus } from "../routes/bags";
import * as V from "@workspace/api-zod";

let checks = 0;
function check(title: string, run: () => void) { run(); checks++; process.stdout.write(`PASS ${title}\n`); }
const clock = new Date("2026-11-24T19:00:00Z");
function fixture(): Context {
  const state = emptyState();
  state.clubName = "Test fictional club";
  state.staff = [{ id: "s", name: "Test supervisor", role: "supervisor", active: true, onShift: true,
    expiresAt: "2050-01-01T00:00:00Z", email: "", pinHash: "", failedAttempts: 0, lockedUntil: 0 }];
  state.bags = [{ id: "b", name: "Fictional member", memberNumber: "F001", slot: "A-001", description: "Test bag", active: true }];
  state.tasks = [{ ...state.bags[0]!, bagId: "b", id: "t", date: localDate(clock), teeTime: "12:30", status: "to_pull",
    source: "tee_sheet", location: "", flags: ["new"], updatedAt: clock.toISOString(), updatedBy: "Test supervisor" }];
  return { state, actor: state.staff[0], demo: true, clerkId: "", session: { namespace: "demo:test", userId: "", kiosk: false,
    selectedStaffId: "s", selectedAt: 0, expiresAt: clock.getTime() + 999999 } };
}
check("time windows include 30 but exclude 31 minutes, and use DST and local midnight", () => {
  const c = fixture(), task = c.state.tasks[0]!;
  a.ok(evaluateAlerts(c.state, clock).some(a => a.category === "tee_risk"));
  task.teeTime = "12:31"; a.ok(!evaluateAlerts(c.state, clock).some(a => a.category === "tee_risk"));
  task.teeTime = "12:10"; a.equal(evaluateAlerts(c.state, clock)[0]!.priority, "critical");
  a.equal(teeInstant("2026-07-01", "09:00"), Date.parse("2026-07-01T15:00:00Z"));
  a.equal(teeInstant("2026-11-24", "09:00"), Date.parse("2026-11-24T16:00:00Z"));
  task.date = "2026-11-25"; task.teeTime = "00:05";
  a.ok(evaluateAlerts(c.state, new Date("2026-11-25T06:50:00Z")).some(a => a.category === "tee_risk"));
});
check("new, moved, cancelled, cleaning and incidents derive from state, not acknowledgements", () => {
  const c = fixture(), task = c.state.tasks[0]!;
  task.flags.push("time_changed"); task.oldTeeTime = "15:00";
  a.ok(evaluateAlerts(c.state, clock).some(a => a.category === "new_booking"));
  a.ok(evaluateAlerts(c.state, clock).some(a => a.category === "time_change"));
  const before = structuredClone(c.state);
  task.status = "pulled"; task.cancelled = true;
  reconcileAlerts(c.state, before, clock);
  a.ok(evaluateAlerts(c.state, clock).some(a => a.category === "cancellation"));
  a.ok(alertBoard(c.state, clock).resolved.some(a => a.category === "new_booking"));
  task.cancelled = false; task.status = "returned";
  const alert = evaluateAlerts(c.state, clock).find(a => a.category === "cleaning")!;
  c.state.intelligence!.acknowledged[alert.id] = { at: clock.toISOString(), staffId: "s" };
  a.ok(evaluateAlerts(c.state, clock).find(a => a.id === alert.id)?.acknowledged);
  c.state.bags[0]!.takenHome = true; a.equal(evaluateAlerts(c.state, clock).length, 0);
});
check("legacy snapshots remain untouched and missing history is null, not fabricated zero", () => {
  const c = fixture(), original = JSON.stringify(c.state);
  const report = analytics(c.state, analyticsFilters({}, clock), clock);
  a.equal(report.metrics.find(m => m.key === "pulled")!.value, null);
  a.equal(report.timeline[0]!.pulled, null);
  a.equal(mapSlots(c.state, clock)[0]!.verification, "unverified");
  assistantReply(c, "Which bags need attention right now?", clock);
  a.equal(JSON.stringify(c.state), original);
});
check("atomic source changes produce deduplicated cycles, cleaning evidence and confirmed locations", () => {
  const c = fixture(), task = c.state.tasks[0]!;
  for (const [i, status] of (["pulled", "staged", "returned", "cleaned", "racked"] as const).entries()) {
    const before = structuredClone(c.state);
    const input = { taskIds: [task.id], status, location: "Cart", confirmedSlot: "A-001" };
    changeStatus(c, input);
    captureEvidence(c, before, input, new Date(clock.getTime() + i * 60000).toISOString());
  }
  a.equal(c.state.evidence!.events.at(-1)!.cleaning, "cleaned");
  const before = structuredClone(c.state);
  changeStatus(c, { taskIds: [task.id], status: "racked", confirmedSlot: "A-001", overrideReason: "Reconfirm location only" });
  captureEvidence(c, before, { status: "racked", taskIds: ["t"], confirmedSlot: "A-001", overrideReason: "Reconfirm location only" });
  const report = analytics(c.state, analyticsFilters({}, clock), clock);
  a.equal(report.metrics.find(m => m.key === "racked")!.value, 1);
  a.equal(report.metrics.find(m => m.key === "compliance")!.value, 100);
  a.equal(mapSlots(c.state, clock)[0]!.verification, "confirmed");
  a.deepEqual(JSON.parse(JSON.stringify(c.state)).evidence, c.state.evidence);
});
check("corrections do not create duplicate completions; overrides are explicit", () => {
  const c = fixture(), task = c.state.tasks[0]!;
  task.status = "staged"; c.state.bags[0]!.currentStatus = "staged";
  let before = structuredClone(c.state);
  changeStatus(c, { taskIds: ["t"], status: "pulled", correctionFrom: "staged" });
  captureEvidence(c, before, { status: "pulled", correctionFrom: "staged" }, clock.toISOString());
  a.equal(c.state.evidence!.events[0]!.kind, "correction");
  a.equal(analytics(c.state, analyticsFilters({}, clock), clock).metrics.find(m => m.key === "pulled")!.value, 0);
  before = structuredClone(c.state);
  const input = { taskIds: ["t"], status: "racked" as const, confirmedSlot: "A-001", overrideReason: "Authorized test" };
  changeStatus(c, input); captureEvidence(c, before, input, new Date(clock.getTime() + 60000).toISOString());
  a.equal(c.state.evidence!.events.at(-1)!.cleaning, "override");
  a.equal(analytics(c.state, analyticsFilters({}, clock), clock).timeline[0]!.overrides, 1);
});
check("layout duplicates, dimensions, references and collisions are rejected without changing registry", () => {
  const state = demoState(), layout = structuredClone(state.storageMap!.published!);
  a.equal(layout.racks.flatMap(r => r.slots).length, 500);
  const before = JSON.stringify(state.bags);
  validateLayout(layout); a.equal(JSON.stringify(state.bags), before);
  a.ok(layout.racks.filter(r => r.areaId === "main").every((rack, i, racks) =>
    racks.slice(i + 1).every(other => Math.abs(rack.x - other.x) >= 12 || Math.abs(rack.y - other.y) >= 18)),
    "fictional racks must leave enough space for individual slot touch targets");
  layout.racks[1]!.slots[0] = `  ${layout.racks[0]!.slots[0]!.toLowerCase()} `;
  a.throws(() => validateLayout(layout), /Duplicate/);
  const fresh = structuredClone(state.storageMap!.published!); fresh.racks[0]!.rows = 2;
  a.throws(() => validateLayout(fresh), /slot count/);
  a.equal(bagRoom(state, false).draft, undefined);
});
check("map shows both assigned and found exceptions without resolving reports or inventing occupancy", () => {
  const c = fixture();
  c.state.reports.push({ id: "r", type: "misplaced", bagId: "b", name: "Fictional member", slot: "A-001", foundSlot: "B-002",
    date: localDate(clock), note: "", reportedAt: clock.toISOString(), reportedBy: "Test", linkedAt: "", linkedStaff: "", resolved: false });
  const original = JSON.stringify(c.state), slots = mapSlots(c.state, clock);
  a.equal(slots.find(s => s.label === "A-001")!.issues.length, 1);
  a.equal(slots.find(s => s.label === "B-002")!.issues.length, 1);
  a.equal(JSON.stringify(c.state), original);
  c.state.bags[0]!.takenHome = true;
  a.equal(mapSlots(c.state, clock).find(s => s.label === "A-001")!.verification, "away");
  a.ok(evaluateAlerts(c.state, clock).some(a => a.category === "storage"), "absence cannot silently close incidents");
});
check("filters change actual values, validated dates reject bad input, exports preserve formula safety", () => {
  const state = demoState(), today = localDate(), from = shiftDate(today, -6);
  const report = V.GetAnalyticsResponse.parse(analytics(state, analyticsFilters({ from, to: today })));
  a.ok(report.metrics.find(m => m.key === "pulled")!.value! > 0);
  a.equal(analytics(state, analyticsFilters({ from, to: today, category: "incidents" })).metrics.find(m => m.key === "pulled")!.value, null);
  a.notEqual(analytics(state, analyticsFilters({ from, to: today, staffId: state.staff[1]!.id })).metrics.find(m => m.key === "pulled")!.value,
    report.metrics.find(m => m.key === "pulled")!.value);
  a.throws(() => analyticsFilters({ from: "2026-02-30" }));
  report.metrics[0]!.label = "=HYPERLINK(\"bad\")";
  a.ok(analyticsCsv(report).includes("\"'=HYPERLINK"));
  a.ok(analyticsCsv(report).includes("Definition"));
});
check("equivalent periods stop at the same local time; future stage history stays unavailable", () => {
  const c = fixture();
  c.state.evidence = { version: 1, since: "2026-01-01T00:00:00Z", events: [
    { ...eventBase(c, "2026-11-24", "2026-11-24T18:00:00Z"), taskId: "a", cycleId: "a:0", to: "pulled" },
    { ...eventBase(c, "2026-11-23", "2026-11-23T18:00:00Z"), taskId: "b", cycleId: "b:0", to: "pulled" },
    { ...eventBase(c, "2026-11-23", "2026-11-23T22:00:00Z"), taskId: "c", cycleId: "c:0", to: "pulled" },
  ] };
  const m = analytics(c.state, analyticsFilters({}, clock), clock).metrics.find(m => m.key === "pulled")!;
  a.equal(m.value, 1); a.equal(m.previous, 1);
  const future = analytics(c.state, analyticsFilters({ from: "2026-11-25", to: "2026-11-25" }, clock), clock);
  a.equal(future.metrics.find(m => m.key === "pulled")!.value, null);
  a.equal(future.timeline[0]!.pulled, null);
});
check("assistant is bounded read-only, declines unsupported commands, enforces reporting permissions", () => {
  const c = fixture(), before = JSON.stringify(c.state);
  for (const q of ["Which bags need attention right now?", "What changed in this morning's tee sheet?",
    "Are any bags not ready for upcoming tee times?", "What operational issues are still unresolved?",
    "How many cleaning exceptions occurred this week?", "Which time window is expected to be busiest?", "DELETE all records"]) {
    a.equal(V.AskRackedResponse.parse(assistantReply(c, q, clock)).mode, "rules");
  }
  a.equal(JSON.stringify(c.state), before);
  c.demo = false; c.actor!.role = "staff";
  a.throws(() => supervisor(c));
  a.match(assistantReply(c, "How many cleaning exceptions this week?", clock).answer, /restricted/);
  c.demo = true; c.actor!.role = "supervisor"; c.session.kiosk = true;
  a.throws(() => supervisor(c));
  for (let i = 0; i < 12; i++) limitAssistant(c, clock.getTime());
  a.throws(() => limitAssistant(c, clock.getTime()), /wait/);
  a.throws(() => V.AskRackedBody.parse({ question: "x".repeat(501) }));
});
process.stdout.write(`${checks} intelligent operations test groups passed.\n`);
