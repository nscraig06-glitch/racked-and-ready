import { Router } from "express";
import * as V from "@workspace/api-zod";
import { endpoint, success } from "./operation-helpers";
import { actor, admin, assert, checkSecret, hashSecret, log, supervisor, verifyPin, workspace } from "../lib/operation-store";
import { now, uid } from "../lib/operation-seed";
import type { Context, Staff } from "../lib/operation-types";
import type { z } from "zod";
import { validateRegional } from "../lib/regional-settings";

const router = Router();
export function saveAppearance(ctx: Context, input: z.infer<typeof V.SaveAppearanceBody>) {
  supervisor(ctx);
  const colors = V.SaveAppearanceBody.parse(input);
  ctx.state.appearance = { primaryColor: colors.primaryColor.toUpperCase(), accentColor: colors.accentColor.toUpperCase() };
  log(ctx, "Club appearance updated", `Primary ${ctx.state.appearance.primaryColor} · Accent ${ctx.state.appearance.accentColor}`);
  return success("Club appearance saved.");
}
router.post("/appearance", endpoint(V.SaveAppearanceBody, V.SaveAppearanceResponse, saveAppearance));
router.get("/workspace", endpoint(null, V.GetWorkspaceResponse, ctx => workspace(ctx)));
router.post("/workspace", endpoint(V.CreateWorkspaceBody, V.CreateWorkspaceResponse, (ctx, input) => {
  assert(ctx.clerkId && !ctx.demo, "Sign in to create your club workspace.", 401);
  assert(ctx.state.staff.length === 0, "This club already has an administrator.", 409);
  ctx.state.clubName = input.clubName.trim();
  ctx.state.accessHash = hashSecret(input.accessCode);
  const user: Staff = {
    id: uid(), name: input.name.trim(), role: "admin", active: true, onShift: true,
    expiresAt: new Date(Date.now() + 10 * 3600000).toISOString(), pinHash: hashSecret(input.pin),
    email: "", clerkId: ctx.clerkId, failedAttempts: 0, lockedUntil: 0,
  };
  ctx.state.staff.push(user);
  ctx.actor = user;
  ctx.session.selectedStaffId = user.id;
  ctx.session.selectedAt = Date.now();
  log(ctx, "Club workspace created", ctx.state.clubName);
  return workspace(ctx);
}));
router.post("/staff", endpoint(V.SaveStaffBody, V.SaveStaffResponse, (ctx, input) => {
  admin(ctx);
  let user = ctx.state.staff.find(s => s.id === input.id);
  assert(!input.id || user, "Staff member not found.", 404);
  const email = input.email?.trim().toLowerCase();
  assert(!email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), "Enter a valid invitation email.");
  assert(!email || !ctx.state.staff.some(s => s.id !== input.id && s.active && s.email === email), "That email is already assigned.", 409);
  if (!user) {
    assert(input.pin, "A four-digit PIN is required for a new staff member.");
    user = {
      id: uid(), name: input.name.trim(), role: input.role, active: input.active, onShift: false,
      pinHash: hashSecret(input.pin), email: email ?? "", failedAttempts: 0, lockedUntil: 0,
    };
    ctx.state.staff.push(user);
  } else {
    assert(user.id !== ctx.actor?.id || input.active && input.role === "admin", "You cannot remove your own admin access.");
    const priorEmail = user.email;
    user.name = input.name.trim(); user.role = input.role; user.active = input.active;
    if (email !== undefined) {
      user.email = email;
      if (priorEmail !== email && user.id !== ctx.actor?.id) delete user.clerkId;
    }
    if (input.pin) {
      user.pinHash = hashSecret(input.pin); user.failedAttempts = 0; user.lockedUntil = 0;
    }
    if (!user.active) user.onShift = false;
  }
  log(ctx, "Staff record saved", `${user.name} · ${user.role}${user.active ? "" : " · deactivated"}`);
  return success("Staff member saved. An invited email can sign in through Clerk.");
}));
router.post("/shift", endpoint(V.ManageShiftBody, V.ManageShiftResponse, (ctx, input) => {
  const session = ctx.session;
  const user = ctx.state.staff.find(s => s.active &&
    (s.id === input.staffId || s.name.toLowerCase() === input.staffId?.trim().toLowerCase()));
  switch (input.action) {
    case "phone_login": {
      assert(!ctx.clerkId, "Sign out of the supervisor account before using staff phone sign-in.");
      assert(user, "Staff name or PIN is incorrect.", 401);
      // Incorrect access codes count toward the same account lockout as PINs.
      const codeValid = ctx.demo || !!input.accessCode && checkSecret(input.accessCode, ctx.state.accessHash);
      verifyPin(user, codeValid ? input.pin ?? "" : "", ctx.demo);
      session.userId = user.id; session.namespace = ctx.demo ? session.namespace : "club";
      session.kiosk = false; session.selectedStaffId = user.id; session.selectedAt = Date.now();
      session.expiresAt = Date.now() + 10 * 3600000;
      user.onShift = true; user.expiresAt = new Date(session.expiresAt).toISOString(); ctx.actor = user;
      log(ctx, "Staff signed in", `${user.name} · personal phone`, "", "", "phone");
      break;
    }
    case "check_in":
      assert(ctx.demo || ctx.clerkId && ctx.actor?.role !== "staff", "A supervisor must open the shared tablet first.", 403);
      assert(user, "Select a staff member.");
      verifyPin(user, input.pin ?? "", ctx.demo);
      user.onShift = true; user.expiresAt = new Date(Date.now() + 10 * 3600000).toISOString();
      session.selectedStaffId = user.id; session.selectedAt = Date.now();
      log(ctx, "Shift checked in", user.name);
      break;
    case "select":
      assert(user && user.onShift && Date.parse(user.expiresAt ?? "") > Date.now(), "Check in for your shift first.");
      assert(session.kiosk || ctx.demo, "Name selection is only available on a shared tablet.", 403);
      session.selectedStaffId = user.id; session.selectedAt = Date.now();
      break;
    case "check_out":
      assert(user, "Select a staff member.");
      assert(ctx.demo || user.id === session.selectedStaffId || ctx.actor?.role !== "staff", "Select your name first.", 403);
      log(ctx, "Shift checked out", user.name);
      user.onShift = false; user.expiresAt = now();
      if (session.selectedStaffId === user.id) session.selectedStaffId = "";
      break;
    case "kiosk_on":
      supervisor(ctx); session.kiosk = true; session.selectedStaffId = ""; session.selectedAt = 0;
      break;
    case "kiosk_off":
      assert(ctx.demo || !!ctx.clerkId, "A supervisor must sign in to exit kiosk mode.", 403);
      assert(user && user.role !== "staff", "Select a supervisor.");
      verifyPin(user, input.pin ?? "", ctx.demo);
      session.kiosk = false; session.selectedStaffId = ctx.actor?.id ?? user.id; session.selectedAt = Date.now();
      break;
    case "logout":
      session.userId = ""; session.expiresAt = 0; session.kiosk = false; session.selectedStaffId = "";
      break;
  }
  return workspace(ctx);
}));
export function saveSettings(ctx: Context, input: z.infer<typeof V.SaveSettingsBody>) {
  admin(ctx);
  // Validate the whole regional replacement before touching any existing settings.
  const regional = input.regional === undefined ? undefined : validateRegional(input.regional);
  if (input.clubName !== undefined) ctx.state.clubName = input.clubName.trim();
  if (input.cleaningStandard !== undefined) ctx.state.cleaningStandard = input.cleaningStandard.trim();
  if (input.pinEveryAction !== undefined) ctx.state.pinEveryAction = input.pinEveryAction;
  if (input.accessCode) ctx.state.accessHash = hashSecret(input.accessCode);
  if (regional) ctx.state.regional = regional;
  log(ctx, "Club settings updated", regional ? `Location and regional preferences saved · ${regional.timeZone}` :
    "Cleaning standards and workspace preferences saved");
  return success("Club settings saved.");
}
router.post("/settings", endpoint(V.SaveSettingsBody, V.SaveSettingsResponse, saveSettings));
export default router;
