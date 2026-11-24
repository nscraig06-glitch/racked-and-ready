import { useEffect, useMemo, useState } from 'react';
import { useSearch } from 'wouter';
import { useGetBoard, getGetBoardQueryKey, useGetBags, getGetBagsQueryKey } from '@workspace/api-client-react';
import { Sparkles, MoonStar, Home } from 'lucide-react';
import { cn } from '@/lib/utils';
import { sortTasks } from '@/lib/ops';
import { DateNav, EmptyState, ErrorPanel, ListSkeleton, PageHeader, SlotTag } from '@/components/kit';
import { CheckInButton } from '@/components/request-bag';
import { TaskCard } from '@/components/task-card';
import { CleaningReminder } from '@/components/task-ops';
import { useDateParam } from '@/pages/pull-list';

type Tab = 'returned' | 'cleaned' | 'eod' | 'home';

export default function CleaningPage() {
  const [date, setDate] = useDateParam();
  const board = useGetBoard({ date }, { query: { queryKey: getGetBoardQueryKey({ date }), refetchInterval: 5000 } });
  const [tab, setTab] = useState<Tab>('returned');
  const search = useSearch();
  const [focusQ, setFocusQ] = useState(() => new URLSearchParams(search).get('q') ?? '');
  // Deep links: /cleaning?date=YYYY-MM-DD&q=slot-name-or-bag focus the bag on its correct date.
  useEffect(() => {
    const p = new URLSearchParams(search);
    const d = p.get('date');
    if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) setDate(d);
    const qq = p.get('q');
    if (qq) setFocusQ(qq);
  }, [search, setDate]);
  const bags = useGetBags({ query: { queryKey: getGetBagsQueryKey(), refetchInterval: 5000 } });
  const home = useMemo(() => (bags.data ?? []).filter((b) => b.takenHome).sort((a, b) => a.name.localeCompare(b.name)), [bags.data]);
  const [sel, setSel] = useState<Set<string>>(new Set());

  const tasks = board.data?.tasks;
  const groups = useMemo(() => {
    const all = sortTasks(tasks ?? []);
    return {
      returned: all.filter((t) => t.status === 'returned'),
      cleaned: all.filter((t) => t.status === 'cleaned'),
      eod: all.filter((t) => t.status !== 'racked' && t.status !== 'taken_home' && !(t.cancelled && t.status === 'to_pull')),
    };
  }, [tasks]);
  const fq = focusQ.trim().toLowerCase();
  const match = (t: { name: string; slot: string; bagId: string; memberNumber: string }) => !fq || `${t.name} ${t.slot} ${t.bagId} ${t.memberNumber}`.toLowerCase().includes(fq);
  useEffect(() => {
    if (!fq || !tasks) return;
    if (groups.returned.some(match)) setTab('returned');
    else if (groups.cleaned.some(match)) setTab('cleaned');
    else if (groups.eod.some(match)) setTab('eod');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fq, tasks]);
  const list = tab === 'home' ? [] : groups[tab].filter(match);
  const count = (t: Tab) => (t === 'home' ? home.length : groups[t].length);

  const tabs: { id: Tab; label: string; hint: string }[] = [
    { id: 'returned', label: 'To clean', hint: 'Back from the course' },
    { id: 'cleaned', label: 'To rack', hint: 'Clean, needs a slot' },
    { id: 'eod', label: 'Not racked', hint: 'End-of-day sweep' },
    { id: 'home', label: 'Taken home', hint: 'Out of the building' },
  ];

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader kicker="After the round" title="Clean & rack">
        <DateNav date={date} onChange={setDate} />
      </PageHeader>
      <div className="mb-5"><CleaningReminder /></div>
      {fq && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border-2 border-accent bg-accent/10 p-3" data-testid="banner-focus">
          <span className="font-semibold">Showing bags matching "{focusQ}"</span>
          <button type="button" onClick={() => setFocusQ('')} className="min-h-11 rounded-xl border bg-card px-4 text-sm font-bold" data-testid="button-clear-focus">Show all</button>
        </div>
      )}
      <div className="mb-5 grid grid-cols-2 gap-2 md:grid-cols-4">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => { setTab(t.id); setSel(new Set()); }}
            className={cn('min-h-20 rounded-2xl border p-3 text-left transition-colors', tab === t.id ? 'border-primary bg-primary text-primary-foreground' : 'bg-card')}
            data-testid={`tab-${t.id}`}
          >
            <div className="flex items-baseline justify-between">
              <span className="font-display text-lg font-bold md:text-xl">{t.label}</span>
              <span className="font-display text-2xl font-extrabold tabular-nums md:text-3xl">{count(t.id)}</span>
            </div>
            <div className={cn('hidden text-sm sm:block', tab === t.id ? 'text-primary-foreground/70' : 'text-muted-foreground')}>{t.hint}</div>
          </button>
        ))}
      </div>

      {tab === 'returned' && sel.size > 0 && (
        <BulkClean ids={sel} tasks={groups.returned} onDone={() => setSel(new Set())} />
      )}

      {tab === 'home' ? (
        bags.isLoading ? <ListSkeleton /> : bags.isError ? <ErrorPanel error={bags.error} onRetry={() => bags.refetch()} /> : home.length === 0 ? (
          <EmptyState icon={<Home className="h-8 w-8" />} title="Every bag is in the building" body="Use Taken home on a returned bag when a member carries it out. It shows up here until it comes back." />
        ) : (
          <div className="grid gap-3 md:grid-cols-2" data-testid="list-taken-home">
            {home.map((b, i) => (
              <div key={b.id} className="rise flex flex-wrap items-center gap-3 rounded-2xl border-2 border-[hsl(24_80%_50%/0.45)] bg-card p-4" style={{ animationDelay: `${Math.min(i, 12) * 30}ms` }} data-testid={`card-home-${b.id}`}>
                <SlotTag slot={b.slot} size="lg" />
                <div className="min-w-0 flex-1">
                  <div className="font-display text-xl font-bold">{b.name}</div>
                  <div className="truncate text-muted-foreground">{b.description || 'No description'}</div>
                  {b.stagingPreference && <div className="text-sm font-semibold text-primary">Prefers {b.stagingPreference}</div>}
                </div>
                <CheckInButton bag={b} className="w-full md:w-auto" />
              </div>
            ))}
          </div>
        )
      ) : board.isLoading ? (
        <ListSkeleton />
      ) : board.isError ? (
        <ErrorPanel error={board.error} onRetry={() => board.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState
          icon={tab === 'eod' ? <MoonStar className="h-8 w-8" /> : <Sparkles className="h-8 w-8" />}
          title={tab === 'eod' ? 'Every bag is racked' : tab === 'returned' ? 'Nothing waiting to clean' : 'Nothing waiting for a slot'}
          body={tab === 'eod' ? 'The room is closed out for this date. Lights off.' : 'Bags show up here as soon as they come back.'}
        />
      ) : (
        <div className="space-y-3">
          {list.map((t, i) => (
            <TaskCard
              key={t.id}
              task={t}
              index={i}
              big={tab !== 'eod'}
              selected={sel.has(t.id)}
              onSelect={tab === 'returned' ? (v) => setSel((p) => { const n = new Set(p); if (v) n.add(t.id); else n.delete(t.id); return n; }) : undefined}
            />
          ))}
        </div>
      )}
    </div>
  );
}

import { Button } from '@/components/ui/button';
import { useTaskOps } from '@/components/task-ops';
import type { BagTask } from '@workspace/api-client-react';

function BulkClean({ ids, tasks, onDone }: { ids: Set<string>; tasks: BagTask[]; onDone: () => void }) {
  const ops = useTaskOps();
  return (
    <div className="rise mb-4 flex items-center justify-between rounded-2xl bg-primary p-3 text-primary-foreground">
      <span className="px-2 font-display text-lg font-bold">{ids.size} selected</span>
      <Button className="bg-[hsl(172_45%_38%)] border-[hsl(172_45%_32%)]" disabled={ops.pending} onClick={() => { ops.setStatus(tasks.filter((t) => ids.has(t.id)), 'cleaned'); onDone(); }} data-testid="button-bulk-clean">
        Mark cleaned
      </Button>
    </div>
  );
}
