import type { QueryClient } from '@tanstack/react-query';
import type { BagStatus, BagTask } from '@workspace/api-client-react';

export const STATUS_ORDER: BagStatus[] = ['to_pull', 'pulled', 'staged', 'returned', 'cleaned', 'racked'];

export const STATUS_META: Record<BagStatus, { label: string; verb: string; chip: string; dot: string }> = {
  to_pull: { label: 'To pull', verb: 'Pull', chip: 'bg-[hsl(9_78%_52%/0.12)] text-[hsl(9_70%_38%)] border-[hsl(9_78%_52%/0.35)]', dot: 'bg-[hsl(9_78%_52%)]' },
  pulled: { label: 'Pulled', verb: 'Mark pulled', chip: 'bg-[hsl(46_95%_58%/0.25)] text-[hsl(38_70%_26%)] border-[hsl(46_90%_45%/0.5)]', dot: 'bg-[hsl(46_95%_50%)]' },
  staged: { label: 'Staged', verb: 'Stage', chip: 'bg-[hsl(199_60%_45%/0.14)] text-[hsl(199_65%_28%)] border-[hsl(199_60%_45%/0.4)]', dot: 'bg-[hsl(199_60%_45%)]' },
  returned: { label: 'Returned', verb: 'Returned', chip: 'bg-[hsl(280_25%_45%/0.13)] text-[hsl(280_30%_32%)] border-[hsl(280_25%_45%/0.4)]', dot: 'bg-[hsl(280_25%_50%)]' },
  cleaned: { label: 'Cleaned', verb: 'Cleaned', chip: 'bg-[hsl(172_45%_35%/0.14)] text-[hsl(172_55%_22%)] border-[hsl(172_45%_35%/0.4)]', dot: 'bg-[hsl(172_45%_35%)]' },
  racked: { label: 'Racked', verb: 'Rack', chip: 'bg-[hsl(222_20%_50%/0.12)] text-[hsl(222_25%_35%)] border-[hsl(222_20%_50%/0.3)]', dot: 'bg-[hsl(222_20%_55%)]' },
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
    const pa = a.source === 'request' && a.status === 'to_pull' ? 0 : 1;
    const pb = b.source === 'request' && b.status === 'to_pull' ? 0 : 1;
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
  const m = /(\d{1,2})[:.h](\d{2})\s*(am|pm|a|p)?/i.exec(s);
  if (!m) return s;
  let h = Number(m[1]);
  const ap = m[3]?.toLowerCase();
  if (ap?.startsWith('p') && h < 12) h += 12;
  if (ap?.startsWith('a') && h === 12) h = 0;
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}

/** CSV parser that handles quoted fields, escaped quotes and newlines in quotes. */
export function parseDelimited(text: string, delim?: string): string[][] {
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
