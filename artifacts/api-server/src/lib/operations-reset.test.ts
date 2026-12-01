import { strict as a } from "node:assert";
import { demoState } from "./operation-seed";
import { admin } from "./operation-store";
import { previewOperationalReset, resetOperations } from "./operations-reset";
import { mapSlots } from "./storage-map";
import { commit } from "./tee-import";
import type { Context, Task } from "./operation-types";

const state = demoState();
const originalImports = state.imports[0]!;
state.imports = [
  { ...structuredClone(originalImports), id: "d1-v1", date: "2026-12-01", version: 1 },
  { ...structuredClone(originalImports), id: "d1-v2", date: "2026-12-01", version: 2 },
  { ...structuredClone(originalImports), id: "d2-v1", date: "2026-12-02", version: 1 },
];
state.imports[0]!.rows = [{ ...originalImports.rows[0]!, bagId: state.bags[1]!.id }];
const template = state.tasks[0]!;
const makeTask = (id: string, bagIndex: number, date: string, source: Task["source"]): Task => ({
  ...template, id, bagId: state.bags[bagIndex]!.id, name: state.bags[bagIndex]!.name,
  slot: state.bags[bagIndex]!.slot, date, source, status: "to_pull", cancelled: false,
});
state.tasks = [
  makeTask("tee-d1", 0, "2026-12-01", "tee_sheet"),
  makeTask("request-d1", 1, "2026-12-01", "request"),
  makeTask("range-d2", 2, "2026-12-02", "range_only"),
  makeTask("tee-d3", 3, "2026-12-03", "tee_sheet"),
];
state.reports = [{ ...state.reports[0]!, date: "2026-12-01", resolved: false }];
const options = { range: "all" as const, markBagsRacked: true, clearRequests: true, closeReports: true };
const counts = previewOperationalReset(state, options);
a.equal(counts.versionCount, 3);
a.equal(counts.dateCount, 2);
a.equal(counts.taskCount, 4);
a.equal(counts.requestCount, 1);
a.equal(counts.activeBagCount, state.bags.filter(b => b.active).length);
a.equal(counts.reportCount, 1);
a.match(counts.summary, /All dates: delete 3 tee sheet versions across 2 dates/);
a.match(counts.summary, /clear 4 bag tasks including 1 on-demand request/);

const registryBefore = JSON.stringify(state.bags.map(({ id, name, slot, description, memberNumber, active, stagingPreference }) =>
  ({ id, name, slot, description, memberNumber, active, stagingPreference })));
const staffBefore = JSON.stringify(state.staff);
const mappingBefore = JSON.stringify(state.columnMapping);
const aliasesBefore = JSON.stringify(state.nameAliases);
const historyBefore = state.activity.length;
const ctx = { state, demo: true, clerkId: "", actor: state.staff[0], session: {
  namespace: "reset-test", userId: "", kiosk: false, selectedStaffId: state.staff[0]!.id,
  selectedAt: Date.now(), expiresAt: Date.now() + 999999,
} } as Context;
a.throws(() => resetOperations(ctx, { ...options, confirmation: "reset" }), /RESET/);
a.equal(state.imports.length, 3, "failed confirmation leaves imports untouched");
resetOperations(ctx, { ...options, confirmation: "RESET" });
a.equal(state.imports.length, 0);
a.equal(state.tasks.length, 0);
a.ok(state.bags.filter(b => b.active).every(b =>
  b.currentStatus === "racked" && b.currentLocation === b.slot && b.takenHome === false));
a.ok(state.reports.every(r => r.resolved));
a.equal(JSON.stringify(state.bags.map(({ id, name, slot, description, memberNumber, active, stagingPreference }) =>
  ({ id, name, slot, description, memberNumber, active, stagingPreference }))), registryBefore);
