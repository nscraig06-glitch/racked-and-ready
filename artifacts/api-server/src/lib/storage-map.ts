import { z } from "zod";
import * as V from "@workspace/api-zod";
import type { State } from "./operation-types";
import { assert } from "./operation-store";
import { isTakenHome } from "./bag-workflow";
import { localDate } from "./operational-evidence";
import { clubZone } from "./regional-settings";

export type Layout = z.infer<typeof V.SaveBagRoomDraftBody>["layout"];
export type Slot = z.infer<typeof V.GetBagRoomSlotResponse>;
export type LayoutState = { revision: number; draft?: Layout; published?: Layout; publishedAt: string };
export const normalizeSlot = (label: string) => label.normalize("NFKC").trim().toUpperCase();
export function validateLayout(input: Layout): Layout {
  const layout = V.SaveBagRoomDraftBody.shape.layout.parse(input);
  const areaIds = layout.areas.map(a => a.id);
  assert(new Set(areaIds).size === areaIds.length, "Area identifiers must be unique.");
  assert(new Set(layout.racks.map(r => r.id)).size === layout.racks.length, "Rack identifiers must be unique.");
  const slots: string[] = [];
  for (const rack of layout.racks) {
    assert(areaIds.includes(rack.areaId), "Every rack needs an existing area.");
    assert(rack.slots.length === rack.rows * rack.columns, "Rack slot count must match its rows × columns.");
    rack.slots = rack.slots.map(normalizeSlot);
    assert(rack.slots.every(s => s.length > 0 && !/[\u0000-\u001f]/.test(s)), "Use non-empty printable slot labels.");
    slots.push(...rack.slots);
  }
  assert(slots.length <= 2500, "Use at most 2,500 slots per layout.");
  assert(new Set(slots).size === slots.length, "Duplicate slot identifiers are not allowed.");
  assert(layout.racks.every((r, i) => layout.racks.slice(i + 1).every(n =>
    n.areaId !== r.areaId || n.x !== r.x || n.y !== r.y)), "Two racks cannot occupy the same grid position.");
  return layout;
}
export function mapSlots(state: State, clock = new Date()): Slot[] {
  const layout = state.storageMap?.published;
  const racks = new Map<string, NonNullable<Layout["racks"][number]>>();
  for (const rack of layout?.racks ?? []) for (const s of rack.slots) racks.set(normalizeSlot(s), rack);
  const assigned = new Map(state.bags.filter(b => b.active || isTakenHome(b)).map(b => [normalizeSlot(b.slot), b]));
  const labels = new Set([...racks.keys(), ...assigned.keys()]);
  for (const report of state.reports.filter(r => !r.resolved && r.type === "misplaced"))
    if (report.foundSlot) labels.add(normalizeSlot(report.foundSlot));
  const evidence = state.evidence?.events ?? [];
  return [...labels].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map(label => {
    const bag = assigned.get(label), rack = racks.get(label);
    const tasks = bag ? state.tasks.filter(t => t.bagId === bag.id).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) : [];
    const physicalTask = tasks.find(t => t.status !== "to_pull");
    const recordedStatus = !bag ? "unassigned" : isTakenHome(bag) ? "taken_home" :
      bag.currentStatus || physicalTask?.status || "unknown";
    const task = tasks.find(t => t.date >= localDate(clock, clubZone(state)) && !t.cancelled) || tasks[0];
    const history = bag ? evidence.filter(e => e.bagId === bag.id) : [];
    const confirmed = history.filter(e => e.actualSlot && ["status", "location"].includes(e.kind) && e.to === "racked").at(-1);
    const after = confirmed && history.slice(history.indexOf(confirmed) + 1).some(e =>
      e.kind === "reset" || ["status", "correction", "absence"].includes(e.kind) && e.to !== "to_pull");
    const away = bag && isTakenHome(bag);
    const outOfSlot = ["pulled", "staged", "on_course", "returned", "cleaned"].includes(recordedStatus);
    const contradicted = confirmed && state.reports.some(r => r.type === "misplaced" &&
      r.bagId === bag?.id && r.reportedAt >= confirmed.at);
    const verification: Slot["verification"] = !bag ? "unassigned" : away ? "away" :
      confirmed && !after && !outOfSlot && !contradicted && normalizeSlot(confirmed.actualSlot) === label ? "confirmed" : "unverified";
    const issues = state.reports.filter(r => !r.resolved && r.type === "misplaced" &&
      (r.bagId === bag?.id || normalizeSlot(r.foundSlot) === label || normalizeSlot(r.slot) === label)).map(r => ({
        id: r.id, type: r.type, assignedSlot: r.slot, foundSlot: r.foundSlot,
        href: `/reports?report=${encodeURIComponent(r.id)}&bagId=${encodeURIComponent(r.bagId)}`,
      }));
    return { label, rackId: rack?.id || "", rackName: rack?.name || "Unmapped slots", areaId: rack?.areaId || "",
      bagId: bag?.id || "", name: bag?.name || "", memberNumber: bag?.memberNumber || "", description: bag?.description || "",
      status: recordedStatus, location: bag?.currentLocation || physicalTask?.location || "",
      verifiedLocation: confirmed?.actualSlot || "", verifiedAt: confirmed?.at || "", verification,
      teeTime: task?.teeTime || "", date: task?.date || "", taskId: task?.id || "", issues,
      recentActivity: history.length ? history.slice(-8).reverse().map(e => ({
        action: e.kind === "correction" ? "Status corrected" : e.kind === "absence" ? "Absence updated" :
          e.kind === "report" ? "Report updated" : "Recorded status updated", status: e.to, createdAt: e.at,
      })) : state.activity.filter(e => e.bagId === bag?.id && e.status).slice(-8).reverse().map(e => ({
        action: "Legacy recorded status", status: e.status, createdAt: e.createdAt,
      })) };
  });
}
export function bagRoom(state: State, canEdit: boolean) {
  return { revision: state.storageMap?.revision || 0, publishedAt: state.storageMap?.publishedAt || "",
    published: state.storageMap?.published, ...(canEdit ? { draft: state.storageMap?.draft } : {}),
    configured: !!state.storageMap?.published, slots: mapSlots(state) };
}
