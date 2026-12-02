import type { z } from "zod";
import * as V from "@workspace/api-zod";
import type { State } from "./operation-types";
import { assert } from "./operation-store";
import { eligibleTask, localDate, localMinutes, shiftDate, teeInstant } from "./operational-evidence";
import { evaluateAlerts } from "./operational-alerts";
import { DEFAULT_CLOCK, calendarDate, instantStamp, wallTime, type RegionalClock } from "@workspace/club-regional";
import { clubZone, regionalSettings } from "./regional-settings";

type ResponsePoint = z.infer<typeof V.GetAnalyticsResponse>["timeline"][number];
type Point = { [K in keyof ResponsePoint]: NonNullable<ResponsePoint[K]> };
type Metric = z.infer<typeof V.GetAnalyticsResponse>["metrics"][number];
export type Filters = { from: string; to: string; category: string; staffId: string };
export function analyticsFilters(query: unknown, clock = new Date(), zone = DEFAULT_CLOCK.timeZone): Filters {
  const p = V.GetAnalyticsQueryParams.parse(query);
  const from = p.from || localDate(clock, zone), to = p.to || localDate(clock, zone);
  for (const date of [from, to]) assert(/^\d{4}-\d{2}-\d{2}$/.test(date) &&
    !Number.isNaN(Date.parse(`${date}T12:00:00Z`)) && new Date(`${date}T12:00:00Z`).toISOString().slice(0, 10) === date, "Choose valid report dates.");
  assert(from <= to && Date.parse(to) - Date.parse(from) <= 365 * 86400000, "Choose a date range of at most 366 days.");
  const category = p.category || "all";
  assert(["all", "operations", "cleaning", "incidents", "imports", "workload"].includes(category), "Unknown operational category.");
  return { from, to, category, staffId: p.staffId || "" };
}
function blank(label: string): Point {
  return { label, pulled: 0, staged: 0, returned: 0, cleaned: 0, racked: 0, compliant: 0,
    overrides: 0, unverified: 0, misplaced: 0, complaints: 0, openIncidents: 0, added: 0, moved: 0, cancelled: 0, demand: 0 };
}
export function analytics(state: State, f: Filters, clock = new Date(), compare = true, cutoff?: number): z.infer<typeof V.GetAnalyticsResponse> {
  const zone = clubZone(state), today = localDate(clock, zone);
  assert(!f.staffId || state.staff.some(s => s.id === f.staffId), "Unknown staff filter.");
  const inRange = (date: string) => date >= f.from && date <= f.to;
  const recordedInRange = (at: string) => inRange(eventDate(at)) && (cutoff === undefined || Date.parse(at) <= cutoff);
  const eventDate = (at: string) => localDate(new Date(at), zone);
  const category = (name: string) => f.category === "all" || f.category === name;
  const since = state.evidence?.since || "";
  const eventAvailable = !!since && eventDate(since) <= f.to && f.from <= today;
  const complete = !!since && eventDate(since) < f.from && f.to <= today;
  const coverage = (!since ? "Structured history has not started. Existing import/report records remain available; historical stage counts are unavailable." :
    `${complete ? "Complete structured-event coverage" : "Partial history"} for this range through report generation. Collection began ${instantStamp(since, regionalSettings(state))}. Earlier stage and cleaning history is unavailable. Current-state counts are not historical snapshots. Comparisons ending today stop at the equivalent club-local time (${zone}) in the previous period.`
    ) + (f.staffId ? " Staff filters include only records attributable to a stable employee ID; unattributed legacy records are excluded, not assigned by name." : "");
  const points = new Map<string, Point>();
  for (let date = f.from; date <= f.to; date = shiftDate(date, 1)) points.set(date, blank(date));
  const allEvents = state.evidence?.events || [];
  const reportHistory = new Map<string, typeof allEvents>();
  for (const e of allEvents) if (e.kind === "report") {
    const list = reportHistory.get(e.sourceId) || []; list.push(e); reportHistory.set(e.sourceId, list);
  }
  const events = allEvents.filter(e => recordedInRange(e.at) && (!f.staffId || e.staffId === f.staffId));
  const touched = new Set(events.map(e => e.taskId).filter(Boolean));
  const tasks = state.tasks.filter(t => inRange(t.date) && eligibleTask(state, t) && (!f.staffId || touched.has(t.id)));
  const stages = new Set(["pulled", "staged", "returned", "cleaned", "racked"]);
  const counted = new Set<string>();
  const statusEvents = events.filter(e => {
    if (e.kind !== "status" || !stages.has(e.to)) return false;
    const key = `${e.cycleId}:${e.to}`; if (counted.has(key)) return false; counted.add(key); return true;
  });
  for (const e of statusEvents) {
    const p = points.get(eventDate(e.at))!;
    if (category("operations") || category("cleaning") && ["cleaned", "racked"].includes(e.to)) {
      const key = e.to as "pulled" | "staged" | "returned" | "cleaned" | "racked"; p[key]++;
    }
    if (e.to === "racked" && (category("operations") || category("cleaning"))) {
      if (e.cleaning === "cleaned") p.compliant++;
      else if (e.cleaning === "override") p.overrides++;
      else p.unverified++;
    }
  }
  const reports = state.reports.filter(r => recordedInRange(r.reportedAt) && (!f.staffId ||
    (reportHistory.get(r.id) || []).some(e => !e.from && e.staffId === f.staffId)));
  if (category("incidents")) for (const r of reports) points.get(eventDate(r.reportedAt))![r.type === "misplaced" ? "misplaced" : "complaints"]++;
  if (category("imports")) for (const v of state.imports.filter(v => recordedInRange(v.importedAt) && (!f.staffId ||
    allEvents.some(e => e.kind === "import" && e.sourceId === v.id && e.staffId === f.staffId)))) {
    const p = points.get(eventDate(v.importedAt))!;
    // Guest changes remain legitimate tee-sheet changes, but cannot create stored-bag alerts.
    p.added += v.added.length; p.moved += v.moved.length; p.cancelled += v.removed.length;
  }
  const hours = Array.from({ length: 24 }, (_, i) => blank(`${String(i).padStart(2, "0")}:00`));
  if (category("workload")) for (const t of tasks.filter(t => t.status === "to_pull" &&
    teeInstant(t.date, t.teeTime, zone) >= clock.getTime()))
    hours[Number(t.teeTime.slice(0, 2))]!.demand++;
  const timeline = [...points.values()];
  const sum = (key: keyof Point) => timeline.reduce((n, p) => n + Number(p[key]), 0);
  const metrics: Metric[] = [];
  function metric(key: string, label: string, value: number | null, definition: string, group: string, unit = "bags", note = "") {
    metrics.push({ key, label, value: category(group) ? value : null, previous: null, unit, definition,
      note: category(group) ? note : "Not applicable to the selected category." });
  }
  const taskNote = f.staffId ? "Latest eligible tasks touched by this employee in the selected event range; not an assignment or productivity measure." :
    "Latest retained task state for selected play dates; current registry eligibility applies.";
  metric("scheduled", "Scheduled bags", tasks.filter(t => t.source !== "range_only").length,
    "Eligible non-cancelled scheduled tee-sheet/request bag tasks for selected play dates. Range-only requests excluded. The workload chart shows only future timed tasks still awaiting pulling.", "workload", "bags", taskNote);
  metric("awaiting", "Awaiting pulling", tasks.filter(t => t.status === "to_pull").length,
    "Eligible outstanding tasks for selected play dates, including range-only requests without a tee time.", "workload", "bags", taskNote);
  for (const [key, label] of [["pulled", "Successfully pulled"], ["returned", "Returned"], ["cleaned", "Cleaned"], ["racked", "Racked"]] as const) {
    metric(key, label, eventAvailable ? sum(key) : null,
      `Unique recorded ${key} completions per task operation cycle by local event date. Corrections, repeat clicks and restaging are not extra completions.`,
      key === "cleaned" ? "cleaning" : "operations", "events", complete ? "" : "Observed events only; earlier history unavailable.");
  }
  const racked = sum("racked"), unknown = sum("unverified");
  metric("compliance", "Cleaning compliance", !eventAvailable || !racked || unknown > 0 ? null :
    Math.round((sum("compliant") + sum("overrides")) / racked * 1000) / 10,
    "Recorded racks preceded by same-cycle cleaning or authorized override ÷ recorded racks. Unverified prior evidence makes the percentage unavailable. This does not measure actual cleaning quality.",
    "cleaning", "%", `${sum("compliant")} cleaned · ${sum("overrides")} authorized overrides · ${unknown} unverified.`);
  metric("misplaced", "Open misplaced incidents", reports.filter(r => r.type === "misplaced" && !r.resolved).length,
    "Currently unresolved misplaced reports CREATED in the selected local date range, not an as-of-date incident snapshot.", "incidents", "reports");
  metric("complaints", "Cleaning complaints", reports.filter(r => r.type === "cleaning").length,
    "Cleaning complaints created in the selected local date range (open and resolved).", "incidents", "reports");
  const filteredBags = new Set(tasks.map(t => t.bagId));
  const alerts = evaluateAlerts(state, clock).filter(a => inRange(eventDate(a.eventAt)) &&
    (!f.staffId || filteredBags.has(a.bagId)) && (f.category === "all" ||
      f.category === "incidents" && ["storage", "complaint"].includes(a.category) ||
      f.category === "cleaning" && ["cleaning", "cleaning_evidence"].includes(a.category) ||
      ["operations", "workload"].includes(f.category) && ["tee_risk", "cancellation"].includes(a.category) ||
      f.category === "imports" && ["new_booking", "time_change"].includes(a.category)));
  metrics.push({ key: "alerts", label: "Outstanding alerts", value: alerts.length, previous: null, unit: "alerts",
    definition: "Current active alerts whose source event falls in the selected date range/category and eligible bag scope. Acknowledged alerts remain outstanding.", note: "" });
  if (complete && compare) {
    const days = Math.round((Date.parse(f.to) - Date.parse(f.from)) / 86400000) + 1;
    const priorFrom = shiftDate(f.from, -days), priorTo = shiftDate(f.from, -1);
    if (since && eventDate(since) < priorFrom) {
      const minutes = localMinutes(clock, zone);
      const priorCutoff = f.to === today ? teeInstant(priorTo,
        `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`, zone) +
        clock.getUTCSeconds() * 1000 + clock.getUTCMilliseconds() : undefined;
      const prior = analytics(state, { ...f, from: priorFrom, to: priorTo }, clock, false, priorCutoff);
      for (const m of metrics) if (["pulled", "returned", "cleaned", "racked", "compliance", "complaints"].includes(m.key))
        m.previous = prior.metrics.find(p => p.key === m.key)?.value ?? null;
    }
  }
  const busiest = hours.reduce((best, p) => p.demand > best.demand ? p : best, hours[0]!);
  const insights = [
    ...(busiest.demand ? [`The highest outstanding pull demand is ${busiest.demand} bags in the ${busiest.label} hour across the selected play dates.`] : []),
    ...(category("incidents") ? [`${reports.filter(r => r.type === "misplaced" && !r.resolved).length} misplaced reports created in this range remain unresolved.`] : []),
    ...(category("imports") ? [`Retained import versions record ${sum("added")} additions, ${sum("moved")} moves and ${sum("cancelled")} cancellations in this range.`] : []),
    ...(!complete ? ["Historical coverage is limited. Missing past events are not evidence that no work occurred."] : []),
  ];
  const honestTimeline: ResponsePoint[] = timeline.map(p => !since || p.label < eventDate(since) || p.label > today ? {
    ...p, pulled: null, staged: null, returned: null, cleaned: null, racked: null,
    compliant: null, overrides: null, unverified: null,
  } : p);
  for (const p of honestTimeline) {
    if (!category("incidents")) { p.openIncidents = null; continue; }
    const end = Math.min(teeInstant(shiftDate(p.label, 1), "00:00", zone) - 1, clock.getTime(), cutoff ?? Infinity);
    if (p.label > today || p.label !== today && (!since || p.label < eventDate(since))) {
      p.openIncidents = null; continue;
    }
    let open = 0, unknown = false;
    for (const r of state.reports.filter(r => Date.parse(r.reportedAt) <= end &&
      (!f.staffId || (reportHistory.get(r.id) || []).some(e => !e.from && e.staffId === f.staffId)))) {
      if (p.label === today && cutoff === undefined) { if (!r.resolved) open++; continue; }
      const changes = reportHistory.get(r.id) || [];
      const last = changes.filter(e => Date.parse(e.at) <= end).at(-1);
      if (last) { if (last.to === "open") open++; }
      else if (!changes.length && r.resolved) unknown = true;
      else open++;
    }
    p.openIncidents = unknown ? null : open;
  }
  return { from: f.from, to: f.to, generatedAt: clock.toISOString(), collectionSince: since, complete, coverage,
    metrics, timeline: honestTimeline, workload: hours.filter(p => p.demand > 0), insights,
    staff: state.staff.map(({ id, name }) => ({ id, name })) };
}
export function analyticsCsv(report: z.infer<typeof V.GetAnalyticsResponse>, regional: RegionalClock = DEFAULT_CLOCK) {
  const cell = (value: unknown) => {
    let text = value == null ? "Unavailable" : String(value);
    if (/^[\s]*[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  return [["Metric", "Value", "Unit", "Previous equivalent period", "Definition", "Coverage"],
    ...report.metrics.map(m => [m.label, m.value, m.unit, m.previous, m.definition, m.note || report.coverage]),
    ["Time zone", regional.timeZone], ["Generated at", instantStamp(report.generatedAt, regional)],
    ["From", calendarDate(report.from, regional)], ["To", calendarDate(report.to, regional)],
    [], ["Daily series (club-local dates; unavailable history is not zero)"],
    ["Date", "Pulled", "Staged", "Returned", "Cleaned", "Racked", "Preceding cleaning", "Authorized overrides",
      "Unverified cleaning", "Misplaced reports created", "Complaints created", "Unresolved at day end / now", "Added", "Moved", "Cancelled"],
    ...report.timeline.map(p => [calendarDate(p.label, regional), p.pulled, p.staged, p.returned, p.cleaned, p.racked, p.compliant,
      p.overrides, p.unverified, p.misplaced, p.complaints, p.openIncidents, p.added, p.moved, p.cancelled]),
    [], ["Upcoming workload (club-local time; selected play dates)"], ["Hour", "Bags awaiting pulling"],
    ...report.workload.map(p => [wallTime(p.label, regional), p.demand]),
  ].map(row => row.map(cell).join(",")).join("\r\n");
}
