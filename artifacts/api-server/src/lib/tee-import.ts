import type { z } from "zod";
import type * as V from "@workspace/api-zod";
import type { Context, Preview, State, Task } from "./operation-types";
import { actor, assert, log } from "./operation-store";
import { now, uid } from "./operation-seed";
import { isTakenHome } from "./bag-workflow";

type Input = z.infer<typeof V.PreviewImportBody>;
export function validDate(value: string) {
  const parsed = new Date(`${value}T12:00:00Z`);
  assert(/^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value, "Choose a valid play date.");
  return value;
}
export function normalizeName(value: string) {
  let text = value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
  if (text.includes(",")) {
    const [last, ...first] = text.split(",");
    text = `${first.join(" ")} ${last}`;
  }
  return text.replace(/\b(jr|sr|ii|iii|iv)\b\.?/g, "").replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ").trim();
}
export function parseTime(value: string): string {
  const text = value.trim();
  if (/^\d+(\.\d+)?$/.test(text) && Number(text) >= 0 && Number(text) < 1) {
    const minutes = Math.round(Number(text) * 1440);
    return `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  }
  const m = text.match(/^(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*(am|pm)?$/i);
  if (!m) return "";
  let hour = Number(m[1]);
  const minute = Number(m[2] ?? 0);
  if (minute > 59 || hour > 23 || (m[3] && (hour < 1 || hour > 12))) return "";
  if (m[3]) hour = (hour % 12) + (m[3].toLowerCase() === "pm" ? 12 : 0);
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}
const identity = (r: Preview["rows"][number]) => r.bagId || `guest:${normalizeName(r.playerName)}`;
export function preview(state: State, input: Input): Preview {
  validDate(input.date);
  const bags = state.bags.filter(b => b.active);
  const previous = state.imports.filter(v => v.date === input.date).at(-1);
  // Manual entries add/update individual players; unlike a file re-import,
  // they must never cancel everyone omitted from the small manual form.
  let inputRows = input.rows;
  if (input.source === "manual" && previous) {
    const incomingNames = new Set(input.rows.map(r => normalizeName(r.playerName)));
    const incomingNumbers = new Set(input.rows.map(r => r.memberNumber).filter(Boolean));
    const incomingBags = new Set(input.rows.map(r => r.bagId).filter(Boolean));
    inputRows = [...previous.rows.filter(r => !r.skip && !incomingNames.has(normalizeName(r.playerName)) &&
      !incomingNumbers.has(r.memberNumber) && !incomingBags.has(r.bagId)), ...input.rows];
  }
  const seen = new Set<string>();
  const rows: Preview["rows"] = inputRows.map(row => {
    const time = parseTime(row.teeTime);
    let candidates = row.bagId ? bags.filter(b => b.id === row.bagId) : [];
    let confidence: Preview["rows"][number]["confidence"] = candidates.length ? "exact" : "none";
    if (!candidates.length && row.memberNumber?.trim()) {
      candidates = bags.filter(b => b.memberNumber && b.memberNumber === row.memberNumber?.trim());
      if (candidates.length) confidence = "exact";
    }
    if (!candidates.length) {
      candidates = bags.filter(b => normalizeName(b.name) === normalizeName(row.playerName));
      if (candidates.length) confidence = "name";
    }
    // Near-name matches are always explicit choices, never automatic.
    if (!candidates.length && normalizeName(row.playerName)) {
      const parts = normalizeName(row.playerName).split(" ");
      const near = bags.filter(b => {
        const name = normalizeName(b.name).split(" ");
        return parts.length > 1 && parts.at(-1) === name.at(-1) && parts[0]?.[0] === name[0]?.[0];
      });
      if (near.length) { candidates = near; confidence = "ambiguous"; }
    }
    if (candidates.length > 1) confidence = "ambiguous";
    const bag = confidence !== "ambiguous" ? candidates[0] : undefined;
    let error = !row.playerName.trim() ? "Player name is required" : !time ? "Invalid tee time" : "";
    if (row.bagId && !bag) error = "Selected bag is inactive or no longer exists";
    const key = bag?.id || normalizeName(row.playerName);
    if (seen.has(key) && !row.skip) error = "Duplicate player in this tee sheet";
    if (!row.skip) seen.add(key);
    return {
      playerName: row.playerName.trim(), teeTime: time || row.teeTime, memberNumber: row.memberNumber?.trim() ?? "",
      bagId: bag?.id ?? "", confidence, slot: bag?.slot ?? "", error, candidates,
      skip: row.skip ?? false,
    };
  });
  const old = new Map((previous?.rows ?? []).filter(r => !r.skip && !r.error).map(r => [identity(r), r]));
  const current = new Map(rows.filter(r => !r.skip && !r.error).map(r => [identity(r), r]));
  const added: Preview["added"] = [], removed: Preview["removed"] = [], moved: Preview["moved"] = [];
  for (const [key, row] of current) {
    const prior = old.get(key);
    const change = { name: row.playerName, bagId: row.bagId, oldTime: prior?.teeTime ?? "", newTime: row.teeTime };
    if (!prior) added.push(change);
    else if (prior.teeTime !== row.teeTime) moved.push(change);
  }
  for (const [key, row] of old) if (!current.has(key)) {
    removed.push({ name: row.playerName, bagId: row.bagId, oldTime: row.teeTime, newTime: "" });
  }
  return {
    date: input.date, rows, added, removed, moved,
    matched: rows.filter(r => r.bagId && !r.skip && !r.error).length,
    noBag: rows.filter(r => r.confidence === "none" && !r.skip && !r.error).length,
    errors: rows.filter(r => !r.skip && (!!r.error || r.confidence === "ambiguous")).length,
  };
}
export function taskForBag(ctx: Context, bagId: string, date: string, time: string, source: Task["source"]): Task {
  const bag = ctx.state.bags.find(b => b.id === bagId && b.active);
  assert(bag && !isTakenHome(bag), "Bag is inactive or taken home. Check it in first.", 409);
  return {
    id: uid(), bagId, name: bag.name, memberNumber: bag.memberNumber, slot: bag.slot,
    description: bag.description, date, teeTime: time, status: "to_pull", source, location: "",
    flags: [], updatedAt: now(), updatedBy: actor(ctx).name,
  };
}
export function commit(ctx: Context, input: Input) {
  const result = preview(ctx.state, input);
  assert(!result.errors, "Fix or skip invalid rows and confirm ambiguous matches before importing.");
  assert(result.rows.some(r => !r.skip) || result.removed.length, "The tee sheet has no rows to import.");
  const state = ctx.state;
  for (const removed of result.removed) {
    for (const task of state.tasks.filter(t => t.bagId === removed.bagId && t.date === input.date && t.source === "tee_sheet")) {
      task.cancelled = true;
      task.changedAt = now();
      task.oldTeeTime = task.teeTime;
      if (task.status === "pulled" || task.status === "staged") {
        task.flags = [...new Set([...task.flags, "return_to_rack"])];
      }
    }
  }
  for (const row of result.rows.filter(r => r.bagId && !r.skip)) {
    if (state.bags.some(b => b.id === row.bagId && isTakenHome(b))) continue;
    let task = state.tasks.filter(t => t.bagId === row.bagId && t.date === input.date && t.status !== "taken_home")
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
    if (!task) {
      task = taskForBag(ctx, row.bagId, input.date, row.teeTime, "tee_sheet");
      task.flags = ["new"];
      task.changedAt = now();
      state.tasks.push(task);
    } else {
      if (task.teeTime !== row.teeTime || task.cancelled) {
        task.oldTeeTime = task.teeTime;
        task.changedAt = now();
        task.flags = [...new Set([...task.flags, "time_changed"])];
      }
      task.cancelled = false;
      task.teeTime = row.teeTime;
      task.flags = task.flags.filter(f => f !== "return_to_rack");
    }
  }
  const version = {
    id: uid(), date: input.date, version: state.imports.filter(v => v.date === input.date).length + 1,
    source: input.source, importedAt: now(), importedBy: actor(ctx).name, rowCount: result.rows.filter(r => !r.skip).length,
    added: result.added, removed: result.removed, moved: result.moved, rows: result.rows,
  };
  state.imports.push(version);
  if (input.columnMapping) state.columnMapping = input.columnMapping;
  log(ctx, "Tee sheet imported", `${input.date} · v${version.version} · ${result.matched} bags matched · ${result.added.length} added, ${result.removed.length} removed, ${result.moved.length} moved`);
  return version;
}
