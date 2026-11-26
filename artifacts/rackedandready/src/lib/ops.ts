import type { QueryClient } from '@tanstack/react-query';
import type { BagStatus, BagTask } from '@workspace/api-client-react';

export const STATUS_ORDER: BagStatus[] = ['to_pull', 'pulled', 'staged', 'on_course', 'returned', 'cleaned', 'racked', 'taken_home'];
/** Statuses a card can step back to (taken_home is reached only from return controls). */
export const BACK_ORDER: BagStatus[] = ['to_pull', 'pulled', 'staged', 'on_course', 'returned', 'cleaned', 'racked'];
export const STAGING_CHOICES = ['Cart', 'Push Cart', 'On Rack'] as const;
export type StagingChoice = (typeof STAGING_CHOICES)[number];

export const STATUS_META: Record<BagStatus, { label: string; verb: string; chip: string; dot: string }> = {
  to_pull: { label: 'To pull', verb: 'Pull', chip: 'bg-[hsl(9_78%_52%/0.12)] text-[hsl(9_70%_38%)] border-[hsl(9_78%_52%/0.35)]', dot: 'bg-[hsl(9_78%_52%)]' },
  pulled: { label: 'Pulled', verb: 'Mark pulled', chip: 'bg-[hsl(46_95%_58%/0.25)] text-[hsl(38_70%_26%)] border-[hsl(46_90%_45%/0.5)]', dot: 'bg-[hsl(46_95%_50%)]' },
  staged: { label: 'Staged', verb: 'Stage', chip: 'bg-[hsl(199_60%_45%/0.14)] text-[hsl(199_65%_28%)] border-[hsl(199_60%_45%/0.4)]', dot: 'bg-[hsl(199_60%_45%)]' },
  on_course: { label: 'On course', verb: 'On course', chip: 'bg-[hsl(140_40%_38%/0.14)] text-[hsl(140_45%_24%)] border-[hsl(140_40%_38%/0.4)]', dot: 'bg-[hsl(140_40%_38%)]' },
  returned: { label: 'Returned', verb: 'Returned', chip: 'bg-[hsl(280_25%_45%/0.13)] text-[hsl(280_30%_32%)] border-[hsl(280_25%_45%/0.4)]', dot: 'bg-[hsl(280_25%_50%)]' },
  cleaned: { label: 'Cleaned', verb: 'Cleaned', chip: 'bg-[hsl(172_45%_35%/0.14)] text-[hsl(172_55%_22%)] border-[hsl(172_45%_35%/0.4)]', dot: 'bg-[hsl(172_45%_35%)]' },
  racked: { label: 'Racked', verb: 'Rack', chip: 'bg-[hsl(222_20%_50%/0.12)] text-[hsl(222_25%_35%)] border-[hsl(222_20%_50%/0.3)]', dot: 'bg-[hsl(222_20%_55%)]' },
  taken_home: { label: 'Taken home', verb: 'Taken home', chip: 'bg-[hsl(24_80%_50%/0.14)] text-[hsl(24_75%_32%)] border-[hsl(24_80%_50%/0.45)]', dot: 'bg-[hsl(24_80%_50%)]' },
};

/** Registry label for an authoritative bag stage string from the server. */
export function stageLabel(s?: string, takenHome?: boolean): string {
  if (takenHome || s === 'taken_home') return 'Taken home';
  if (!s || s === 'racked' || s === 'stored') return 'Stored';
  if (s in STATUS_META) return STATUS_META[s as BagStatus].label;
  return s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
}

export function isPinned(t: BagTask) {
  return t.source === 'request' && t.status === 'to_pull' && !t.cancelled;
}

export function normalizeMemberName(value: string): string {
  let text = value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  if (text.includes(',')) {
    const [last, ...first] = text.split(',');
    text = `${first.join(' ')} ${last}`;
  }
  return text.replace(/\b(jr|sr|ii|iii|iv)\b\.?/g, '').replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim();
}

