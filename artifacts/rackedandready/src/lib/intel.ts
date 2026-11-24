import type { OperationalAlertPriority, SlotView } from '@workspace/api-client-react';

export const POLL_MS = 5000;

/** Only same-app relative paths are followed; anything else is shown as text. */
export function safeHref(href: string | undefined | null): string | null {
  if (!href) return null;
  if (!href.startsWith('/') || href.startsWith('//') || href.includes('\\')) return null;
  return href;
}

export function parseHref(href: string): { path: string; params: URLSearchParams } {
  const [path, qs = ''] = href.split('?');
  return { path, params: new URLSearchParams(qs) };
}

export const PRIORITY_META: Record<OperationalAlertPriority, { label: string; rank: number; chip: string; bar: string }> = {
  critical: { label: 'Critical', rank: 0, chip: 'bg-destructive text-destructive-foreground border-destructive', bar: 'bg-destructive' },
  high: { label: 'High', rank: 1, chip: 'bg-accent/15 text-[hsl(9_70%_38%)] border-accent/50', bar: 'bg-accent' },
  medium: { label: 'Medium', rank: 2, chip: 'bg-[hsl(46_95%_58%/0.35)] text-primary border-[hsl(46_80%_45%/0.6)]', bar: 'bg-[hsl(46_95%_52%)]' },
  informational: { label: 'Info', rank: 3, chip: 'bg-secondary text-secondary-foreground border-border', bar: 'bg-[hsl(172_45%_35%)]' },
};

export type SlotState = 'exception' | 'empty' | 'away' | 'pulled' | 'inprocess' | 'unverified' | 'racked' | 'assigned';

export const SLOT_META: Record<SlotState, { label: string; short: string; cell: string; legend: string }> = {
  exception: { label: 'Storage exception', short: 'Issue', cell: 'bg-accent text-accent-foreground border-[hsl(9_70%_38%)]', legend: 'bg-accent' },
  pulled: { label: 'Recorded as pulled', short: 'Out', cell: 'bg-[hsl(46_95%_58%)] text-primary border-[hsl(46_80%_40%)]', legend: 'bg-[hsl(46_95%_58%)]' },
  racked: { label: 'Recorded as racked', short: 'In', cell: 'bg-[hsl(172_45%_32%)] text-[hsl(42_45%_96%)] border-[hsl(172_50%_22%)]', legend: 'bg-[hsl(172_45%_32%)]' },
  inprocess: { label: 'Returned or cleaning, not yet racked', short: 'Wash', cell: 'bg-[hsl(199_60%_45%/0.2)] text-[hsl(199_65%_25%)] border-[hsl(199_60%_40%)] border-dashed', legend: 'bg-[hsl(199_60%_45%/0.3)] border-dashed' },
  unverified: { label: 'Location unverified', short: '?', cell: 'bg-card text-primary border-primary border-dashed', legend: 'bg-card border-dashed border-primary' },
  away: { label: 'Taken home', short: 'Away', cell: 'bg-[hsl(280_25%_45%/0.18)] text-[hsl(280_30%_30%)] border-[hsl(280_25%_45%)]', legend: 'bg-[hsl(280_25%_45%/0.3)]' },
  assigned: { label: 'Assigned', short: 'Set', cell: 'bg-primary text-primary-foreground border-primary', legend: 'bg-primary' },
  empty: { label: 'No assigned bag', short: '', cell: 'bg-muted/60 text-muted-foreground border-border', legend: 'bg-muted' },
};

const OUT = new Set(['pulled', 'staged', 'on_course']);

export function slotState(s?: SlotView | null): SlotState {
  if (s && s.issues.length) return 'exception';
  if (!s || s.verification === 'unassigned' || !s.bagId) return 'empty';
  if (s.verification === 'away') return 'away';
  if (OUT.has(s.status)) return 'pulled';
  if (s.status === 'returned' || s.status === 'cleaned') return 'inprocess';
  if (s.verification === 'unverified') return 'unverified';
  if (s.status === 'racked') return 'racked';
  return 'assigned';
}

export const VERIFY_LABEL: Record<string, string> = {
  confirmed: 'Confirmed in slot',
  unverified: 'Physical location unverified',
  unassigned: 'No bag assigned',
  away: 'Taken home by member',
};

export function stamp(iso?: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export function normSlot(s: string) {
  return s.trim().toUpperCase();
}
