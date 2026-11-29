import { strict as a } from "node:assert";
import { createHash } from "node:crypto";
import { pool } from "@workspace/db";
import { localDate, shiftDate } from "./operational-evidence";

/** Uses a brand-new, cookie-isolated fictional demo. Never selects or writes the live club namespace. */
async function run() {
  let cookie = "";
  async function request(path: string, method = "GET", body?: unknown, expected = 200) {
    const response = await fetch(`http://localhost:80/api${path}`, { method,
      headers: { ...(cookie ? { cookie } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}) });
    const setCookie = response.headers.get("set-cookie")?.match(/rr_session=[^;]+/);
    if (setCookie) cookie = setCookie[0];
    const text = await response.text();
    a.equal(response.status, expected, `${method} ${path.split("?")[0]} status ${response.status}: ${text.slice(0, 150)}`);
    return response.headers.get("content-type")?.includes("application/json") ? JSON.parse(text) : text;
  }
  const ws = await request("/workspace"); a.equal(ws.demo, true);
  const namespace = `demo:${createHash("sha256").update(cookie.split("=")[1]!).digest("hex")}`;
  a.ok(namespace.startsWith("demo:"));
  async function snapshot() {
    const row = await pool.query("SELECT data FROM club_operations WHERE id=$1", [namespace]);
    a.equal(row.rows.length, 1); return row.rows[0].data;
  }
  const original = await snapshot(), registry = JSON.stringify(original.bags);
  const preservedOperations = JSON.stringify({ tasks: original.tasks, imports: original.imports, staff: original.staff,
    reports: original.reports, evidence: original.evidence, storageMap: original.storageMap, lostFound: original.lostFound });
  const overview = await request("/overview");
  a.equal(overview.date, localDate());
  a.equal(overview.canManage, true);
  a.ok(overview.management);
  a.equal(overview.stats.openIssues, original.reports.filter((r: { resolved: boolean }) => !r.resolved).length);
  a.equal(overview.briefing.mode, "rules");
  const afterOverview = await snapshot();
  a.equal(preservedOperations, JSON.stringify({ tasks: afterOverview.tasks, imports: afterOverview.imports, staff: afterOverview.staff,
    reports: afterOverview.reports, evidence: afterOverview.evidence, storageMap: afterOverview.storageMap, lostFound: afterOverview.lostFound }));
  const room = await request("/bag-room/layout");
  a.equal(room.slots.length, 500); a.ok(room.published.racks.length > 1);
  const today = localDate(), params = `?from=${shiftDate(today, -6)}&to=${today}`;
  const report = await request(`/analytics/summary${params}`); a.equal(report.metrics.length, 10);
  const filtered = await request(`/analytics/summary${params}&category=incidents`);
  a.equal(filtered.metrics.find((m: { key: string }) => m.key === "pulled").value, null);
  a.match(await request(`/analytics/export${params}`), /Definition/);
  await request(`/analytics/series${params}`); await request(`/analytics/insights${params}`);
  a.ok((await request("/intelligence/alerts")).active.length);
  a.equal((await request("/intelligence/briefing", "POST")).mode, "rules");
  a.equal((await request("/intelligence/questions", "POST", { question: "What changed in this morning's tee sheet?" })).mode, "rules");
  await request("/intelligence/questions", "POST", { question: "x".repeat(501) }, 400);
  a.equal(JSON.stringify((await snapshot()).bags), registry, "new passive reads and answers cannot rewrite bags");
  const layout = structuredClone(room.published);
  layout.racks[1].slots[0] = layout.racks[0].slots[0].toLowerCase();
  await request("/bag-room/layout/draft", "PUT", { revision: room.revision, layout }, 400);
  a.equal((await snapshot()).storageMap.revision, room.revision);
  layout.racks[1].slots[0] = room.published.racks[1].slots[0];
  layout.racks[0].name = "HTTP persistence verification";
  await request("/bag-room/layout/draft", "PUT", { revision: room.revision, layout });
  await request("/bag-room/layout/publish", "POST", { revision: room.revision }, 409);
  await request("/bag-room/layout/publish", "POST", { revision: room.revision + 1 });
  a.equal((await request("/bag-room/layout")).published.racks[0].name, layout.racks[0].name);
  a.equal((await snapshot()).storageMap.published.racks[0].name, layout.racks[0].name);
  a.equal(JSON.stringify((await snapshot()).bags), registry);
  const board = await request(`/board?date=${today}`), task = board.tasks.find((t: { status: string; cancelled: boolean }) => t.status === "to_pull" && !t.cancelled);
  a.ok(task);
  const active = (await request("/intelligence/alerts")).active;
  const risk = active.find((r: { bagId: string; category: string }) => r.bagId === task.bagId && r.category === "tee_risk");
  a.ok(risk); await request("/intelligence/acknowledge", "POST", { id: risk.id });
  a.ok((await request("/intelligence/alerts")).active.find((r: { id: string }) => r.id === risk.id).acknowledged);
  for (const status of ["pulled", "staged", "returned", "cleaned", "racked"]) {
    await request("/tasks/status", "POST", { taskIds: [task.id], status, location: "Cart", confirmedSlot: task.slot });
  }
  const alerts = await request("/intelligence/alerts");
  a.ok(!alerts.active.some((r: { id: string }) => r.id === risk.id));
  a.ok(alerts.resolved.some((r: { id: string }) => r.id === risk.id));
  const slot = await request(`/bag-room/slot?slot=${encodeURIComponent(task.slot)}`);
  a.equal(slot.verification, "confirmed"); a.equal(slot.verifiedLocation, task.slot);
  a.ok((await snapshot()).evidence.events.some((e: { taskId: string; to: string; cleaning: string }) =>
    e.taskId === task.id && e.to === "racked" && e.cleaning === "cleaned"));
  a.equal((await request(`/bag-room/search?q=${encodeURIComponent(task.slot)}`))[0].label, task.slot);
  await request("/shift", "POST", { action: "kiosk_on" });
  await request("/overview", "GET", undefined, 403);
  const idleBefore = (await pool.query("SELECT data FROM device_sessions WHERE id=$1", [namespace.slice(5)])).rows[0].data.selectedAt;
  for (const path of ["/bag-room/layout", "/intelligence/alerts", `/bag-room/search?q=${encodeURIComponent(task.slot)}`]) await request(path);
  a.equal((await pool.query("SELECT data FROM device_sessions WHERE id=$1", [namespace.slice(5)])).rows[0].data.selectedAt, idleBefore);
  a.equal((await request("/bag-room/layout")).draft, undefined);
  await request("/analytics/summary", "GET", undefined, 403);
  await request("/analytics/export", "GET", undefined, 403);
  await request("/bag-room/layout/draft", "PUT", { revision: room.revision + 2, layout }, 403);
  await request("/intelligence/preferences", "POST", { warningMinutes: 20 }, 403);
  await request("/demo/reset", "POST", { confirmation: "wrong" }, 400);
  await request("/demo/reset", "POST", { confirmation: "RESET DEMO" });
  a.equal((await request("/workspace")).demo, true);
  a.equal((await request("/bag-room/layout")).slots.length, 500);
  process.stdout.write("HTTP + PostgreSQL checks passed: preserved registry, filtered reporting/export, source evidence, acknowledgement/resolution, layout validation/version persistence, map search, kiosk permissions and idle attribution, isolated demo reset.\n");
}
run().catch(error => { process.stderr.write(`${error.message}\n`); process.exitCode = 1; }).finally(() => pool.end());