export type RegistryBagCandidate = { id: string; name: string; slot: string; memberNumber?: string | null };
export function matchRegistryBag<T extends RegistryBagCandidate>(
  name: string, slot: string, memberNumber: string, existing: T[],
): { bag: T | undefined; candidates: T[] } {
  const memberMatches = memberNumber
    ? existing.filter((bag) => bag.memberNumber?.trim() && bag.memberNumber.trim() === memberNumber) : [];
  if (memberMatches.length === 1) return { bag: memberMatches[0], candidates: [] };

  const nameKey = normalizeMemberName(name);
  const slotKey = slot.trim().toUpperCase();
  const nameAndSlot = existing.filter((bag) =>
    normalizeMemberName(bag.name) === nameKey && bag.slot.trim().toUpperCase() === slotKey);
  if (nameAndSlot.length === 1) return { bag: nameAndSlot[0], candidates: [] };
  if (nameAndSlot.length > 1) return { bag: undefined, candidates: nameAndSlot };

  const sameName = existing.filter((bag) => normalizeMemberName(bag.name) === nameKey);
  if (sameName.length === 1) return { bag: sameName[0], candidates: [] };
  if (sameName.length > 1) return { bag: undefined, candidates: sameName };
  if (memberMatches.length > 1) return { bag: undefined, candidates: memberMatches };
  return { bag: undefined, candidates: [] };
}

export type TaskGroup = { key: string; kind: 'pinned' | 'tee' | 'range'; label: string; time?: string; tasks: BagTask[] };

/** Pinned requests first, then tee-time groups (reversible for EOD), then Range Only. No size cap. */
export function groupTasks(tasks: BagTask[], eodFirst = false): TaskGroup[] {
  const pinned = tasks.filter(isPinned).sort((a, b) => minutesOf(a.teeTime) - minutesOf(b.teeTime));
  const range = tasks.filter((t) => !isPinned(t) && t.source === 'range_only').sort((a, b) => a.name.localeCompare(b.name));
  const rest = tasks.filter((t) => !isPinned(t) && t.source !== 'range_only');
  const byTime = new Map<string, BagTask[]>();
  for (const t of rest) {
    const k = t.teeTime || '';
    byTime.set(k, [...(byTime.get(k) ?? []), t]);
  }
  const keys = [...byTime.keys()].sort((a, b) => minutesOf(a) - minutesOf(b));
  if (eodFirst) keys.reverse();
  const out: TaskGroup[] = [];
  if (pinned.length) out.push({ key: 'pinned', kind: 'pinned', label: 'Requested now', tasks: pinned });
  for (const k of keys) {
    const list = byTime.get(k)!.sort((a, b) => a.name.localeCompare(b.name));
    out.push({ key: `tee-${k}`, kind: 'tee', time: k, label: k ? `${fmtTime(k)} foursome` : 'No tee time', tasks: list });
  }
  if (range.length) out.push({ key: 'range', kind: 'range', label: 'Range only', tasks: range });
  return out;
}

export type GuestTeeRow = { id: string; name: string; date: string; teeTime: string };
export type GuestTimeGroup = { key: string; label: string; time: string; guests: GuestTeeRow[] };
export type TaskGroupWithGuests = TaskGroup & { guests: GuestTeeRow[] };

export function groupGuestsByTime(guests: GuestTeeRow[], latestFirst = false): GuestTimeGroup[] {
  const byTime = new Map<string, GuestTeeRow[]>();
  for (const guest of guests) byTime.set(guest.teeTime || '', [...(byTime.get(guest.teeTime || '') ?? []), guest]);
  const times = [...byTime.keys()].sort((a, b) => minutesOf(a) - minutesOf(b) || a.localeCompare(b));
  if (latestFirst) times.reverse();
  return times.map((time, i) => ({
    key: `guest-time-${i}`,
    label: time ? `${fmtTime(time)} foursome` : 'No tee time',
    time,
    guests: byTime.get(time)!.slice().sort((a, b) => a.name.localeCompare(b.name)),
  }));
}

export function groupTasksWithGuests(
  tasks: BagTask[], guests: GuestTeeRow[], latestFirst = false,
): TaskGroupWithGuests[] {
  const taskGroups = groupTasks(tasks, latestFirst);
  const pinned = taskGroups.filter(group => group.kind === 'pinned').map(group => ({ ...group, guests: [] }));
  const range = taskGroups.filter(group => group.kind === 'range').map(group => ({ ...group, guests: [] }));
  const teeGroups = new Map<string, BagTask[]>();
  for (const group of taskGroups.filter(group => group.kind === 'tee')) {
    teeGroups.set(group.time ?? '', group.tasks);
  }
  const guestsByTime = new Map<string, GuestTeeRow[]>();
  for (const guest of guests) guestsByTime.set(guest.teeTime || '', [...(guestsByTime.get(guest.teeTime || '') ?? []), guest]);
  const times = [...new Set([...teeGroups.keys(), ...guestsByTime.keys()])]
    .sort((a, b) => minutesOf(a) - minutesOf(b) || a.localeCompare(b));
  if (latestFirst) times.reverse();
  return [
    ...pinned,
    ...times.map((time, i) => ({
      key: `tee-${time || 'none'}-${i}`,
      kind: 'tee' as const,
      time,
      label: time ? `${fmtTime(time)} foursome` : 'No tee time',
      tasks: teeGroups.get(time) ?? [],
      guests: (guestsByTime.get(time) ?? []).slice().sort((a, b) => a.name.localeCompare(b.name)),
    })),
    ...range,
  ];
}

