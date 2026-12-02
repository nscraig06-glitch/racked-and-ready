import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { DEFAULT_CLOCK, instantTime, localDate, type RegionalClock } from '@workspace/club-regional';
import * as ops from '@/lib/ops';

const RegionalContext = createContext<RegionalClock>(DEFAULT_CLOCK);

/** Scoped to the fetched workspace; nothing is retained across accounts or demos. */
export function RegionalProvider({ regional, children }: { regional: RegionalClock; children: ReactNode }) {
  return <RegionalContext.Provider value={regional}>{children}</RegionalContext.Provider>;
}
export function useRegional() {
  const regional = useContext(RegionalContext);
  return useMemo(() => ({
    regional,
    todayISO: () => ops.todayISO(regional),
    nowMinutes: () => ops.nowMinutes(regional),
    prettyDate: (date: string) => ops.prettyDate(date, regional),
    fmtDay: (date: string) => ops.prettyDate(date, regional),
    fmtTime: (time: string) => ops.fmtTime(time, regional),
    fmtStamp: (at: string) => ops.fmtStamp(at, regional),
    fmtWhen: (at: string) => ops.fmtStamp(at, regional),
    stamp: (at?: string | null) => at ? ops.fmtStamp(at, regional) : '',
    instantDate: (at: string) => localDate(new Date(at), regional.timeZone),
    instantTime: (at: string | number | Date) => instantTime(at, regional),
    groupTasks: (tasks: Parameters<typeof ops.groupTasks>[0], latestFirst = false) =>
      ops.groupTasks(tasks, latestFirst, regional),
    groupGuestsByTime: (guests: ops.GuestTeeRow[], latestFirst = false) => ops.groupGuestsByTime(guests, latestFirst, regional),
    groupTasksWithGuests: (tasks: Parameters<typeof ops.groupTasks>[0], guests: ops.GuestTeeRow[], latestFirst = false) =>
      ops.groupTasksWithGuests(tasks, guests, latestFirst, regional),
    groupTasksBySlot: (tasks: Parameters<typeof ops.groupTasks>[0], first: 'numbered' | 'lettered', latestFirst = false) =>
      ops.groupTasksBySlot(tasks, first, latestFirst, regional),
  }), [regional]);
}
