import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import { clerkClient, getAuth } from "@clerk/express";
import { pool } from "@workspace/db";
import { ChangeTaskStatusBody } from "@workspace/api-zod";
import type { Context, Session, Staff, State } from "./operation-types";
import { demoState, emptyState, now, uid } from "./operation-seed";
import { captureEvidence } from "./operational-evidence";
import { reconcileAlerts } from "./operational-alerts";
import { regionalSettings } from "./regional-settings";

export class OperationError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export function assert(value: unknown, message: string, status = 400): asserts value {
  if (!value) throw new OperationError(status, message);
}
export function hashSecret(value: string) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(value, salt, 32).toString("hex")}`;
}
export function checkSecret(value: string, stored: string) {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, "hex");
  const actual = scryptSync(value, salt, 32);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
export function verifyPin(staff: Staff, pin: string, demo = false) {
  if (demo) return;
  assert(staff.lockedUntil <= Date.now(), "This account is locked. Try again in five minutes.", 429);
  if (!/^\d{4}$/.test(pin) || !checkSecret(pin, staff.pinHash)) {
    staff.failedAttempts += 1;
    if (staff.failedAttempts >= 5) {
      staff.lockedUntil = Date.now() + 5 * 60000;
      staff.failedAttempts = 0;
    }
    throw new OperationError(401, "Incorrect PIN.");
  }
  staff.failedAttempts = 0;
  staff.lockedUntil = 0;
}
export function supervisor(ctx: Context) {
  assert(ctx.actor && ctx.actor.role !== "staff" && !ctx.session.kiosk && (ctx.demo || ctx.clerkId),
    "Supervisor access required. Exit kiosk mode with a supervisor PIN first.", 403);
}
export function admin(ctx: Context) {
  assert(ctx.actor?.role === "admin" && !ctx.session.kiosk && (ctx.demo || ctx.clerkId), "Admin access required.", 403);
}
export function actor(ctx: Context): Staff {
  if (ctx.demo) return ctx.state.staff.find(s => s.id === ctx.session.selectedStaffId) ?? ctx.state.staff[0]!;
  if (!ctx.session.kiosk) {
    assert(ctx.actor?.active, "Sign in to continue.", 401);
    return ctx.actor;
  }
  const selected = ctx.state.staff.find(s => s.id === ctx.session.selectedStaffId && s.active);
  assert(selected && selected.onShift && Date.parse(selected.expiresAt ?? "") > Date.now()
    && Date.now() - ctx.session.selectedAt < 60000,
  "Tap your on-shift name before logging this action.", 403);
  ctx.session.selectedAt = Date.now();
  return selected;
}
/** Passive reads must never require or renew a kiosk's acting-staff selection. */
export function readAccess(ctx: Context) {
  assert(ctx.demo || ctx.session.kiosk || ctx.actor?.active, "Sign in to continue.", 401);
}
export function canViewMemberNumbers(ctx: Context) {
  return !!ctx.actor && ctx.actor.role !== "staff" && !ctx.session.kiosk && (ctx.demo || !!ctx.clerkId);
}
export function redactMemberNumbers<T>(ctx: Context, value: T): T {
  if (canViewMemberNumbers(ctx)) return value;
  const redact = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(redact);
    if (!item || typeof item !== "object") return item;
    return Object.fromEntries(Object.entries(item)
      .filter(([key]) => key !== "memberNumber")
      .map(([key, child]) => [key, redact(child)]));
  };
  return redact(value) as T;
}
export function log(ctx: Context, action: string, details: string, bagId = "", status = "", device = "") {
  const user = actor(ctx);
  ctx.state.activity.push({
    id: uid(), action, details, bagId, status, user: user.name,
    device: device || (ctx.session.kiosk ? "kiosk" : ctx.session.device ?? "desktop"), createdAt: now(),
  });
}
export function workspace(ctx: Context) {
  const s = ctx.state;
  return {
    clubName: s.clubName || "Your golf club", cleaningStandard: s.cleaningStandard,
    regional: regionalSettings(s),
    demo: ctx.demo, authenticated: !ctx.demo && !!ctx.actor, needsSetup: !ctx.demo && s.staff.length === 0,
    role: ctx.session.kiosk || !ctx.demo && !ctx.clerkId ? "staff" : ctx.actor?.role ?? (ctx.demo ? "supervisor" : "staff"),
    staff: s.staff.filter(x => x.active || ctx.actor?.role === "admin" && !ctx.session.kiosk)
      .map(({ id, name, role, active, onShift, expiresAt, email }) =>
      ({ id, name, role, active, onShift: onShift && Date.parse(expiresAt ?? "") > Date.now(), expiresAt,
        ...(ctx.actor?.role === "admin" && !ctx.session.kiosk ? { email } : {}) })),
    selectedStaffId: ctx.session.kiosk && Date.now() - ctx.session.selectedAt > 60000 ? "" : ctx.session.selectedStaffId,
    kiosk: ctx.session.kiosk, pinEveryAction: s.pinEveryAction, columnMapping: s.columnMapping,
    ...(s.appearance ? { appearance: s.appearance } : {}),
  };
}

// Every operation, including import diff + task changes + audit events, is an
// atomic snapshot transaction. The lock serializes concurrent device writes.
export async function withContext<T>(req: Request, res: Response,
  run: (ctx: Context) => T | Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    let token = req.cookies?.rr_session as string | undefined;
    if (!token || !/^[a-f0-9]{64}$/.test(token)) token = randomBytes(32).toString("hex");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const stored = await client.query("SELECT data FROM device_sessions WHERE id=$1 AND expires_at>NOW() FOR UPDATE", [tokenHash]);
    const existing = stored.rows[0]?.data as Session | undefined;
    const clerkId = getAuth(req).userId ?? "";
    const phone = existing?.namespace === "club" && existing.expiresAt > Date.now() && existing.userId &&
      !existing.userId.startsWith("clerk:") && !clerkId;
    const phoneLogin = req.path === "/shift" && req.body?.action === "phone_login" && !!req.body?.accessCode;
    const demo = !clerkId && !phone && !phoneLogin;
    const namespace = demo ? `demo:${tokenHash}` : "club";
    const fresh: Session = {
      namespace, userId: "", kiosk: false, selectedStaffId: demo ? "demo-staff-0" : "",
      selectedAt: Date.now(), expiresAt: Date.now() + 10 * 3600000,
    };
    const session = existing?.namespace === namespace ? existing : fresh;
    session.device = /mobile|android|iphone/i.test(req.get("user-agent") ?? "") ? "phone" : "desktop";
    if (clerkId && existing && !existing.userId.startsWith("clerk:")) {
      session.kiosk = false;
      session.selectedStaffId = "";
    }
    if (clerkId) session.userId = `clerk:${clerkId}`;
    let row = await client.query("SELECT data FROM club_operations WHERE id=$1 FOR UPDATE", [namespace]);
    if (!row.rows.length) {
      await client.query("INSERT INTO club_operations(id,data) VALUES($1,$2) ON CONFLICT(id) DO NOTHING",
        [namespace, JSON.stringify(demo ? demoState(namespace) : emptyState())]);
      row = await client.query("SELECT data FROM club_operations WHERE id=$1 FOR UPDATE", [namespace]);
    }
    const state = row.rows[0].data as State;
    const passive = ["GET", "HEAD", "OPTIONS"].includes(req.method) ||
      ["/intelligence/questions", "/intelligence/briefing"].includes(req.path);
    const before = passive ? undefined : structuredClone(state);
    let current: Staff | undefined;
    if (clerkId) {
      current = state.staff.find(s => s.clerkId === clerkId && s.active);
      if (!current && state.staff.length) {
        const clerkUser = await clerkClient.users.getUser(clerkId);
        const verified = clerkUser.emailAddresses.filter(e => e.verification?.status === "verified")
          .map(e => e.emailAddress.toLowerCase());
        current = state.staff.find(s => s.active && s.email && verified.includes(s.email.toLowerCase()) && !s.clerkId);
        if (current) current.clerkId = clerkId;
        assert(current, "Your account has not been invited. Ask the club administrator to add your verified email.", 403);
      }
    } else if (phone) {
      current = state.staff.find(s => s.id === session.userId && s.active);
      assert(current, "This staff session has ended. Sign in again.", 401);
    } else if (demo) {
      current = state.staff[0];
    }
    if (clerkId && current && !session.kiosk) {
      session.selectedStaffId = current.id;
      session.selectedAt = Date.now();
    }
    const ctx: Context = { state, session, demo, clerkId, actor: current };
    let result: T;
    try {
      result = await run(ctx);
      // Preference changes must not manufacture operational history or resolve
      // alerts merely because "today" moved to another time zone.
      if (before && req.path !== "/demo/reset" && req.path !== "/settings") {
        // Only the validated status route may supply transition/override metadata.
        // Extra fields on imports, requests or AI calls must never reclassify history.
        const statusInput = req.path === "/tasks/status" ? ChangeTaskStatusBody.parse(req.body) : undefined;
        captureEvidence(ctx, before, statusInput && !statusInput.closePreviousTasks ? statusInput : {});
        reconcileAlerts(ctx.state, before);
      }
    } catch (error) {
      // PIN attempt counters/lockouts must survive validation errors.
      if (error instanceof OperationError && (error.status === 401 || error.status === 429)) {
        await client.query("UPDATE club_operations SET data=$2,updated_at=NOW() WHERE id=$1", [namespace, JSON.stringify(state)]);
        await client.query("COMMIT");
        throw error;
      }
      throw error;
    }
    await client.query("UPDATE club_operations SET data=$2,updated_at=NOW() WHERE id=$1", [namespace, JSON.stringify(state)]);
    await client.query("INSERT INTO device_sessions(id,data,expires_at) VALUES($1,$2,$3) ON CONFLICT(id) DO UPDATE SET data=$2,expires_at=$3",
      [tokenHash, JSON.stringify(session), new Date(session.expiresAt)]);
    await client.query("COMMIT");
    res.cookie("rr_session", token, {
      httpOnly: true, secure: req.secure || req.get("x-forwarded-proto") === "https",
      sameSite: "lax", path: "/", maxAge: 10 * 3600000,
    });
    res.set("Cache-Control", "no-store");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}