export type SlotTaskGroup = { key: string; label: string; kind: 'pinned' | 'tee'; tasks: BagTask[] };
export type SlotTaskSection = {
  key: 'numbered-slots' | 'lettered-slots';
  label: string;
  tasks: BagTask[];
  groups: SlotTaskGroup[];
};

/** Split pull tasks by slot type, keeping each section in tee-time order. */
export function groupTasksBySlot(
  tasks: BagTask[],
  first: 'numbered' | 'lettered',
  latestFirst = false,
): SlotTaskSection[] {
  const buildSection = (
    key: SlotTaskSection['key'],
    label: string,
    sectionTasks: BagTask[],
  ): SlotTaskSection => {
    const byTime = new Map<string, BagTask[]>();
    const pinned = sectionTasks.filter(isPinned).sort((a, b) => minutesOf(a.teeTime) - minutesOf(b.teeTime));
    const teeTimeTasks = sectionTasks.filter((task) => !isPinned(task));
    for (const task of teeTimeTasks) {
      const time = task.teeTime || '';
      byTime.set(time, [...(byTime.get(time) ?? []), task]);
    }
    const teeTimes = [...byTime.keys()].sort((a, b) => minutesOf(a) - minutesOf(b) || a.localeCompare(b));
    if (latestFirst) teeTimes.reverse();

    return {
      key,
      label,
      tasks: sectionTasks,
      groups: [
        ...(pinned.length ? [{ key: `${key}-pinned`, label: 'Requested now', kind: 'pinned' as const, tasks: pinned }] : []),
        ...teeTimes.map((time, index) => ({
          key: `${key}-tee-${index}`,
          label: time ? `${fmtTime(time)} foursome` : 'No tee time',
          kind: 'tee' as const,
          tasks: byTime.get(time)!.sort((a, b) => a.name.localeCompare(b.name)),
        })),
      ],
    };
  };

  const numbered = buildSection(
    'numbered-slots',
    'Numbered slots',
    tasks.filter((task) => /^\d+$/.test(task.slot.trim())),
  );
  const lettered = buildSection(
    'lettered-slots',
    'Lettered slots',
    tasks.filter((task) => /^[a-z]/i.test(task.slot.trim())),
  );
  return first === 'numbered' ? [numbered, lettered] : [lettered, numbered];
}

export const CSV_HEADERS = 'player_name,tee_time,member_number,slot';
export const CSV_TEMPLATE = [
  CSV_HEADERS,
  'Harlan Webb,07:30,1042,12',
  '"Okafor, Dele",7:30 AM,2210,B-214',
  'Marisol Tate,7:30,,RP-5',
  'Priya Valdez,07:40,3318,',
  'Teddy "T-Bone" Lusk,1:15 PM,,',
].join('\r\n') + '\r\n';
const STAFF_CSV_TEMPLATE = [
  'player_name,tee_time,slot',
  'Harlan Webb,07:30,12',
  '"Okafor, Dele",7:30 AM,B-214',
  'Marisol Tate,7:30,RP-5',
].join('\r\n') + '\r\n';

