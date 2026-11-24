import { randomUUID } from "node:crypto";
import type { State, Task } from "./operation-types";
import type { EvidenceEvent } from "./operational-evidence";
import { localDate, localMinutes, shiftDate } from "./operational-evidence";
import type { Layout } from "./storage-map";

/** Called only when creating or explicitly resetting the caller's fictional demo. */
export function enrichIntelligenceDemo(state: State, clock = new Date()) {
  const date = localDate(clock), at = clock.toISOString();
  state.clubName = "Pinehaven Country Club";
  const layout: Layout = { areas: [
    { id: "main", name: "Main bag room" }, { id: "west", name: "West storage" }, { id: "annex", name: "Annex" },
  ], racks: [] };
  for (const [prefix, areaId, count] of [["A", "main", 9], ["B", "west", 9], ["C", "annex", 2]] as const) {
    for (let r = 0; r < count; r++) {
      const slots = Array.from({ length: 25 }, (_, j) => {
        const n = prefix === "C" ? 71 + r * 25 + j : r * 25 + j + 1;
        return `${prefix}-${String(prefix === "C" && n === 71 ? 44 : n).padStart(3, "0")}`;
      });
      layout.racks.push({ id: `${prefix}${r + 1}`, areaId, name: `Rack ${prefix}${r + 1}`,
        x: (r % 3) * 12, y: Math.floor(r / 3) * 18, rows: 5, columns: 5, slots });
    }
  }
  state.storageMap = { revision: 1, publishedAt: at, published: layout };
  state.evidence = { version: 1, since: `${shiftDate(date, -65)}T00:00:00Z`, events: [] };
  state.intelligence = { warningMinutes: 30, acknowledged: {}, resolved: [] };
  const stages: Task["status"][] = ["pulled", "staged", "on_course", "returned", "cleaned", "racked"];
  const event = (task: Task, to: string, from: string, time: string, cleaning: EvidenceEvent["cleaning"] = ""): EvidenceEvent => ({
    id: randomUUID(), namespace: "demo", kind: "status", at: time, date: task.date,
    staffId: state.staff.find(s => s.name === task.updatedBy)?.id || state.staff[0]!.id, bagId: task.bagId, taskId: task.id,
    from, to, slot: task.slot, actualSlot: to === "racked" ? task.slot : "", sourceId: task.id,
    cycleId: `${task.id}:0`, cleaning, overrideReason: cleaning === "override" ? "Fictional supervisor demonstration" : "",
  });
  // Six daily fictional cycles, retained alongside their source task records.
  for (let day = 64; day >= 1; day--) {
    const playDate = shiftDate(date, -day);
    for (let i = 0; i < 6 + day % 4; i++) {
      const bag = state.bags[i]!;
      const task: Task = { id: `demo-history-${playDate}-${i}`, bagId: bag.id, name: bag.name, slot: bag.slot,
        memberNumber: bag.memberNumber, description: bag.description, date: playDate, teeTime: `${String(8 + i % 4).padStart(2, "0")}:00`,
        source: "tee_sheet", status: "racked", location: bag.slot, flags: [], updatedBy: state.staff[i % 3]!.name,
        updatedAt: `${playDate}T22:00:00Z` };
      state.tasks.push(task);
      let from = "to_pull";
      for (const [index, status] of stages.entries()) {
        if (status === "cleaned" && i === 0 && day % 7 === 0) continue;
        state.evidence.events.push(event(task, status, from, `${playDate}T${String(14 + index).padStart(2, "0")}:00:00Z`,
          status === "racked" ? i === 0 && day % 7 === 0 ? "override" : "cleaned" : ""));
        from = status;
      }
    }
    const bag = state.bags[day % state.bags.length]!;
    const historicalImport = { id: randomUUID(), date: playDate, version: 1, source: "csv", importedAt: `${playDate}T13:00:00Z`,
      importedBy: state.staff[0]!.name, rowCount: 6 + day % 4, rows: [],
      added: [{ name: bag.name, bagId: bag.id, oldTime: "", newTime: "08:00" }],
      moved: day % 2 ? [{ name: bag.name, bagId: bag.id, oldTime: "09:00", newTime: "08:30" }] : [],
      removed: day % 3 ? [] : [{ name: bag.name, bagId: bag.id, oldTime: "11:00", newTime: "" }] };
    state.imports.unshift(historicalImport);
    state.evidence.events.push({ ...event(state.tasks.at(-1)!, "", "", historicalImport.importedAt),
      kind: "import", sourceId: historicalImport.id, taskId: "", bagId: "", staffId: state.staff[0]!.id });
    if (day % 6 === 0) {
      const report = { id: randomUUID(), type: day % 12 === 0 ? "cleaning" as const : "misplaced" as const,
        bagId: bag.id, name: bag.name, slot: bag.slot, foundSlot: day % 12 === 0 ? "" : state.bags[(day + 1) % state.bags.length]!.slot,
        date: playDate, note: "Fictional historical demonstration incident.", reportedBy: state.staff[1]!.name,
        reportedAt: `${playDate}T16:00:00Z`, linkedStaff: "", linkedAt: "", resolved: true };
      state.reports.push(report);
      const base = { ...event(state.tasks.at(-1)!, "open", "", report.reportedAt), staffId: state.staff[1]!.id };
      state.evidence.events.push({ ...base, kind: "report", taskId: "", bagId: bag.id, sourceId: report.id },
        { ...base, id: randomUUID(), at: `${playDate}T20:00:00Z`, kind: "report", taskId: "", bagId: bag.id, sourceId: report.id, from: "open", to: "resolved" });
    }
  }
  const current = state.tasks.filter(t => t.date === date);
  for (const [i, task] of current.entries()) {
    // Keep useful impending times whenever the demo is opened, including late shifts.
    const minutes = Math.min(23 * 60 + 55, localMinutes(clock) + 10 + Math.floor(i / 2) * 15);
    task.teeTime = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    if (i === 1) task.flags = ["new"];
    if (i === 4) { task.flags = ["time_changed"]; task.oldTeeTime = "23:59"; }
    if (i === 2) { task.cancelled = true; task.flags = ["return_to_rack"]; }
    task.changedAt = at;
    const bag = state.bags.find(b => b.id === task.bagId)!;
    bag.stagingPreference = "On Rack"; bag.takenHome = false;
    const location = task.status === "racked" || task.status === "to_pull" ? bag.slot :
      task.status === "staged" ? "Cart" : task.status === "returned" ? "Return area" : task.status === "cleaned" ? "Cleaned · awaiting rack" : "Pulled · awaiting staging";
    task.location = task.status === "to_pull" ? "" : location;
    if (task.status === "to_pull") continue;
    const index = stages.indexOf(task.status);
    for (let j = 0; j <= index; j++) {
      const time = new Date(clock.getTime() - (index - j + 1) * 60000).toISOString();
      state.evidence.events.push(event(task, stages[j]!, j ? stages[j - 1]! : "to_pull", time,
        stages[j] === "racked" ? "cleaned" : ""));
    }
  }
  const currentImport = state.imports.find(v => v.date === date)!;
  currentImport.rows = current.filter(t => t.source === "tee_sheet" && !t.cancelled).map(t => ({
    playerName: t.name, teeTime: t.teeTime, memberNumber: t.memberNumber, bagId: t.bagId,
    confidence: "exact", slot: t.slot, error: "", candidates: [], skip: false,
  }));
  currentImport.added = [{ name: current[1]!.name, bagId: current[1]!.bagId, oldTime: "", newTime: current[1]!.teeTime }];
  currentImport.moved = [{ name: current[4]!.name, bagId: current[4]!.bagId, oldTime: "23:59", newTime: current[4]!.teeTime }];
  currentImport.removed = [{ name: current[2]!.name, bagId: current[2]!.bagId, oldTime: current[2]!.teeTime, newTime: "" }];
  state.evidence.events.push({ ...event(current[0]!, "", "", at), kind: "import", sourceId: currentImport.id, taskId: "", bagId: "", staffId: state.staff[0]!.id });
  const complaint = { id: randomUUID(), type: "cleaning" as const, bagId: state.bags[5]!.id, name: state.bags[5]!.name,
    slot: state.bags[5]!.slot, foundSlot: "", date, note: "Fictional quality follow-up for demonstration.",
    reportedBy: state.staff[0]!.name, reportedAt: at, linkedStaff: "", linkedAt: "", resolved: false };
  state.reports.push(complaint);
  for (const report of state.reports.filter(r => !r.resolved)) state.evidence.events.push({
    ...event(current[0]!, "open", "", report.reportedAt), kind: "report", sourceId: report.id,
    taskId: "", bagId: report.bagId, slot: report.slot, actualSlot: report.foundSlot, staffId: state.staff[1]!.id,
  });
  state.evidence.events.sort((a, b) => a.at.localeCompare(b.at));
}
