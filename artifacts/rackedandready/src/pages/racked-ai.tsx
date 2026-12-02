import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  useGetOperationalAlerts, getGetOperationalAlertsQueryKey, useGenerateBriefing, useAskRacked, useAcknowledgeAlert,
  useSaveIntelligencePreferences, type AssistantReply, type OperationalAlert,
} from '@workspace/api-client-react';
import { Radar, Sun, Send, CheckCheck, Clock, MapPin, Info, History, ListChecks, Timer, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState, ErrorPanel, InlineError, SlotTag } from '@/components/kit';
import { ActionLink, BlockSkeleton, DemoResetButton, Panel, SectionTitle, type LinkHandler } from '@/components/intel-kit';
import { useWorkspace, isSupervisor } from '@/hooks/use-workspace';
import { useToast } from '@/hooks/use-toast';
import { invalidateAll } from '@/lib/ops';
import { POLL_MS, PRIORITY_META } from '@/lib/intel';
import { useRegional } from '@/hooks/use-regional';
import { cn } from '@/lib/utils';

const SUGGESTED = [
  'Which bags need attention right now?',
  "What changed in this morning's tee sheet?",
  'Are any bags not ready for upcoming tee times?',
  'What operational issues are still unresolved?',
  'How many cleaning exceptions occurred this week?',
  'Which time window is expected to be busiest?',
  'How many lost items are currently unclaimed?',
  'Were any rangefinders found this week?',
  'Which lost items are awaiting pickup?',
  'How many lost items were returned this month?',
];

const TEE_RISK = new Set(['tee_risk', 'new_booking', 'time_change', 'cancellation']);

function ModeBadge({ reply }: { reply: AssistantReply }) {
  const { stamp } = useRegional();
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground" data-testid="text-reply-mode">
      <span className="rounded-full border px-2 py-0.5 font-bold uppercase tracking-wider">{reply.mode === 'rules' ? 'Rules-based' : reply.mode}</span>
      <span>Generated {stamp(reply.generatedAt)}</span>
      {reply.coverage && <span>&middot; {reply.coverage}</span>}
    </div>
  );
}

function Reply({ reply, onLink, testId }: { reply: AssistantReply; onLink?: LinkHandler; testId: string }) {
  return (
    <div className="rise" data-testid={testId}>
      <p className="whitespace-pre-line text-base leading-relaxed">{reply.answer}</p>
      {reply.facts.length > 0 && (
        <ul className="mt-3 space-y-1.5 border-l-4 border-[hsl(46_95%_58%)] pl-4">
          {reply.facts.map((f, i) => <li key={i} className="text-sm" data-testid={`text-fact-${i}`}>{f}</li>)}
        </ul>
      )}
      {reply.actions.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {reply.actions.map((a, i) => <ActionLink key={i} href={a.href} onLink={onLink} testId={`link-reply-action-${i}`}>{a.label}</ActionLink>)}
        </div>
      )}
      <ModeBadge reply={reply} />
    </div>
  );
}

