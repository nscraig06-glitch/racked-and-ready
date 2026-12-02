import { useMemo, useState, type ReactNode } from 'react';
import { useGetAnalytics, getGetAnalyticsQueryKey, type AnalyticsMetric, type AnalyticsPoint, type GetAnalyticsParams } from '@workspace/api-client-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Legend, CartesianGrid } from 'recharts';
import { BarChart3, Download, Printer, Lightbulb, BookOpen, ShieldCheck, Lock, ArrowUp, ArrowDown, Minus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState, ErrorPanel, PageHeader } from '@/components/kit';
import { BlockSkeleton, DemoResetButton, Panel, SectionTitle } from '@/components/intel-kit';
import { useWorkspace, isSupervisor } from '@/hooks/use-workspace';
import { LostFoundAnalytics } from '@/components/lost-found-kit';
import { shiftDate } from '@/lib/ops';
import { POLL_MS } from '@/lib/intel';
import { useRegional } from '@/hooks/use-regional';
import { cn } from '@/lib/utils';

type Preset = 'today' | '7d' | '30d' | 'custom';
const CATEGORIES = [
  { v: '', l: 'All operations' },
  { v: 'operations', l: 'Bag operations' },
  { v: 'cleaning', l: 'Cleaning' },
  { v: 'incidents', l: 'Incidents' },
  { v: 'imports', l: 'Tee sheet changes' },
  { v: 'workload', l: 'Pull workload' },
];

const C = {
  navy: 'hsl(var(--chart-1))',
  flag: 'hsl(var(--chart-2))',
  tee: 'hsl(var(--chart-3))',
  fairway: 'hsl(var(--chart-4))',
  plum: 'hsl(var(--chart-5))',
  sand: 'hsl(38 30% 70%)',
};

type Series = { key: keyof AnalyticsPoint; name: string; color: string };

function fmt(v: number | null | undefined, unit: string) {
  if (v === null || v === undefined) return 'Not recorded';
  const n = Number.isInteger(v) ? v.toLocaleString() : v.toFixed(1);
  return unit === '%' ? `${n}%` : unit && unit !== 'count' ? `${n} ${unit}` : n;
}

function MetricCard({ m, i }: { m: AnalyticsMetric; i: number }) {
  const has = m.value !== null;
  const prev = m.previous;
  const comparable = has && prev !== null && prev !== undefined;
  const delta = comparable ? (m.value as number) - (prev as number) : 0;
  return (
    <div className="rise flex flex-col justify-between rounded-2xl border bg-card p-4" style={{ animationDelay: `${i * 25}ms` }} data-testid={`metric-${m.key}`}>
      <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">{m.label}</div>
      <div className={cn('mt-1 font-display font-extrabold tabular-nums', has ? 'text-3xl' : 'text-lg text-muted-foreground')}>{fmt(m.value, m.unit)}</div>
      <div className="mt-2 min-h-5 text-xs font-semibold">
        {comparable ? (
          <span className="inline-flex items-center gap-1 text-muted-foreground" data-testid={`compare-${m.key}`}>
            {delta > 0 ? <ArrowUp className="h-3.5 w-3.5" /> : delta < 0 ? <ArrowDown className="h-3.5 w-3.5" /> : <Minus className="h-3.5 w-3.5" />}
            {delta > 0 ? '+' : ''}{Number.isInteger(delta) ? delta : delta.toFixed(1)} vs previous ({fmt(prev, m.unit)})
          </span>
        ) : m.note ? <span className="text-muted-foreground">{m.note}</span> : null}
      </div>
    </div>
  );
}

