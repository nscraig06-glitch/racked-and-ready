import { strict as a } from "node:assert";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { pool } from "@workspace/db";
import { localDate } from "./operational-evidence";

/** Every write stays in a new fictional demo namespace, never the real club. */
async function run() {
  let cookie = "";
  const base = process.env.REPLIT_DEV_DOMAIN ? `https://${process.env.REPLIT_DEV_DOMAIN}/api` : "http://localhost:80/api";
  async function request(path: string, method = "GET", body?: unknown, expected = 200, isolatedCookie?: string) {
    const response = await fetch(`${base}${path}`, { method,
      headers: { ...((isolatedCookie ?? cookie) ? { cookie: isolatedCookie ?? cookie } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}) });
    const next = response.headers.get("set-cookie")?.match(/rr_session=[^;]+/);
    if (next && isolatedCookie === undefined) cookie = next[0];
    const bytes = Buffer.from(await response.arrayBuffer());
    a.equal(response.status, expected, `${method} ${path.split("?")[0]}: ${response.status} ${bytes.toString().slice(0, 100)}`);
    return response.headers.get("content-type")?.includes("application/json") ? JSON.parse(bytes.toString()) : bytes;
  }
  const workspace = await request("/workspace");
  a.equal(workspace.demo, true);
  const sessionId = createHash("sha256").update(cookie.split("=")[1]!).digest("hex"), namespace = `demo:${sessionId}`;
  const readState = async () => (await pool.query("SELECT data FROM club_operations WHERE id=$1", [namespace])).rows[0].data;
  const before = await readState(), records = JSON.stringify({ bags: before.bags, tasks: before.tasks, imports: before.imports, staff: before.staff });
  const initial = await request("/lost-found/items");
  a.equal(initial.items.length, 20);
  a.equal((await request("/lost-found/config")).visionAvailable, false);
  const data = { category: "Rangefinders", description: "HTTP verification rangefinder", locationFound: "Practice green", dateFound: localDate(), notes: "Fictional integration check" };
  await request("/lost-found/items", "POST", { ...data, description: " " }, 400);
  await request("/lost-found/items", "POST", { ...data, category: "invalid" }, 400);
  await request("/lost-found/items", "POST", { ...data, dateFound: "2026-02-30" }, 400);
  const [one, two] = await Promise.all([request("/lost-found/items", "POST", data), request("/lost-found/items", "POST", data)]);
  a.notEqual(one.id, two.id);
  a.equal((await request(`/lost-found/items/${one.id}`)).description, data.description);
  const edited = await request(`/lost-found/items/${one.id}`, "PUT", { ...data, revision: 1, description: "Saved edited description" });
  a.equal(edited.revision, 2);
  await request(`/lost-found/items/${one.id}`, "PUT", { ...data, revision: 1 }, 409);
  a.equal((await readState()).lostFound.items.find((i: { id: string }) => i.id === one.id).description, "Saved edited description");
  await request(`/lost-found/items/${one.id}/status`, "POST", { action: "returned", revision: 2, confirmed: true }, 400);
  await request(`/lost-found/items/${one.id}/status`, "POST", { action: "awaiting_pickup", revision: 2, confirmed: true });
  const returned = await request(`/lost-found/items/${one.id}/status`, "POST", { action: "returned", revision: 3, confirmed: true, recipient: "Fictional member", notes: "Ownership verified" });
  a.equal(returned.returnRecord.staffName, returned.loggedBy);
  a.equal(returned.history.length, 4);
  a.equal((await request(`/lost-found/items/${one.id}`)).returnRecord.recipient, "Fictional member");
  const state = await readState();
  a.equal(records, JSON.stringify({ bags: state.bags, tasks: state.tasks, imports: state.imports, staff: state.staff }));
  const image = await sharp({ create: { width: 120, height: 80, channels: 3, background: { r: 10, g: 90, b: 60 } } }).png().toBuffer();
  const upload = await request("/lost-found/photos/upload", "POST", { name: "fictional-test.png", size: image.length, contentType: "image/png" });
  a.equal((await fetch(upload.uploadURL, { method: "PUT", body: image, headers: { "Content-Type": "image/png" } })).ok, true, "signed App Storage upload");
  const photo = await request("/lost-found/photos/complete", "POST", { uploadId: upload.uploadId });
  a.equal(photo.contentType, "image/jpeg");
  const normalized = await request(photo.url.replace("/api", ""));
  a.equal((await sharp(normalized).metadata()).format, "jpeg");
  const photographed = await request(`/lost-found/items/${two.id}`, "PUT", { ...data, revision: 1, photoIds: [photo.id] });
  a.equal(photographed.photos[0].id, photo.id);
  a.equal((await request(`/lost-found/items/${two.id}`)).photos[0].id, photo.id);
  a.ok((await request(photo.url.replace("/api", ""))).length > 0);
  a.equal((await request("/lost-found/identify", "POST", { uploadId: photo.id })).available, false);
  await request("/lost-found/photos/upload", "POST", { name: "huge.jpg", size: 5242881, contentType: "image/jpeg" }, 400);
  await request("/lost-found/photos/upload", "POST", { name: "bad.svg", size: 12, contentType: "image/svg+xml" }, 400);
  // A fresh session sees its own 20 demo items and cannot read this session's image.
  const other = await fetch(`${base}/workspace`), otherCookie = other.headers.get("set-cookie")!.match(/rr_session=[^;]+/)![0];
  a.equal((await request("/lost-found/items", "GET", undefined, 200, otherCookie)).items.length, 20);
  await request(photo.url.replace("/api", ""), "GET", undefined, 404, otherCookie);
  const ai = await request("/intelligence/questions", "POST", { question: "How many lost items are currently unclaimed?" });
  a.ok(ai.answer.startsWith(String((await request("/lost-found/items")).active)));
  const metrics = await request("/lost-found/metrics");
  a.equal(metrics.totalFound, initial.items.length + 2);
  a.equal(metrics.totalReturned, (await readState()).lostFound.items.filter((i: { status: string }) => i.status === "returned").length);
  await request("/lost-found/config", "POST", { retentionDays: 45 });
  a.equal((await request("/lost-found/config")).retentionDays, 45);
  const withPhoto = await request(`/lost-found/items/${two.id}`, "PUT", { ...data, revision: 2, photoIds: [] });
  a.equal(withPhoto.photos.length, 0);
  await request(photo.url.replace("/api", ""), "GET", undefined, 404);
  await request("/shift", "POST", { action: "kiosk_on" });
  await request("/lost-found/items", "GET", undefined, 403);
  await request("/lost-found/members?q=James", "GET", undefined, 403);
  await request("/lost-found/metrics", "GET", undefined, 403);
  await request("/lost-found/config", "POST", { retentionDays: 5 }, 403);
  await request("/lost-found/items", "POST", data, 403);
  await request("/shift", "POST", { action: "select", staffId: "demo-staff-1" });
  const kiosk = await request("/lost-found/items", "POST", { ...data, description: "Kiosk verification item" });
  a.equal(kiosk.loggedById, "demo-staff-1");
  const idle = (await pool.query("SELECT data FROM device_sessions WHERE id=$1", [sessionId])).rows[0].data.selectedAt;
  await request("/lost-found/config");
  a.equal((await pool.query("SELECT data FROM device_sessions WHERE id=$1", [sessionId])).rows[0].data.selectedAt, idle);
  await pool.query("UPDATE device_sessions SET data=jsonb_set(data,'{selectedAt}',to_jsonb($2::bigint)) WHERE id=$1", [sessionId, Date.now() - 61000]);
  await request("/lost-found/items", "POST", data, 403);
  await request("/demo/reset", "POST", { confirmation: "RESET DEMO" });
  a.equal((await request("/lost-found/items")).items.length, 20);
  a.equal((await request("/lost-found/config")).retentionDays, 30);
  process.stdout.write("Lost & Found HTTP checks passed: atomic IDs, PostgreSQL persistence, input validation, revisions, returns/audit, real private image upload/read/removal, image format/size validation, AI fallback, saved-data metrics, kiosk attribution/expiry, passive reads, namespace isolation and demo reset.\n");
}
run().catch(error => { process.stderr.write(`${error.stack ?? error.message}\n`); process.exitCode = 1; }).finally(() => pool.end());
