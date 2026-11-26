import { strict as assert } from "node:assert";
import { SaveBagsBody } from "@workspace/api-zod";
import { demoState } from "./operation-seed";
import { canViewMemberNumbers, redactMemberNumbers } from "./operation-store";
import { commit, normalizeName, normalizeSlot, preview, splitNameAndSlot } from "./tee-import";
import type { Context } from "./operation-types";

const date = "2026-11-25";

function fixture(names: Array<{ id: string; name: string; slot: string; description: string; memberNumber?: string }>) {
  const state = demoState();
  const templates = state.bags;
  state.bags = names.map((entry, index) => ({
    ...templates[index]!,
    ...entry,
    active: true,
    memberNumber: entry.memberNumber,
  }));
  state.tasks = [];
  state.imports = [];
  state.nameAliases = {};
  const ctx = {
    state, demo: true, clerkId: "", actor: state.staff[0],
    session: {
      namespace: "member-number-test", userId: "", kiosk: false,
      selectedStaffId: state.staff[0]!.id, selectedAt: Date.now(), expiresAt: Date.now() + 600000,
    },
  } as Context;
  return { state, ctx };
}

assert.deepEqual(normalizeName(" Thompson, Michael Jr. "), "michael thompson");
assert.equal(normalizeSlot("B214"), "B-214");
assert.equal(normalizeSlot(" b 214 "), "B-214");
assert.equal(normalizeSlot("RP-5"), "RP-5");
assert.deepEqual(splitNameAndSlot("John Smith (B-214)"), { playerName: "John Smith", slot: "B-214" });
assert.deepEqual(splitNameAndSlot("John Smith\nB-214"), { playerName: "John Smith", slot: "B-214" });
assert.deepEqual(splitNameAndSlot("John Smith - 12"), { playerName: "John Smith", slot: "12" });
assert.deepEqual(splitNameAndSlot("John Smith #12"), { playerName: "John Smith", slot: "12" });
assert.deepEqual(splitNameAndSlot("John Smith Bag 12"), { playerName: "John Smith", slot: "12" });
assert.deepEqual(splitNameAndSlot("John Smith Slot RP-5"), { playerName: "John Smith", slot: "RP-5" });
const parsedBag = SaveBagsBody.parse({ bags: [{ name: "Numberless Member", slot: "A-2", active: true }] });
assert.equal(parsedBag.bags[0]?.memberNumber, undefined);
assert.equal(parsedBag.bags[0]?.description, undefined);
assert.equal(SaveBagsBody.parse({ bags: [{ name: "Null Number", slot: "A-3", active: true, memberNumber: null }] }).bags[0]?.memberNumber, null);

const names = fixture([
  { id: "bag-5", name: "Michael Thompson", slot: "5", description: "Blue carry bag" },
  { id: "bag-47", name: "Mike Thomson", slot: "47", description: "Red stand bag" },
]);
const ambiguous = preview(names.state, {
  date, source: "csv", rows: [{ playerName: "Mike Thomson", teeTime: "7:30 AM" }],
});
assert.equal(ambiguous.rows[0]?.confidence, "ambiguous");
assert.equal(ambiguous.rows[0]?.bagId, "");
assert.deepEqual(ambiguous.rows[0]?.candidates.map((candidate) => candidate.id).sort(), ["bag-47", "bag-5"]);
assert.deepEqual(ambiguous.rows[0]?.candidates.map((candidate) => candidate.description).sort(), ["Blue carry bag", "Red stand bag"]);

commit(names.ctx, {
  date, source: "csv", rows: [{ playerName: "Mike Thomson", teeTime: "7:30 AM", bagId: "bag-5" }],
});
assert.equal(names.state.nameAliases?.["mike thomson"], "bag-5");
const remembered = preview(names.state, {
  date, source: "csv", rows: [{ playerName: "Mike Thomson", teeTime: "7:35 AM" }],
});
assert.equal(remembered.rows[0]?.confidence, "name");
assert.equal(remembered.rows[0]?.bagId, "bag-5");
const rememberedWithSlot = preview(names.state, {
  date, source: "csv", rows: [{ playerName: "Mike Thomson", teeTime: "7:36 AM", slot: "5" }],
});
assert.equal(rememberedWithSlot.rows[0]?.bagId, "bag-5", "remembered names still match when the tee sheet includes the confirmed slot");

const mixed = fixture([
  { id: "bag-numbered", name: "Harlan Webb", slot: "A-1", description: "Navy cart bag", memberNumber: "1042" },
  { id: "bag-numberless", name: "Priya Valdez", slot: "B-2", description: "White carry bag" },
  { id: "bag-numberless-row-numbered", name: "Noah Li", slot: "C-3", description: "Green stand bag" },
]);
const matchedMixed = preview(mixed.state, {
  date, source: "csv", rows: [
    { playerName: "Harlan Webb", teeTime: "7:30", memberNumber: "1042" },
    { playerName: "Priya Valdez", teeTime: "7:40" },
    { playerName: "Noah Li", teeTime: "7:50", memberNumber: "3300" },
  ],
});
assert.deepEqual(matchedMixed.rows.map((row) => row.bagId), ["bag-numbered", "bag-numberless", ""]);
assert.deepEqual(matchedMixed.rows.map((row) => row.confidence), ["exact", "name", "none"]);
assert.equal(matchedMixed.rows[2]?.teeSheetSlot, "", "member-number-only rows do not fall back to name matching");

