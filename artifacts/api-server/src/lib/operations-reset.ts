import * as V from "@workspace/api-zod";
import type { z } from "zod";
import { actor, assert, log } from "./operation-store";
import { validDate } from "./tee-import";
import type { Context, State } from "./operation-types";

export type ResetOptions = z.infer<typeof V.PreviewOperationalResetBody>;

function inRange(date: string, input: ResetOptions) {
  if (input.range === "all") return true;
  assert(input.date, "Choose a date for this reset.");
  validDate(input.date);
  return input.range === "before" ? date < input.date : date === input.date;
}

export function previewOperationalReset(state: State, input: ResetOptions) {
  const matchingImports = state.imports.filter(v => inRange(v.date, input));
  const matchingDates = new Set(matchingImports.map(v => v.date));
  const teeTasks = state.tasks.filter(t => t.source === "tee_sheet" && inRange(t.date, input));
  const requests = state.tasks.filter(t => (t.source === "request" || t.source === "range_only") && inRange(t.date, input));
  const tasksToClear = teeTasks.length + (input.clearRequests ? requests.length : 0);
  const activeBagCount = input.markBagsRacked ? state.bags.filter(b => b.active).length : 0;
  const reportCount = input.closeReports
    ? state.reports.filter(r => !r.resolved && inRange(r.date, input)).length : 0;
  const requestCount = input.clearRequests ? requests.length : 0;
  const details = [
    `Delete ${matchingImports.length} tee sheet version${matchingImports.length === 1 ? "" : "s"} across ${matchingDates.size} date${matchingDates.size === 1 ? "" : "s"}`,
    `clear ${tasksToClear} bag task${tasksToClear === 1 ? "" : "s"}${input.clearRequests ? ` including ${requestCount} on-demand request${requestCount === 1 ? "" : "s"}` : ""}`,
    ...(input.markBagsRacked ? [`set ${activeBagCount} active bag${activeBagCount === 1 ? "" : "s"} to Racked in assigned slots`] : ["leave current bag statuses unchanged"]),
    ...(input.closeReports ? [`close ${reportCount} open misplaced report${reportCount === 1 ? "" : "s"} or cleaning complaint${reportCount === 1 ? "" : "s"}`] : ["leave open reports unchanged"]),
  ];
  return {
    versionCount: matchingImports.length,
    dateCount: matchingDates.size,
    taskCount: tasksToClear,
    requestCount,
    activeBagCount,
    reportCount,
    summary: `${details.join("; ")}.`,
  };
}

export function resetOperations(ctx: Context, input: z.infer<typeof V.ResetOperationsBody>) {
  assert(input.confirmation === "RESET", 'Type "RESET" exactly to confirm.');
  const preview = previewOperationalReset(ctx.state, input);
  ctx.state.imports = ctx.state.imports.filter(v => !inRange(v.date, input));
  ctx.state.tasks = ctx.state.tasks.filter(t =>
    t.source !== "tee_sheet" || !inRange(t.date, input),
  ).filter(t =>
    !(input.clearRequests && (t.source === "request" || t.source === "range_only") && inRange(t.date, input)),
  );
  if (input.markBagsRacked) {
    for (const bag of ctx.state.bags.filter(b => b.active)) {
      bag.currentStatus = "racked";
      bag.currentLocation = bag.slot;
      bag.takenHome = false;
    }
  }
  if (input.closeReports) {
    for (const report of ctx.state.reports) {
      if (!report.resolved && inRange(report.date, input)) report.resolved = true;
    }
  }
  const staff = actor(ctx);
  const what = [
    `${preview.versionCount} tee sheet version${preview.versionCount === 1 ? "" : "s"} across ${preview.dateCount} date${preview.dateCount === 1 ? "" : "s"}`,
    `${preview.taskCount} bag task${preview.taskCount === 1 ? "" : "s"} cleared`,
    ...(input.markBagsRacked ? [`${preview.activeBagCount} active bags set to Racked`] : []),
    ...(input.closeReports ? [`${preview.reportCount} open reports closed`] : []),
  ].join("; ");
  log(ctx, `Reset by ${staff.name}`, what);
  return { ok: true, message: `Reset complete. ${what}.` };
}

