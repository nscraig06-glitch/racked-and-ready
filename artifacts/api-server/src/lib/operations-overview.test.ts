import { strict as a } from "node:assert";
import { GetOverviewResponse } from "@workspace/api-zod";
import { demoState } from "./operation-seed";
import type { Context } from "./operation-types";
import { operationsOverview } from "./operations-overview";
import { localDate, shiftDate, teeInstant } from "./operational-evidence";

const state = demoState(), date = localDate();
const clock = new Date(teeInstant(date, "07:00"));
const ctx: Context = { state, actor: state.staff[0], demo: false, clerkId: "test-clerk",
  session: { namespace: "test", userId: "", kiosk: false, selectedStaffId: state.staff[0]!.id,
    selectedAt: Date.now(), expiresAt: Date.now() + 100000 } };
const before = JSON.stringify(ctx);
const overview = GetOverviewResponse.parse(operationsOverview(ctx, clock));
a.equal(JSON.stringify(ctx), before, "overview must be a pure projection");
a.equal(overview.date, date); a.equal(overview.canManage, true); a.equal(overview.canAdmin, true);
a.ok(overview.management?.metrics.some(m => m.key === "compliance"));
a.ok(overview.upcoming.every(g => g.teeTime >= "07:00" && g.href.includes(`date=${date}`)));
a.equal(overview.briefing.mode, "rules");
a.equal(overview.stats.openIssues, state.reports.filter(r => !r.resolved).length);
// Add a real guest-only time and a timed manual bag absent from the imported rows.
const version = state.imports.filter(v => v.date === date).at(-1)!;
version.rows.push({ playerName: "Fictional guest", teeTime: "22:10", bagId: "", confidence: "none",
  slot: "", error: "", candidates: [], skip: false, classification: "guest", guestId: "test-guest" });
const bag = state.bags[0]!;
const source = structuredClone(state.tasks[0]!);
state.tasks.push({ ...source, id: "manual-evening", date, teeTime: "22:10", bagId: bag.id, cancelled: false, source: "tee_sheet", status: "to_pull" });
const evening = operationsOverview(ctx, new Date(teeInstant(date, "22:00")));
a.equal(evening.stats.upcomingTeeTimes, 1);
a.deepEqual(evening.upcoming.map(g => [g.teeTime, g.players, g.guestPlayers, g.pendingBags]), [["22:10", 2, 1, 1]]);
version.rows.push({ playerName: bag.name, teeTime: "22:10", bagId: bag.id, confidence: "exact", slot: bag.slot,
  error: "", candidates: [], skip: false, classification: "matched_member" });
a.equal(operationsOverview(ctx, new Date(teeInstant(date, "22:00"))).upcoming[0]!.players, 2, "import/manual overlap is deduplicated");
state.tasks.push({ ...source, id: "range-only", date, teeTime: "22:20", source: "range_only", cancelled: false });
a.equal(operationsOverview(ctx, new Date(teeInstant(date, "22:00"))).upcomingTotal, 1, "range-only has no timed schedule");
state.tasks.find(t => t.id === "manual-evening")!.cancelled = true;
a.equal(operationsOverview(ctx, new Date(teeInstant(date, "22:00"))).upcoming[0]!.players, 1, "cancelled bag is excluded, guest remains");
// A returned bag from yesterday is still awaiting cleaning; today's KPI cannot drop it.
bag.currentStatus = "returned"; bag.takenHome = false;
state.tasks.push({ ...source, id: "yesterday-return", date: shiftDate(date, -1), bagId: bag.id, status: "returned", updatedAt: clock.toISOString() });
a.ok(operationsOverview(ctx, clock).stats.awaitingCleaning >= 1);
bag.takenHome = true;
const without = operationsOverview(ctx, clock);
a.ok(without.stats.awaitingCleaning < operationsOverview({ ...ctx, state: { ...state, bags: state.bags.map(b => b.id === bag.id ? { ...b, takenHome: false } : b) } }, clock).stats.awaitingCleaning);
ctx.actor = { ...state.staff[1]!, role: "staff" }; ctx.clerkId = "";
const staff = GetOverviewResponse.parse(operationsOverview(ctx, clock));
a.equal(staff.canManage, false); a.equal(staff.canAdmin, false);
a.equal(staff.management, undefined);
a.ok(!JSON.stringify(staff).includes("memberNumber"));
ctx.actor = { ...state.staff[0]!, role: "supervisor" };
a.equal(operationsOverview(ctx, clock).canManage, false, "supervisor phone PIN does not authorize management");
ctx.clerkId = "test-clerk";
a.equal(operationsOverview(ctx, clock).canManage, true);
a.equal(operationsOverview(ctx, clock).canAdmin, false);
ctx.session.kiosk = true;
a.throws(() => operationsOverview(ctx, clock), /kiosk/);
ctx.session.kiosk = false; ctx.actor = undefined; ctx.clerkId = "";
a.throws(() => operationsOverview(ctx, clock), /Sign in/);
const legacy = demoState(); delete legacy.evidence;
const historical = operationsOverview({ ...ctx, state: legacy, actor: legacy.staff[0], clerkId: "test-clerk" }, clock);
a.equal(historical.management!.metrics.find(m => m.key === "compliance")!.value, null);
a.equal(historical.upcomingTotal, 0 + historical.stats.upcomingTeeTimes);
a.ok(operationsOverview({ ...ctx, state: legacy, actor: legacy.staff[0], clerkId: "test-clerk" }, new Date(teeInstant(date, "23:59"))).upcoming.length === 0);
process.stdout.write("Overview checks passed: pure projection, source counts, role-aware management, kiosk denial, local time, upcoming guest/manual grouping, deduplication, cancellations, carry-over cleaning, absent bags and missing history.\n");
