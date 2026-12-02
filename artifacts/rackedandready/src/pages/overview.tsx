import type { ReactNode } from 'react';
import { Link } from 'wouter';
import { useGetOverview, getGetOverviewQueryKey, type OperationalAlert, type AnalyticsMetric } from '@workspace/api-client-react';
import { ClipboardList, Sparkles, Map as MapIcon, PackageSearch, Flag, Send, ArrowRight, Radar, BarChart3, Users, CircleAlert, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useRegional } from '@/hooks/use-regional';
import { PRIORITY_META, safeHref } from '@/lib/intel';
import { ErrorPanel, PageHeader } from '@/components/kit';
import { BlockSkeleton } from '@/components/intel-kit';
import { RequestBagDialog } from '@/components/request-bag';
import { ReportDialog } from '@/pages/reports';

function greeting(minutes: number) {
  const h = Math.floor(minutes / 60);
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

function SafeLink({ href, className, children, testId }: { href: string; className?: string; children: ReactNode; testId?: string }) {
  const safe = safeHref(href);
  if (!safe) return <span className={className} data-testid={testId}>{children}</span>;
  return <Link href={safe} className={className} data-testid={testId}>{children}</Link>;
}

function Kpi({ label, value, href, hint, tone }: { label: string; value: number; href: string; hint: string; tone?: string }) {
  return (
    <Link href={href} className="group flex flex-col justify-between gap-2 bg-card px-4 py-4 transition-colors hover:bg-secondary/50 md:px-5" data-testid={`kpi-${label.toLowerCase().replace(/\s+/g, '-')}`}>
      <span className="text-sm font-medium text-muted-foreground">{label}</span>
      <span className={cn('font-display text-4xl font-bold tabular-nums leading-none', tone)}>{value}</span>
      <span className="flex items-center gap-1 text-xs text-muted-foreground group-hover:text-foreground">{hint} <ArrowRight className="h-3 w-3" /></span>
    </Link>
  );
}

function AlertRow({ a }: { a: OperationalAlert }) {
  const meta = PRIORITY_META[a.priority];
  return (
    <li className="flex gap-3 py-3" data-testid={`overview-alert-${a.id}`}>
      <span className={cn('mt-1 w-1 shrink-0 self-stretch rounded-full', meta.bar)} aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn('rounded-md border px-1.5 py-0.5 text-[11px] font-semibold', meta.chip)}>{meta.label}</span>
          <span className="font-semibold">{a.title}</span>
        </div>
        <p className="mt-0.5 text-sm text-muted-foreground">{a.explanation}</p>
        <div className="mt-1.5 flex flex-wrap gap-3 text-sm">
          {a.href && <SafeLink href={a.href} className="font-semibold text-primary underline-offset-4 hover:underline" testId={`link-alert-action-${a.id}`}>{a.action || 'Open'}</SafeLink>}
          {a.mapHref && <SafeLink href={a.mapHref} className="text-muted-foreground underline-offset-4 hover:underline" testId={`link-alert-map-${a.id}`}>Show on map{a.slot ? ` (${a.slot})` : ''}</SafeLink>}
        </div>
      </div>
    </li>
  );
}

function MetricRow({ m }: { m: AnalyticsMetric }) {
  const has = m.value !== null && m.value !== undefined;
  return (
    <div className="flex items-baseline justify-between gap-3 border-b py-2.5 last:border-0" data-testid={`metric-${m.key}`} title={m.definition}>
      <div className="min-w-0">
        <div className="text-sm font-medium">{m.label}</div>
        {(!has || m.note) && <div className="text-xs text-muted-foreground">{has ? m.note : m.note || 'Not enough recorded evidence yet'}</div>}
      </div>
      <div className="text-right">
        <div className={cn('font-mono text-lg font-semibold tabular-nums', !has && 'text-muted-foreground')}>{has ? `${m.value}${m.unit === '%' ? '%' : m.unit ? ` ${m.unit}` : ''}` : 'Unavailable'}</div>
        {has && m.previous !== null && m.previous !== undefined && <div className="text-xs text-muted-foreground">prev {m.previous}{m.unit === '%' ? '%' : ''}</div>}
      </div>
    </div>
  );
}

function QuickAction({ icon: Icon, label, href, testId }: { icon: typeof ClipboardList; label: string; href: string; testId: string }) {
  return (
    <Link href={href} className="flex min-h-12 items-center gap-3 rounded-xl border bg-card px-3 text-sm font-semibold transition-colors hover:border-primary/40 hover:bg-secondary/40" data-testid={testId}>
      <Icon className="h-4 w-4 text-muted-foreground" /> {label}
    </Link>
  );
}