a.equal(JSON.stringify(state.staff), staffBefore);
a.equal(JSON.stringify(state.columnMapping), mappingBefore);
a.equal(JSON.stringify(state.nameAliases), aliasesBefore);
a.equal(state.activity.length, historyBefore + 1, "only one reset activity entry is appended");
a.match(state.activity.at(-1)!.action, /^Reset by /);
a.equal(state.activity.at(-1)!.user, ctx.actor!.name);
a.ok((state.evidence?.events.length ?? 0) > 0, "pre-reset bag-event history remains available");
a.equal(state.evidence?.events.filter(e => e.kind === "reset").length, state.bags.filter(b => b.active).length);

const registryCount = state.bags.length, registrySlots = state.bags.map(b => b.slot);
const importDate = "2026-12-01";
const firstImport = commit(ctx, { date: importDate, source: "csv", rows: [
  { playerName: state.bags[0]!.name, teeTime: "07:10", bagId: state.bags[0]!.id },
] });
const secondImport = commit(ctx, { date: importDate, source: "csv", rows: [
  { playerName: state.bags[0]!.name, teeTime: "07:20", bagId: state.bags[0]!.id },
] });
a.equal(firstImport.version, 1, "cleared dates import as a fresh first version");
a.equal(secondImport.version, 2);
a.equal(secondImport.moved.length, 1, "the next import still computes its correct change summary");
a.equal(state.bags.length, registryCount);
a.deepEqual(state.bags.map(b => b.slot), registrySlots);

const unauthorized = { ...ctx, demo: false, clerkId: "signed-in", actor: { ...ctx.actor!, role: "staff" as const } };
a.throws(() => admin(unauthorized), /Admin access required/);
a.throws(() => admin({ ...unauthorized, actor: { ...ctx.actor!, role: "supervisor" } as typeof ctx.actor }), /Admin access required/);
a.throws(() => admin({ ...ctx, demo: false, clerkId: "signed-in", session: { ...ctx.session, kiosk: true } }), /Admin access required/);

const scoped = demoState();
scoped.imports = [
  { ...scoped.imports[0]!, id: "before-date", date: "2026-11-30" },
  { ...scoped.imports[0]!, id: "selected-date", date: "2026-12-01" },
];
const scopedPreview = previewOperationalReset(scoped, {
  range: "before", date: "2026-12-01", markBagsRacked: false, clearRequests: false, closeReports: false,
});
a.equal(scopedPreview.versionCount, 1, "before excludes the selected calendar date");
a.equal(scopedPreview.activeBagCount, 0);
a.equal(scopedPreview.requestCount, 0);

const mapState = demoState();
const mapBag = mapState.bags[0]!;
mapState.reports = mapState.reports.filter(r => r.bagId !== mapBag.id);
mapBag.currentStatus = "racked"; mapBag.currentLocation = mapBag.slot; mapBag.takenHome = false;
mapState.evidence!.events.push({
  id: "old-rack-confirmation", namespace: "map-reset-test", kind: "status",
  at: "2020-01-01T00:00:00.000Z", date: "2020-01-01", staffId: "admin",
  bagId: mapBag.id, taskId: "old-rack-task", from: "cleaned", to: "racked",
  slot: mapBag.slot, actualSlot: mapBag.slot, sourceId: "old-rack-task", cycleId: "old-rack-task:0",
  cleaning: "cleaned", overrideReason: "",
});
const mapCtx = { ...ctx, state: mapState, actor: mapState.staff[0] } as Context;
a.equal(mapSlots(mapState).find(s => s.bagId === mapBag.id)?.verification, "confirmed");
resetOperations(mapCtx, { ...options, closeReports: false, confirmation: "RESET" });
a.equal(mapSlots(mapState).find(s => s.bagId === mapBag.id)?.verification, "unverified",
  "the reset boundary prevents an old slot confirmation from appearing current");
console.log("Operational reset tests passed: exact previews, typed confirmation, date scoping, admin-only guard and preserved registry/staff/settings/match memory/history.");
