import type { Bag, State, Task } from "./operation-types";

export const stagingLocations = ["Cart", "Push Cart", "On Rack"];
export const isTakenHome = (bag: Bag) => bag.takenHome ?? bag.currentStatus === "taken_home";
export const unfinishedStatuses = ["pulled", "staged", "on_course", "returned", "cleaned"] as const;

function earlierTasks(state: State, task: Task) {
  return state.tasks.filter(t => t.bagId === task.bagId && t.date < task.date)
    .sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt));
}

/** Most recent earlier operational state, unless a later rack confirmation closed it. */
export function previousUnfinishedTask(state: State, task: Task): Task | undefined {
  for (const prior of earlierTasks(state, task)) {
    if (prior.status === "racked") return undefined;
    if (prior.status === "taken_home" || unfinishedStatuses.includes(prior.status as typeof unfinishedStatuses[number])) return prior;
  }
  return undefined;
}

/** All unfinished tasks in the current physical cycle, newest date first. */
export function previousUnfinishedTasks(state: State, task: Task): Task[] {
  const found: Task[] = [];
  for (const prior of earlierTasks(state, task)) {
    if (prior.status === "racked") break;
    if (prior.status === "taken_home" || unfinishedStatuses.includes(prior.status as typeof unfinishedStatuses[number])) found.push(prior);
  }
  return found;
}

export function currentBag(state: State, bag: Bag): Bag {
  const latest = state.tasks.filter(t => t.bagId === bag.id && t.status !== "to_pull")
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.date.localeCompare(a.date))[0];
  const lastReset = state.evidence?.events.filter(e => e.bagId === bag.id && e.kind === "reset")
    .map(e => e.at).sort().at(-1);
  const taskIsNewerThanReset = !!latest && (!lastReset || latest.updatedAt > lastReset);
  const absent = isTakenHome(bag);
  const status = absent ? "taken_home" :
    taskIsNewerThanReset ? latest.status : bag.currentStatus || latest?.status || "racked";
  return { ...bag, stagingPreference: bag.stagingPreference || "On Rack", takenHome: bag.takenHome ?? status === "taken_home",
    currentStatus: status, currentLocation: status === "taken_home" ? "With member" :
      bag.currentLocation || (status === "racked" ? bag.slot : latest?.location || bag.slot) };
}
export function recentChange(task: Task, clock = new Date()): boolean {
  if (!task.changedAt) return false;
  const elapsed = clock.getTime() - Date.parse(task.changedAt);
  if (elapsed >= 0 && elapsed <= 150 * 60000) return true;
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(clock);
  const get = (key: string) => parts.find(p => p.type === key)!.value;
  const date = `${get("year")}-${get("month")}-${get("day")}`;
  const localNow = Date.parse(`${date}T${get("hour")}:${get("minute")}:00Z`);
  return [task.teeTime, task.oldTeeTime].some(time => {
    if (!time) return false;
    const delta = (Date.parse(`${task.date}T${time}:00Z`) - localNow) / 60000;
    return delta >= 0 && delta <= 150;
  });
}
