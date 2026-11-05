import { Router } from "express";
import * as V from "@workspace/api-zod";
import { endpoint, success } from "./operation-helpers";
import { actor, assert, log, supervisor, verifyPin } from "../lib/operation-store";
import { now, today, uid } from "../lib/operation-seed";
import { parseTime, taskForBag, validDate } from "../lib/tee-import";
import type { Context, Report } from "../lib/operation-types";

const router = Router();
export function makeReport(ctx: Context, input: {
  type: "misplaced" | "cleaning"; bagId: string; date: string; note: string; foundSlot?: string; resolved?: boolean;
}): Report {
  const bag = ctx.state.bags.find(b => b.id === input.bagId);
  assert(bag, "Bag not found.", 404);
  const status = input.type === "cleaning" ? "cleaned" : "racked";
  const last = ctx.state.activity.filter(e => e.bagId === bag.id && e.status === status &&
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver", year: "numeric", month: "2-digit", day: "2-digit" })
      .format(new Date(e.createdAt)) <= input.date).at(-1);
  return {
    id: uid(), type: input.type, bagId: bag.id, name: bag.name, slot: bag.slot,
    foundSlot: input.foundSlot?.trim().toUpperCase() ?? "", date: validDate(input.date),
    note: input.note, reportedBy: actor(ctx).name, reportedAt: now(),
    linkedStaff: last?.user ?? "", linkedAt: last?.createdAt ?? "", resolved: input.resolved ?? false,
  };
}
router.get("/board", endpoint(null, V.GetBoardResponse, (ctx, _body, req) => {
  const { date = today() } = V.GetBoardQueryParams.parse(req.query);
  validDate(date);
  const tasks = ctx.state.tasks.filter(t => t.date === date).map(task => {
    const bag = ctx.state.bags.find(b => b.id === task.bagId);
    return bag ? { ...task, name: bag.name, slot: bag.slot, description: bag.description } : task;
  }).sort((a, b) => {
    const aRequest = a.source === "request" && a.status === "to_pull";
    const bRequest = b.source === "request" && b.status === "to_pull";
    return Number(bRequest) - Number(aRequest) || a.teeTime.localeCompare(b.teeTime);
  });
  const latest = ctx.state.imports.filter(v => v.date === date).at(-1);
  return {
    date, tasks, total: tasks.length, ready: tasks.filter(t => ["pulled", "staged"].includes(t.status)).length,
    toPull: tasks.filter(t => t.status === "to_pull").length, returned: tasks.filter(t => t.status === "returned").length,
    cleaned: tasks.filter(t => t.status === "cleaned").length, racked: tasks.filter(t => t.status === "racked").length,
    openReports: ctx.state.reports.filter(r => !r.resolved).length,
    lastImportAt: latest?.importedAt ?? "", importVersion: latest?.version ?? 0,
  };
}));
router.get("/bags", endpoint(null, V.GetBagsResponse, ctx => {
  actor(ctx);
  return ctx.state.bags;
}));
router.post("/bags", endpoint(V.SaveBagsBody, V.SaveBagsResponse, (ctx, input) => {
  supervisor(ctx);
  const next = structuredClone(ctx.state.bags);
  for (const item of input.bags) {
    const index = next.findIndex(b => b.id === item.id);
    assert(!item.id || index >= 0, "Bag not found.", 404);
    const bag = { ...item, id: item.id || uid(), name: item.name.trim(), slot: item.slot.trim().toUpperCase() };
    assert(bag.name && bag.slot, "Name and storage slot are required.");
    if (index >= 0) next[index] = bag;
    else next.push(bag);
  }
  const slots = next.filter(b => b.active).map(b => b.slot);
  assert(new Set(slots).size === slots.length, "That storage slot is already assigned to an active bag.", 409);
  ctx.state.bags = next;
  log(ctx, "Registry updated", `${input.bags.length} bag record${input.bags.length === 1 ? "" : "s"} saved`);
  return success("Bag registry saved.");
}));
router.post("/tasks/status", endpoint(V.ChangeTaskStatusBody, V.ChangeTaskStatusResponse, (ctx, input) => {
  const staff = actor(ctx);
  if (ctx.state.pinEveryAction && !ctx.demo) {
    verifyPin(staff, input.pin ?? "");
  }
  const tasks = [...new Set(input.taskIds)].map(id => {
    const task = ctx.state.tasks.find(t => t.id === id);
    assert(task, "Bag task not found.", 404);
    return task;
  });
  if (input.status === "racked") {
    assert(tasks.length === 1, "Confirm the slot for each bag individually.");
    for (const task of tasks) {
      if (task.status !== "cleaned") {
        supervisor(ctx);
        assert(input.overrideReason?.trim(), "Clean the bag first, or supply a supervisor override reason.");
      }
      const bag = ctx.state.bags.find(b => b.id === task.bagId)!;
      assert(input.actualSlot?.trim() || input.confirmedSlot === bag.slot, `Confirm that this bag is in ${bag.slot}.`);
    }
  }
  for (const task of tasks) {
    if (input.status === "cleaned" && ["to_pull", "pulled", "staged"].includes(task.status)) {
      log(ctx, "Bag returned", `${task.name} · return recorded with cleaning`, task.bagId, "returned", input.device);
    }
    task.status = input.status;
    task.updatedAt = now();
    task.updatedBy = staff.name;
    if (input.location !== undefined) task.location = input.location;
    if (input.status === "racked") task.flags = [];
    log(ctx, `Bag ${input.status.replace("_", " ")}`,
      `${task.name} · ${task.slot}${input.actualSlot ? ` · placed in ${input.actualSlot}` : ""}${input.overrideReason ? ` · override: ${input.overrideReason}` : ""}`,
      task.bagId, input.status, input.device);
    if (input.status === "racked" && input.actualSlot && input.actualSlot.trim().toUpperCase() !== task.slot) {
      ctx.state.reports.push(makeReport(ctx, {
        type: "misplaced", bagId: task.bagId, date: task.date, foundSlot: input.actualSlot,
        note: "Placed in an alternative slot during put-away.",
      }));
    }
  }
  return success(`${tasks.length} bag${tasks.length === 1 ? "" : "s"} marked ${input.status.replace("_", " ")}.`);
}));
router.post("/tasks/request", endpoint(V.RequestBagBody, V.RequestBagResponse, (ctx, input) => {
  actor(ctx);
  validDate(input.date);
  const time = parseTime(input.neededBy);
  assert(time, "Choose a valid needed-by time.");
  let task = ctx.state.tasks.find(t => t.bagId === input.bagId && t.date === input.date);
  if (!task) {
    task = taskForBag(ctx, input.bagId, input.date, time, "request");
    ctx.state.tasks.push(task);
  } else {
    assert(!["pulled", "staged"].includes(task.status), "This bag is already pulled.");
    task.status = "to_pull";
    task.source = "request";
    task.teeTime = time;
    task.updatedAt = now();
    task.updatedBy = actor(ctx).name;
  }
  task.location = input.location.trim();
  log(ctx, "Bag requested", `${task.name} · needed by ${time} · ${task.location}`, task.bagId);
  return success("Bag request added to the pull list.");
}));
router.post("/tasks/edit", endpoint(V.EditTaskBody, V.EditTaskResponse, (ctx, input) => {
  supervisor(ctx);
  const task = ctx.state.tasks.find(t => t.id === input.taskId);
  assert(task, "Bag task not found.", 404);
  const time = parseTime(input.teeTime);
  assert(time, "Choose a valid tee time.");
  task.teeTime = time;
  task.flags = [...new Set([...task.flags, "time_changed"])];
  task.updatedAt = now(); task.updatedBy = actor(ctx).name;
  log(ctx, "Tee time edited", `${task.name} · ${time}`, task.bagId);
  return success("Tee time updated.");
}));
router.get("/reports", endpoint(null, V.GetReportsResponse, ctx => {
  actor(ctx);
  return ctx.state.reports.slice().reverse();
}));
router.post("/reports", endpoint(V.SaveReportBody, V.SaveReportResponse, (ctx, input) => {
  if (input.type === "cleaning" || input.id) supervisor(ctx);
  if (input.id) {
    const report = ctx.state.reports.find(r => r.id === input.id);
    assert(report, "Report not found.", 404);
    report.resolved = input.resolved ?? report.resolved;
    report.note = input.note;
    log(ctx, report.resolved ? "Report resolved" : "Report updated", `${report.name} · ${report.note}`, report.bagId);
  } else {
    assert(input.type !== "misplaced" || input.foundSlot?.trim(), "Enter the slot where the bag was found.");
    assert(input.type !== "cleaning" || input.note.trim(), "Add a note about the cleaning complaint.");
    const report = makeReport(ctx, input);
    ctx.state.reports.push(report);
    log(ctx, input.type === "misplaced" ? "Misplaced bag reported" : "Cleaning complaint logged",
      `${report.name} · ${report.note}`, report.bagId);
  }
  return success("Report saved.");
}));
router.get("/activity", endpoint(null, V.GetActivityResponse, (ctx, _input, req) => {
  supervisor(ctx);
  const { date } = V.GetActivityQueryParams.parse(req.query);
  if (date) validDate(date);
  return ctx.state.activity.filter(e => !date || new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Denver", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date(e.createdAt)) === date).slice().reverse();
}));
export default router;