export function downloadCsvTemplate(includeMemberNumber = true) {
  const blob = new Blob([includeMemberNumber ? CSV_TEMPLATE : STAFF_CSV_TEMPLATE], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'racked-and-ready-tee-sheet-template.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Normalised header key: lowercase, BOM/punctuation collapsed to underscores. */
export function headerKey(h: string): string {
  return h.replace(/^\uFEFF/, '').trim().toLowerCase().replace(/#/g, ' number ').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

export const HEADER_ALIASES: Record<'playerName' | 'teeTime' | 'memberNumber' | 'slot', string[]> = {
  playerName: ['player_name', 'player', 'name', 'golfer', 'golfer_name', 'member_name', 'full_name', 'playername', 'guest_name'],
  teeTime: ['tee_time', 'time', 'tee', 'teetime', 'start_time', 'starting_time', 'tee_off'],
  memberNumber: ['member_number', 'member_no', 'member_num', 'member_id', 'membernumber', 'member', 'number', 'mem_number', 'id'],
  slot: ['slot', 'stall', 'bag_number', 'bag_no', 'bag', 'storage', 'rack', 'locker'],
};

export function todayISO(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

export function shiftDate(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export function prettyDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y) return iso;
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

export function fmtTime(t: string): string {
  if (!t) return '--:--';
  const m = /^(\d{1,2}):(\d{2})/.exec(t);
  if (!m) return t;
  let h = Number(m[1]);
  const ap = h >= 12 ? 'p' : 'a';
  h = h % 12 || 12;
  return `${h}:${m[2]}${ap}`;
}

export function fmtStamp(s: string): string {
  if (!s) return '';
  const d = new Date(s);
  if (isNaN(d.getTime())) return s;
  return d.toLocaleString(undefined, { timeZone: 'America/Denver', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export function minutesOf(t: string): number {
  const m = /^(\d{1,2}):(\d{2})/.exec(t || '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : 9999;
}

export function nowMinutes(): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Denver', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()).split(':');
  return Number(parts[0]) * 60 + Number(parts[1]);
}

export function sortTasks(tasks: BagTask[]): BagTask[] {
  return [...tasks].sort((a, b) => {
    const pa = isPinned(a) ? 0 : 1;
    const pb = isPinned(b) ? 0 : 1;
    if (pa !== pb) return pa - pb;
    return minutesOf(a.teeTime) - minutesOf(b.teeTime) || a.name.localeCompare(b.name);
  });
}

export function errMsg(e: unknown): string {
  if (!e) return 'Something went wrong';
  const anyE = e as { data?: unknown; message?: string };
  const data = anyE.data as Record<string, unknown> | null | undefined;
  if (data && typeof data === 'object') {
    for (const k of ['message', 'error', 'detail']) {
      if (typeof data[k] === 'string') return data[k] as string;
    }
  }
  return anyE.message || 'Request failed';
}

export function invalidateAll(qc: QueryClient) {
  return qc.invalidateQueries();
}

export function normalizeTime(v: unknown): string {
  if (v == null || v === '') return '';
  if (v instanceof Date) {
    return `${String(v.getUTCHours()).padStart(2, '0')}:${String(v.getUTCMinutes()).padStart(2, '0')}`;
  }
  if (typeof v === 'number') {
    const frac = v % 1;
    const mins = Math.round(frac * 24 * 60);
    return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
  }
  const s = String(v).trim();
  if (/^(?:[01]\d|2[0-3])[0-5]\d$/.test(s)) return `${s.slice(0, 2)}:${s.slice(2)}`;
  const m = /(\d{1,2})[:.h](\d{2})\s*(am|pm|a|p)?/i.exec(s);
  if (!m) return s;
  let h = Number(m[1]);
  const ap = m[3]?.toLowerCase();
  if (ap?.startsWith('p') && h < 12) h += 12;
  if (ap?.startsWith('a') && h === 12) h = 0;
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}

/** CSV parser that handles quoted fields, escaped quotes and newlines in quotes. */
export function parseDelimited(input: string, delim?: string): string[][] {
  const text = input.replace(/^\uFEFF/, '');
  const firstLine = text.split(/\r?\n/)[0] ?? '';
  const d = delim ?? (firstLine.includes('\t') ? '\t' : firstLine.split(';').length > firstLine.split(',').length ? ';' : ',');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false;
      } else field += c;
    } else if (c === '"') inQ = true;
    else if (c === d) { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row.map((x) => x.trim()));
      row = [];
    } else field += c;
  }
  if (inQ) throw new Error('Unclosed quoted field. Close the quote before uploading.');
  row.push(field);
  if (row.some((x) => x.trim() !== '')) rows.push(row.map((x) => x.trim()));
  return rows;
}

let audioCtx: AudioContext | null = null;
export function chime() {
  try {
    audioCtx = audioCtx ?? new AudioContext();
    const ctx = audioCtx;
    [880, 1318].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      o.type = 'sine';
      g.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.18);
      g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + i * 0.18 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.18 + 0.5);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + i * 0.18);
      o.stop(ctx.currentTime + i * 0.18 + 0.55);
    });
  } catch {
    /* audio unavailable */
  }
}

export function deviceKind(): 'kiosk' | 'phone' | 'desktop' {
  if (window.location.pathname.endsWith('/kiosk')) return 'kiosk';
  return window.innerWidth < 768 ? 'phone' : 'desktop';
}
