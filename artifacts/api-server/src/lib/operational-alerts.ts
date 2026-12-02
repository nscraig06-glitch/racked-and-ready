import type { z } from "zod";
import type * as V from "@workspace/api-zod";
import type { State } from "./operation-types";
import { eligibleTask, localDate, minutesOf, shiftDate, teeInstant } from "./operational-evidence";
import { isTakenHome } from "./bag-workflow";
import { clubZone, regionalSettings } from "./regional-settings";
import { wallTime } from "@workspace/club-regional";

export type Alert = z.infer<typeof V.GetOperationalAlertsResponse>["active"][number];
export type IntelligenceState = {
  warningMinutes: number;
  acknowledged: Record<string, { at: string; staffId: string }>;
  resolved: Alert[];
};
export const alertRules = [
  "Critical: an outstanding pull is due in 10 minutes or overdue today.",
  "High: outstanding pull within the warning window, a cancellation already pulled/staged, or an open misplaced-bag incident.",
  "Medium: a new/moved booking awaiting pulling, returned bag awaiting recorded cleaning, or an open cleaning complaint.",
  "Informational: authorized cleaning override or unavailable prior cleaning evidence.",
  "Acknowledgement records awareness only. Resolution follows the underlying workflow; recorded status is not proof of physical location.",
];
export function evaluateAlerts(state: State, clock = new Date()): Alert[] {
  const zone = clubZone(state), date = localDate(clock, zone);
  const time = (value: string) => wallTime(value, regionalSettings(state));
  const threshold = state.intelligence?.warningMinutes ?? 30;
  const alerts: Alert[] = [];
  function add(id: string, category: string, priority: Alert["priority"], title: string, explanation: string,
    bagId: string, eventAt: string, action: string, href: string) {
    const bag = state.bags.find(b => b.id === bagId);
    if (!bag || !["storage", "complaint"].includes(category) && (!bag.active || isTakenHome(bag))) return;
    alerts.push({ id, category, priority, title, explanation, bagId, name: bag.name, slot: bag.slot,
      eventAt, action, href, mapHref: `/bag-room-map?slot=${encodeURIComponent(bag.slot)}`,
      acknowledged: !!state.intelligence?.acknowledged[id], resolvedAt: "" });
  }
  for (const t of state.tasks.filter(t => t.date === date || t.date === shiftDate(date, 1))) {
    const href = `/pull-list?date=${t.date}&bagId=${encodeURIComponent(t.bagId)}&q=${encodeURIComponent(t.slot)}`;
    const cleaningHref = `/cleaning?date=${t.date}&bagId=${encodeURIComponent(t.bagId)}&q=${encodeURIComponent(t.slot)}`;
    if (eligibleTask(state, t) && t.status === "to_pull") {
      const delta = Math.ceil((teeInstant(t.date, t.teeTime, zone) - clock.getTime()) / 60000);
      if (Number.isFinite(delta) && delta <= threshold)
        add(`risk:${t.id}`, "tee_risk", delta <= 10 ? "critical" : "high", "Upcoming pull needs attention",
          `${time(t.teeTime)} tee time · ${delta < 0 ? `${-delta} minutes overdue` : `${delta} minutes away`}. Not yet marked Pulled; this does not mean the bag is missing.`,
          t.bagId, t.changedAt || t.updatedAt, "Open pull task", href);
      if (t.date === date && t.flags.includes("new"))
        add(`new:${t.id}:${t.changedAt || t.updatedAt}`, "new_booking", "medium", "New booking awaiting pulling",
          `Matched stored-bag booking at ${t.teeTime ? time(t.teeTime) : "an unspecified time"}.`, t.bagId, t.changedAt || t.updatedAt, "Review new pull", href);
      if (t.date === date && t.flags.includes("time_changed")) {
        const earlier = minutesOf(t.teeTime) < minutesOf(t.oldTeeTime || "");
        add(`move:${t.id}:${t.changedAt || t.updatedAt}`, "time_change", earlier && delta <= threshold ? "high" : "medium", "Tee time changed",
          `Moved from ${t.oldTeeTime ? time(t.oldTeeTime) : "unknown"} to ${time(t.teeTime)}. ${earlier ? "The new booking is earlier." : "Review the updated preparation time."}`,
          t.bagId, t.changedAt || t.updatedAt, "Review changed pull", href);
      }
    }
    if (t.date === date && t.cancelled && ["pulled", "staged"].includes(t.status))
      add(`cancel:${t.id}`, "cancellation", "high", "Cancelled booking already prepared",
        "Bag is recorded Pulled or Staged. Use the existing returned → clean → rack workflow.",
        t.bagId, t.changedAt || t.updatedAt, "Return bag through workflow", href);
    if (t.date === date && !t.cancelled && t.status === "returned" && eligibleTask(state, t))
      add(`clean:${t.id}`, "cleaning", "medium", "Cleaning not yet recorded",
        "Bag is recorded Returned and requires cleaning before racking. This describes the log, not actual cleaning quality.",
        t.bagId, t.updatedAt, "Open clean & rack", cleaningHref);
  }
  for (const r of state.reports.filter(r => !r.resolved)) {
    add(`report:${r.id}`, r.type === "misplaced" ? "storage" : "complaint", r.type === "misplaced" ? "high" : "medium",
      r.type === "misplaced" ? "Unresolved storage exception" : "Open cleaning complaint",
      r.type === "misplaced" ? `Assigned ${r.slot}; recorded found slot ${r.foundSlot || "unknown"}. Follow the documented report.` :
        "A cleaning complaint is awaiting authorized follow-up. A recorded clean does not measure cleaning quality.",
      r.bagId, r.reportedAt, "Review report", `/reports?report=${encodeURIComponent(r.id)}&bagId=${encodeURIComponent(r.bagId)}`);
  }
  const latestRack = new Map<string, NonNullable<State["evidence"]>["events"][number]>();
  const latestReset = new Map<string, string>();
  for (const e of state.evidence?.events ?? []) if (e.kind === "reset" &&
    e.at > (latestReset.get(e.bagId) || "")) latestReset.set(e.bagId, e.at);
  for (const e of state.evidence?.events ?? []) if (e.to === "racked" && e.kind === "status") latestRack.set(e.bagId, e);
  for (const [bagId, e] of latestRack) {
    if ((latestReset.get(bagId) || "") > e.at) continue;
    if (e.date !== date || !["override", "unverified"].includes(e.cleaning)) continue;
    if ((state.evidence?.events ?? []).some(n => n.bagId === bagId && n.at > e.at && n.to === "cleaned" && n.kind === "status")) continue;
    add(`evidence:${e.id}`, "cleaning_evidence", "informational",
      e.cleaning === "override" ? "Authorized cleaning override recorded" : "Prior cleaning evidence unavailable",
      e.cleaning === "override" ? "Racking used a supervisor override, not a recorded cleaning completion." :
        "This racking event has no preceding structured cleaning evidence. Do not infer that the bag was dirty.",
      bagId, e.at, "Review clean & rack", `/cleaning?date=${e.date}&bagId=${encodeURIComponent(bagId)}&q=${encodeURIComponent(e.slot)}`);
  }
  const order = { critical: 0, high: 1, medium: 2, informational: 3 };
  return alerts.sort((a, b) => order[a.priority] - order[b.priority] || a.eventAt.localeCompare(b.eventAt));
}
export function reconcileAlerts(state: State, before: State, clock = new Date()) {
  const previous = evaluateAlerts(before, clock), current = new Set(evaluateAlerts(state, clock).map(a => a.id));
  const gone = previous.filter(a => !current.has(a.id));
  if (!gone.length) return;
  state.intelligence ??= { warningMinutes: 30, acknowledged: {}, resolved: [] };
  for (const alert of gone) {
    // Rule preferences/acknowledgements alone cannot resolve operational issues.
    if (JSON.stringify(before.tasks) === JSON.stringify(state.tasks) &&
      JSON.stringify(before.reports) === JSON.stringify(state.reports) &&
      JSON.stringify(before.bags) === JSON.stringify(state.bags)) continue;
    if (!state.intelligence.resolved.some(a => a.id === alert.id))
      state.intelligence.resolved.push({ ...alert, resolvedAt: clock.toISOString() });
  }
  state.intelligence.resolved = state.intelligence.resolved.slice(-500);
}
export function alertBoard(state: State, clock = new Date()) {
  const active = evaluateAlerts(state, clock), ids = new Set(active.map(a => a.id));
  return { active, resolved: (state.intelligence?.resolved ?? []).filter(a => !ids.has(a.id)).slice(-30).reverse(),
    generatedAt: clock.toISOString(), warningMinutes: state.intelligence?.warningMinutes ?? 30, rules: alertRules };
}
