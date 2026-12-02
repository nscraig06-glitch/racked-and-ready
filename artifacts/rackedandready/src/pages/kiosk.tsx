import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useSearch } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { useGetBoard, getGetBoardQueryKey, useManageShift, useGetLostFoundConfig, getGetLostFoundConfigQueryKey, type Staff } from '@workspace/api-client-react';
import { Search, UserPlus, LogOut, Lock, Bell, Tablet, PackageSearch, Home, ClipboardList, Sparkles, MapPin, Flag, Radar, ChevronLeft } from 'lucide-react';
import { ReportDialog } from '@/pages/reports';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { chime, invalidateAll, sortTasks } from '@/lib/ops';
import { useRegional } from '@/hooks/use-regional';
import { EmptyState, ErrorPanel, InlineError, ListSkeleton, LogoMark } from '@/components/kit';
import { TaskCard } from '@/components/task-card';
import { CleaningReminder, useTaskOps } from '@/components/task-ops';
import { RequestBagDialog, RangeOnlyDialog } from '@/components/request-bag';
import { ImportFlow } from '@/pages/tee-sheet';
import { useWorkspace, isSupervisor } from '@/hooks/use-workspace';
import { BagRoomMapView } from '@/pages/bag-room-map';
import { RackedAiView } from '@/pages/racked-ai';
import { parseHref } from '@/lib/intel';
import { IntakeForm, invalidateLost } from '@/components/lost-found-kit';

type KioskTab = 'home' | 'pull' | 'clean' | 'tee' | 'map' | 'ai';
const TAB_LABEL: Record<KioskTab, string> = { home: 'Home', pull: 'Pull & stage', clean: 'Clean & rack', tee: 'Tee sheet', map: 'Bag map', ai: 'Alerts' };

const STICK_MS = 60_000;
const IDLE_MS = 120_000;

function initials(n: string) {
  return n.split(' ').map((p) => p[0]).slice(0, 2).join('');
}

function HomeTile({ icon: Icon, label, sub, onClick, testId, tone }: { icon: typeof Home; label: string; sub: string; onClick?: () => void; testId: string; tone?: 'primary' | 'accent' }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex min-h-36 flex-col justify-between rounded-3xl border-2 p-5 text-left transition-transform active:scale-[0.97]',
        tone === 'primary' ? 'border-primary bg-primary text-primary-foreground' : tone === 'accent' ? 'border-accent bg-accent text-accent-foreground' : 'bg-card hover:border-primary/40',
      )}
      data-testid={testId}
    >
      <Icon className="h-8 w-8" />
      <span>
        <span className="block font-display text-2xl font-bold leading-tight md:text-3xl">{label}</span>
        <span className="mt-1 block text-base opacity-80">{sub}</span>
      </span>
    </button>
  );
}

function KioskHome({ pull, clean, onTab, onLost }: { pull: number; clean: number; onTab: (t: KioskTab) => void; onLost: () => void }) {
  return (
    <div className="rise grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="kiosk-home">
      <HomeTile icon={ClipboardList} label="Pull bags" sub={pull ? `${pull} waiting to pull` : 'Nothing waiting'} tone="primary" onClick={() => onTab('pull')} testId="kiosk-home-pull" />
      <HomeTile icon={Sparkles} label="Clean & rack" sub={clean ? `${clean} back from the course` : 'Nothing to clean'} onClick={() => onTab('clean')} testId="kiosk-home-clean" />
      <HomeTile icon={MapPin} label="Find a bag" sub="Open the bag room map" onClick={() => onTab('map')} testId="kiosk-home-find" />
      <ReportDialog kiosk trigger={<HomeTile icon={Flag} label="Report an issue" sub="Log a misplaced bag" testId="kiosk-home-report" />} />
      <HomeTile icon={PackageSearch} label="Log found item" sub="Photo plus four details" onClick={onLost} testId="kiosk-home-lost" />
      <HomeTile icon={Radar} label="Urgent alerts" sub="What needs attention now" tone="accent" onClick={() => onTab('ai')} testId="kiosk-home-alerts" />
      <button type="button" onClick={() => onTab('tee')} className="min-h-14 rounded-2xl border-2 border-dashed px-4 text-left font-semibold text-muted-foreground sm:col-span-2 lg:col-span-3" data-testid="kiosk-home-tee">Upload today's tee sheet (CSV)</button>
    </div>
  );
}

