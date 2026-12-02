import { Router } from "express";
import * as V from "@workspace/api-zod";
import { endpoint, success } from "./operation-helpers";
import { actor, assert, log, readAccess, redactMemberNumbers, supervisor, verifyPin } from "../lib/operation-store";
import type { z } from "zod";
import { now, uid } from "../lib/operation-seed";
import { localDate } from "@workspace/club-regional";
import { clubZone } from "../lib/regional-settings";
import { parseTime, taskForBag, validDate } from "../lib/tee-import";
import type { Context, Report } from "../lib/operation-types";
import { currentBag, isTakenHome, previousUnfinishedTask, previousUnfinishedTasks, recentChange, stagingLocations } from "../lib/bag-workflow";

const router = Router();
export function makeReport(ctx: Context, input: {
  type: "misplaced" | "cleaning"; bagId: string; date: string; note: string; foundSlot?: string; resolved?: boolean;
}): Report {
  const bag = ctx.state.bags.find(b => b.id === input.bagId);
  assert(bag, "Bag not found.", 404);
  const status = input.type === "cleaning" ? "cleaned" : "racked";
  const last = ctx.state.activity.filter(e => e.bagId === bag.id && e.status === status &&
    localDate(new Date(e.createdAt), clubZone(ctx.state)) <= input.date).at(-1);
  return {
    id: uid(), type: input.type, bagId: bag.id, name: bag.name, slot: bag.slot,
    foundSlot: input.foundSlot?.trim().toUpperCase() ?? "", date: validDate(input.date),
    note: input.note, reportedBy: actor(ctx).name, reportedAt: now(),
    linkedStaff: last?.user ?? "", linkedAt: last?.createdAt ?? "", resolved: input.resolved ?? false,
  };
}
export function boardFor(ctx: Context, query: unknown) {
  const { date = localDate(new Date(), clubZone(ctx.state)) } = V.GetBoardQueryParams.parse(query);
  validDate(date);
  readAccess(ctx);
  const tasks = ctx.state.tasks.filter(t => {
    if (t.date !== date || t.status === "taken_home") return false;
    const bag = ctx.state.bags.find(b => b.id === t.bagId);
    if (!bag?.active) return false;
    const previous = previousUnfinishedTask(ctx.state, t);
    return !isTakenHome(bag) || t.status === "to_pull" && previous?.status === "taken_home";
  }).map(task => {
    const bag = ctx.state.bags.find(b => b.id === task.bagId);
    const previous = previousUnfinishedTask(ctx.state, task);
    return bag ? { ...task, name: bag.name, slot: bag.slot, description: bag.description,
      stagingPreference: bag.stagingPreference || "On Rack", recentChange: recentChange(task, new Date(), clubZone(ctx.state)),
      ...(previous ? { previousStatus: previous.status, previousDate: previous.date } : {}) } : task;
  }).sort((a, b) => {
    const aRequest = a.source === "request" && a.status === "to_pull";
    const bRequest = b.source === "request" && b.status === "to_pull";
    return Number(bRequest) - Number(aRequest) || a.teeTime.localeCompare(b.teeTime);
  });
  const latest = ctx.state.imports.filter(v => v.date === date).at(-1);
  const guests = (latest?.rows ?? [])
    .filter(row => row.classification === "guest" && row.guestId && !row.skip && !row.error)
    .map(row => ({ id: row.guestId!, name: row.playerName, date, teeTime: row.teeTime }));
  return {
    date, tasks, guests, total: tasks.length, ready: tasks.filter(t => ["pulled", "staged"].includes(t.status)).length,
    pulled: tasks.filter(t => t.status === "pulled").length, staged: tasks.filter(t => t.status === "staged").length,
    toPull: tasks.filter(t => t.status === "to_pull" && !t.cancelled).length, returned: tasks.filter(t => t.status === "returned").length,
    cleaned: tasks.filter(t => t.status === "cleaned").length, racked: tasks.filter(t => t.status === "racked").length,
    openReports: ctx.state.reports.filter(r => !r.resolved).length,
    lastImportAt: latest?.importedAt ?? "", importVersion: latest?.version ?? 0,
  };
}
router.get("/board", endpoint(null, V.GetBoardResponse, (ctx, _body, req) =>
  redactMemberNumbers(ctx, boardFor(ctx, req.query))));
