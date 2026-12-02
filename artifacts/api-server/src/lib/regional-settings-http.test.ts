import { strict as a } from "node:assert";
import { createHash } from "node:crypto";
import { pool } from "@workspace/db";
import { localDate } from "@workspace/club-regional";
import type { State } from "./operation-types";

async function run() {
  const cookies = ["", ""];
  const namespaces: string[] = [];
  async function request(path: string, method = "GET", body?: unknown, expected = 200, browser = 0) {
    const response = await fetch(`http://localhost:80/api${path}`, { method,
      headers: { ...(cookies[browser] ? { cookie: cookies[browser]! } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}) });
    const cookie = response.headers.get("set-cookie")?.match(/rr_session=[^;]+/);
    if (cookie) cookies[browser] = cookie[0];
    const text = await response.text();
    a.equal(response.status, expected, `${method} ${path}: ${text.slice(0, 200)}`);
    return JSON.parse(text);
  }
  const snapshot = async () => (await pool.query("SELECT data FROM club_operations WHERE id=$1", [namespaces[0]])).rows[0].data as State;
  const originalReal = await pool.query("SELECT data->'regional' AS regional FROM club_operations WHERE id='club'");
  try {
    const one = await request("/workspace"), two = await request("/workspace", "GET", undefined, 200, 1);
    a.equal(one.demo, true); a.equal(two.demo, true);
    namespaces.push(...cookies.map(c => `demo:${createHash("sha256").update(c.split("=")[1]!).digest("hex")}`));
    const initial = await snapshot();
    const regional = { ...one.regional, address: "123 Regional Test Lane", city: "Tokyo",
      provinceState: "", country: "Japan", timeZone: "Asia/Tokyo", dateFormat: "MM/DD/YYYY", timeFormat: "24h", currency: "JPY",
      seasonOpens: "2026-01-01", seasonCloses: "2026-12-31" };
    regional.operatingHours[1] = { day: 1, closed: false, opens: "06:30", closes: "21:00" };
    await request("/settings", "POST", { regional });
    a.deepEqual((await request("/workspace")).regional, regional);
    const saved = await snapshot();
    for (const key of ["bags", "tasks", "imports", "staff", "reports", "evidence", "intelligence"] as const)
      a.deepEqual(saved[key], initial[key], `${key} must not be rewritten by a preference save`);
    a.equal(saved.activity.length, initial.activity.length + 1);
    a.deepEqual((await request("/workspace", "GET", undefined, 200, 1)).regional, two.regional);
    a.deepEqual((await pool.query("SELECT data->'regional' AS regional FROM club_operations WHERE id='club'")).rows, originalReal.rows);
    a.equal((await request("/board")).date, localDate(new Date(), regional.timeZone));
    a.equal((await request("/overview")).date, localDate(new Date(), regional.timeZone));
    a.equal((await request("/analytics/summary")).from, localDate(new Date(), regional.timeZone));
    const day = localDate(new Date(), regional.timeZone);
    a.ok((await request(`/activity?date=${day}`)).some((e: { action: string }) => e.action === "Club settings updated"));

    await request("/settings", "POST", { regional: { ...regional, timeZone: "Invalid/Zone" } }, 400);
    a.deepEqual((await request("/workspace")).regional, regional);
    for (const role of ["staff", "supervisor"]) {
      const state = await snapshot(); state.staff[0]!.role = role as "staff" | "supervisor";
      await pool.query("UPDATE club_operations SET data=$2 WHERE id=$1", [namespaces[0], JSON.stringify(state)]);
      await request("/settings", "POST", { regional: { ...regional, currency: "CAD" } }, 403);
      a.deepEqual((await snapshot()).regional, regional);
    }
    const state = await snapshot(); state.staff[0]!.role = "admin";
    await pool.query("UPDATE club_operations SET data=$2 WHERE id=$1", [namespaces[0], JSON.stringify(state)]);
    await request("/shift", "POST", { action: "kiosk_on" });
    await request("/settings", "POST", { regional: { ...regional, currency: "CAD" } }, 403);
    a.deepEqual((await snapshot()).regional, regional);
    process.stdout.write("Regional HTTP checks passed: persistence, admin-only edits, kiosk denial, invalid input, demo isolation, untouched real settings/history, club-local boards/analytics/activity.\n");
  } finally {
    // Only the isolated demos created above are removed, never user or real-club data.
    for (const namespace of namespaces) {
      await pool.query("DELETE FROM club_operations WHERE id=$1 AND id LIKE 'demo:%'", [namespace]);
      await pool.query("DELETE FROM device_sessions WHERE id=$1", [namespace.slice(5)]);
    }
  }
}
run().catch(error => { process.stderr.write(`${error.stack}\n`); process.exitCode = 1; }).finally(() => pool.end());
