import { cloneElement, useEffect, useMemo, useState, type ReactElement } from 'react';
import { useSearch } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { useGetReports, getGetReportsQueryKey, useSaveReport, type Bag, type Report, type ReportInputType } from '@workspace/api-client-react';
import { Flag, Plus, CheckCircle2, MapPinOff, Droplets, UserRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { invalidateAll } from '@/lib/ops';
import { useRegional } from '@/hooks/use-regional';
import { EmptyState, ErrorPanel, InlineError, ListSkeleton, PageHeader, SlotTag } from '@/components/kit';
import { BagPicker } from '@/components/request-bag';
import { isSupervisor, useWorkspace } from '@/hooks/use-workspace';

export default function ReportsPage() {
  const { fmtStamp, prettyDate } = useRegional();
  const reports = useGetReports({ query: { queryKey: getGetReportsQueryKey(), refetchInterval: 15000 } });
  const save = useSaveReport();
  const qc = useQueryClient();
  const { toast } = useToast();
  const search = useSearch();
  const focusId = new URLSearchParams(search).get('report');
  const [tab, setTab] = useState<'open' | 'resolved'>(() => (new URLSearchParams(search).get('tab') === 'resolved' ? 'resolved' : 'open'));
  // Deep link /reports?report=ID opens the right tab and scrolls the report into view.
  useEffect(() => {
    if (!focusId || !reports.data) return;
    const r = reports.data.find((x) => x.id === focusId);
    if (!r) return;
    setTab(r.resolved ? 'resolved' : 'open');
    setType('all');
    const t = setTimeout(() => document.querySelector(`[data-testid="card-report-${CSS.escape(focusId)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 120);
    return () => clearTimeout(t);
  }, [focusId, reports.data]);
  const urlType = new URLSearchParams(search).get('type');
  const [type, setType] = useState<'all' | ReportInputType>(() => (urlType === 'misplaced' || urlType === 'cleaning' ? urlType : 'all'));
  // Category sublinks (/reports?type=misplaced|cleaning) switch the filter without remounting.
  useEffect(() => { if (!focusId) setType(urlType === 'misplaced' || urlType === 'cleaning' ? urlType : 'all'); }, [urlType, focusId]);
  const [creating, setCreating] = useState(false);

  const list = useMemo(
    () => (reports.data ?? []).filter((r) => (tab === 'open' ? !r.resolved : r.resolved)).filter((r) => type === 'all' || r.type === type).sort((a, b) => b.reportedAt.localeCompare(a.reportedAt)),
    [reports.data, tab, type],
  );

  const resolve = (r: Report) =>
    save.mutate({ data: { id: r.id, type: r.type, bagId: r.bagId, date: r.date, note: r.note, foundSlot: r.foundSlot || undefined, resolved: true } }, {
      onSuccess: () => toast({ title: 'Report resolved' }),
      onError: (e) => toast({ title: 'Could not resolve', description: (e as Error).message, variant: 'destructive' }),
      onSettled: () => invalidateAll(qc),
    });

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        kicker={type === 'misplaced' ? 'Bag Room' : 'Equipment & Reports'}
        title={type === 'misplaced' ? 'Storage issues' : type === 'cleaning' ? 'Cleaning complaints' : 'Reports'}
        description="Misplaced bags and cleaning complaints, linked to whoever last racked or cleaned the bag."
      >
        <Button onClick={() => { save.reset(); setCreating(true); }} data-testid="button-new-report"><Plus /> New report</Button>
      </PageHeader>
      <div className="mb-5 flex flex-wrap gap-2">
        {(['open', 'resolved'] as const).map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)} className={cn('min-h-12 rounded-xl border px-5 font-bold capitalize', tab === t ? 'border-primary bg-primary text-primary-foreground' : 'bg-card')} data-testid={`tab-${t}`}>
            {t} {t === 'open' && `(${(reports.data ?? []).filter((r) => !r.resolved).length})`}
          </button>
        ))}
        <span className="mx-1 w-px bg-border" />
        {(['all', 'misplaced', 'cleaning'] as const).map((t) => (
          <button key={t} type="button" onClick={() => setType(t)} className={cn('min-h-12 rounded-full border px-4 text-sm font-bold capitalize', type === t ? 'border-accent bg-accent text-accent-foreground' : 'bg-card')} data-testid={`filter-type-${t}`}>{t}</button>
        ))}
      </div>
      {reports.isLoading ? <ListSkeleton rows={4} /> : reports.isError ? <ErrorPanel error={reports.error} onRetry={() => reports.refetch()} /> : list.length === 0 ? (
        <EmptyState icon={<Flag className="h-8 w-8" />} title={tab === 'open' ? 'No open reports' : 'Nothing resolved yet'} body="Misplaced bags and cleaning complaints land here, linked to whoever last racked or cleaned the bag." />
      ) : (
        <div className="space-y-3">
          {list.map((r, i) => (
            <article key={r.id} className={cn('rise rounded-2xl border bg-card p-4 md:p-5', r.id === focusId && 'border-2 border-accent ring-4 ring-accent/20')} style={{ animationDelay: `${i * 30}ms` }} data-testid={`card-report-${r.id}`}>
              <div className="flex flex-wrap items-start gap-3">
                <div className={cn('flex h-12 w-12 items-center justify-center rounded-2xl', r.type === 'misplaced' ? 'bg-accent/15 text-accent' : 'bg-[hsl(199_60%_45%/0.15)] text-[hsl(199_65%_30%)]')}>
                  {r.type === 'misplaced' ? <MapPinOff className="h-6 w-6" /> : <Droplets className="h-6 w-6" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold uppercase tracking-[0.16em] text-muted-foreground">{r.type === 'misplaced' ? 'Misplaced bag' : 'Cleaning complaint'} &middot; {prettyDate(r.date)}</div>
                  <div className="font-display text-2xl font-bold">{r.name}</div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className="text-sm text-muted-foreground">Belongs in</span><SlotTag slot={r.slot} />
                    {r.foundSlot && <><span className="text-sm text-muted-foreground">found in</span><SlotTag slot={r.foundSlot} className="bg-accent text-accent-foreground" /></>}
                  </div>
                  {r.note && <p className="mt-2 text-base">{r.note}</p>}
                  <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
                    <span>Reported by {r.reportedBy} &middot; {fmtStamp(r.reportedAt)}</span>
                    {r.linkedStaff && <span className="flex items-center gap-1 font-semibold text-foreground"><UserRound className="h-4 w-4" /> Last {r.type === 'misplaced' ? 'racked' : 'cleaned'} by {r.linkedStaff} {r.linkedAt && `at ${fmtStamp(r.linkedAt)}`}</span>}
                  </div>
                </div>
                {!r.resolved ? (
                  <Button variant="secondary" disabled={save.isPending} onClick={() => resolve(r)} data-testid={`button-resolve-${r.id}`}><CheckCircle2 /> Resolve</Button>
                ) : (
                  <span className="flex min-h-12 items-center gap-1 rounded-xl bg-[hsl(172_45%_35%/0.12)] px-4 font-semibold text-[hsl(172_55%_22%)]"><CheckCircle2 className="h-4 w-4" /> Resolved</span>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
      <NewReport open={creating} onOpenChange={setCreating} />
    </div>
  );
}

/** Reusable report workflow: wraps the existing NewReport dialog with its own trigger. */
export function ReportDialog({ trigger, kiosk = false }: { trigger: ReactElement<{ onClick?: () => void }>; kiosk?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {cloneElement(trigger, { onClick: () => setOpen(true) })}
      <NewReport open={open} onOpenChange={setOpen} kiosk={kiosk} />
    </>
  );
}

function NewReport({ open, onOpenChange, kiosk = false }: { open: boolean; onOpenChange: (o: boolean) => void; kiosk?: boolean }) {
  const { todayISO } = useRegional();
  const { data: ws } = useWorkspace();
  const canLogComplaint = isSupervisor(ws?.role) && !ws?.kiosk && !kiosk;
  const staffReady = !ws?.kiosk || ws.demo || !!ws.selectedStaffId;
  const save = useSaveReport();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [type, setType] = useState<ReportInputType>('misplaced');
  const [bag, setBag] = useState<Bag | null>(null);
  const [date, setDate] = useState(todayISO());
  const [note, setNote] = useState('');
  const [found, setFound] = useState('');
  useEffect(() => { if (!canLogComplaint) setType('misplaced'); }, [canLogComplaint]);

  const reset = () => { setBag(null); setNote(''); setFound(''); save.reset(); };

  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) reset(); }}>
      <DialogContent className="max-h-[92dvh] max-w-lg overflow-y-auto rounded-3xl" data-testid="dialog-report">
        <DialogHeader>
          <DialogTitle className="font-display text-3xl font-extrabold">New report</DialogTitle>
          <DialogDescription>We link it to the last person who racked or cleaned this bag.</DialogDescription>
        </DialogHeader>
        {canLogComplaint ? <div className="grid grid-cols-2 gap-2">
          {(['misplaced', 'cleaning'] as const).map((t) => (
            <button key={t} type="button" onClick={() => setType(t)} className={cn('min-h-14 rounded-2xl border-2 font-bold', type === t ? 'border-primary bg-primary text-primary-foreground' : 'bg-card')} data-testid={`button-type-${t}`}>
              {t === 'misplaced' ? 'Misplaced bag' : 'Cleaning complaint'}
            </button>
          ))}
        </div> : <p className="text-sm text-muted-foreground">Report a misplaced bag. A supervisor can log cleaning complaints.</p>}
        {!staffReady && <p role="status" className="rounded-xl border border-amber-600/30 bg-amber-100/50 p-3 text-sm font-semibold text-foreground">Tap your on-shift name tile before filing this report.</p>}
        <BagPicker value={bag} onChange={setBag} />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5"><Label>Date</Label><Input type="date" className="h-12 text-base" value={date} onChange={(e) => setDate(e.target.value)} data-testid="input-report-date" /></div>
          {type === 'misplaced' && <div className="space-y-1.5"><Label>Found in slot</Label><Input className="h-12 font-mono text-lg" value={found} onChange={(e) => setFound(e.target.value)} data-testid="input-found-slot" /></div>}
        </div>
        <div className="space-y-1.5"><Label>Note</Label><Textarea className="text-base" placeholder={type === 'cleaning' ? 'Mud left on irons, towel not replaced' : 'Found two slots down'} value={note} onChange={(e) => setNote(e.target.value)} data-testid="input-report-note" /></div>
        <InlineError error={save.error} />
        <Button
          size="lg"
          disabled={!bag || !staffReady || save.isPending || (type === 'misplaced' && !found.trim())}
          onClick={() => bag && save.mutate({ data: { type, bagId: bag.id, date, note, foundSlot: type === 'misplaced' ? found.trim() : undefined } }, {
            onSuccess: () => { toast({ title: 'Report filed' }); onOpenChange(false); reset(); },
            onSettled: () => invalidateAll(qc),
          })}
          data-testid="button-submit-report"
        >
          {save.isPending ? 'Filing...' : 'File report'}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
