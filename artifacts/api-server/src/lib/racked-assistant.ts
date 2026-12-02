import type { z } from "zod";
import type * as V from "@workspace/api-zod";
import type { Context } from "./operation-types";
import { assert } from "./operation-store";
import { alertBoard } from "./operational-alerts";
import { eligibleTask, localDate, shiftDate, teeInstant } from "./operational-evidence";
import { lostAnswer } from "./lost-found";
import { clubZone, regionalSettings } from "./regional-settings";
import { instantStamp, wallTime } from "@workspace/club-regional";

type Reply = z.infer<typeof V.GenerateBriefingResponse>;
/** Local intent selection only. No prompt, member record or free text leaves this server. */
export function assistantReply(ctx: Context, question?: string, clock = new Date()): Reply {
  const state = ctx.state, zone = clubZone(state), board = alertBoard(state, clock), date = localDate(clock, zone);
  const management = !ctx.session.kiosk && ctx.actor?.role !== "staff" && (ctx.demo || !!ctx.clerkId);
  const tasks = state.tasks.filter(t => t.date === date && eligibleTask(state, t));
  const latest = state.imports.filter(v => v.date === date).at(-1);
  const risk = board.active.filter(a => a.category === "tee_risk");
  const storage = state.reports.filter(r => r.type === "misplaced" && !r.resolved).length;
  const clean = board.active.filter(a => ["cleaning", "cleaning_evidence"].includes(a.category));
  let answer = "", facts: string[] = [], actions: Reply["actions"] = [];
  const q = question?.trim().toLowerCase();
  if (!q) {
    answer = `Today's recorded schedule includes ${tasks.filter(t => t.source !== "range_only").length} scheduled bag tasks. ${tasks.filter(t => t.status === "to_pull").length} eligible tasks are awaiting pulling; ${risk.length} are within the warning window or overdue.`;
    facts = [`Latest retained import: ${latest?.added.filter(a => !!a.bagId).length ?? 0} matched additions and ${latest?.moved.filter(a => !!a.bagId).length ?? 0} matched moves.`,
      `${storage} unresolved storage incidents.`, `${clean.length} current cleaning/evidence alerts.`,
      ...risk.slice(0, 3).map(a => `Time-sensitive task · ${a.slot}: ${a.explanation}`)];
  } else if (/staff|employee|performance|email|pin|password|secret|sql|delete|update|execute/.test(q)) {
    answer = "I cannot disclose credentials or run commands. Staff-wide performance reports require authorized Analytics access.";
    if (management) actions.push({ label: "Open authorized analytics", href: "/analytics" });
  } else if (/lost|found|rangefinder|awaiting pickup|items?.*(unclaimed|returned)|returned.*items?/.test(q)) {
    ({ answer, facts, actions } = lostAnswer(ctx, q, clock));
  } else if (/clean.*(week|exception)|exception.*clean/.test(q)) {
    if (!management) answer = "Historical cleaning-exception reporting is restricted to supervisors and administrators.";
    else {
      const from = shiftDate(date, -6);
      const events = state.evidence?.events.filter(e => e.kind === "status" && e.to === "racked" &&
        localDate(new Date(e.at), zone) >= from && localDate(new Date(e.at), zone) <= date && e.cleaning !== "cleaned") ?? [];
      answer = state.evidence ? `${events.length} recorded racking events in the last 7 local dates used an override or lack preceding cleaning evidence.` :
        "Historical cleaning-exception counts are unavailable: structured event collection has not started.";
      facts = [`${events.filter(e => e.cleaning === "override").length} authorized overrides; ${events.filter(e => e.cleaning === "unverified").length} unverified records.`, "Recorded evidence does not measure actual cleaning quality."];
      actions = [{ label: "View cleaning analytics", href: "/analytics" }];
    }
  } else if (/chang|new booking|morning.*sheet/.test(q)) {
    answer = latest ? `The latest retained import has ${latest.added.length} additions, ${latest.moved.length} moves and ${latest.removed.length} cancellations (including non-stored-bag bookings).` : "No retained tee-sheet import exists for today.";
    facts = latest ? [`Import version ${latest.version}; saved ${instantStamp(latest.importedAt, regionalSettings(state))}.`,
      `${latest.added.filter(a => !!a.bagId).length} additions are matched to stored bags; current pull eligibility is checked separately.`] : [];
    actions = [{ label: "Review tee sheet", href: "/tee-sheet" }];
  } else if (/busiest|busy|demand|window|workload/.test(q)) {
    const hours = new Map<string, number>();
    for (const t of tasks.filter(t => t.status === "to_pull" && teeInstant(t.date, t.teeTime, zone) >= clock.getTime())) {
      const hour = t.teeTime.slice(0, 2); hours.set(hour, (hours.get(hour) || 0) + 1);
    }
    const best = [...hours.entries()].sort((a, b) => b[1] - a[1])[0];
    answer = best ? `The busiest upcoming pull window is ${wallTime(`${best[0]}:00`, regionalSettings(state))}–${wallTime(`${String((Number(best[0]) + 1) % 24).padStart(2, "0")}:00`, regionalSettings(state))} with ${best[1]} recorded bag tasks today.` :
      "No upcoming timed pull demand is recorded today.";
    facts = ["Only eligible, non-cancelled future tee times still awaiting pulling are included. Overdue and range-only tasks are excluded from upcoming windows."];
  } else if (/ready|upcoming|tee time|approach/.test(q)) {
    answer = `${risk.length} bags are not yet marked Pulled within the ${board.warningMinutes}-minute warning window or are overdue today.`;
    facts = risk.slice(0, 8).map(a => `${a.name} · ${a.slot}: ${a.explanation}`);
    actions = risk.slice(0, 3).map(a => ({ label: `${a.name} · open task`, href: a.href }));
  } else if (/attention|unresolved|issue|alert|problem/.test(q)) {
    answer = `${board.active.length} operational alerts are active; ${storage} unresolved storage incidents are recorded. Acknowledged alerts remain active until the source changes.`;
    facts = board.active.slice(0, 8).map(a => `${a.priority}: ${a.title} · ${a.name} · ${a.slot}`);
    actions = board.active.slice(0, 3).map(a => ({ label: a.action, href: a.href }));
  } else {
    answer = "That information is unavailable through my read-only operational queries. Ask about attention needed, tee-sheet changes, upcoming readiness, unresolved issues, cleaning exceptions this week, or busiest pull windows.";
  }
  if (!actions.length && (!q || /busiest|busy|demand|window|workload/.test(q)))
    actions = [{ label: "Review today's pull list", href: "/pull-list" }, { label: "Locate a bag", href: "/bag-room-map" }];
  return { answer, facts, actions, mode: "rules", generatedAt: clock.toISOString(),
    coverage: `Rules-based, read-only answers from retained tasks, imports, reports and structured events. No external AI connection. ${
      state.evidence ? `Structured history starts ${instantStamp(state.evidence.since, regionalSettings(state))}; earlier event statistics may be unavailable.` : "Structured historical evidence is not yet available."}` };
}
const buckets = new Map<string, { start: number; count: number }>();
/** Shared server instance limiter; bounded keys, never logs confidential question text. */
export function limitAssistant(ctx: Context, clock = Date.now()) {
  const key = `${ctx.session.namespace}:${ctx.actor?.id || "kiosk"}`;
  for (const [id, value] of buckets) if (clock - value.start >= 60000) buckets.delete(id);
  const bucket = buckets.get(key) || { start: clock, count: 0 };
  assert(bucket.count < 12, "Please wait a minute before generating more answers.", 429);
  bucket.count++; buckets.set(key, bucket);
}
