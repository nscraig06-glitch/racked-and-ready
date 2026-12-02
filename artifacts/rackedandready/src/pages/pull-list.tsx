import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useGetBoard, getGetBoardQueryKey, useAddGuestAsMember, type BagStatus } from '@workspace/api-client-react';
import { Search, Bell, BellOff, ClipboardList, X, ArrowDownUp, SlidersHorizontal, ChevronDown } from 'lucide-react';
import { Link, useSearch } from 'wouter';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { STATUS_META, STATUS_ORDER, chime, invalidateAll, minutesOf, sortTasks, type GuestTeeRow } from '@/lib/ops';
import { useRegional } from '@/hooks/use-regional';
import { DateNav, EmptyState, ErrorPanel, ListSkeleton, PageHeader, Stat } from '@/components/kit';
import { TaskCard } from '@/components/task-card';
import { useTaskOps } from '@/components/task-ops';
import { RequestBagDialog, RangeOnlyDialog } from '@/components/request-bag';
import { useWorkspace, isSupervisor } from '@/hooks/use-workspace';
import { AddAsMemberDialog, type AddMemberDetails } from '@/components/add-as-member-dialog';
import { useToast } from '@/hooks/use-toast';

type PullSort = 'tee-time' | 'numbered' | 'lettered';
const PULL_SORT_KEY = 'rr-pull-list-sort';

function readPullSort(): PullSort {
  try {
    const saved = localStorage.getItem(PULL_SORT_KEY);
    if (saved === 'numbered' || saved === 'Number Bags' || saved === 'Numbered Bags') return 'numbered';
    if (saved === 'lettered' || saved === 'Letter Bags' || saved === 'Lettered Bags') return 'lettered';
    return 'tee-time';
  } catch {
    return 'tee-time';
  }
}

function readEodFirst(): boolean {
  try {
    return localStorage.getItem('rr-eod-first') === '1';
  } catch {
    return false;
  }
}

export function useDateParam() {
  const { todayISO } = useRegional();
  const [date, setDate] = useState(() => sessionStorage.getItem('rr-date') || todayISO());
  useEffect(() => sessionStorage.setItem('rr-date', date), [date]);
  return [date, setDate] as const;
}

function GuestLine({ guest, canAddMember, onAdd }: { guest: GuestTeeRow; canAddMember: boolean; onAdd: () => void }) {
  const { fmtTime } = useRegional();
  return (
    <div className="flex min-h-14 flex-wrap items-center gap-3 rounded-xl border border-dashed bg-muted/30 px-3 py-2 text-muted-foreground" data-testid={`row-guest-${guest.id}`}>
      <span className="w-16 shrink-0 text-center font-mono text-base font-semibold">{fmtTime(guest.teeTime)}</span>
      <span className="min-w-32 flex-1 font-semibold text-foreground/80">{guest.name}</span>
      <span className="rounded-md border bg-background px-2 py-1 text-xs font-bold uppercase tracking-wider">Guest</span>
      {canAddMember && <Button variant="outline" size="sm" onClick={onAdd} data-testid={`button-add-guest-${guest.id}`}>Add as member</Button>}
    </div>
  );
}

