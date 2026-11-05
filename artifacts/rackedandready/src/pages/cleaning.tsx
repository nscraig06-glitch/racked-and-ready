import { useMemo, useState } from 'react';
import { useGetBoard, getGetBoardQueryKey } from '@workspace/api-client-react';
import { Sparkles, MoonStar } from 'lucide-react';
import { cn } from '@/lib/utils';
import { sortTasks } from '@/lib/ops';
import { DateNav, EmptyState, ErrorPanel, ListSkeleton, PageHeader } from '@/components/kit';
import { TaskCard } from '@/components/task-card';
import { CleaningReminder } from '@/components/task-ops';
import { useDateParam } from '@/pages/pull-list';

type Tab = 'returned' | 'cleaned' | 'eod';

export default function CleaningPage() {
  const [date, setDate] = useDateParam();
  const board = useGetBoard({ date }, { query: { queryKey: getGetBoardQueryKey({ date }), refetchInterval: 5000 } });
  const [tab, setTab] = useState<Tab>('returned');
  const [sel, setSel] = useState<Set<string>>(new Set());

  const tasks = board.data?.tasks;
  const groups = useMemo(() => {
    const all = sortTasks(tasks ?? []);
    return {
      returned: all.filter((t) => t.status === 'returned'),
      cleaned: all.filter((t) => t.status === 'cleaned'),
      eod: all.filter((t) => t.status !== 'racked'),
    };
  }, [tasks]);
  const list = groups[tab];

  const tabs: { id: Tab; label: string; hint: string }[] = [
    { id: 'returned', label: 'To clean', hint: 'Back from the course' },
    { id: 'cleaned', label: 'To rack', hint: 'Clean, needs a slot' },
    { id: 'eod', label: 'Not racked', hint: 'End-of-day sweep' },
  ];

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader kicker="After the round" title="Clean & rack">
        <DateNav date={date} onChange={setDate} />
      </PageHeader>
      <div className="mb-5"><CleaningReminder /></div>
      <div className="mb-5 grid grid-cols-3 gap-2">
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
              <span className="font-display text-2xl font-extrabold tabular-nums md:text-3xl">{groups[t.id].length}</span>
            </div>
            <div className={cn('hidden text-sm sm:block', tab === t.id ? 'text-primary-foreground/70' : 'text-muted-foreground')}>{t.hint}</div>
          </button>
        ))}
      </div>

      {tab === 'returned' && sel.size > 0 && (
        <BulkClean ids={sel} tasks={groups.returned} onDone={() => setSel(new Set())} />
      )}

      {board.isLoading ? (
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
