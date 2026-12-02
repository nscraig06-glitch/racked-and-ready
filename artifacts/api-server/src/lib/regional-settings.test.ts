import { strict as a } from "node:assert";
import * as V from "@workspace/api-zod";
import { calendarDate, instantStamp, instantTime, localDate, localMinutes, teeInstant, wallTime } from "@workspace/club-regional";
import { demoState, emptyState } from "./operation-seed";
import { regionalSettings } from "./regional-settings";
import { saveSettings } from "../routes/platform";
import { workspace } from "./operation-store";
import { evaluateAlerts } from "./operational-alerts";
import { operationsOverview } from "./operations-overview";
import { analytics, analyticsCsv, analyticsFilters } from "./club-analytics";
import { eventBase } from "./operational-evidence";
import type { Context } from "./operation-types";

let checks = 0;
function check(name: string, run: () => void) { run(); checks++; process.stdout.write(`PASS ${name}\n`); }
function fixture(): Context {
  const state = demoState();
  return { state, demo: false, clerkId: "test-admin", actor: state.staff[0],
    session: { namespace: "test", userId: "", kiosk: false, selectedStaffId: state.staff[0]!.id,
      selectedAt: Date.now(), expiresAt: Date.now() + 999999 } };
}
check("legacy defaults are additive, timezone-safe and do not mutate old snapshots", () => {
  const ctx = fixture(), before = JSON.stringify(ctx.state);
  const settings = V.GetWorkspaceResponse.parse(workspace(ctx)).regional;
  a.equal(settings.timeZone, "America/Denver"); a.equal(settings.currency, "CAD");
  a.equal(settings.language, "en"); a.equal(settings.operatingHours.length, 7);
  a.equal(JSON.stringify(ctx.state), before);
  a.equal(localDate(new Date("2026-12-01T06:59:00Z"), settings.timeZone), "2026-11-30");
  a.equal(localDate(new Date("2026-12-01T06:59:00Z"), "Asia/Tokyo"), "2026-12-01");
});
check("IANA tee clocks use DST, UTC, fractional offsets and explicit gap/repeat policies", () => {
  a.equal(teeInstant("2026-07-01", "09:00", "America/Toronto"), Date.parse("2026-07-01T13:00:00Z"));
  a.equal(teeInstant("2026-12-01", "09:00", "America/Toronto"), Date.parse("2026-12-01T14:00:00Z"));
  a.equal(teeInstant("2026-12-01", "09:00", "UTC"), Date.parse("2026-12-01T09:00:00Z"));
  a.equal(teeInstant("2026-12-01", "09:00", "Asia/Kathmandu"), Date.parse("2026-12-01T03:15:00Z"));
  a.equal(teeInstant("2026-12-01", "09:00", "America/Phoenix"), Date.parse("2026-12-01T16:00:00Z"));
  a.equal(teeInstant("2026-07-01", "09:00", "America/Phoenix"), Date.parse("2026-07-01T16:00:00Z"));
  a.equal(teeInstant("2026-11-01", "01:30", "America/New_York"), Date.parse("2026-11-01T05:30:00Z"));
  a.equal(teeInstant("2026-03-08", "02:30", "America/New_York"), Date.parse("2026-03-08T07:30:00Z"));
  a.ok(Number.isNaN(teeInstant("2026-12-01", "24:30", "UTC")));
  a.equal(localMinutes(new Date("2026-12-01T00:10:00Z"), "UTC"), 10);
});
check("date/time choices convert instants but never shift calendar-only dates or wall times", () => {
  const regional = { ...regionalSettings(emptyState()), timeZone: "America/Toronto" };
  a.equal(calendarDate("2026-12-01", regional), "01/12/2026");
  a.equal(calendarDate("2026-12-01", { ...regional, dateFormat: "MM/DD/YYYY" }), "12/01/2026");
  a.equal(wallTime("13:05", regional), "1:05p");
  a.equal(wallTime("13:05", { ...regional, timeFormat: "24h" }), "13:05");
  a.equal(instantStamp("2026-12-01T02:05:00Z", regional), "30/11/2026 · 9:05p");
  a.equal(instantTime("2026-07-01T02:05:00Z", regional), "10:05p");
});
check("admin saves preserve tee times, UTC shift expiry and historical records", () => {
  const ctx = fixture();
  const saved = JSON.stringify({ tasks: ctx.state.tasks, bags: ctx.state.bags, imports: ctx.state.imports,
    staff: ctx.state.staff, evidence: ctx.state.evidence, reports: ctx.state.reports });
  const regional = { ...regionalSettings(ctx.state), address: " 123 Test Lane ", city: "Toronto",
    provinceState: "Ontario", country: "Canada", timeZone: "America/Toronto", currency: "USD",
    seasonOpens: "2026-04-01", seasonCloses: "2026-11-15" };
  regional.operatingHours[1] = { day: 1, opens: "22:00", closes: "02:00", closed: false };
  saveSettings(ctx, V.SaveSettingsBody.parse({ regional }));
  a.equal(workspace(ctx).regional.address, "123 Test Lane");
  a.equal(workspace(ctx).regional.timeZone, "America/Toronto");
  a.equal(workspace({ ...ctx, state: JSON.parse(JSON.stringify(ctx.state)) }).regional.currency, "USD");
  a.equal(ctx.state.activity.at(-1)?.action, "Club settings updated");
  a.match(ctx.state.activity.at(-1)!.createdAt, /Z$/);
  a.equal(saved, JSON.stringify({ tasks: ctx.state.tasks, bags: ctx.state.bags, imports: ctx.state.imports,
    staff: ctx.state.staff, evidence: ctx.state.evidence, reports: ctx.state.reports }));
});
check("staff, supervisors, kiosk and PIN-only contexts cannot edit any regional setting", () => {
  const ctx = fixture(), input = { regional: regionalSettings(ctx.state) }, before = JSON.stringify(ctx.state);
  for (const role of ["staff", "supervisor"] as const) {
    a.throws(() => saveSettings({ ...ctx, actor: { ...ctx.actor!, role } }, input), /Admin access required/);
  }
  a.throws(() => saveSettings({ ...ctx, session: { ...ctx.session, kiosk: true } }, input), /Admin access required/);
  a.throws(() => saveSettings({ ...ctx, clerkId: "" }, input), /Admin access required/);
  a.equal(JSON.stringify(ctx.state), before);
});
check("invalid zones, currencies, dates and hours reject atomically", () => {
  const ctx = fixture(), regional = regionalSettings(ctx.state), before = JSON.stringify(ctx.state);
  const rejects = (patch: Partial<typeof regional>) =>
    a.throws(() => saveSettings(ctx, V.SaveSettingsBody.parse({ clubName: "Must not change", regional: { ...regional, ...patch } })));
  rejects({ timeZone: "Bad/Zone" }); rejects({ timeZone: "+04:00" }); rejects({ currency: "ZZZ" });
  rejects({ seasonOpens: "2026-02-30" }); rejects({ seasonOpens: "2026-12-01", seasonCloses: "2026-01-01" });
  rejects({ operatingHours: regional.operatingHours.map(h => ({ ...h, day: 0 })) });
  rejects({ operatingHours: regional.operatingHours.map(h => ({ ...h, opens: "06:00" })) });
  rejects({ operatingHours: regional.operatingHours.map(h => ({ ...h, opens: "25:00", closes: "20:00" })) });
  rejects({ operatingHours: regional.operatingHours.map(h => ({ ...h, opens: "06:00", closes: "06:00" })) });
  a.equal(JSON.stringify(ctx.state), before);
});
check("alerts, overview and analytics use the club day at UTC boundaries", () => {
  const ctx = fixture(), at = new Date("2026-12-01T15:00:00Z");
  ctx.state.regional = { ...regionalSettings(ctx.state), timeZone: "Asia/Tokyo", timeFormat: "24h" };
  const bag = ctx.state.bags[0]!;
  ctx.state.tasks = [{ ...bag, id: "tokyo-task", bagId: bag.id, date: "2026-12-02", teeTime: "00:10",
    status: "to_pull", source: "tee_sheet", location: "", flags: [], updatedAt: at.toISOString(), updatedBy: "Test" }];
  ctx.state.imports = []; ctx.state.reports = [];
  ctx.state.evidence = { version: 1, since: "2026-11-01T00:00:00Z", events: [
    { ...eventBase(ctx, "2026-12-02", at.toISOString()), taskId: "tokyo-task", bagId: bag.id, to: "pulled", cycleId: "cycle" },
  ] };
  const alert = evaluateAlerts(ctx.state, at).find(a => a.category === "tee_risk")!;
  a.ok(alert); a.match(alert.explanation, /10 minutes away/);
  const overview = operationsOverview(ctx, at);
  a.equal(overview.date, "2026-12-02"); a.equal(overview.upcoming[0]?.teeTime, "00:10");
  const filters = analyticsFilters({}, at, ctx.state.regional.timeZone);
  a.equal(filters.from, "2026-12-02");
  const result = analytics(ctx.state, filters, at);
  a.equal(result.timeline[0]?.pulled, 1);
  a.ok(analyticsCsv(result, ctx.state.regional).includes("Asia/Tokyo"));
  a.ok(analyticsCsv(result, ctx.state.regional).includes("02/12/2026"));
  const original = JSON.stringify(ctx.state);
  operationsOverview(ctx, at); analytics(ctx.state, filters, at); evaluateAlerts(ctx.state, at);
  a.equal(JSON.stringify(ctx.state), original);
});
check("demo and real club clocks never share mutable defaults", () => {
  const real = emptyState(), one = demoState("demo:one"), two = demoState("demo:two");
  one.regional = { ...regionalSettings(one), timeZone: "Europe/London" };
  a.equal(regionalSettings(real).timeZone, "America/Denver");
  a.equal(regionalSettings(two).timeZone, "America/Denver");
  const defaults = regionalSettings(real); defaults.operatingHours[0]!.opens = "09:00";
  a.equal(regionalSettings(two).operatingHours[0]!.opens, "");
});
process.stdout.write(`${checks} regional settings checks passed.\n`);
