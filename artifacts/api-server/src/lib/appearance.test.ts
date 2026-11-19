import { strict as assert } from "node:assert";
import { demoState } from "./operation-seed";
import { saveAppearance } from "../routes/platform";
import { admin, workspace } from "./operation-store";
import type { Context } from "./operation-types";

const state = demoState();
const ctx = { state, demo: false, clerkId: "test-clerk", actor: state.staff[0], session: {
  namespace: "test", userId: "", kiosk: false, selectedStaffId: state.staff[0].id, selectedAt: Date.now(), expiresAt: Date.now() + 99999,
} } as Context;
assert.equal(workspace(ctx).appearance, undefined); // legacy palette remains CSS-owned
const records = JSON.stringify({bags: state.bags, tasks: state.tasks, imports: state.imports, staff: state.staff, access: state.accessHash});
saveAppearance(ctx, { primaryColor: "#aabbcc", accentColor: "#123456" });
assert.deepEqual(workspace(ctx).appearance, { primaryColor: "#AABBCC", accentColor: "#123456" });
ctx.actor = { ...state.staff[0], role: "supervisor" };
const originalClub = state.clubName, originalPinRule = state.pinEveryAction;
saveAppearance(ctx, Object.assign({ primaryColor: "#000000", accentColor: "#FFFFFF" },
  { clubName: "Cannot overwrite", accessCode: "not-allowed", pinEveryAction: !originalPinRule }));
assert.equal(state.clubName, originalClub); assert.equal(state.pinEveryAction, originalPinRule);
assert.throws(() => admin(ctx)); // appearance does not confer admin privileges
const saved = JSON.stringify(state.appearance);
for (const value of ["red", "#123", "#xyzxyz", "#123456; color:red", "123456"]) {
  assert.throws(() => saveAppearance(ctx, { primaryColor: value, accentColor: "#123456" }));
  assert.equal(JSON.stringify(state.appearance), saved);
}
ctx.actor = { ...state.staff[0], role: "staff" };
assert.throws(() => saveAppearance(ctx, { primaryColor: "#123456", accentColor: "#654321" }));
ctx.actor = state.staff[0]; ctx.session.kiosk = true;
assert.throws(() => saveAppearance(ctx, { primaryColor: "#123456", accentColor: "#654321" }));
assert.equal(records, JSON.stringify({bags: state.bags, tasks: state.tasks, imports: state.imports, staff: state.staff, access: state.accessHash}));
assert.equal(JSON.parse(JSON.stringify(state)).appearance.primaryColor, "#000000");
assert.equal(state.activity.at(-1)?.action, "Club appearance updated");
console.log("Appearance checks passed: legacy defaults, admin/supervisor, staff/kiosk denial, hex validation, persistence, audit and unrelated-data preservation.");