function ChartCard({ title, kicker, data, series, stacked, empty, testId, xKey = 'label', footer, percentage }: { percentage?: boolean; footer?: ReactNode; title: string; kicker: string; data: AnalyticsPoint[]; series: Series[]; stacked?: boolean; empty: string; testId: string; xKey?: string }) {
  const { prettyDate, fmtTime } = useRegional();
  const label = (value: unknown) => {
    const text = String(value);
    return /^\d{4}-\d{2}-\d{2}$/.test(text) ? prettyDate(text) : /^\d{2}:\d{2}$/.test(text) ? fmtTime(text) : text;
  };
  const known = (v: unknown): v is number => typeof v === 'number';
  const total = data.reduce((s, p) => s + series.reduce((a, se) => a + (known(p[se.key]) ? (p[se.key] as number) : 0), 0), 0);
  const missing = data.filter((p) => series.every((se) => !known(p[se.key]))).map((p) => p.label);
  const anyKnown = data.some((p) => series.some((se) => known(p[se.key])));
  return (
    <Panel testId={testId} className="break-inside-avoid">
      <SectionTitle kicker={kicker} title={title} right={<span className="font-mono text-xs font-bold text-muted-foreground">{anyKnown ? percentage ? '% of recorded racks' : `${total.toLocaleString()} recorded` : 'Not recorded'}</span>} />
      {missing.length > 0 && anyKnown && (
        <p className="mb-2 rounded-xl border border-dashed border-[hsl(46_80%_45%)] bg-[hsl(46_95%_58%/0.15)] px-3 py-1.5 text-xs font-semibold" data-testid={`text-gaps-${testId}`}>
          No recorded evidence for {missing.length} of {data.length} periods ({missing.slice(0, 4).map(label).join(', ')}{missing.length > 4 ? '...' : ''}). Gaps are left blank, not drawn as zero.
        </p>
      )}
      {data.length === 0 || !anyKnown ? (
        <div className="dimple-bg flex h-56 items-center justify-center rounded-2xl border-2 border-dashed px-6 text-center text-sm font-semibold text-muted-foreground">{data.length > 0 ? 'History for this range predates recorded evidence, so no values are shown.' : empty}</div>
      ) : total === 0 ? (
        <div className="dimple-bg flex h-56 items-center justify-center rounded-2xl border-2 border-dashed px-6 text-center text-sm font-semibold text-muted-foreground">{empty}</div>
      ) : (
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
              <XAxis dataKey={xKey} tickFormatter={label} tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} tickLine={false} axisLine={false} interval="preserveStartEnd" />
              <YAxis allowDecimals={false} domain={percentage ? [0, 100] : undefined} unit={percentage ? '%' : undefined} tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} tickLine={false} axisLine={false} />
              <Tooltip
                labelFormatter={label}
                cursor={{ fill: 'hsl(var(--muted))' }}
                contentStyle={{ borderRadius: 12, border: '1px solid hsl(var(--border))', background: 'hsl(var(--card))', fontFamily: 'var(--app-font-sans)' }}
                formatter={function (v: unknown, n: string) { return [typeof v === 'number' ? `${v.toLocaleString(undefined, { maximumFractionDigits: 1 })}${percentage ? '%' : ''}` : 'Not recorded', n]; }}
              />
              {series.length > 1 && <Legend iconType="circle" wrapperStyle={{ fontSize: 12, fontWeight: 600 }} />}
              {series.map((s, i) => (
                <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color} stackId={stacked ? 'a' : undefined} radius={stacked ? (i === series.length - 1 ? [4, 4, 0, 0] : 0) : [4, 4, 0, 0]} maxBarSize={28} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
      {footer}
    </Panel>
  );
}

function complianceRate(p: AnalyticsPoint): number | null {
  if (p.compliant === null || p.overrides === null || p.unverified === null) return null;
  const d = p.compliant + p.overrides + p.unverified;
  return d === 0 || p.unverified > 0 ? null : ((p.compliant + p.overrides) / d) * 100;
}

function ComplianceStrip({ data }: { data: AnalyticsPoint[] }) {
  const { prettyDate } = useRegional();
  if (data.length === 0) return null;
  return (
    <div className="mt-3 flex gap-1 overflow-x-auto pb-1" data-testid="strip-compliance">
      {data.map((p) => {
        const r = complianceRate(p);
        return (
          <div key={p.label} className={cn('min-w-14 rounded-lg border px-1.5 py-1 text-center', r === null && 'border-dashed bg-muted/40')} title={r === null ? 'Not recorded or no racking' : undefined}>
            <div className="truncate text-[10px] font-semibold text-muted-foreground">{prettyDate(p.label)}</div>
            <div className="font-mono text-xs font-bold">{r === null ? 'n/a' : `${r.toFixed(0)}%`}</div>
            <div className="text-[10px] text-muted-foreground">{p.compliant ?? '—'} cleaned · {p.overrides ?? '—'} overrides · {p.unverified ?? '—'} unverified</div>
          </div>
        );
      })}
    </div>
  );
}

function Seg({ active, onClick, children, testId }: { active: boolean; onClick: () => void; children: ReactNode; testId: string }) {
  return (
    <button type="button" onClick={onClick} className={cn('min-h-11 rounded-xl px-4 text-sm font-bold', active ? 'bg-primary text-primary-foreground' : 'hover:bg-secondary')} data-testid={testId}>{children}</button>
  );
}

export default function AnalyticsPage() {
  const { todayISO, prettyDate, stamp, instantDate } = useRegional();
  const { data: ws } = useWorkspace();
  const allowed = isSupervisor(ws?.role);
  const today = todayISO();
  const [preset, setPreset] = useState<Preset>('7d');
  const [from, setFrom] = useState(shiftDate(today, -6));
  const [to, setTo] = useState(today);
  const [category, setCategory] = useState('');
  const [staffId, setStaffId] = useState('');
  const [printMode, setPrintMode] = useState(false);

  const params = useMemo<GetAnalyticsParams>(() => {
    const range = preset === 'today' ? { from: today, to: today } : preset === '7d' ? { from: shiftDate(today, -6), to: today } : preset === '30d' ? { from: shiftDate(today, -29), to: today } : { from, to };
    const p: GetAnalyticsParams = { ...range };
    if (category) p.category = category;
    if (staffId) p.staffId = staffId;
    return p;
  }, [preset, from, to, category, staffId, today]);

  const report = useGetAnalytics(params, { query: { queryKey: getGetAnalyticsQueryKey(params), refetchInterval: POLL_MS, enabled: allowed } });
  const exportHref = `/api/analytics/export?${new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]).toString()}`;

  if (!allowed)
    return (
      <EmptyState icon={<Lock className="h-8 w-8" />} title="Supervisors only" body="Club analytics, staff breakdowns and exports are limited to supervisors and admins. Ask your supervisor for today's numbers." />
    );

  const r = report.data;
  const show = (cat: string) => !category || category === cat;

  return (
    <div className={cn('mx-auto max-w-7xl', printMode && 'max-w-4xl')}>
      <PageHeader kicker="Club analytics" title="How the backshop ran">
        <DemoResetButton />
        <Button variant="outline" onClick={() => setPrintMode((p) => !p)} className="print:hidden" data-testid="button-print-mode">
          <Printer /> {printMode ? 'Exit print view' : 'Print view'}
        </Button>
        {printMode && <Button onClick={() => window.print()} className="print:hidden" data-testid="button-print">Print</Button>}
        <a href={exportHref} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground print:hidden" data-testid="link-export-csv">
          <Download className="h-4 w-4" /> Export CSV
        </a>
      </PageHeader>

      <div className={cn('rise mb-6 flex flex-col gap-3 rounded-3xl border bg-card p-3 lg:flex-row lg:items-center', printMode && 'hidden')} data-testid="analytics-filters">
        <div className="flex flex-wrap gap-1 rounded-2xl bg-muted/60 p-1">
          <Seg active={preset === 'today'} onClick={() => setPreset('today')} testId="filter-today">Today</Seg>
          <Seg active={preset === '7d'} onClick={() => setPreset('7d')} testId="filter-7d">Last 7 days</Seg>
          <Seg active={preset === '30d'} onClick={() => setPreset('30d')} testId="filter-30d">Last 30 days</Seg>
          <Seg active={preset === 'custom'} onClick={() => setPreset('custom')} testId="filter-custom">Custom</Seg>
        </div>
        {preset === 'custom' && (
          <div className="flex items-center gap-2">
            <Input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} className="h-11 w-40" data-testid="input-from" />
            <span className="text-sm text-muted-foreground">to</span>
            <Input type="date" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} className="h-11 w-40" data-testid="input-to" />
          </div>
        )}
        <div className="flex flex-1 flex-wrap gap-2 lg:justify-end">
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="h-11 rounded-xl border bg-background px-3 text-sm font-semibold" data-testid="select-category">
            {CATEGORIES.map((c) => <option key={c.v} value={c.v}>{c.l}</option>)}
          </select>
          <select value={staffId} onChange={(e) => setStaffId(e.target.value)} className="h-11 rounded-xl border bg-background px-3 text-sm font-semibold" data-testid="select-staff">
            <option value="">All staff</option>
            {(r?.staff ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
      </div>

      {report.isLoading ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">{Array.from({ length: 10 }).map((_, i) => <BlockSkeleton key={i} h="h-28" />)}</div>
          <div className="grid gap-4 lg:grid-cols-2"><BlockSkeleton h="h-80" /><BlockSkeleton h="h-80" /></div>
        </div>
      ) : report.isError || !r ? (
        <ErrorPanel title="Analytics did not load" error={report.error} onRetry={() => report.refetch()} />
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground" data-testid="text-analytics-meta">
            <span className="font-semibold text-foreground">{prettyDate(r.from)}{r.from !== r.to && ` to ${prettyDate(r.to)}`}</span>
            <span>Generated {stamp(r.generatedAt)}</span>
            <span>{CATEGORIES.find(c => c.v === category)?.l || 'All operations'} · {r.staff.find(s => s.id === staffId)?.name || 'All staff'}</span>
            <span>{r.collectionSince ? `Collecting since ${prettyDate(instantDate(r.collectionSince))}` : 'Evidence collection: Not started'}</span>
            {!r.complete && <span className="rounded-full border border-[hsl(46_80%_45%)] bg-[hsl(46_95%_58%/0.3)] px-2.5 py-0.5 text-xs font-bold text-primary" data-testid="badge-partial">Partial history</span>}
          </div>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5" data-testid="grid-metrics">
            {r.metrics.map((m, i) => <MetricCard key={m.key} m={m} i={i} />)}
          </div>

          <LostFoundAnalytics from={r.from} to={r.to} />

          <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
            <Panel testId="panel-insights" className="bg-primary text-primary-foreground">
              <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-[hsl(46_95%_58%)]"><Lightbulb className="h-4 w-4" /> Operations insights</div>
              {r.insights.length === 0 ? <p className="text-primary-foreground/70">Not enough recorded activity in this range to draw conclusions.</p> : (
                <ul className="space-y-2.5">
                  {r.insights.map((t, i) => (
                    <li key={i} className="flex gap-3 text-base leading-snug" data-testid={`text-insight-${i}`}>
                      <span className="mt-1 font-mono text-xs font-bold text-[hsl(46_95%_58%)]">{String(i + 1).padStart(2, '0')}</span>{t}
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
            <Panel testId="panel-coverage">
              <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-accent"><ShieldCheck className="h-4 w-4" /> Data coverage</div>
              <p className="text-sm leading-relaxed">{r.coverage}</p>
              <p className="mt-3 text-xs text-muted-foreground">Comparisons to the previous equivalent period appear only where both periods have recorded evidence. Missing history is shown as not recorded, never as zero.</p>
            </Panel>
          </div>

          <div className={cn('grid gap-4', printMode ? 'grid-cols-1' : 'lg:grid-cols-2')}>
            {show('operations') && (
              <ChartCard testId="chart-stages" kicker="Bag stage timeline" title="Pulled through racked" data={r.timeline} empty="No stage changes were recorded in this range."
                series={[{ key: 'pulled', name: 'Pulled', color: C.navy }, { key: 'staged', name: 'Staged', color: C.tee }, { key: 'returned', name: 'Returned', color: C.plum }, { key: 'cleaned', name: 'Cleaned', color: C.flag }, { key: 'racked', name: 'Racked', color: C.fairway }]} />
            )}
            {show('cleaning') && (
              <ChartCard testId="chart-cleaning" kicker="Cleaning compliance" title="Documented before racking" stacked percentage data={r.timeline.map(p => {
                const rate = complianceRate(p);
                const total = (p.compliant ?? 0) + (p.overrides ?? 0);
                return { ...p, compliant: rate === null ? null : (p.compliant! / total) * 100,
                  overrides: rate === null ? null : (p.overrides! / total) * 100 };
              })} empty="No verifiable racking compliance percentage in this range." footer={<ComplianceStrip data={r.timeline} />}
                series={[{ key: 'compliant', name: 'Cleaning recorded', color: C.fairway }, { key: 'overrides', name: 'Authorized override', color: C.tee }]} />
            )}
            {show('incidents') && (
              <ChartCard testId="chart-incidents" kicker="Operational incidents" title="Misplaced bags and complaints" data={r.timeline} empty="No incidents were reported in this range."
                series={[{ key: 'misplaced', name: 'Misplaced bags', color: C.flag }, { key: 'complaints', name: 'Cleaning complaints', color: C.plum }, { key: 'openIncidents', name: 'Unresolved at day end / now', color: C.navy }]} />
            )}
            {show('imports') && (
              <ChartCard testId="chart-tee-changes" kicker="Tee sheet changes" title="Additions, moves, cancellations" data={r.timeline} empty="No tee sheet changes were imported in this range."
                series={[{ key: 'added', name: 'Added', color: C.fairway }, { key: 'moved', name: 'Moved', color: C.tee }, { key: 'cancelled', name: 'Cancelled', color: C.flag }]} />
            )}
            {show('workload') && (
              <ChartCard testId="chart-workload" kicker="Upcoming pull workload" title="Bags due by time window" data={r.workload} empty="No upcoming tee times are scheduled."
                series={[{ key: 'demand', name: 'Bags due', color: C.navy }]} />
            )}
          </div>

          <Panel testId="panel-definitions" className="break-inside-avoid">
            <SectionTitle kicker="Definitions" title="What each number means" right={<BookOpen className="h-5 w-5 text-muted-foreground" />} />
            <dl className="grid gap-x-8 gap-y-4 md:grid-cols-2">
              {r.metrics.map((m) => (
                <div key={m.key} className="border-t pt-3" data-testid={`definition-${m.key}`}>
                  <dt className="font-semibold">{m.label}</dt>
                  <dd className="text-sm text-muted-foreground">{m.definition}{m.note && <span className="mt-1 block text-xs italic">{m.note}</span>}</dd>
                </div>
              ))}
              <div className="border-t pt-3">
                <dt className="font-semibold">Cleaning compliance</dt>
                <dd className="text-sm text-muted-foreground">A rack event counts as compliant when a cleaning was documented, or a supervisor override was recorded, in the same operation cycle. It reflects records, not inspected cleaning quality.</dd>
              </div>
            </dl>
          </Panel>
        </div>
      )}
      {!report.isLoading && r && r.metrics.length === 0 && (
        <EmptyState icon={<BarChart3 className="h-8 w-8" />} title="No metrics yet" body="Analytics fill in as the backshop records pulls, cleaning and incidents." />
      )}
    </div>
  );
}