function PinPad({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="space-y-3">
      <div className="flex justify-center gap-3">
        {[0, 1, 2, 3].map((i) => <span key={i} className={cn('h-5 w-5 rounded-full border-2 border-primary', value.length > i && 'bg-primary')} />)}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '<'].map((k) => (
          <button
            key={k}
            type="button"
            className="min-h-16 rounded-2xl border bg-card font-mono text-2xl font-bold active:scale-95"
            onClick={() => onChange(k === 'C' ? '' : k === '<' ? value.slice(0, -1) : (value + k).slice(0, 4))}
            data-testid={`pinpad-${k}`}
          >
            {k === '<' ? 'Del' : k}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function KioskPage() {
  const { todayISO, prettyDate, instantTime } = useRegional();
  const ws = useWorkspace();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [, nav] = useLocation();
  const shift = useManageShift();
  const ops = useTaskOps();
  const date = todayISO();
  const board = useGetBoard({ date }, { query: { queryKey: getGetBoardQueryKey({ date }), refetchInterval: 5000 } });
  const search = useSearch();
  const [tab, setTab] = useState<KioskTab>(() => {
    const v = new URLSearchParams(search).get('view');
    return v === 'map' ? 'map' : v === 'ai' ? 'ai' : v === 'cleaning' ? 'clean' : v === 'board' ? 'pull' : new URLSearchParams(search).get('q') ? 'pull' : 'home';
  });
  const [mapSlot, setMapSlot] = useState<string | null>(() => new URLSearchParams(search).get('slot'));
  const [q, setQ] = useState(() => { const p = new URLSearchParams(search); return p.get('bagId') ?? p.get('q') ?? ''; });
  const [selAt, setSelAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [checkIn, setCheckIn] = useState<Staff | 'pick' | null>(null);
  const [exitOpen, setExitOpen] = useState(false);
  const [exitStaff, setExitStaff] = useState<string>('');
  const [pin, setPin] = useState('');
  const lastAct = useRef(Date.now());
  const seen = useRef<Set<string> | null>(null);
  const [alert, setAlert] = useState(false);
  const [lostOpen, setLostOpen] = useState(false);
  const [batchIds, setBatchIds] = useState<Set<string>>(new Set());
  useEffect(() => setBatchIds(new Set()), [tab, q, lostOpen, date]);
  const lostConfig = useGetLostFoundConfig({ query: { queryKey: getGetLostFoundConfigQueryKey() } });

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    const bump = () => (lastAct.current = Date.now());
    window.addEventListener('pointerdown', bump);
    window.addEventListener('keydown', bump);
    return () => { clearInterval(t); window.removeEventListener('pointerdown', bump); window.removeEventListener('keydown', bump); };
  }, []);

  useEffect(() => {
    if (now - lastAct.current > IDLE_MS) {
      lastAct.current = Date.now();
      setTab('home');
      setQ('');
      setMapSlot(null);
      setCheckIn(null);
      setExitOpen(false);
      setPin('');
      setLostOpen(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [now]);

  const tasks = board.data?.tasks;
  useEffect(() => {
    if (!tasks) return;
    const reqs = tasks.filter((t) => t.source === 'request' && t.status === 'to_pull').map((t) => t.id);
    if (!seen.current) { seen.current = new Set(reqs); return; }
    const fresh = reqs.filter((id) => !seen.current!.has(id));
    if (fresh.length) { fresh.forEach((id) => seen.current!.add(id)); setAlert(true); chime(); }
  }, [tasks]);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return sortTasks(tasks ?? [])
      .filter((t) => (tab === 'pull' ? ['to_pull', 'pulled', 'staged', 'on_course'].includes(t.status) : ['returned', 'cleaned'].includes(t.status)))
      .filter((t) => !s || `${t.name} ${t.slot} ${t.description}`.toLowerCase().includes(s));
  }, [tasks, tab, q]);

  /** Kiosk keeps every link inside its own controlled tabs; nothing escapes to privileged pages. */
  const onLink = (href: string) => {
    const { path, params } = parseHref(href);
    if (path === '/bag-room-map') { setMapSlot(params.get('slot')); setTab('map'); }
    else if (path === '/pull-list' || (path === '/kiosk' && params.get('view') === 'board')) { setTab('pull'); setQ(params.get('bagId') ?? params.get('q') ?? ''); }
    else if (path === '/cleaning' || (path === '/kiosk' && params.get('view') === 'cleaning')) { setTab('clean'); setQ(params.get('bagId') ?? params.get('q') ?? ''); }
    else if (path === '/racked-ai') setTab('ai');
    else toast({ title: 'Ask a supervisor', description: 'Reports and the registry are managed on a supervisor device. The map shows both slots.' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (ws.isLoading) return <div className="p-8"><ListSkeleton /></div>;
  if (ws.isError || !ws.data) return <div className="p-8"><ErrorPanel error={ws.error} onRetry={() => ws.refetch()} /></div>;
  const w = ws.data;
  const onShift = w.staff.filter((s) => s.onShift && s.active);
  const offShift = w.staff.filter((s) => !s.onShift && s.active);
  const supers = w.staff.filter((s) => s.active && isSupervisor(s.role));
  const selected = w.staff.find((s) => s.id === w.selectedStaffId);
  const remain = selAt ? Math.max(0, Math.ceil((selAt + STICK_MS - now) / 1000)) : null;

  const act = (data: Parameters<typeof shift.mutate>[0]['data'], ok: string, done?: () => void) =>
    shift.mutate({ data }, {
      onSuccess: () => { toast({ title: ok }); setPin(''); done?.(); },
      onError: (e) => toast({ title: 'Not accepted', description: (e as Error).message, variant: 'destructive' }),
      onSettled: () => invalidateAll(qc),
    });

  if (!w.kiosk && !w.demo)
    return (
      <div className="flex min-h-[100dvh] items-center justify-center p-6">
        <EmptyState
          icon={<Tablet className="h-8 w-8" />}
          title="Kiosk mode is off"
          body="Turn this device into the shared backshop tablet. Staff check in with their PIN and tap their tile to act."
          action={<Button size="lg" disabled={shift.isPending} onClick={() => act({ action: 'kiosk_on' }, 'Kiosk started')} data-testid="button-start-kiosk">Start kiosk</Button>}
        />
      </div>
    );

  return (
    <div className="min-h-[100dvh] bg-background">
      {w.demo && <div className="bg-[hsl(46_95%_58%)] px-4 py-2 text-center text-sm font-bold text-primary">DEMO KIOSK &middot; fictional members, actions are simulated</div>}
      <header className="flex min-w-0 items-center gap-2 bg-sidebar px-4 py-3 text-sidebar-foreground sm:gap-4 md:px-6">
        <LogoMark className="h-11 w-11 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="truncate font-display text-base font-extrabold sm:text-xl" title={`${w.clubName} backshop`}>{w.clubName} backshop</div>
          <div className="text-sm text-sidebar-foreground/70">{prettyDate(date)} &middot; {instantTime(now)}</div>
        </div>
        <Button variant="ghost" size="lg" className="h-12 w-12 shrink-0 px-0 text-sidebar-foreground hover:bg-sidebar-accent sm:w-auto sm:px-4" aria-label="Kiosk Home" onClick={() => { setTab('home'); setLostOpen(false); setQ(''); window.scrollTo({ top: 0, behavior: 'smooth' }); }} data-testid="button-kiosk-home"><Home /><span className="hidden sm:inline">Home</span></Button>
        <Button variant="ghost" className="h-12 w-12 shrink-0 px-0 text-sidebar-foreground sm:w-auto sm:px-4" aria-label="Supervisor exit" onClick={() => { setExitOpen(true); setPin(''); setExitStaff(supers[0]?.id ?? ''); }} data-testid="button-exit-kiosk">
          <Lock /><span className="hidden sm:inline">Supervisor</span>
        </Button>
      </header>

      <section className="border-b bg-card px-4 py-4 md:px-6">
        <div className="mb-2 flex items-center justify-between">
          <div className="text-sm font-semibold text-muted-foreground">Who is working? Tap your name.</div>
          {selected && <div className="text-sm font-semibold" data-testid="text-acting">Acting as {selected.name}{remain !== null && ` · ${remain}s`}</div>}
        </div>
        <div className="flex max-w-full gap-3 overflow-x-auto pb-1" aria-label="On-shift staff">
          {onShift.map((s) => {
            const active = s.id === w.selectedStaffId && (remain === null || remain > 0);
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => act({ action: 'select', staffId: s.id }, `${s.name} selected`, () => setSelAt(Date.now()))}
                className={cn('relative flex min-h-16 min-w-40 shrink-0 items-center gap-3 overflow-hidden rounded-2xl border-2 px-3 py-2 text-left transition-transform active:scale-95', active ? 'border-primary bg-primary text-primary-foreground' : 'bg-background')}
                data-testid={`tile-staff-${s.id}`}
              >
                <span className={cn('flex h-10 w-10 items-center justify-center rounded-xl font-display font-bold', active ? 'bg-[hsl(46_95%_58%)] text-primary' : 'bg-secondary')}>{initials(s.name)}</span>
                <span className="font-semibold">{s.name}</span>
                {active && remain !== null && <span className="absolute bottom-0 left-0 h-1 rounded-full bg-[hsl(46_95%_58%)] transition-all" style={{ width: `${(remain / 60) * 100}%` }} />}
              </button>
            );
          })}
          <button type="button" onClick={() => { setCheckIn('pick'); setPin(''); }} className="flex min-h-16 min-w-32 shrink-0 items-center justify-center gap-2 rounded-2xl border-2 border-dashed font-semibold" data-testid="tile-check-in">
            <UserPlus className="h-6 w-6" /> Check in
          </button>
        </div>
      </section>

      <main className="space-y-4 px-4 py-5 md:px-6">
        {alert && (
          <button type="button" onClick={() => { setAlert(false); setTab('pull'); }} className="flex w-full items-center gap-3 rounded-2xl bg-accent p-4 text-left text-accent-foreground" data-testid="alert-kiosk-request">
            <Bell className="flash h-7 w-7" /><span className="font-display text-xl font-bold">New bag request. Tap to view.</span>
          </button>
        )}
        <div className="space-y-3">
          {tab !== 'home' && !lostOpen && (
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {(['home', 'pull', 'clean', 'tee', 'map', 'ai'] as const).map((t) => (
              <button key={t} type="button" onClick={() => { setTab(t); setLostOpen(false); }} className={cn('min-h-16 rounded-2xl border-2 font-display text-lg font-bold md:text-xl', tab === t ? 'border-primary bg-primary text-primary-foreground' : 'bg-card')} data-testid={`kiosk-tab-${t}`}>
                {t === 'home' ? <span className="inline-flex items-center gap-2"><ChevronLeft className="h-5 w-5" />{TAB_LABEL[t]}</span> : TAB_LABEL[t]}
              </button>
            ))}
          </div>
          )}
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <div className={cn('relative sm:min-w-64 sm:flex-1', (tab === 'map' || tab === 'ai' || tab === 'tee') && 'hidden')}>
              <Search className="absolute left-4 top-1/2 h-6 w-6 -translate-y-1/2 text-muted-foreground" />
              <Input className="h-16 pl-12 text-lg" placeholder="Find a bag: name, slot or description" value={q} onChange={(e) => { setQ(e.target.value); if (tab === 'home' && e.target.value) setTab('pull'); }} data-testid="input-kiosk-search" />
            </div>
            <RangeOnlyDialog date={date} trigger={<Button size="lg" variant="secondary" className="h-16" data-testid="button-kiosk-range">Range only</Button>} />
            <RequestBagDialog date={date} trigger={<Button size="lg" className="h-16 bg-accent border-accent text-accent-foreground" data-testid="button-kiosk-request">Request bag</Button>} />
            <Button size="lg" variant="outline" className="h-16 border-2 text-lg" onClick={() => { setLostOpen(true); window.scrollTo({ top: 0, behavior: 'smooth' }); }} data-testid="button-kiosk-log-found"><PackageSearch /> Log found item</Button>
          </div>
        </div>
        {tab === 'clean' && <CleaningReminder />}
        {!selected && !w.demo && <div className="rounded-2xl border-2 border-dashed p-4 text-center font-semibold text-muted-foreground">Tap your tile above before updating bags.</div>}
        {lostOpen ? (
          <div className="mb-3"><Button variant="outline" size="lg" className="h-14" onClick={() => setLostOpen(false)} data-testid="button-kiosk-home-from-lost"><Home /> Home</Button></div>
        ) : null}
        {lostOpen ? (
          <section className="rise mx-auto max-w-3xl rounded-3xl border-2 bg-card p-4 md:p-6" data-testid="kiosk-lost-intake">
            <h2 className="font-display text-3xl font-extrabold">Log found item</h2>
            <p className="mb-4 text-base text-muted-foreground">{selected && remain !== null && remain > 0 ? `Logging as ${selected.name}.` : 'Tap your name tile above, add a photo, then fill in the four required details.'}</p>
            <IntakeForm
              kiosk
              config={lostConfig.data}
              staffReady={!!selected && remain !== null && remain > 0}
              staffName={selected?.name}
              onCancel={() => setLostOpen(false)}
              onDone={(it) => { invalidateLost(qc); toast({ title: `Logged as ${it.id}`, description: 'Thank you. A supervisor will follow up from the Lost & Found list.' }); setLostOpen(false); }}
            />
          </section>
        ) : tab === 'home' ? (
          <KioskHome
            pull={(tasks ?? []).filter((t) => t.status === 'to_pull').length}
            clean={(tasks ?? []).filter((t) => t.status === 'returned' || t.status === 'cleaned').length}
            onTab={(t) => { setTab(t); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
            onLost={() => setLostOpen(true)}
          />
        ) : tab === 'map' ? (
          <BagRoomMapView embedded onLink={onLink} initialSlot={mapSlot} />
        ) : tab === 'ai' ? (
          <RackedAiView embedded onLink={onLink} />
        ) : tab === 'tee' ? (
          <div data-testid="kiosk-tee-sheet">
            <p className="mb-3 text-sm font-semibold text-muted-foreground">Upload today's tee sheet as a standard CSV. Your name is recorded on the version.</p>
            <ImportFlow date={date} csvOnly onDone={() => { setTab('pull'); toast({ title: 'Tee sheet updated' }); }} />
          </div>
        ) : board.isLoading ? <ListSkeleton /> : board.isError ? <ErrorPanel error={board.error} onRetry={() => board.refetch()} /> : list.length === 0 ? (
          <EmptyState icon={<Tablet className="h-8 w-8" />} title={tab === 'pull' ? 'Nothing to pull' : 'Nothing to clean'} body="New tee times and returns appear here automatically." />
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3" data-testid="kiosk-batch-controls">
              <span className="mr-auto font-semibold">Batch actions</span>
              {(['to_pull', 'pulled', 'returned'] as const).filter(s => list.some(t => t.status === s && !t.cancelled)).map(s => (
                <Button key={s} variant="outline" onClick={() => setBatchIds(new Set(list.filter(t => t.status === s && !t.cancelled).map(t => t.id)))} data-testid={`button-kiosk-select-${s}`}>
                  Select {s === 'to_pull' ? 'waiting' : s} bags
                </Button>
              ))}
            </div>
            {batchIds.size > 0 && (
              <div className="sticky top-20 z-20 flex flex-wrap items-center gap-2 rounded-xl bg-primary p-3 text-primary-foreground" data-testid="kiosk-batch-bar">
                <span className="mr-auto font-semibold">{list.filter(t => batchIds.has(t.id)).length} selected</span>
                <Button variant="ghost" className="text-primary-foreground" onClick={() => setBatchIds(new Set())}>Clear</Button>
                {(['pulled', 'staged', 'cleaned'] as const).map(status => {
                  const from = status === 'pulled' ? 'to_pull' : status === 'staged' ? 'pulled' : 'returned';
                  const targets = list.filter(t => batchIds.has(t.id) && t.status === from && !t.cancelled);
                  if (!targets.length) return null;
                  return <Button key={status} variant="secondary" disabled={ops.pending || (!w.demo && (!selected || remain === null || remain <= 0))}
                    onClick={() => { ops.setStatus(targets, status); setBatchIds(new Set()); }} data-testid={`button-kiosk-bulk-${status}`}>
                    {status === 'staged' ? 'Stage' : `Mark ${status}`} ({targets.length})
                  </Button>;
                })}
              </div>
            )}
            {list.filter(t => !(t.cancelled && t.status === 'to_pull')).map((t, i) => <TaskCard key={t.id} task={t} index={i} big
              selected={batchIds.has(t.id)}
              onSelect={!t.cancelled && ['to_pull', 'pulled', 'returned'].includes(t.status) ? checked => setBatchIds(prior => {
                const next = new Set(prior); if (checked) next.add(t.id); else next.delete(t.id); return next;
              }) : undefined}
            />)}
            {tab === 'clean' && <p className="text-sm text-muted-foreground">Mark returns cleaned together. Confirm each bag's rack slot separately before racking.</p>}
          </div>
        )}
      </main>

      <Dialog open={!!checkIn} onOpenChange={(o) => !o && setCheckIn(null)}>
        <DialogContent className="max-w-md rounded-3xl" data-testid="dialog-check-in">
          <DialogHeader>
            <DialogTitle className="font-display text-3xl font-extrabold">{checkIn && checkIn !== 'pick' ? checkIn.name : 'Check in'}</DialogTitle>
            <DialogDescription>Your shift lasts up to 10 hours on this tablet.</DialogDescription>
          </DialogHeader>
          {checkIn === 'pick' ? (
            <div className="grid grid-cols-2 gap-2">
              {offShift.length === 0 && <p className="col-span-2 text-center text-muted-foreground">Everyone is already checked in.</p>}
              {offShift.map((s) => (
                <button key={s.id} type="button" onClick={() => setCheckIn(s)} className="min-h-16 rounded-2xl border-2 bg-card px-3 font-semibold" data-testid={`option-checkin-${s.id}`}>{s.name}</button>
              ))}
            </div>
          ) : checkIn ? (
            <>
              <PinPad value={pin} onChange={setPin} />
              <InlineError error={shift.error} />
              <Button size="lg" className="h-16 text-xl" disabled={(pin.length !== 4 && !w.demo) || shift.isPending} onClick={() => act({ action: 'check_in', staffId: checkIn.id, pin: pin || undefined }, `${checkIn.name} checked in`, () => { setCheckIn(null); setSelAt(Date.now()); })} data-testid="button-confirm-checkin">
                Start shift
              </Button>
              {checkIn.onShift && (
                <Button variant="outline" onClick={() => act({ action: 'check_out', staffId: checkIn.id, pin: pin || undefined }, 'Checked out', () => setCheckIn(null))}><LogOut /> Check out</Button>
              )}
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={exitOpen} onOpenChange={setExitOpen}>
        <DialogContent className="max-w-md rounded-3xl" data-testid="dialog-exit-kiosk">
          <DialogHeader>
            <DialogTitle className="font-display text-3xl font-extrabold">Supervisor exit</DialogTitle>
            <DialogDescription>Imports, the registry and settings need a supervisor. Exit kiosk mode with your PIN.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap gap-2">
            {supers.map((s) => (
              <button key={s.id} type="button" onClick={() => setExitStaff(s.id)} className={cn('min-h-12 rounded-xl border-2 px-4 font-semibold', exitStaff === s.id && 'border-primary bg-primary text-primary-foreground')} data-testid={`option-supervisor-${s.id}`}>{s.name}</button>
            ))}
          </div>
          <PinPad value={pin} onChange={setPin} />
          <InlineError error={shift.error} />
          <Button size="lg" className="h-16 text-xl" disabled={!exitStaff || (pin.length !== 4 && !w.demo) || shift.isPending} onClick={() => act({ action: 'kiosk_off', staffId: exitStaff, pin: pin || undefined }, 'Kiosk closed', () => { setExitOpen(false); nav('/overview'); })} data-testid="button-confirm-exit">
            Exit kiosk
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
