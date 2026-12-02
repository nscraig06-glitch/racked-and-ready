import type { z } from "zod";
import type * as V from "@workspace/api-zod";
import type { Context } from "./operation-types";
import { assert, readAccess } from "./operation-store";
import { currentBag, isTakenHome } from "./bag-workflow";
import { localDate, teeInstant } from "./operational-evidence";
import { alertBoard } from "./operational-alerts";
import { assistantReply } from "./racked-assistant";
import { analytics } from "./club-analytics";
import { clubZone } from "./regional-settings";

/** A bounded, read-only projection: no domain records, sessions or PIN counters change. */
export function operationsOverview(ctx: Context, clock = new Date()): z.infer<typeof V.GetOverviewResponse> {
  readAccess(ctx);
  assert(!ctx.session.kiosk, "The operational overview is unavailable in kiosk mode.", 403);
  const { state } = ctx, zone = clubZone(state), date = localDate(clock, zone);
  const canManage = !!ctx.actor?.active && ctx.actor.role !== "staff" && (ctx.demo || !!ctx.clerkId);
  const canAdmin = canManage && ctx.actor?.role === "admin";
  const activeBags = new Map(state.bags.filter(b => b.active && !isTakenHome(b)).map(b => [b.id, b]));
  const tasks = state.tasks.filter(t => t.date === date);
  const eligible = tasks.filter(t => activeBags.has(t.bagId) && t.status !== "taken_home");
  const latest = state.imports.filter(v => v.date === date).at(-1);
  type Person = { stored: boolean; pending: boolean; guest: boolean };
  const schedule = new Map<string, Map<string, Person>>();
  const add = (time: string, id: string, person: Person) => {
    if (!(teeInstant(date, time, zone) >= clock.getTime())) return;
    let group = schedule.get(time);
    if (!group) { group = new Map(); schedule.set(time, group); }
    group.set(id, person);
  };
  for (const row of latest?.rows ?? []) {
    if (row.skip || row.error) continue;
    const task = row.bagId ? tasks.find(t => t.bagId === row.bagId && t.teeTime === row.teeTime) : undefined;
    if (task?.cancelled) continue;
    const stored = !!row.bagId && activeBags.has(row.bagId);
    add(row.teeTime, row.bagId || row.guestId || `name:${row.playerName.trim().toLowerCase()}`, {
      stored, pending: stored && task?.status === "to_pull", guest: row.classification === "guest",
    });
  }
  // Manual entries and timed on-demand requests may not have an import row.
  // The bag identity deduplicates any matching imported entry at the same time.
  for (const task of tasks) {
    if (task.cancelled || task.source === "range_only" || task.status === "taken_home") continue;
    const stored = activeBags.has(task.bagId);
    add(task.teeTime, task.bagId, { stored, pending: stored && task.status === "to_pull", guest: false });
  }
  const upcoming = [...schedule].sort(([a], [b]) => a.localeCompare(b)).map(([teeTime, people]) => ({
    teeTime, players: people.size, storedBags: [...people.values()].filter(p => p.stored).length,
    pendingBags: [...people.values()].filter(p => p.pending).length,
    guestPlayers: [...people.values()].filter(p => p.guest).length,
    href: `/pull-list?date=${date}`,
  }));
  const openIncidents = state.reports.filter(r => !r.resolved).length;
  const alerts = alertBoard(state, clock).active;
  const management = canManage ? (() => {
    const report = analytics(state, { from: date, to: date, category: "all", staffId: "" }, clock, false);
    return {
      openIncidents,
      metrics: report.metrics.filter(m => ["compliance", "pulled", "racked"].includes(m.key)),
      notifications: [
        ...report.insights.slice(0, 2),
        ...(alerts.some(a => a.category === "cleaning_evidence") ? ["Some rack records lack prior cleaning evidence. Review the recorded exceptions."] : []),
      ].slice(0, 3),
      coverage: report.coverage,
    };
  })() : undefined;
  return {
    date, generatedAt: clock.toISOString(), clubName: state.clubName, canManage, canAdmin,
    stats: {
      toPull: eligible.filter(t => t.status === "to_pull" && !t.cancelled).length,
      pulled: eligible.filter(t => t.status === "pulled").length,
      awaitingCleaning: [...activeBags.values()].filter(b => currentBag(state, b).currentStatus === "returned").length,
      racked: eligible.filter(t => t.status === "racked").length,
      upcomingTeeTimes: upcoming.length, openIssues: openIncidents,
    },
    briefing: assistantReply(ctx, undefined, clock),
    alerts: alerts.slice(0, 6), upcoming: upcoming.slice(0, 6), upcomingTotal: upcoming.length,
    ...(management ? { management } : {}),
    coverage: `${zone}. Pull, pulled and racked counts use today's retained eligible task states, not historical completion totals. Awaiting cleaning includes active returned bags carried over from other dates. Open issues are currently unresolved reports. Upcoming tee times combine the latest accepted tee sheet with timed manual/request tasks; range-only requests are excluded. Missing history is never inferred.`,
  };
}
