import { randomUUID } from "node:crypto";
import type { State, Staff, Task } from "./operation-types";
import { enrichIntelligenceDemo } from "./intelligence-demo";
import { seedLostFound } from "./lost-found-demo";

export const today = () => new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Denver", year: "numeric", month: "2-digit", day: "2-digit",
}).format(new Date());
export const now = () => new Date().toISOString();
export const uid = () => randomUUID();
export function emptyState(): State {
  return {
    clubName: "", accessHash: "",
    cleaningStandard: "Clean club faces and grooves, wipe grips, and wipe the bag exterior before racking.",
    pinEveryAction: false, columnMapping: {}, staff: [], bags: [], tasks: [],
    imports: [], reports: [], activity: [], nameAliases: {},
  };
}
export function demoState(namespace = "demo"): State {
  const state = emptyState();
  state.clubName = "Bearspaw Country Club";
  const names = ["Alex Morgan", "Jamie Chen", "Sam Taylor", "Riley Brooks"];
  state.staff = names.map((name, i): Staff => ({
    id: `demo-staff-${i}`, name, role: i === 0 ? "admin" : "staff",
    active: true, onShift: i !== 3, expiresAt: new Date(Date.now() + 10 * 3600000).toISOString(),
    pinHash: "", email: "", failedAttempts: 0, lockedUntil: 0,
  }));
  const members = [
    ["James Wilson", "A-012", "Navy Titleist · white towel"],
    ["Robert Anderson", "B-214", "Black Ping Hoofer"],
    ["David Thompson", "A-038", "White TaylorMade cart bag"],
    ["Michael Campbell", "C-106", "Forest green Sun Mountain"],
    ["William Parker", "B-082", "Black & red Callaway"],
    ["Richard Bennett", "A-156", "Navy Titleist Players 4"],
    ["Sarah Mitchell", "B-028", "White & navy Ping"],
    ["Thomas Edwards", "C-044", "Charcoal TaylorMade"],
    ["Jennifer Collins", "A-092", "Burgundy Sun Mountain"],
    ["Daniel Sullivan", "B-118", "Black Titleist · blue towel"],
    ["Elizabeth Hayes", "C-072", "Cream Callaway cart bag"],
    ["Andrew Robertson", "A-204", "Grey Ping Hoofer Lite"],
    ["Mark Henderson", "B-064", "Navy Mizuno stand bag"],
    ["Patricia Walker", "C-120", "Green Titleist cart bag"],
    ["Christopher Lewis", "A-046", "Black TaylorMade FlexTech"],
    ["Susan Wright", "B-192", "White Sun Mountain"],
  ];
  state.bags = members.map(([name, slot, description], i) => ({
    id: `bag-${i + 1}`, name: name!, slot: slot!, description: description!,
    memberNumber: String(1021 + i), active: true,
  }));
  const statuses: Task["status"][] = [
    "to_pull", "to_pull", "pulled", "pulled", "to_pull", "staged", "to_pull", "pulled",
    "returned", "cleaned", "racked", "returned", "to_pull", "to_pull", "cleaned", "racked",
  ];
  state.tasks = state.bags.map((bag, i) => ({
    ...bag, id: `task-${i + 1}`, bagId: bag.id, date: today(),
    teeTime: `${String(7 + Math.floor(i / 4)).padStart(2, "0")}:${i % 4 < 2 ? "00" : "10"}`,
    status: statuses[i]!, source: i === 0 ? "request" : "tee_sheet",
    location: i === 0 ? "Bag drop" : "", flags: i === 1 ? ["new"] : i === 4 ? ["time_changed"] : [],
    updatedAt: now(), updatedBy: names[i % 3]!,
  }));
  for (const task of state.tasks.filter(t => t.status !== "to_pull")) {
    state.activity.push({
      id: uid(), action: task.status === "racked" ? "Bag racked" : `Bag ${task.status}`,
      details: `${task.name} · ${task.slot}`, user: task.updatedBy, device: "kiosk",
      createdAt: now(), bagId: task.bagId, status: task.status,
    });
  }
  state.imports.push({
    id: uid(), date: today(), version: 2, source: "csv", importedAt: now(),
    importedBy: "Alex Morgan", rowCount: 15,
    added: [{ name: "Robert Anderson", bagId: "bag-2", oldTime: "", newTime: "07:00" }],
    moved: [{ name: "William Parker", bagId: "bag-5", oldTime: "08:30", newTime: "08:00" }],
    removed: [],
    rows: state.tasks.filter(t => t.source === "tee_sheet").map(t => ({
      playerName: t.name, teeTime: t.teeTime, memberNumber: t.memberNumber,
      bagId: t.bagId, confidence: "exact", slot: t.slot, error: "", candidates: [], skip: false,
    })),
  });
  state.reports.push({
    id: uid(), type: "misplaced", bagId: "bag-11", name: "Elizabeth Hayes",
    slot: "C-072", foundSlot: "C-074", date: today(), note: "Found two slots over during the morning check.",
    reportedBy: "Jamie Chen", reportedAt: now(), linkedStaff: "Sam Taylor", linkedAt: now(), resolved: false,
  });
  enrichIntelligenceDemo(state);
  seedLostFound(state);
  for (const event of state.evidence!.events) event.namespace = namespace;
  return state;
}
