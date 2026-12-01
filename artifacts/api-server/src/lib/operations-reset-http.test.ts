import { strict as a } from "node:assert";
import { createHash } from "node:crypto";
import { pool } from "@workspace/db";

async function run() {
  let cookie = "";
  async function request(path: string, method = "GET", body?: unknown, expected = 200) {
    const response = await fetch(`http://localhost:80/api${path}`, { method,
      headers: { ...(cookie ? { cookie } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}) });
    const setCookie = response.headers.get("set-cookie")?.match(/rr_session=[^;]+/);
    if (setCookie) cookie = setCookie[0];
    const text = await response.text();
    a.equal(response.status, expected, `${method} ${path} returned ${response.status}: ${text.slice(0, 200)}`);
    return response.headers.get("content-type")?.includes("application/json") ? JSON.parse(text) : text;
  }
  const workspace = await request("/workspace");
  a.equal(workspace.demo, true);
  const namespace = `demo:${createHash("sha256").update(cookie.split("=")[1]!).digest("hex")}`;
  const readSnapshot = async () => {
    const row = await pool.query("SELECT data FROM club_operations WHERE id=$1", [namespace]);
    a.equal(row.rows.length, 1);
    return row.rows[0].data;
  };
  const initial = await readSnapshot();
  const registry = JSON.stringify(initial.bags.map(({ id, name, slot, description, memberNumber, active, stagingPreference }:
    { id: string; name: string; slot: string; description: string; memberNumber?: string | null; active: boolean; stagingPreference?: string }) =>
    ({ id, name, slot, description, memberNumber, active, stagingPreference })));
  const staff = JSON.stringify(initial.staff);
  const options = { range: "all", markBagsRacked: true, clearRequests: true, closeReports: true };
  const preview = await request("/admin/reset-preview", "POST", options);
  a.equal(preview.versionCount, initial.imports.length);
  a.equal(preview.taskCount, initial.tasks.length);
  a.equal(preview.activeBagCount, initial.bags.filter((b: { active: boolean }) => b.active).length);
  a.match(preview.summary, /All dates: delete/);
  await request("/admin/reset", "POST", { ...options, confirmation: "NO" }, 400);
  a.equal(JSON.stringify(await readSnapshot()), JSON.stringify(initial), "wrong confirmation must not mutate the workspace");

  async function setRole(role: string) {
    const current = await readSnapshot();
    current.staff[0].role = role;
    await pool.query("UPDATE club_operations SET data=$2::jsonb WHERE id=$1", [namespace, JSON.stringify(current)]);
  }
  await setRole("staff");
  await request("/admin/reset-preview", "POST", options, 403);
  await request("/admin/reset", "POST", { ...options, confirmation: "RESET" }, 403);
  await setRole("supervisor");
  await request("/admin/reset-preview", "POST", options, 403);
  await request("/admin/reset", "POST", { ...options, confirmation: "RESET" }, 403);
  await setRole("admin");
  await request("/shift", "POST", { action: "kiosk_on" });
  await request("/admin/reset-preview", "POST", options, 403);
  await request("/admin/reset", "POST", { ...options, confirmation: "RESET" }, 403);
  await request("/shift", "POST", { action: "kiosk_off", staffId: initial.staff[0].id });

  const beforeReset = await readSnapshot();
  await request("/admin/reset", "POST", { ...options, confirmation: "RESET" });
  const afterReset = await readSnapshot();
  a.equal(afterReset.imports.length, 0);
  a.equal(afterReset.tasks.length, 0);
  a.ok(afterReset.bags.filter((b: { active: boolean }) => b.active).every((b: { currentStatus: string; currentLocation: string; slot: string; takenHome: boolean }) =>
    b.currentStatus === "racked" && b.currentLocation === b.slot && !b.takenHome));
  a.equal(JSON.stringify(afterReset.bags.map(({ id, name, slot, description, memberNumber, active, stagingPreference }:
    { id: string; name: string; slot: string; description: string; memberNumber?: string | null; active: boolean; stagingPreference?: string }) =>
    ({ id, name, slot, description, memberNumber, active, stagingPreference }))), registry);
  a.equal(JSON.stringify(afterReset.staff), staff);
  a.equal(afterReset.activity.length, beforeReset.activity.length + 1);
  a.match(afterReset.activity.at(-1).action, /^Reset by /);
  a.ok(afterReset.evidence.events.some((e: { kind: string }) => e.kind === "reset"));

  const bag = initial.bags[0];
  const first = await request("/imports", "POST", { date: "2026-12-01", source: "csv", rows: [
    { playerName: bag.name, teeTime: "07:10", bagId: bag.id },
  ] });
  const second = await request("/imports", "POST", { date: "2026-12-01", source: "csv", rows: [
    { playerName: bag.name, teeTime: "07:20", bagId: bag.id },
  ] });
  a.equal(first.version, 1);
  a.equal(second.version, 2);
  a.equal(second.moved.length, 1);
  const board = await request("/board?date=2026-12-01");
  a.equal(board.tasks.find((t: { bagId: string }) => t.bagId === bag.id)?.status, "to_pull");
  a.equal(JSON.stringify((await readSnapshot()).bags.map(({ id, name, slot, description, memberNumber, active, stagingPreference }:
    { id: string; name: string; slot: string; description: string; memberNumber?: string | null; active: boolean; stagingPreference?: string }) =>
    ({ id, name, slot, description, memberNumber, active, stagingPreference }))), registry);
  process.stdout.write("Reset HTTP checks passed: preview counts, exact confirmation, staff/supervisor/kiosk 403, all-date cleanup, Racked statuses, registry/staff preservation, audit history and v1/v2 re-import comparison.\n");
}
run().catch(error => { process.stderr.write(`${error.message}\n`); process.exitCode = 1; }).finally(() => pool.end());