function AlertCard({ a, onLink, i }: { a: OperationalAlert; onLink?: LinkHandler; i: number }) {
  const { stamp } = useRegional();
  const ack = useAcknowledgeAlert();
  const qc = useQueryClient();
  const p = PRIORITY_META[a.priority];
  return (
    <article className="rise relative overflow-hidden rounded-2xl border bg-background p-4 pl-5" style={{ animationDelay: `${i * 30}ms` }} data-testid={`card-alert-${a.id}`}>
      <span className={cn('absolute inset-y-0 left-0 w-1.5', p.bar)} />
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex flex-wrap items-center gap-2">
            <span className={cn('rounded-full border px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider', p.chip)} data-testid={`status-priority-${a.id}`}>
              {a.priority === 'critical' && <AlertTriangle className="mr-1 inline h-3 w-3" />}{p.label}
            </span>
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{a.category.replace(/_/g, ' ')}</span>
            {a.acknowledged && <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-[11px] font-bold" data-testid={`status-ack-${a.id}`}><CheckCheck className="h-3 w-3" /> Acknowledged, still open</span>}
          </div>
          <h3 className="font-display text-lg font-bold leading-tight">{a.title}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{a.explanation}</p>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            {a.name && <span className="font-semibold">{a.name}</span>}
            {a.eventAt && <span className="inline-flex items-center gap-1 text-muted-foreground"><Clock className="h-3.5 w-3.5" />{stamp(a.eventAt)}</span>}
          </div>
          <p className="mt-2 text-sm"><span className="font-bold">Next step:</span> {a.action}</p>
        </div>
        {a.slot && <SlotTag slot={a.slot} />}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {a.href && <ActionLink href={a.href} onLink={onLink} testId={`link-alert-open-${a.id}`}>Open workflow</ActionLink>}
        {a.mapHref && <ActionLink href={a.mapHref} onLink={onLink} testId={`link-alert-map-${a.id}`}><MapPin className="h-4 w-4" /> On map</ActionLink>}
        {!a.acknowledged && (
          <Button
            variant="ghost"
            className="min-h-11"
            disabled={ack.isPending}
            onClick={() => ack.mutate({ data: { id: a.id } }, { onSettled: () => qc.invalidateQueries({ queryKey: getGetOperationalAlertsQueryKey() }) })}
            data-testid={`button-ack-${a.id}`}
          >
            <CheckCheck /> Acknowledge
          </Button>
        )}
      </div>
      <InlineError error={ack.error} />
    </article>
  );
}

function Preferences({ current }: { current: number }) {
  const save = useSaveIntelligencePreferences();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [v, setV] = useState(String(current));
  const [dirty, setDirty] = useState(false);
  useEffect(() => { if (!dirty) setV(String(current)); }, [current, dirty]);
  const n = Number(v);
  const valid = Number.isInteger(n) && n >= 5 && n <= 120;
  return (
    <div className="flex flex-wrap items-end gap-2" data-testid="form-preferences">
      <label className="text-sm font-semibold">
        Warn this many minutes before tee time
        <Input type="number" min={5} max={120} value={v} onChange={(e) => { setV(e.target.value); setDirty(true); }} className="mt-1 h-11 w-28 font-mono" data-testid="input-warning-minutes" />
      </label>
      <Button
        disabled={!valid || save.isPending || n === current}
        onClick={() => save.mutate({ data: { warningMinutes: n } }, {
          onSuccess: () => { toast({ title: `Warning window set to ${n} minutes` }); setDirty(false); },
          onSettled: () => invalidateAll(qc),
        })}
        data-testid="button-save-warning"
      >
        Save
      </Button>
      {!valid && <span className="text-xs font-semibold text-destructive">Between 5 and 120 minutes</span>}
      <div className="w-full"><InlineError error={save.error} /></div>
    </div>
  );
}

export function RackedAiView({ onLink, embedded }: { onLink?: LinkHandler; embedded?: boolean }) {
  const { stamp } = useRegional();
  const { data: ws } = useWorkspace();
  const sup = isSupervisor(ws?.role);
  const board = useGetOperationalAlerts({ query: { queryKey: getGetOperationalAlertsQueryKey(), refetchInterval: POLL_MS } });
  const briefing = useGenerateBriefing();
  const ask = useAskRacked();
  const [q, setQ] = useState('');
  const [asked, setAsked] = useState('');

  const active = useMemo(() => [...(board.data?.active ?? [])].sort((a, b) => PRIORITY_META[a.priority].rank - PRIORITY_META[b.priority].rank || a.eventAt.localeCompare(b.eventAt)), [board.data]);
  const risks = active.filter((a) => TEE_RISK.has(a.category));
  const actions = useMemo(() => {
    const seen = new Set<string>();
    return active.filter((a) => { const k = `${a.action}|${a.href}`; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 8);
  }, [active]);

  const submit = (text: string) => {
    const t = text.trim().slice(0, 500);
    if (!t) return;
    setAsked(t);
    ask.mutate({ data: { question: t } });
  };

  return (
    <div className={cn('mx-auto max-w-7xl', embedded && 'max-w-none')}>
      <div className="rise mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="flex items-center gap-4">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary text-[hsl(46_95%_58%)] shadow-[3px_3px_0_hsl(9_78%_52%)]"><Radar className="h-8 w-8" /></div>
          <div>
            <h1 className="font-display text-4xl font-extrabold leading-none md:text-5xl" data-testid="text-page-title">Racked AI</h1>
            <p className="mt-1 text-base font-semibold text-muted-foreground" data-testid="text-tagline">Your intelligent backshop operations assistant.</p>
          </div>
        </div>
        {!embedded && <div className="flex flex-wrap gap-2"><DemoResetButton /></div>}
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.25fr_1fr]">
        <div className="space-y-5">
          <Panel testId="panel-briefing" className="dimple-bg">
            <SectionTitle kicker="Start of shift" title="Morning Operations Briefing" right={
              <Button onClick={() => briefing.mutate()} disabled={briefing.isPending} data-testid="button-generate-briefing">
                <Sun /> {briefing.isPending ? 'Reading the board' : briefing.data ? 'Refresh briefing' : 'Generate briefing'}
              </Button>
            } />
            {briefing.isPending && !briefing.data ? (
              <div className="space-y-2"><div className="h-4 w-3/4 animate-pulse rounded bg-muted" /><div className="h-4 w-2/3 animate-pulse rounded bg-muted" /><div className="h-4 w-1/2 animate-pulse rounded bg-muted" /></div>
            ) : briefing.isError ? (
              <ErrorPanel title="Briefing not generated" error={briefing.error} onRetry={() => briefing.mutate()} />
            ) : briefing.data ? (
              <Reply reply={briefing.data} onLink={onLink} testId="text-briefing" />
            ) : (
              <p className="text-muted-foreground">Summarizes today's demand, tee sheet changes, outstanding pulls, the busiest windows, storage incidents and cleaning exceptions from recorded data.</p>
            )}
          </Panel>

          <Panel testId="panel-alerts">
            <SectionTitle kicker="Live, updates every 5 seconds" title="Current Operational Alerts" right={board.data && <span className="font-mono text-sm font-bold" data-testid="text-alert-count">{active.length} open</span>} />
            {board.isLoading ? <div className="space-y-3"><BlockSkeleton h="h-32" /><BlockSkeleton h="h-32" /></div>
              : board.isError ? <ErrorPanel title="Alerts did not load" error={board.error} onRetry={() => board.refetch()} />
              : active.length === 0 ? <EmptyState icon={<CheckCheck className="h-8 w-8" />} title="All clear" body="No operational alerts right now. New tee times, moves and incidents appear here automatically." />
              : <div className="space-y-3">{active.map((a, i) => <AlertCard key={a.id} a={a} onLink={onLink} i={i} />)}</div>}
          </Panel>
        </div>

        <div className="space-y-5">
          <Panel testId="panel-ask" className="border-2 border-primary">
            <SectionTitle kicker="Read-only answers" title="Ask Racked AI" />
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); submit(q); }}>
              <Input value={q} maxLength={500} onChange={(e) => setQ(e.target.value)} placeholder="Ask about bags, tee times, incidents" className="h-12 text-base" data-testid="input-question" />
              <Button type="submit" size="lg" className="h-12" disabled={!q.trim() || ask.isPending} data-testid="button-ask"><Send /></Button>
            </form>
            <div className="mt-3 flex flex-wrap gap-2">
              {SUGGESTED.map((s, i) => (
                <button key={s} type="button" onClick={() => { setQ(s); submit(s); }} disabled={ask.isPending} className="min-h-10 rounded-full border bg-background px-3 text-left text-sm font-semibold hover:border-primary" data-testid={`button-suggested-${i}`}>{s}</button>
              ))}
            </div>
            {(ask.isPending || ask.data || ask.isError) && (
              <div className="mt-4 rounded-2xl bg-secondary/60 p-4">
                {asked && <div className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground" data-testid="text-asked">{asked}</div>}
                {ask.isPending ? <div className="space-y-2"><div className="h-4 w-3/4 animate-pulse rounded bg-muted" /><div className="h-4 w-1/2 animate-pulse rounded bg-muted" /></div>
                  : ask.isError ? <InlineError error={ask.error} />
                  : ask.data ? <Reply reply={ask.data} onLink={onLink} testId="text-answer" /> : null}
              </div>
            )}
          </Panel>

          <Panel testId="panel-tee-risks">
            <SectionTitle kicker="Next tee times" title="Upcoming Tee Time Risks" right={<Timer className="h-5 w-5 text-muted-foreground" />} />
            {board.isLoading ? <BlockSkeleton h="h-24" /> : risks.length === 0 ? <p className="text-sm text-muted-foreground">No bags at risk within the {board.data?.warningMinutes ?? 30} minute warning window.</p> : (
              <ul className="divide-y">
                {risks.map((a) => (
                  <li key={a.id} className="flex items-center gap-3 py-2.5" data-testid={`row-risk-${a.id}`}>
                    <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', PRIORITY_META[a.priority].bar)} />
                    <div className="min-w-0 flex-1"><div className="truncate font-semibold">{a.name || a.title}</div><div className="truncate text-xs text-muted-foreground">{PRIORITY_META[a.priority].label} &middot; {a.title}</div></div>
                    {a.slot && <span className="font-mono text-sm font-bold">{a.slot}</span>}
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel testId="panel-actions">
            <SectionTitle kicker="Do these next" title="Recommended Actions" right={<ListChecks className="h-5 w-5 text-muted-foreground" />} />
            {actions.length === 0 ? <p className="text-sm text-muted-foreground">Nothing recommended. Keep the pull list moving.</p> : (
              <ol className="space-y-2">
                {actions.map((a, i) => (
                  <li key={a.id} className="flex flex-wrap items-center gap-3 rounded-xl border bg-background p-3" data-testid={`row-action-${i}`}>
                    <span className="font-mono text-xs font-bold text-accent">{String(i + 1).padStart(2, '0')}</span>
                    <span className="min-w-0 flex-1 text-sm font-semibold">{a.action}</span>
                    {a.href && <ActionLink href={a.href} onLink={onLink} className="min-h-9" testId={`link-action-${i}`}>Go</ActionLink>}
                  </li>
                ))}
              </ol>
            )}
          </Panel>

          <Panel testId="panel-resolved">
            <SectionTitle kicker="Closed by the source workflow" title="Recently Resolved Alerts" right={<History className="h-5 w-5 text-muted-foreground" />} />
            {(board.data?.resolved ?? []).length === 0 ? <p className="text-sm text-muted-foreground">Nothing resolved recently.</p> : (
              <ul className="divide-y">
                {board.data!.resolved.map((a) => (
                  <li key={a.id} className="flex items-center gap-3 py-2.5 text-sm" data-testid={`row-resolved-${a.id}`}>
                    <CheckCheck className="h-4 w-4 shrink-0 text-[hsl(172_45%_32%)]" />
                    <span className="min-w-0 flex-1 truncate"><span className="font-semibold">{a.title}</span>{a.name && ` · ${a.name}`}</span>
                    <span className="text-xs text-muted-foreground">Resolved {stamp(a.resolvedAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel testId="panel-sources" className="bg-secondary/50">
            <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-accent"><Info className="h-4 w-4" /> Where this comes from</div>
            <p className="text-sm">Every alert, briefing and answer is computed by documented rules over your recorded tee sheets, bag statuses, cleaning records and reports. Racked AI never changes a bag, a tee time or a report. A missing status update is not proof a bag is missing.</p>
            {board.data && board.data.rules.length > 0 && (
              <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-muted-foreground">{board.data.rules.map((r, i) => <li key={i}>{r}</li>)}</ul>
            )}
            {board.data && <p className="mt-2 text-xs text-muted-foreground">Alerts generated {stamp(board.data.generatedAt)} &middot; warning window {board.data.warningMinutes} minutes</p>}
            {sup && !embedded && board.data && <div className="mt-4 border-t pt-4"><Preferences current={board.data.warningMinutes} /></div>}
          </Panel>
        </div>
      </div>
    </div>
  );
}

export default function RackedAiPage() {
  return <RackedAiView />;
}
