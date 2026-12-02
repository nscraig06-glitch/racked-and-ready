import { randomUUID } from "node:crypto";
import type { Context, State, Task } from "./operation-types";
import { isTakenHome } from "./bag-workflow";
import { clubZone } from "./regional-settings";
export { localDate, localMinutes, teeInstant } from "@workspace/club-regional";
import { localDate } from "@workspace/club-regional";

export type EvidenceEvent = {
  id: string; namespace: string; kind: "status" | "correction" | "location" | "absence" | "import" | "report" | "reset";
  at: string; date: string; staffId: string; bagId: string; taskId: string;
  from: string; to: string; slot: string; actualSlot: string;
  sourceId: string; cycleId: string;
  cleaning: "cleaned" | "override" | "unverified" | "";
  overrideReason: string;
};
export type Evidence = { version: 1; since: string; events: EvidenceEvent[] };
export function shiftDate(date: string, days: number) {
  const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export const minutesOf = (time: string) => /^\d{2}:\d{2}$/.test(time) ?
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) : NaN;
export function eventBase(ctx: Context, date: string, at = new Date().toISOString()): EvidenceEvent {
  return { id: randomUUID(), namespace: ctx.session.namespace, kind: "status", at, date,
    staffId: ctx.session.kiosk ? ctx.session.selectedStaffId : ctx.actor?.id || "",
    bagId: "", taskId: "", from: "", to: "", slot: "", actualSlot: "", sourceId: "", cycleId: "",
    cleaning: "", overrideReason: "" };
}
/** Called once, inside the source write transaction. Never called by a GET. */
export function captureEvidence(ctx: Context, before: State, input: Record<string, unknown> = {}, at = new Date().toISOString()) {
  ctx.state.evidence ??= { version: 1, since: at, events: [] };
  const events = ctx.state.evidence.events;
  const oldTasks = new Map(before.tasks.map(t => [t.id, t]));
  for (const task of ctx.state.tasks) {
    const prior = oldTasks.get(task.id);
    const changed = prior?.status !== task.status;
    const rackConfirmation = input.status === "racked" && Array.isArray(input.taskIds) && input.taskIds.includes(task.id);
    if ((!changed || !prior && task.status === "to_pull") && !rackConfirmation) continue;
    const history = events.filter(e => e.taskId === task.id && e.kind === "status");
    const lastRack = history.filter(e => e.to === "racked").at(-1);
    const cycle = history.filter(e => (!lastRack || e.at > lastRack.at));
    const lastPull = cycle.filter(e => e.to === "pulled").at(-1)?.at || "";
    const cleaned = cycle.some(e => e.to === "cleaned" && e.at >= lastPull);
    const bag = ctx.state.bags.find(b => b.id === task.bagId);
    const e = { ...eventBase(ctx, task.date, at), taskId: task.id, bagId: task.bagId,
      from: prior?.status || "", to: task.status, slot: bag?.slot || task.slot, sourceId: task.id,
      cycleId: `${task.id}:${history.filter(e => e.to === "racked").length}` };
    if (input.correctionFrom) e.kind = "correction";
    else if (!changed) e.kind = "location";
    if (rackConfirmation) {
      e.actualSlot = String(input.actualSlot || input.confirmedSlot || "").trim().toUpperCase();
      e.overrideReason = typeof input.overrideReason === "string" ? input.overrideReason.trim().slice(0, 1000) : "";
      e.cleaning = e.overrideReason && prior?.status !== "cleaned" ? "override" : cleaned ? "cleaned" : "unverified";
    }
    if (input.status === "cleaned" && prior && ["to_pull", "pulled", "staged"].includes(prior.status)) {
      events.push({ ...e, id: randomUUID(), to: "returned", cleaning: "", actualSlot: "" });
    }
    events.push(e);
  }
  for (const bag of ctx.state.bags) {
    const old = before.bags.find(b => b.id === bag.id);
    if (old && isTakenHome(old) !== isTakenHome(bag)) events.push({ ...eventBase(ctx, localDate(new Date(at), clubZone(ctx.state)), at),
      kind: "absence", bagId: bag.id, sourceId: bag.id, slot: bag.slot, from: old.takenHome ? "taken_home" : "present",
      to: bag.takenHome ? "taken_home" : "checked_in" });
  }
  const oldImports = new Set(before.imports.map(v => v.id));
  for (const v of ctx.state.imports.filter(v => !oldImports.has(v.id))) events.push({
    ...eventBase(ctx, v.date, v.importedAt), kind: "import", sourceId: v.id,
  });
  for (const r of ctx.state.reports) {
    const old = before.reports.find(p => p.id === r.id);
    if (!old || old.resolved !== r.resolved) events.push({
      ...eventBase(ctx, r.date, at), kind: "report", sourceId: r.id, bagId: r.bagId,
      slot: r.slot, actualSlot: r.foundSlot, from: old ? old.resolved ? "resolved" : "open" : "",
      to: r.resolved ? "resolved" : "open",
    });
  }
}
export function eligibleTask(state: State, task: Task) {
  const bag = state.bags.find(b => b.id === task.bagId);
  return !!bag?.active && !isTakenHome(bag) && !task.cancelled && task.status !== "taken_home";
}