export default function OverviewPage() {
  const { fmtStamp, fmtTime, prettyDate, nowMinutes } = useRegional();
  const ov = useGetOverview({ query: { queryKey: getGetOverviewQueryKey(), refetchInterval: 15000 } });

  if (ov.isLoading)
    return (
      <div className="mx-auto max-w-6xl space-y-5" data-testid="overview-loading">
        <BlockSkeleton h="h-24" />
        <BlockSkeleton h="h-32" />
        <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]"><BlockSkeleton h="h-72" /><BlockSkeleton h="h-72" /></div>
      </div>
    );
  if (ov.isError || !ov.data)
    return <div className="mx-auto max-w-3xl"><ErrorPanel title="Could not load today's overview" error={ov.error} onRetry={() => ov.refetch()} /></div>;

  const d = ov.data;
  const s = d.stats;
  const b = d.briefing;
  const mgmt = d.management;

  return (
    <div className="mx-auto max-w-6xl space-y-6" data-testid="page-overview">
      <PageHeader
        kicker={`${d.clubName} · ${prettyDate(d.date)}`}
        title={`${greeting(nowMinutes())}. Here is today's backshop.`}
        description={<span className="text-sm">Updated {fmtStamp(d.generatedAt)}. Refreshes every 15 seconds.</span>}
      >
        <RequestBagDialog date={d.date} trigger={<Button data-testid="button-overview-request"><Send /> Request a bag</Button>} />
        <ReportDialog trigger={<Button variant="outline" data-testid="button-overview-report"><Flag /> Report an issue</Button>} />
      </PageHeader>

      <section aria-label="Today's numbers" className="rise grid grid-cols-2 gap-px overflow-hidden rounded-2xl border bg-border sm:grid-cols-3 lg:grid-cols-6">
        <Kpi label="To pull" value={s.toPull} href="/pull-list" hint="Pull list" tone={s.toPull > 0 ? 'text-accent' : undefined} />
        <Kpi label="Pulled" value={s.pulled} href="/pull-list" hint="Awaiting staging" />
        <Kpi label="Awaiting cleaning" value={s.awaitingCleaning} href="/cleaning" hint="Clean & rack" />
        <Kpi label="Racked" value={s.racked} href="/cleaning" hint="Today's task state" />
        <Kpi label="Upcoming tee times" value={s.upcomingTeeTimes} href="/tee-sheet" hint="Tee sheet" />
        <Kpi label="Open issues" value={s.openIssues} href="/reports" hint="Reports" tone={s.openIssues > 0 ? 'text-destructive' : undefined} />
      </section>

      <div className="grid gap-6 lg:grid-cols-[1.45fr_1fr]">
        <div className="space-y-6">
          <section className="rise rounded-2xl border bg-card" data-testid="overview-briefing">
            <div className="flex items-center justify-between gap-3 border-b px-5 py-3.5">
              <h2 className="flex items-center gap-2 font-display text-lg font-bold"><Radar className="h-4 w-4 text-accent" /> What needs attention</h2>
              <Link href="/racked-ai" className="text-sm font-semibold text-primary underline-offset-4 hover:underline" data-testid="link-open-racked-ai">Open Racked AI</Link>
            </div>
            <div className="px-5 py-4">
              <p className="text-base leading-relaxed" data-testid="text-briefing-answer">{b.answer}</p>
              {b.facts.length > 0 && (
                <ul className="mt-3 space-y-1.5">
                  {b.facts.map((f, i) => (
                    <li key={i} className="flex gap-2 text-sm text-muted-foreground"><span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-muted-foreground" />{f}</li>
                  ))}
                </ul>
              )}
              {b.actions.length > 0 && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {b.actions.map((a, i) => (
                    <SafeLink key={i} href={a.href} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border px-3 text-sm font-semibold hover:bg-secondary/50" testId={`link-briefing-action-${i}`}>
                      {a.label} <ArrowRight className="h-3.5 w-3.5" />
                    </SafeLink>
                  ))}
                </div>
              )}
              <p className="mt-4 text-xs text-muted-foreground">Rules-based briefing from today's records. {b.coverage}</p>
            </div>
            <div className="border-t px-5">
              {d.alerts.length === 0 ? (
                <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground" data-testid="overview-no-alerts"><CheckCircle2 className="h-4 w-4 text-[hsl(172_45%_32%)]" /> No active alerts right now.</div>
              ) : (
                <ul className="divide-y">{d.alerts.map((a) => <AlertRow key={a.id} a={a} />)}</ul>
              )}
            </div>
          </section>

          <section className="rise rounded-2xl border bg-card" data-testid="overview-upcoming">
            <div className="flex items-center justify-between gap-3 border-b px-5 py-3.5">
              <h2 className="font-display text-lg font-bold">Upcoming tee times</h2>
              <Link href="/pull-list" className="text-sm font-semibold text-primary underline-offset-4 hover:underline" data-testid="link-upcoming-pull-list">Open pull list</Link>
            </div>
            {d.upcoming.length === 0 ? (
              <p className="px-5 py-6 text-sm text-muted-foreground" data-testid="overview-no-upcoming">No upcoming tee times left today. Imports from the tee sheet appear here.</p>
            ) : (
              <ol className="px-5 py-2">
                {d.upcoming.map((u, i) => (
                  <li key={`${u.teeTime}-${i}`} className="relative grid grid-cols-[4.5rem_1fr_auto] items-center gap-3 py-2.5" data-testid={`row-upcoming-${i}`}>
                    <span className="font-mono text-base font-semibold tabular-nums">{fmtTime(u.teeTime)}</span>
                    <div className="min-w-0 text-sm">
                      <span className="font-medium">{u.players} player{u.players === 1 ? '' : 's'}</span>
                      <span className="text-muted-foreground"> · {u.storedBags} registered bag{u.storedBags === 1 ? '' : 's'}{u.guestPlayers > 0 && ` · ${u.guestPlayers} guest${u.guestPlayers === 1 ? '' : 's'}`}</span>
                    </div>
                    <SafeLink href={u.href} className={cn('inline-flex min-h-9 items-center rounded-lg px-2.5 text-xs font-semibold', u.pendingBags > 0 ? 'bg-accent/12 text-[hsl(9_70%_36%)] hover:bg-accent/20' : 'bg-[hsl(172_45%_32%/0.12)] text-[hsl(172_55%_22%)]')} testId={`link-upcoming-${i}`}>
                      {u.pendingBags > 0 ? `${u.pendingBags} to pull` : 'No pending pulls'}
                    </SafeLink>
                  </li>
                ))}
              </ol>
            )}
            {d.upcomingTotal > d.upcoming.length && <div className="border-t px-5 py-2.5 text-xs text-muted-foreground">Showing next {d.upcoming.length} of {d.upcomingTotal} tee times.</div>}
          </section>
        </div>

        <div className="space-y-6">
          <section className="rise" data-testid="overview-quick-actions">
            <h2 className="mb-3 font-display text-lg font-bold">Go to</h2>
            <div className="grid grid-cols-2 gap-2">
              <QuickAction icon={ClipboardList} label="Pull list" href="/pull-list" testId="quick-pull-list" />
              <QuickAction icon={Sparkles} label="Clean & rack" href="/cleaning" testId="quick-cleaning" />
              <QuickAction icon={MapIcon} label="Find a bag" href="/bag-room-map" testId="quick-find-bag" />
              <QuickAction icon={PackageSearch} label="Lost & Found" href="/lost-found" testId="quick-lost-found" />
            </div>
          </section>

          {mgmt && (
            <section className="rise rounded-2xl border bg-card" data-testid="overview-management">
              <div className="flex items-center justify-between gap-3 border-b px-5 py-3.5">
                <h2 className="flex items-center gap-2 font-display text-lg font-bold"><Users className="h-4 w-4 text-muted-foreground" /> Management snapshot</h2>
                <Link href="/analytics" className="inline-flex items-center gap-1 text-sm font-semibold text-primary underline-offset-4 hover:underline" data-testid="link-open-analytics"><BarChart3 className="h-3.5 w-3.5" /> Analytics</Link>
              </div>
              <div className="px-5 py-3">
                <Link href="/reports" className="mb-2 flex items-center justify-between rounded-lg bg-secondary/50 px-3 py-2.5 hover:bg-secondary" data-testid="link-open-incidents">
                  <span className="text-sm font-medium">Open incidents</span>
                  <span className={cn('font-mono text-lg font-semibold', mgmt.openIncidents > 0 && 'text-destructive')}>{mgmt.openIncidents}</span>
                </Link>
                {mgmt.metrics.map((m) => <MetricRow key={m.key} m={m} />)}
                {mgmt.notifications.length > 0 && (
                  <ul className="mt-3 space-y-2 border-t pt-3">
                    {mgmt.notifications.map((n, i) => (
                      <li key={i} className="flex gap-2 text-sm" data-testid={`text-notification-${i}`}><CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-[hsl(38_70%_38%)]" />{n}</li>
                    ))}
                  </ul>
                )}
                <details className="mt-3 text-xs text-muted-foreground"><summary className="min-h-9 cursor-pointer py-2 font-medium">History coverage</summary><p>{mgmt.coverage}</p></details>
              </div>
            </section>
          )}

          <details className="text-xs text-muted-foreground"><summary className="min-h-9 cursor-pointer py-2 font-medium">How these numbers are counted</summary><p data-testid="text-overview-coverage">{d.coverage}</p></details>
        </div>
      </div>
    </div>
  );
}