export default function PullListPage() {
  const { fmtStamp, groupGuestsByTime, groupTasksBySlot, groupTasksWithGuests, nowMinutes } = useRegional();
  const [date, setDate] = useDateParam();
  const search = useSearch();
  const board = useGetBoard({ date }, { query: { queryKey: getGetBoardQueryKey({ date }), refetchInterval: 5000 } });
  const workspace = useWorkspace();
  const canAddMembers = !!workspace.data && (workspace.data.demo || isSupervisor(workspace.data.role));
  const ops = useTaskOps();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const addGuestMember = useAddGuestAsMember();
  const [guestToAdd, setGuestToAdd] = useState<GuestTeeRow | null>(null);
  const [q, setQ] = useState(() => new URLSearchParams(search).get('q') ?? '');
  // Deep links (alerts, map) can focus a bag on its correct date: /pull-list?date=YYYY-MM-DD&q=slot-or-name
  useEffect(() => {
    const p = new URLSearchParams(search);
    const d = p.get('date');
    if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) setDate(d);
    const qq = p.get('q');
    if (qq) { setQ(qq); setShowRacked(true); }
  }, [search, setDate]);
  const [status, setStatus] = useState<BagStatus | 'all'>('all');
  const [next2h, setNext2h] = useState(false);
  const [showRacked, setShowRacked] = useState(false);
  const [previousOnly, setPreviousOnly] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [eodFirst, setEodFirst] = useState(readEodFirst);
  useEffect(() => {
    try {
      localStorage.setItem('rr-eod-first', eodFirst ? '1' : '0');
    } catch {
      // Keep tee-time ordering usable if this browser blocks local storage.
    }
  }, [eodFirst]);
  const [pullSort, setPullSort] = useState<PullSort>(readPullSort);
  useEffect(() => {
    try {
      localStorage.setItem(PULL_SORT_KEY, pullSort);
    } catch {
      // Keep sorting usable if this browser blocks local storage.
    }
  }, [pullSort]);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [sound, setSound] = useState(() => localStorage.getItem('rr-chime') === '1');
  const [alertIds, setAlertIds] = useState<string[]>([]);
  const seen = useRef<Set<string> | null>(null);

  useEffect(() => localStorage.setItem('rr-chime', sound ? '1' : '0'), [sound]);
  useEffect(() => {
    seen.current = null;
    setAlertIds([]);
  }, [date]);

  const tasks = board.data?.tasks;
  const canManagePrevious = !!workspace.data && (workspace.data.demo || !workspace.data.kiosk && isSupervisor(workspace.data.role));
  const previousCount = (tasks ?? []).filter((task) => task.previousDate && task.status === 'to_pull' && !task.cancelled).length;
  useEffect(() => {
    if (!tasks) return;
    const reqs = tasks.filter((t) => t.source === 'request' && t.status === 'to_pull').map((t) => t.id);
    if (seen.current === null) {
      seen.current = new Set(reqs);
      return;
    }
    const fresh = reqs.filter((id) => !seen.current!.has(id));
    if (fresh.length) {
      fresh.forEach((id) => seen.current!.add(id));
      setAlertIds((a) => [...a, ...fresh]);
      if (sound) chime();
    }
  }, [tasks, sound]);

  const visible = useMemo(() => {
    const s = q.trim().toLowerCase();
    const now = nowMinutes();
    return sortTasks(tasks ?? []).filter((t) => {
      if (t.cancelled && t.status === 'to_pull') return false;
      if (previousOnly && (!t.previousDate || t.status !== 'to_pull')) return false;
      if (status !== 'all' && t.status !== status) return false;
      if (status === 'all' && !showRacked && (t.status === 'racked' || t.status === 'taken_home')) return false;
      if (s && !`${t.name} ${t.slot} ${t.description}`.toLowerCase().includes(s)) return false;
      if (next2h) {
        const m = minutesOf(t.teeTime);
        if (!(m >= now - 15 && m <= now + 120) && !(t.source === 'request' && t.status === 'to_pull') && t.source !== 'range_only' && !t.recentChange) return false;
      }
      return true;
    });
  }, [tasks, q, status, next2h, showRacked, previousOnly, nowMinutes]);
  const visibleGuests = useMemo(() => {
    if (previousOnly || status !== 'all' && status !== 'to_pull') return [];
    const s = q.trim().toLowerCase();
    const now = nowMinutes();
    return (board.data?.guests ?? []).filter((guest) => {
      if (s && !`${guest.name} ${guest.teeTime}`.toLowerCase().includes(s)) return false;
      if (next2h) {
        const m = minutesOf(guest.teeTime);
        if (!(m >= now - 15 && m <= now + 120)) return false;
      }
      return true;
    });
  }, [board.data?.guests, q, status, next2h, previousOnly, nowMinutes]);
  const groups = useMemo(() => groupTasksWithGuests(visible, visibleGuests, eodFirst), [visible, visibleGuests, eodFirst, groupTasksWithGuests]);
  const guestTimeGroups = useMemo(() => groupGuestsByTime(visibleGuests, eodFirst), [visibleGuests, eodFirst, groupGuestsByTime]);
  const slotSections = useMemo(() => {
    if (status !== 'to_pull' || pullSort === 'tee-time') return null;
    return groupTasksBySlot(visible, pullSort, eodFirst);
  }, [visible, eodFirst, pullSort, status, groupTasksBySlot]);

  const selected = (tasks ?? []).filter((t) => sel.has(t.id));
  const toggle = (id: string, v: boolean) =>
    setSel((p) => {
      const n = new Set(p);
      if (v) n.add(id);
      else n.delete(id);
      return n;
    });

  const b = board.data;
  const pendingRequests = (tasks ?? []).filter((t) => alertIds.includes(t.id) && t.status === 'to_pull');

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader kicker="Backshop" title="Pull list">
        <DateNav date={date} onChange={(d) => { setDate(d); setSel(new Set()); }} />
        <RangeOnlyDialog date={date} />
        <RequestBagDialog date={date} />
      </PageHeader>

      {b && (
        <div className="rise mb-5 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          <Stat label="To pull" value={b.toPull} tone="text-accent" onClick={() => setStatus(status === 'to_pull' ? 'all' : 'to_pull')} active={status === 'to_pull'} />
          <Stat label="Pulled" value={b.pulled ?? b.tasks.filter((t) => t.status === 'pulled').length} tone="text-[hsl(38_70%_30%)]" onClick={() => setStatus(status === 'pulled' ? 'all' : 'pulled')} active={status === 'pulled'} />
          <Stat label="Staged" value={b.staged ?? b.tasks.filter((t) => t.status === 'staged').length} tone="text-[hsl(199_65%_28%)]" onClick={() => setStatus(status === 'staged' ? 'all' : 'staged')} active={status === 'staged'} />
          <Stat label="Returned" value={b.returned} onClick={() => setStatus(status === 'returned' ? 'all' : 'returned')} active={status === 'returned'} />
          <Stat label="Cleaned" value={b.cleaned} tone="text-[hsl(172_50%_28%)]" onClick={() => setStatus(status === 'cleaned' ? 'all' : 'cleaned')} active={status === 'cleaned'} />
          <Stat label="Racked" value={`${b.racked}/${b.total}`} onClick={() => setStatus(status === 'racked' ? 'all' : 'racked')} active={status === 'racked'} />
          <Link href="/reports" className="min-h-12 rounded-2xl border bg-card px-4 py-3" data-testid="link-open-reports">
            <div className="text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">Open reports</div>
            <div className="font-display text-3xl font-extrabold">{b.openReports}</div>
          </Link>
        </div>
      )}

      {pendingRequests.length > 0 && (
        <div className="rise mb-4 flex items-center justify-between gap-3 rounded-2xl bg-accent p-4 text-accent-foreground" role="alert" data-testid="alert-request">
          <div className="flex items-center gap-3">
            <Bell className="flash h-6 w-6" />
            <div>
              <div className="font-display text-xl font-bold">New bag request</div>
              <div>{pendingRequests.map((t) => `${t.name} (${t.slot})`).join(', ')}</div>
            </div>
          </div>
          <Button variant="ghost" size="icon" className="text-accent-foreground" onClick={() => setAlertIds([])} aria-label="Dismiss">
            <X className="!size-5" />
          </Button>
        </div>
      )}

      <div className="sticky top-14 z-20 -mx-4 mb-4 space-y-3 bg-background/95 px-4 py-3 backdrop-blur lg:top-0 md:-mx-8 md:px-8">
        <div className="flex flex-col gap-2 md:flex-row">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
            <Input className="h-12 pl-10 text-base" placeholder="Search name, slot or description" value={q} onChange={(e) => setQ(e.target.value)} data-testid="input-search" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => setNext2h(!next2h)} className={cn('min-h-12 rounded-xl border px-4 font-semibold', next2h && 'border-primary bg-primary text-primary-foreground')} data-testid="toggle-next2h">
              Next 2 hours
            </button>
            <button type="button" onClick={() => setEodFirst(!eodFirst)} className={cn('flex min-h-12 items-center gap-2 rounded-xl border px-4 font-semibold', eodFirst && 'border-primary bg-primary text-primary-foreground')} aria-pressed={eodFirst} data-testid="toggle-eod-first">
              <ArrowDownUp className="h-4 w-4" /> {eodFirst ? 'Latest first' : 'Earliest first'}
            </button>
            <Button variant="outline" aria-expanded={advanced} aria-controls="pull-advanced-options" onClick={() => setAdvanced(!advanced)} data-testid="button-pull-options">
              <SlidersHorizontal className="h-4 w-4" /> More options{showRacked || sound ? ' · active' : ''}<ChevronDown className={cn('h-4 w-4', advanced && 'rotate-180')} />
            </Button>
          </div>
        </div>
        <div id="pull-advanced-options" hidden={!advanced} className={cn('flex flex-wrap items-center gap-2 rounded-xl border bg-card/60 p-3', !advanced && 'hidden')}>
            <label className="flex min-h-12 items-center gap-2 rounded-xl border px-3 font-semibold">
              <Switch checked={showRacked} onCheckedChange={setShowRacked} data-testid="switch-show-racked" /> Racked
            </label>
            <Button variant="outline" size="icon" onClick={() => { setSound(!sound); if (!sound) chime(); }} aria-label="Toggle chime" data-testid="button-chime">
              {sound ? <Bell className="!size-5" /> : <BellOff className="!size-5" />}
            </Button>
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {(['all', ...STATUS_ORDER] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => { setStatus(s); setPreviousOnly(false); }}
              className={cn('min-h-11 shrink-0 rounded-full border px-4 text-sm font-bold', status === s ? 'border-primary bg-primary text-primary-foreground' : 'bg-card')}
              data-testid={`filter-${s}`}
            >
              {s === 'all' ? 'All open' : STATUS_META[s].label}
            </button>
          ))}
          {canManagePrevious && (
            <button
              type="button"
              onClick={() => { setPreviousOnly((value) => !value); setStatus('to_pull'); }}
              className={cn('min-h-11 shrink-0 rounded-full border px-4 text-sm font-bold', previousOnly ? 'border-amber-600 bg-amber-100 text-amber-950' : 'bg-card')}
              aria-pressed={previousOnly}
              data-testid="filter-unfinished-previous"
            >Unfinished from earlier days{previousCount ? ` · ${previousCount}` : ''}</button>
          )}
        </div>
        {status === 'to_pull' && (
          <div className="flex justify-start" data-testid="pull-sort-row">
            <Select value={pullSort} onValueChange={(value) => setPullSort(value as PullSort)}>
              <SelectTrigger className="h-12 min-h-12 w-[220px] rounded-full border px-4 text-base font-semibold" aria-label="Sort by" data-testid="select-pull-sort">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="tee-time">Tee time</SelectItem>
                <SelectItem value="numbered">Number Bags</SelectItem>
                <SelectItem value="lettered">Letter Bags</SelectItem>
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      {board.isLoading ? (
        <ListSkeleton />
      ) : board.isError ? (
        <ErrorPanel error={board.error} onRetry={() => board.refetch()} />
      ) : visible.length === 0 && visibleGuests.length === 0 ? (
        <EmptyState
          icon={<ClipboardList className="h-8 w-8" />}
          title={b?.total ? 'Nothing matches' : 'No bags on the sheet'}
          body={b?.total ? 'Clear the filters or show racked bags to see the full day.' : 'Import a tee sheet or add a manual tee time to build the pull list.'}
          action={!b?.total ? <Link href="/tee-sheet" className="inline-flex min-h-12 items-center rounded-xl bg-primary px-5 font-bold text-primary-foreground">Open tee sheet</Link> : undefined}
        />
      ) : (
        <div className="space-y-6" data-testid="list-tasks">
          {slotSections ? slotSections.map((section) => (
            <section key={section.key} data-testid={`group-${section.key}`}>
              <div className="mb-2 flex items-center gap-3 border-b-2 border-primary/20 pb-1.5">
                <h2 className="font-display text-lg font-extrabold uppercase tracking-wide">{section.label}</h2>
                <span className="font-mono text-sm font-semibold text-muted-foreground">· {section.tasks.length} {section.tasks.length === 1 ? 'bag' : 'bags'}</span>
                {section.tasks.length > 0 && (
                  <button
                    type="button"
                    className="ml-auto min-h-10 rounded-lg px-3 text-sm font-bold text-primary hover:bg-primary/5"
                    onClick={() => setSel((p) => { const n = new Set(p); const all = section.tasks.every((t) => n.has(t.id)); section.tasks.forEach((t) => (all ? n.delete(t.id) : n.add(t.id))); return n; })}
                    data-testid={`button-select-group-${section.key}`}
                  >
                    {section.tasks.every((t) => sel.has(t.id)) ? 'Clear group' : 'Select group'}
                  </button>
                )}
              </div>
              {section.groups.length ? (
                <div className="space-y-5 pt-2">
                  {section.groups.map((group) => (
                    <div key={group.key} data-testid={`group-${group.key}`}>
                      <div className={cn('mb-2 flex items-center gap-3 border-b pb-1', group.kind === 'pinned' ? 'border-accent' : 'border-primary/15')}>
                        <h3 className={cn('font-display text-base font-extrabold uppercase tracking-wide', group.kind === 'pinned' && 'text-accent')}>{group.label}</h3>
                        <span className="font-mono text-sm font-semibold text-muted-foreground">· {group.tasks.length} {group.tasks.length === 1 ? 'player' : 'players'}</span>
                        <button
                          type="button"
                          className="ml-auto min-h-10 rounded-lg px-3 text-sm font-bold text-primary hover:bg-primary/5"
                          onClick={() => setSel((p) => { const n = new Set(p); const all = group.tasks.every((t) => n.has(t.id)); group.tasks.forEach((t) => (all ? n.delete(t.id) : n.add(t.id))); return n; })}
                          data-testid={`button-select-group-${group.key}`}
                        >
                          {group.tasks.every((t) => sel.has(t.id)) ? 'Clear group' : 'Select group'}
                        </button>
                      </div>
                      <div className="space-y-3 pt-2">
                        {group.tasks.map((t, i) => (
                          <TaskCard key={t.id} task={t} index={i} selected={sel.has(t.id)} onSelect={(v) => toggle(t.id, v)} />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="pt-2 text-sm font-medium text-muted-foreground">No bags</p>
              )}
            </section>
          )) : groups.map((g) => (
            <section key={g.key} data-testid={`group-${g.key}`}>
              <div className={cn('mb-2 flex items-center gap-3 border-b-2 pb-1.5', g.kind === 'pinned' ? 'border-accent' : g.kind === 'range' ? 'border-[hsl(140_40%_38%)]' : 'border-primary/20')}>
                <h2 className={cn('font-display text-lg font-extrabold uppercase tracking-wide', g.kind === 'pinned' && 'text-accent', g.kind === 'range' && 'text-[hsl(140_45%_26%)]')}>{g.label}</h2>
                <span className="font-mono text-sm font-semibold text-muted-foreground">{g.tasks.length + g.guests.length} {g.tasks.length + g.guests.length === 1 ? 'player' : 'players'}</span>
                {g.kind === 'tee' && g.tasks.length > 4 && <span className="rounded-full bg-[hsl(46_95%_58%)] px-2 py-0.5 text-xs font-bold uppercase text-primary">Large group</span>}
                {g.tasks.length > 0 && (
                  <button
                    type="button"
                    className="ml-auto min-h-10 rounded-lg px-3 text-sm font-bold text-primary hover:bg-primary/5"
                    onClick={() => setSel((p) => { const n = new Set(p); const all = g.tasks.every((t) => n.has(t.id)); g.tasks.forEach((t) => (all ? n.delete(t.id) : n.add(t.id))); return n; })}
                    data-testid={`button-select-group-${g.key}`}
                  >
                    {g.tasks.every((t) => sel.has(t.id)) ? 'Clear group' : 'Select group'}
                  </button>
                )}
              </div>
              {g.tasks.length || g.guests.length ? (
                <div className="space-y-3 pt-2">
                  {g.tasks.map((t, i) => (
                    <TaskCard key={t.id} task={t} index={i} selected={sel.has(t.id)} onSelect={(v) => toggle(t.id, v)} />
                  ))}
                  {g.guests.map((guest) => <GuestLine key={guest.id} guest={guest} canAddMember={canAddMembers} onAdd={() => setGuestToAdd(guest)} />)}
                </div>
              ) : (
                <p className="pt-2 text-sm font-medium text-muted-foreground">No bags</p>
              )}
            </section>
          ))}
          {slotSections && visibleGuests.length > 0 && (
            <section data-testid="group-guests">
              <div className="mb-2 flex items-center gap-3 border-b-2 border-primary/20 pb-1.5">
                <h2 className="font-display text-lg font-extrabold uppercase tracking-wide">Guests</h2>
                <span className="font-mono text-sm font-semibold text-muted-foreground">· {visibleGuests.length}</span>
              </div>
              <div className="space-y-3 pt-2">
                {guestTimeGroups.map((group) => (
                  <div key={group.key} data-testid={`group-${group.key}`}>
                    <div className="mb-2 border-b border-primary/15 pb-1 font-display text-base font-extrabold uppercase tracking-wide">{group.label}</div>
                    <div className="space-y-2">{group.guests.map((guest) => <GuestLine key={guest.id} guest={guest} canAddMember={canAddMembers} onAdd={() => setGuestToAdd(guest)} />)}</div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {b?.lastImportAt && (
        <p className="mt-6 text-sm text-muted-foreground">Tee sheet version {b.importVersion}, imported {fmtStamp(b.lastImportAt)}. Refreshes every 5 seconds.</p>
      )}

      {sel.size > 0 && (
        <div className="rise fixed inset-x-3 bottom-20 z-40 mx-auto flex max-w-2xl flex-wrap items-center gap-2 rounded-2xl bg-primary p-3 text-primary-foreground shadow-2xl lg:bottom-6" data-testid="bar-bulk">
          <span className="px-2 font-display text-lg font-bold">{sel.size} selected</span>
          <div className="ml-auto flex gap-2">
            <Button variant="ghost" className="text-primary-foreground" onClick={() => setSel(new Set())}>Clear</Button>
            {previousOnly ? (
              <Button
                className="bg-[hsl(172_45%_38%)] border-[hsl(172_45%_32%)] text-white"
                disabled={ops.pending || !selected.some((task) => task.previousDate)}
                onClick={() => { ops.confirmPreviousRacked(selected); setSel(new Set()); }}
                data-testid="button-bulk-previous-racked"
              >Mark selected as Racked</Button>
            ) : (
              <>
                <Button className="bg-[hsl(46_95%_58%)] border-[hsl(46_95%_50%)] text-primary" disabled={ops.pending} onClick={() => { ops.setStatus(selected.filter((t) => t.status === 'to_pull' && !t.cancelled), 'pulled'); setSel(new Set()); }} data-testid="button-bulk-pulled">Mark pulled</Button>
                <Button className="bg-[hsl(199_60%_40%)] border-[hsl(199_60%_34%)]" disabled={ops.pending} onClick={() => { ops.setStatus(selected, 'staged'); setSel(new Set()); }} data-testid="button-bulk-staged">Stage</Button>
                <Button className="bg-[hsl(172_45%_38%)] border-[hsl(172_45%_32%)]" disabled={ops.pending} onClick={() => { ops.setStatus(selected, 'cleaned'); setSel(new Set()); }} data-testid="button-bulk-cleaned">Mark cleaned</Button>
              </>
            )}
          </div>
        </div>
      )}
      <AddAsMemberDialog
        open={!!guestToAdd}
        onOpenChange={(open) => !open && setGuestToAdd(null)}
        guestName={guestToAdd?.name ?? ''}
        pending={addGuestMember.isPending}
        error={addGuestMember.error}
        onSubmit={(details: AddMemberDetails) => {
          if (!guestToAdd) return;
          addGuestMember.mutate({ data: { date: guestToAdd.date, guestId: guestToAdd.id, ...details } }, {
            onSuccess: (result) => {
              toast({ title: 'Guest added as a member', description: result.message });
              setGuestToAdd(null);
            },
            onSettled: () => invalidateAll(queryClient),
          });
        }}
      />
    </div>
  );
}