router.get("/bags", endpoint(null, V.GetBagsResponse, ctx => {
  readAccess(ctx);
  return redactMemberNumbers(ctx, ctx.state.bags.map(b => currentBag(ctx.state, b)));
}));
router.post("/bags/check-in", endpoint(V.CheckInBagBody, V.CheckInBagResponse, (ctx, input) => {
  const staff = actor(ctx);
  const bag = ctx.state.bags.find(b => b.id === input.bagId);
  assert(bag?.active && isTakenHome(bag), "Only an active, taken-home bag can be checked in.", 409);
  bag.takenHome = false;
  bag.currentStatus = "returned";
  bag.currentLocation = "Return area";
  const task = taskForBag(ctx, bag.id, localDate(new Date(), clubZone(ctx.state)), "", "request");
  task.status = "returned"; task.location = "Return area"; task.updatedBy = staff.name;
  ctx.state.tasks.push(task);
  log(ctx, "Bag checked in", `${bag.name} · awaiting cleaning`, bag.id, "returned");
  return success("Checked in. Clean and rack the bag next.");
}));
router.post("/bags", endpoint(V.SaveBagsBody, V.SaveBagsResponse, (ctx, input) => {
  supervisor(ctx);
  const next = structuredClone(ctx.state.bags);
  for (const item of input.bags) {
    const index = next.findIndex(b => b.id === item.id);
    assert(!item.id || index >= 0, "Bag not found.", 404);
    const previous = index >= 0 ? next[index] : undefined;
    const bag = { ...(previous ?? {}), ...item, id: item.id || uid(),
      memberNumber: item.memberNumber === undefined ? previous?.memberNumber ?? "" : item.memberNumber?.trim() ?? "",
      description: item.description?.trim() ?? previous?.description ?? "",
      name: item.name.trim(), slot: item.slot.trim().toUpperCase(), stagingPreference: item.stagingPreference || next[index]?.stagingPreference || "On Rack" as const };
    assert(bag.name && bag.slot, "Name and storage slot are required.");
    if (index >= 0) next[index] = bag;
    else next.push(bag);
  }
  const slots = next.filter(b => b.active).map(b => b.slot);
  assert(new Set(slots).size === slots.length, "That storage slot is already assigned to an active bag.", 409);
  ctx.state.bags = next;
  if (input.columnMapping) ctx.state.columnMapping = input.columnMapping;
  log(ctx, "Registry updated", `${input.bags.length} bag record${input.bags.length === 1 ? "" : "s"} saved`);
  return success("Bag registry saved.");
}));
export function changeStatus(ctx: Context, input: z.infer<typeof V.ChangeTaskStatusBody>) {
  const staff = actor(ctx);
  if (ctx.state.pinEveryAction && !ctx.demo) {
    verifyPin(staff, input.pin ?? "");
  }
  const tasks = [...new Set(input.taskIds)].map(id => {
    const task = ctx.state.tasks.find(t => t.id === id);
    assert(task, "Bag task not found.", 404);
    return task;
  });
  if (input.closePreviousTasks) {
    assert(input.status === "racked" && !input.correctionFrom, "Only previous tasks can be confirmed as racked.");
    if (tasks.length > 1) supervisor(ctx);
    const staff = actor(ctx);
    const pending = tasks.map(task => {
      const bag = ctx.state.bags.find(b => b.id === task.bagId);
      assert(task.status === "to_pull" && !task.cancelled && bag?.active, "Refresh the pull list before confirming previous tasks.");
      const previous = previousUnfinishedTasks(ctx.state, task);
      assert(previous.length, "This bag has no unfinished task from an earlier day.", 409);
      return { task, bag, previous };
    });
    for (const { task, bag, previous } of pending) {
      for (const old of previous) {
        old.status = "racked"; old.location = bag.slot; old.flags = [];
        old.updatedAt = now(); old.updatedBy = staff.name;
        log(ctx, "Earlier task confirmed racked", `${bag.name} · ${old.date} · assigned slot ${bag.slot}`, bag.id, "racked", input.device);
      }
      bag.currentStatus = "racked"; bag.currentLocation = bag.slot; bag.takenHome = false;
    }
    return success(`${pending.length} bag${pending.length === 1 ? "" : "s"} confirmed racked in assigned slots.`);
  }
  for (const task of tasks) {
    const bag = ctx.state.bags.find(b => b.id === task.bagId)!;
    const previous = input.status === "pulled" ? previousUnfinishedTask(ctx.state, task) : undefined;
    assert(bag.active && (!isTakenHome(bag) || previous?.status === "taken_home"),
      "This bag is inactive or taken home. Check it in first.", 409);
    const current = currentBag(ctx.state, bag);
    assert(task.status !== "taken_home" && (current.currentStatus !== "taken_home" || !!previous),
      "This bag was taken home. Check it in first.", 409);
    const backwardStep = task.status === "staged" && input.status === "pulled"
      || task.status === "on_course" && input.status === "staged"
      || task.status === "returned" && input.status === "on_course";
    const correction = input.correctionFrom !== undefined;
    if (correction) {
      assert(task.status === input.correctionFrom && current.currentStatus === input.correctionFrom,
        "This bag has moved since this task. Refresh before correcting it.", 409);
      assert(backwardStep, "Only the previous operational step can be corrected.");
    }
    if (input.status === "pulled") {
      assert(correction || task.status === "to_pull" &&
        (["racked", "to_pull"].includes(current.currentStatus || "") || !!previous),
      "This bag is already in use or awaiting cleaning.");
    }
    assert(!task.cancelled || !["to_pull", "pulled", "staged", "on_course"].includes(input.status), "This tee time was cancelled.");
    if (input.status === "staged") {
      assert(correction || ["pulled", "staged"].includes(task.status), "Mark the bag Pulled before staging.");
      const location = input.usePreferences ? bag.stagingPreference || "On Rack" : input.location;
      assert(input.alternateLocation ? !!location?.trim() : stagingLocations.includes(location || ""), "Choose Cart, Push Cart, On Rack, or specify an alternate location.");
    }
    if (input.status === "on_course") assert(correction || task.status === "staged", "Stage the bag before sending it on course.");
  }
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
    const previousStatus = task.status;
    const correction = input.correctionFrom !== undefined;
    const oldTasks = input.status === "pulled" ? previousUnfinishedTasks(ctx.state, task) : [];
    const bag = ctx.state.bags.find(b => b.id === task.bagId)!;
    for (const old of oldTasks) {
      old.status = "racked"; old.location = bag.slot; old.flags = [];
      old.updatedAt = now(); old.updatedBy = staff.name;
      log(ctx, "Earlier task closed", `${bag.name} · ${old.date} · Closed by next day's pull · assigned slot ${bag.slot}`,
        bag.id, "racked", input.device);
    }
    if (input.status === "cleaned" && ["to_pull", "pulled", "staged"].includes(task.status)) {
      log(ctx, "Bag returned", `${task.name} · return recorded with cleaning`, task.bagId, "returned", input.device);
    }
    task.status = input.status;
    task.updatedAt = now();
    task.updatedBy = staff.name;
    if (input.status !== "staged") task.alternateLocation = false;
    if (input.location !== undefined) task.location = input.location;
    if (input.status === "to_pull") task.location = bag.slot;
    if (input.status === "pulled") task.location = "Pulled · awaiting staging";
    if (input.status === "staged") {
      task.location = input.usePreferences ? bag.stagingPreference || "On Rack" : input.location!.trim();
      task.alternateLocation = input.alternateLocation ?? false;
    }
    if (input.status === "racked") task.location = input.actualSlot?.trim().toUpperCase() || bag.slot;
    if (input.status === "returned") task.location = "Return area";
    if (input.status === "cleaned") task.location = "Cleaned · awaiting rack";
    if (input.status === "on_course") task.location = "On course";
    bag.currentStatus = input.status;
    bag.currentLocation = task.location;
    if (input.status === "taken_home") {
      bag.takenHome = true; bag.currentLocation = "With member";
      for (const other of ctx.state.tasks.filter(t => t.bagId === bag.id && t.id !== task.id && !["racked", "taken_home"].includes(t.status))) {
        other.cancelled = true;
        other.status = "taken_home";
      }
    }
    if (input.status === "pulled" && oldTasks.some(t => t.status === "racked")) bag.takenHome = false;
    if (input.status === "racked") task.flags = [];
    log(ctx, correction ? "Bag status corrected" : `Bag ${input.status.replace("_", " ")}`,
      `${task.name} · ${task.slot}${correction ? ` · ${previousStatus.replace("_", " ")} → ${input.status.replace("_", " ")}` : ""}${input.status === "staged" ? ` · staged ${task.alternateLocation ? "elsewhere: " : "at "}${task.location}` : ""}${input.actualSlot ? ` · placed in ${input.actualSlot}` : ""}${input.overrideReason ? ` · override: ${input.overrideReason}` : ""}`,
      task.bagId, input.status, input.device);
    if (input.status === "racked" && input.actualSlot && input.actualSlot.trim().toUpperCase() !== task.slot) {
      ctx.state.reports.push(makeReport(ctx, {
        type: "misplaced", bagId: task.bagId, date: task.date, foundSlot: input.actualSlot,
        note: "Placed in an alternative slot during put-away.",
      }));
    }
  }
  return success(`${tasks.length} bag${tasks.length === 1 ? "" : "s"} marked ${input.status.replace("_", " ")}.`);
}
router.post("/tasks/status", endpoint(V.ChangeTaskStatusBody, V.ChangeTaskStatusResponse, changeStatus));
router.post("/tasks/request", endpoint(V.RequestBagBody, V.RequestBagResponse, (ctx, input) => {
  actor(ctx);
  validDate(input.date);
  const bag = ctx.state.bags.find(b => b.id === input.bagId);
  assert(bag?.active && !isTakenHome(bag), "Bag is inactive or taken home. Check it in first.");
  const time = input.rangeOnly ? "" : parseTime(input.neededBy || "");
  assert(input.rangeOnly || time, "Choose a valid needed-by time.");
  let task = ctx.state.tasks.filter(t => t.bagId === input.bagId && t.date === input.date && t.status !== "taken_home")
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  if (!task) {
    task = taskForBag(ctx, input.bagId, input.date, time, "request");
    ctx.state.tasks.push(task);
  } else {
    assert(!["pulled", "staged", "on_course", "returned", "cleaned"].includes(task.status), "This bag is already in use.");
    task.status = "to_pull";
    task.source = "request";
    task.teeTime = time;
    task.updatedAt = now();
    task.updatedBy = actor(ctx).name;
  }
  task.source = input.rangeOnly ? "range_only" : "request";
  task.cancelled = false;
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
  task.oldTeeTime = task.teeTime;
  task.changedAt = now();
  task.teeTime = time;
  task.flags = [...new Set([...task.flags, "time_changed"])];
  task.updatedAt = now(); task.updatedBy = actor(ctx).name;
  log(ctx, "Tee time edited", `${task.name} · ${time}`, task.bagId);
  return success("Tee time updated.");
}));
router.get("/reports", endpoint(null, V.GetReportsResponse, ctx => {
  readAccess(ctx);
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
  return ctx.state.activity.filter(e => !date || localDate(new Date(e.createdAt), clubZone(ctx.state)) === date).slice().reverse();
}));
export default router;