const conflict = preview(mixed.state, {
  date, source: "csv", rows: [{ playerName: "Harlan Webb", teeTime: "7:30", memberNumber: "9999" }],
});
assert.equal(conflict.rows[0]?.confidence, "none", "a conflicting supplied member number must not select a numbered bag by name");

const twins = fixture([
  { id: "john-12", name: "John Smith", slot: "12", description: "Blue carry bag" },
  { id: "john-b214", name: "John Smith", slot: "B-214", description: "Red stand bag" },
]);
const bothJohns = preview(twins.state, {
  date, source: "csv", rows: [
    { playerName: "John Smith", teeTime: "7:30", slot: "12" },
    { playerName: "John Smith", teeTime: "7:30", slot: "B214" },
  ],
});
assert.deepEqual(bothJohns.rows.map(row => row.bagId), ["john-12", "john-b214"]);
assert.deepEqual(bothJohns.rows.map(row => row.confidence), ["exact", "exact"]);
commit(twins.ctx, {
  date, source: "csv", rows: [
    { playerName: "John Smith", teeTime: "7:30", slot: "12" },
    { playerName: "John Smith", teeTime: "7:30", slot: "B-214" },
  ],
});
const oneJohnMoves = preview(twins.state, {
  date, source: "csv", rows: [{ playerName: "John Smith", teeTime: "7:45", slot: "B 214" }],
});
assert.deepEqual(oneJohnMoves.removed.map(item => item.slot), ["12"]);
assert.deepEqual(oneJohnMoves.moved.map(item => item.slot), ["B-214"]);
assert.equal(oneJohnMoves.moved[0]?.bagId, "john-b214");

const slotConflict = preview(twins.state, {
  date, source: "csv", rows: [{ playerName: "Other Person", teeTime: "8:00", slot: "B214" }],
});
assert.equal(slotConflict.rows[0]?.confidence, "slot_check");
assert.equal(slotConflict.rows[0]?.bagId, "");
assert.equal(slotConflict.rows[0]?.candidates[0]?.name, "John Smith");

for (const playerName of ["John Smith (B-214)", "John Smith\nB-214"]) {
  const embeddedSlot = preview(twins.state, {
    date, source: "csv", rows: [{ playerName, teeTime: "8:00" }],
  });
  assert.equal(embeddedSlot.rows[0]?.playerName, "John Smith");
  assert.equal(embeddedSlot.rows[0]?.teeSheetSlot, "B-214");
  assert.equal(embeddedSlot.rows[0]?.bagId, "john-b214");
}

const versioned = fixture([
  { id: "harlan", name: "Harlan Webb", slot: "A-1", description: "Blue cart bag" },
  { id: "priya", name: "Priya Valdez", slot: "B-2", description: "White carry bag" },
]);
commit(versioned.ctx, {
  date, source: "csv", rows: [
    { playerName: "Harlan Webb", teeTime: "7:30 AM" },
    { playerName: "Priya Valdez", teeTime: "7:40 AM" },
  ],
});
const v2 = preview(versioned.state, {
  date, source: "csv", rows: [
    { playerName: "Harlan Webb", teeTime: "7:45 AM" },
    { playerName: "Guest Player", teeTime: "8:00 AM" },
  ],
});
assert.deepEqual(v2.added.map((item) => item.name), ["Guest Player"]);
assert.deepEqual(v2.removed.map((item) => item.name), ["Priya Valdez"]);
assert.deepEqual(v2.moved.map((item) => item.name), ["Harlan Webb"]);
assert.equal(v2.moved[0]?.bagId, "harlan", "version diffs use the matched internal bag ID");

const staffCtx = {
  ...versioned.ctx,
  demo: false,
  actor: { ...versioned.ctx.actor!, role: "staff" },
  session: { ...versioned.ctx.session, kiosk: false },
} as Context;
assert.equal(canViewMemberNumbers(staffCtx), false);
assert.deepEqual(redactMemberNumbers(staffCtx, {
  name: "Harlan Webb", memberNumber: "1042",
  candidates: [{ name: "Harlan Webb", memberNumber: "1042", description: "Blue cart bag" }],
}), {
  name: "Harlan Webb",
  candidates: [{ name: "Harlan Webb", description: "Blue cart bag" }],
});
assert.equal(canViewMemberNumbers(versioned.ctx), true);
console.log("Member-number optionality, matching, aliases, diffs, and staff redaction passed.");
