import * as V from "@workspace/api-zod";
import type { z } from "zod";
import { actor, assert, log } from "./operation-store";
import { validDate } from "./tee-import";
import { eventBase, localDate } from "./operational-evidence";
import { now, uid } from "./operation-seed";
import type { Context, State } from "./operation-types";

export type ResetOptions = z.infer<typeof V.PreviewOperationalResetBody>;

function inRange(date: string, input: ResetOptions) {
  if (input.range === "all") return true;
  assert(input.date, "Choose a date for this reset.");
  validDate(input.date);
  return input.range === "before" ? date < input.date : date === input.date;
}

function taskKey(date: string, bagId: string) {
  return `${date}\u0000${bagId}`;
}

function selectedSheetTaskKeys(state: State, input: ResetOptions) {
  return new Set(state.imports.filter(v => inRange(v.date, input))
    .flatMap(v => v.rows.filter(row => row.bagId).map(row => taskKey(v.date, row.bagId!))));
}

export function previewOperationalReset(state: State, input: ResetOptions) {
  const matchingImports = state.imports.filter(v => inRange(v.date, input));
  const matchingDates = new Set(matchingImports.map(v => v.date));
  const importedTaskKeys = selectedSheetTaskKeys(state, input);
  const fromSheets = state.tasks.filter(t => inRange(t.date, input) &&
    (t.source === "tee_sheet" || importedTaskKeys.has(taskKey(t.date, t.bagId))));
  const requests = state.tasks.filter(t => (t.source === "request" || t.source === "range_only") &&
    inRange(t.date, input) && !importedTaskKeys.has(taskKey(t.date, t.bagId)));
  const tasksToClear = fromSheets.length + (input.clearRequests ? requests.length : 0);
  const activeBagCount = input.markBagsRacked ? state.bags.filter(b => b.active).length : 0;
  const reportCount = input.closeReports
    ? state.reports.filter(r => !r.resolved && inRange(r.date, input)).length : 0;
  const requestCount = requests.length;
  const scope = input.range === "all" ? "All dates" :
    input.range === "before" ? `Dates before ${input.date}` : `Date ${input.date}`;
  const details = [
    `${scope}: delete ${matchingImports.length} tee sheet version${matchingImports.length === 1 ? "" : "s"} across ${matchingDates.size} date${matchingDates.size === 1 ? "" : "s"}`,
    `clear ${tasksToClear} bag task${tasksToClear === 1 ? "" : "s"}${input.clearRequests ? ` including ${requestCount} on-demand request${requestCount === 1 ? "" : "s"}` : `; leave ${requestCount} on-demand request${requestCount === 1 ? "" : "s"} unchanged`}`,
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
  const importedTaskKeys = selectedSheetTaskKeys(ctx.state, input);
  ctx.state.imports = ctx.state.imports.filter(v => !inRange(v.date, input));
  ctx.state.tasks = ctx.state.tasks.filter(t => {
    const fromSheet = t.source === "tee_sheet" || importedTaskKeys.has(taskKey(t.date, t.bagId));
    const request = (t.source === "request" || t.source === "range_only") &&
      !importedTaskKeys.has(taskKey(t.date, t.bagId));
    return !inRange(t.date, input) || !fromSheet && !(input.clearRequests && request);
  });
  if (input.markBagsRacked) {
    const at = now();
    for (const bag of ctx.state.bags.filter(b => b.active)) {
      const priorStatus = bag.takenHome ? "taken_home" : bag.currentStatus || "unknown";
      bag.currentStatus = "racked";
      bag.currentLocation = bag.slot;
      bag.takenHome = false;
      ctx.state.evidence ??= { version: 1, since: at, events: [] };
      ctx.state.evidence.events.push({
        ...eventBase(ctx, localDate(new Date(at), ctx.state.regional?.timeZone), at),
        kind: "reset", bagId: bag.id, sourceId: uid(), from: priorStatus, to: "racked", slot: bag.slot,
      });
    }
  }
  if (input.closeReports) {
    for (const report of ctx.state.reports) {
      if (!report.resolved && inRange(report.date, input)) report.resolved = true;
    }
  }
  const staff = actor(ctx);
  log(ctx, `Reset by ${staff.name}`, preview.summary);
  return { ok: true, message: `Reset complete. ${preview.summary}` };
}

