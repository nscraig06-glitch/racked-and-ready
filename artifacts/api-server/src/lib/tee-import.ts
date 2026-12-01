import type { z } from "zod";
import { createHash } from "node:crypto";
import type * as V from "@workspace/api-zod";
import type { Bag, Context, Preview, State, Task } from "./operation-types";
import { actor, assert, log, supervisor } from "./operation-store";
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
export function normalizeSlot(value: string) {
  const slot = value.trim().toUpperCase().replace(/\s+/g, " ");
  const prefixedNumber = slot.match(/^([A-Z]+)[\s-]*(\d+)$/);
  if (prefixedNumber) return `${prefixedNumber[1]}-${prefixedNumber[2]}`;
  return slot.replace(/\s*-\s*/g, "-");
}
const slotToken = "(?:[A-Z]{1,8}[\\s-]*\\d+|\\d+)";
export function splitNameAndSlot(value: string): { playerName: string; slot: string } {
  let playerName = value.trim();
  let slot = "";
  const lines = playerName.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (lines.length > 1 && new RegExp(`^${slotToken}$`, "i").test(lines.at(-1)!)) {
    slot = lines.pop()!;
    playerName = lines.join(" ");
  }
  if (!slot) {
    const patterns = [
      new RegExp(`\\s*[([{]\\s*(${slotToken})\\s*[)\\]}]\\s*$`, "i"),
      new RegExp(`\\s+\\b(?:bag(?:\\s*(?:number|no))?|slot|stall|locker|rack|storage)\\s*[:#-]?\\s*(${slotToken})\\s*$`, "i"),
      new RegExp(`\\s+#\\s*(${slotToken})\\s*$`, "i"),
      new RegExp(`\\s+-\\s+(${slotToken})\\s*$`, "i"),
    ];
    for (const pattern of patterns) {
      const match = playerName.match(pattern);
      if (match) {
        slot = match[1]!;
        playerName = playerName.slice(0, match.index).trim();
        break;
      }
    }
  }
  return { playerName, slot: slot ? normalizeSlot(slot) : "" };
}
const nicknameGroups = [
  ["mike", "michael"], ["bob", "robert"], ["bill", "william"], ["liz", "elizabeth"],
  ["tom", "thomas"], ["jim", "james"], ["dan", "daniel"], ["dave", "david"],
  ["chris", "christopher"], ["andy", "andrew"], ["rick", "richard"], ["pat", "patricia"],
  ["matt", "matthew"], ["joe", "joseph"], ["steve", "steven", "stephen"],
  ["ben", "benjamin"], ["tony", "anthony"],
];
function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const old = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = old;
    }
  }
  return row[b.length]!;
}
function similarity(a: string, b: string) {
  if (!a || !b) return 0;
  return 1 - editDistance(a, b) / Math.max(a.length, b.length);
}
function areCloseNames(a: string, b: string) {
  const left = normalizeName(a).split(" ");
  const right = normalizeName(b).split(" ");
  if (left.length < 2 || right.length < 2) return false;
  const firstA = left[0]!, firstB = right[0]!;
  const nicknamesMatch = nicknameGroups.some(group => group.includes(firstA) && group.includes(firstB));
  const firstClose = nicknamesMatch || similarity(firstA, firstB) >= 0.68;
  const lastClose = similarity(left.at(-1)!, right.at(-1)!) >= 0.78;
  return firstClose && lastClose;
}
export function parseTime(value: string): string {
  const text = value.trim();
  if (/^\d+(\.\d+)?$/.test(text) && Number(text) >= 0 && Number(text) < 1) {
    const minutes = Math.round(Number(text) * 1440);
    return `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  }
  if (/^(?:[01]\d|2[0-3])[0-5]\d$/.test(text)) return `${text.slice(0, 2)}:${text.slice(2)}`;
  const m = text.match(/^(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*(am|pm)?$/i);
  if (!m) return "";
  let hour = Number(m[1]);
  const minute = Number(m[2] ?? 0);
  if (minute > 59 || hour > 23 || (m[3] && (hour < 1 || hour > 12))) return "";
  if (m[3]) hour = (hour % 12) + (m[3].toLowerCase() === "pm" ? 12 : 0);
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}
const identity = (r: Preview["rows"][number]) => r.bagId
  || (r.classification === "guest" ? `guest:${r.guestId || normalizeName(r.playerName)}`
    : r.classification === "new_member" ? `new-slot:${normalizeSlot(r.teeSheetSlot ?? "")}`
      : `unmatched:${normalizeName(r.playerName)}`);
function isGuestName(value: string) {
  const normalized = normalizeName(value);
  return normalized === "guest"
    || /^guest of\b/.test(normalized)
    || /^guest(?: \d+)?$/.test(normalized)
    || /\bguest(?: \d+)?$/.test(normalized)
    || /^\s*g\s*[-:.]\s*\S+/i.test(value);
}
const hasFullName = (value: string) => normalizeName(value).split(" ").filter(Boolean).length >= 2;
function stableGuestId(date: string, nameKey: string, occurrence: number) {
  const digest = createHash("sha256").update(`${date}|${nameKey}|${occurrence}`).digest("hex").slice(0, 20);
  return `guest-${digest}`;
}
function rememberNameAlias(state: State, key: string, bagId: string) {
  if (!key) return;
  state.nameAliases ??= {};
  if (!Object.hasOwn(state.nameAliases, key)) state.nameAliases[key] = bagId;
  else if (state.nameAliases[key] !== bagId) state.nameAliases[key] = null;
}
function resolveSingleBagId(state: State, row: Input["rows"][number]) {
  const bags = state.bags.filter(b => b.active);
  if (row.bagId && bags.some(b => b.id === row.bagId)) return row.bagId;
  const slot = normalizeSlot(row.slot?.trim() || splitNameAndSlot(row.playerName).slot);
  if (slot) {
    const matches = bags.filter(b => normalizeSlot(b.slot) === slot);
    if (matches.length === 1) {
      const nameKey = normalizeName(splitNameAndSlot(row.playerName).playerName);
      const aliasId = nameKey ? state.nameAliases?.[nameKey] : undefined;
      const bag = matches[0]!;
      if (normalizeName(bag.name) === nameKey || areCloseNames(splitNameAndSlot(row.playerName).playerName, bag.name) || aliasId === bag.id) return bag.id;
    }
    return "";
  }
  if (row.memberNumber?.trim()) {
    const numbered = bags.filter(b => b.memberNumber?.trim() === row.memberNumber?.trim());
    if (numbered.length === 1) return numbered[0]!.id;
    return "";
  }
  const eligibleBags = row.memberNumber?.trim() ? bags.filter(b => !b.memberNumber?.trim()) : bags;
  const key = normalizeName(row.playerName);
  const alias = key ? state.nameAliases?.[key] : undefined;
  if (alias && eligibleBags.some(b => b.id === alias)) return alias;
  const named = eligibleBags.filter(b => normalizeName(b.name) === key);
  return named.length === 1 ? named[0]!.id : "";
}
export function preview(state: State, input: Input, canCreateMembers = true): Preview {
  validDate(input.date);
  const bags = state.bags.filter(b => b.active);
  const previous = state.imports.filter(v => v.date === input.date).at(-1);
  // Manual entries add/update individual players; unlike a file re-import,
  // they must never cancel everyone omitted from the small manual form.
  let inputRows = input.rows;
  if (input.source === "manual" && previous) {
    const incomingNames = new Set(input.rows.map(r => normalizeName(r.playerName)));
    const incomingBags = new Set(input.rows.map(r => resolveSingleBagId(state, r)).filter(Boolean));
    inputRows = [...previous.rows.filter(r => !r.skip && !incomingNames.has(normalizeName(r.playerName)) &&
      !incomingBags.has(r.bagId)), ...input.rows];
  }
  const previousGuests = (previous?.rows ?? []).filter(r => r.classification === "guest" && r.guestId);
  const claimedGuestIds = new Set<string>();
  const guestOccurrences = new Map<string, number>();
  const assignGuestId = (name: string, time: string, supplied?: string) => {
    if (supplied) return supplied;
    const key = normalizeName(name);
    const occurrence = guestOccurrences.get(key) ?? 0;
    guestOccurrences.set(key, occurrence + 1);
    const prior = previousGuests.find(r => !claimedGuestIds.has(r.guestId!) && normalizeName(r.playerName) === key && r.teeTime === time)
      ?? previousGuests.find(r => !claimedGuestIds.has(r.guestId!) && normalizeName(r.playerName) === key);
    if (prior?.guestId) {
      claimedGuestIds.add(prior.guestId);
      return prior.guestId;
    }
    return stableGuestId(input.date, key, occurrence);
  };
  const seen = new Set<string>();
  const rows: Preview["rows"] = inputRows.map(row => {
    const rawName = (row.sourceName || row.playerName).trim();
    const parsed = splitNameAndSlot(row.playerName);
    const guestAliasId = state.nameAliases?.[normalizeName(rawName)];
    const guestAliasBag = bags.find(b => b.id === guestAliasId);
    const guestText = isGuestName(rawName) && !row.makeMember && !guestAliasBag;
    const playerName = row.makeMember
      ? row.newMemberName?.trim() || parsed.playerName
      : guestText ? rawName : parsed.playerName;
    const teeSheetSlot = normalizeSlot(row.slot?.trim() || parsed.slot);
    const time = parseTime(row.teeTime);
    let candidates = row.bagId ? bags.filter(b => b.id === row.bagId) : [];
    let confidence: Preview["rows"][number]["confidence"] = candidates.length ? "exact" : "none";
    let classification: NonNullable<Preview["rows"][number]["classification"]> = "unmatched";
    let usedAlias = false;
    if (guestText) {
      classification = "guest";
    } else if (!teeSheetSlot && guestAliasBag) {
      candidates = [guestAliasBag];
      confidence = "name";
      classification = "matched_member";
      usedAlias = true;
    } else if (!candidates.length && teeSheetSlot) {
      const slotMatches = bags.filter(b => normalizeSlot(b.slot) === teeSheetSlot);
      if (slotMatches.length) {
        const nameKey = normalizeName(playerName);
        const aliasId = nameKey ? state.nameAliases?.[nameKey] : undefined;
        const nameMatches = slotMatches.filter(b =>
          normalizeName(b.name) === nameKey || areCloseNames(playerName, b.name) || aliasId === b.id);
        if (nameMatches.length) {
          candidates = nameMatches;
          confidence = nameMatches.length === 1 ? "exact" : "ambiguous";
          classification = "matched_member";
        } else {
          candidates = slotMatches;
          confidence = "slot_check";
          classification = "slot_conflict";
        }
      } else {
        classification = "new_member";
      }
    } else if (!candidates.length && row.memberNumber?.trim()) {
      candidates = bags.filter(b => b.memberNumber?.trim() && b.memberNumber.trim() === row.memberNumber?.trim());
      if (candidates.length) {
        confidence = candidates.length === 1 ? "exact" : "ambiguous";
        classification = "matched_member";
      }
    } else if (!candidates.length && !teeSheetSlot) {
      const key = normalizeName(playerName);
      const aliasId = key ? state.nameAliases?.[key] : undefined;
      if (aliasId) candidates = bags.filter(b => b.id === aliasId);
      if (candidates.length) { confidence = "name"; usedAlias = true; }
      if (!candidates.length) {
        candidates = bags.filter(b => normalizeName(b.name) === key);
        if (candidates.length) confidence = "name";
      }
      if (!usedAlias && candidates.length > 0) {
        const similar = bags.filter(b => !candidates.some(candidate => candidate.id === b.id) && areCloseNames(playerName, b.name));
        if (similar.length) { candidates = [...candidates, ...similar]; confidence = "ambiguous"; }
      }
      // Near-name matches are always explicit choices, never automatic.
      if (!candidates.length && key) {
        const near = bags.filter(b => areCloseNames(playerName, b.name));
        if (near.length) { candidates = near; confidence = "ambiguous"; }
      }
      if (candidates.length) classification = "matched_member";
    }
    if (row.bagId && candidates.length) classification = "matched_member";
    if (classification === "unmatched" && !teeSheetSlot && !candidates.length) {
      const knownName = bags.some(b => normalizeName(b.name) === normalizeName(playerName) || areCloseNames(playerName, b.name));
      if (!knownName) classification = "guest";
    }
    if (candidates.length > 1 && confidence !== "slot_check") confidence = "ambiguous";
    const bag = confidence !== "ambiguous" && confidence !== "slot_check" ? candidates[0] : undefined;
    let error = !playerName.trim() ? "Player name is required" : !time ? "Invalid tee time" : "";
    if (row.bagId && !bag) error = "Selected bag is inactive or no longer exists";
    if (classification === "new_member" && row.addToRegistry !== false && canCreateMembers && !hasFullName(playerName)) {
      error = "Enter a first and last name before adding this member.";
    }
    const guestId = classification === "guest" ? assignGuestId(playerName, time || row.teeTime, row.guestId) : undefined;
    const key = bag?.id
      || (guestId ? `guest:${guestId}` : classification === "new_member"
        ? `new-slot:${normalizeSlot(teeSheetSlot)}` : normalizeName(playerName));
    if (seen.has(key) && !row.skip) error = "Duplicate player in this tee sheet";
    if (!row.skip) seen.add(key);
    return {
      playerName: playerName.trim(), sourceName: rawName, teeTime: time || row.teeTime, memberNumber: row.memberNumber?.trim() ?? "",
      bagId: bag?.id ?? "", confidence, slot: bag?.slot ?? "", teeSheetSlot, classification,
      addToRegistry: classification === "new_member" && canCreateMembers && (row.addToRegistry ?? true),
      ...(guestId ? { guestId } : {}),
      ...(row.newMemberDescription ? { newMemberDescription: row.newMemberDescription } : {}),
      error, candidates,
      skip: row.skip ?? false,
    };
  });
  const newMemberSlots = new Set(rows.filter(r => r.classification === "new_member" && !r.skip && r.teeSheetSlot)
    .map(r => normalizeSlot(r.teeSheetSlot ?? "")));
  for (const slot of newMemberSlots) {
    const duplicates = rows.filter(r => r.classification === "new_member" && !r.skip && normalizeSlot(r.teeSheetSlot ?? "") === slot);
    if (duplicates.length > 1) for (const row of duplicates) row.error = "More than one new member uses this slot. Assign a unique slot to each.";
  }
  const old = new Map((previous?.rows ?? []).filter(r => !r.skip && !r.error && r.bagId && r.classification !== "guest")
    .map(r => [identity(r), r]));
  const current = new Map(rows.filter(r => !r.skip && !r.error && (
    r.classification === "matched_member" && !!r.bagId
    || r.classification === "new_member" && !!r.addToRegistry
  )).map(r => [identity(r), r]));
  const added: Preview["added"] = [], removed: Preview["removed"] = [], moved: Preview["moved"] = [];
  for (const [key, row] of current) {
    const prior = old.get(key);
    const change = { name: row.playerName, bagId: row.bagId, slot: row.slot || row.teeSheetSlot, oldTime: prior?.teeTime ?? "", newTime: row.teeTime };
    if (!prior) added.push(change);
    else if (prior.teeTime !== row.teeTime) moved.push(change);
  }
  for (const [key, row] of old) if (!current.has(key)) {
    removed.push({ name: row.playerName, bagId: row.bagId, slot: row.slot, oldTime: row.teeTime, newTime: "" });
  }
  const oldGuests = new Map(previousGuests.filter(r => !r.skip && !r.error).map(r => [r.guestId!, r]));
  const currentGuests = new Map(rows.filter(r => r.classification === "guest" && r.guestId && !r.skip && !r.error)
    .map(r => [r.guestId!, r]));
  const guestAdded: NonNullable<Preview["guestAdded"]> = [];
  const guestRemoved: NonNullable<Preview["guestRemoved"]> = [];
  const guestMoved: NonNullable<Preview["guestMoved"]> = [];
  for (const [id, row] of currentGuests) {
    const prior = oldGuests.get(id);
    if (!prior) guestAdded.push({ guestId: id, name: row.playerName, oldTime: "", newTime: row.teeTime });
    else if (prior.teeTime !== row.teeTime) guestMoved.push({ guestId: id, name: row.playerName, oldTime: prior.teeTime, newTime: row.teeTime });
  }
  for (const [id, row] of oldGuests) if (!currentGuests.has(id)) {
    guestRemoved.push({ guestId: id, name: row.playerName, oldTime: row.teeTime, newTime: "" });
  }
  return {
    date: input.date, rows, added, removed, moved, guestAdded, guestRemoved, guestMoved,
    matched: rows.filter(r => r.bagId && !r.skip && !r.error).length,
    noBag: rows.filter(r => r.classification === "unmatched" && !r.skip && !r.error).length,
    errors: rows.filter(r => !r.skip && (!!r.error || r.confidence === "ambiguous" || r.confidence === "slot_check")).length,
  };
}
export function taskForBag(ctx: Context, bagId: string, date: string, time: string, source: Task["source"]): Task {
  const bag = ctx.state.bags.find(b => b.id === bagId && b.active);
  assert(bag && (!isTakenHome(bag) || source === "tee_sheet"), "Bag is inactive or taken home. Check it in first.", 409);
  return {
    id: uid(), bagId, name: bag.name, memberNumber: bag.memberNumber, slot: bag.slot,
    description: bag.description, date, teeTime: time, status: "to_pull", source, location: "",
    flags: [], updatedAt: now(), updatedBy: actor(ctx).name,
  };
}
export function canCreateMembers(ctx: Context) {
  return ctx.demo || !!ctx.clerkId && !ctx.session.kiosk && !!ctx.actor && ctx.actor.role !== "staff";
}
export function commit(ctx: Context, input: Input) {
  const canAddMembers = canCreateMembers(ctx);
  if (!canAddMembers && input.rows.some(row => row.addToRegistry === true)) supervisor(ctx);
  const result = preview(ctx.state, input, canAddMembers);
  assert(!result.errors, "Fix or skip invalid rows and confirm ambiguous matches before importing.");
  assert(result.rows.some(r => !r.skip) || result.removed.length, "The tee sheet has no rows to import.");
  const selectedNewMembers = result.rows.filter(r => r.classification === "new_member" && r.addToRegistry && !r.skip);
  if (selectedNewMembers.length) supervisor(ctx);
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
  const createdBags = new Map<string, Bag>();
  const savedRows = result.rows.map(row => {
    if (row.classification !== "new_member" || !row.addToRegistry || row.skip) return row;
    const slot = normalizeSlot(row.teeSheetSlot ?? "");
    assert(slot && hasFullName(row.playerName), "A new member needs a full name and bag slot.");
    assert(!state.bags.some(b => b.active && normalizeSlot(b.slot) === slot), "That bag slot is already assigned to an active bag.", 409);
    const bag: Bag = {
      id: uid(), name: row.playerName, memberNumber: row.memberNumber?.trim() || "",
      slot, description: row.newMemberDescription?.trim() || "No description yet",
      active: true, stagingPreference: "On Rack",
    };
    state.bags.push(bag);
    createdBags.set(slot, bag);
    const task = taskForBag(ctx, bag.id, input.date, row.teeTime, "tee_sheet");
    task.flags = ["new_member"];
    task.changedAt = now();
    state.tasks.push(task);
    log(ctx, "Added to registry from tee sheet import", `${bag.name} · ${bag.slot}`, bag.id);
    return { ...row, bagId: bag.id, slot: bag.slot, confidence: "exact" as const, classification: "matched_member" as const, addToRegistry: false };
  });
  const added = result.added.map(change => {
    const bag = createdBags.get(normalizeSlot(change.slot ?? ""));
    return bag && normalizeName(bag.name) === normalizeName(change.name)
      ? { ...change, bagId: bag.id, slot: bag.slot }
      : change;
  });
  for (const row of savedRows.filter(r => r.bagId && !r.skip && r.classification === "matched_member")) {
    const bag = state.bags.find(b => b.id === row.bagId);
    if (bag && isTakenHome(bag)) {
      const latestAbsence = state.tasks.filter(t => t.bagId === bag.id && t.status === "taken_home")
        .sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt))[0];
      if (!latestAbsence || input.date <= latestAbsence.date) continue;
    }
    const normalized = normalizeName(row.playerName);
    if (normalized) {
      const sameNameBags = state.bags.filter(b => b.active && normalizeName(b.name) === normalized);
      state.nameAliases ??= {};
      if (sameNameBags.length > 1) {
        state.nameAliases[normalized] = null;
      } else {
        if (!Object.hasOwn(state.nameAliases, normalized)) state.nameAliases[normalized] = row.bagId;
        else if (state.nameAliases[normalized] !== row.bagId) state.nameAliases[normalized] = null;
      }
    }
    const sourceNameKey = normalizeName(row.sourceName ?? "");
    if (sourceNameKey && sourceNameKey !== normalized) rememberNameAlias(state, sourceNameKey, row.bagId);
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
    added, removed: result.removed, moved: result.moved, rows: savedRows,
    guestAdded: result.guestAdded, guestRemoved: result.guestRemoved, guestMoved: result.guestMoved,
  };
  state.imports.push(version);
  if (input.columnMapping) state.columnMapping = input.columnMapping;
  log(ctx, "Tee sheet imported", `${input.date} · v${version.version} · ${result.matched} bags matched · ${result.added.length} added, ${result.removed.length} removed, ${result.moved.length} moved`);
  return version;
}

export function addGuestAsMember(ctx: Context, input: z.infer<typeof V.AddGuestAsMemberBody>) {
  supervisor(ctx);
  validDate(input.date);
  const version = ctx.state.imports.filter(v => v.date === input.date).at(-1);
  assert(version, "Import the tee sheet before converting this guest.", 404);
  const row = version.rows.find(r => r.guestId === input.guestId && r.classification === "guest" && !r.skip && !r.error);
  assert(row, "This guest is no longer on the tee sheet.", 404);
  const name = input.name.trim();
  const slot = normalizeSlot(input.slot);
  assert(hasFullName(name), "Enter the member's first and last name.");
  assert(slot, "Enter a bag slot.");
  assert(!ctx.state.bags.some(b => b.active && normalizeSlot(b.slot) === slot), "That storage slot is already assigned to an active bag.", 409);
  const bag: Bag = {
    id: uid(), name, memberNumber: row.memberNumber?.trim() ?? "", slot,
    description: input.description.trim() || "No description yet", active: true,
    stagingPreference: "On Rack",
  };
  const sourceNameKey = normalizeName(row.sourceName || row.playerName);
  rememberNameAlias(ctx.state, sourceNameKey, bag.id);
  ctx.state.bags.push(bag);
  const task = taskForBag(ctx, bag.id, input.date, row.teeTime, "tee_sheet");
  task.flags = ["new_member"];
  task.changedAt = now();
  ctx.state.tasks.push(task);
  Object.assign(row, {
    playerName: name, bagId: bag.id, slot, teeSheetSlot: slot, confidence: "exact" as const,
    classification: "matched_member" as const, addToRegistry: false, guestId: undefined,
  });
  log(ctx, "Guest added as member", `${bag.name} · ${bag.slot}`, bag.id);
  return { ok: true, message: `${name} added to the registry.` };
}
