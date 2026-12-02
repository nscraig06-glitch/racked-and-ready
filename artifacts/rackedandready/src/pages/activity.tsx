import { useMemo, useState } from 'react';
import { useGetActivity, getGetActivityQueryKey, type BagStatus } from '@workspace/api-client-react';
import { Search, History, Tablet, Smartphone, Monitor } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { STATUS_META } from '@/lib/ops';
import { DateNav, EmptyState, ErrorPanel, ListSkeleton, PageHeader, StatusPill } from '@/components/kit';
import { useDateParam } from '@/pages/pull-list';
import { useRegional } from '@/hooks/use-regional';

const ALL = '__all';
const DEVICE = { kiosk: Tablet, phone: Smartphone, desktop: Monitor } as Record<string, typeof Tablet>;

export default function ActivityPage() {
  const { instantTime } = useRegional();
  const [date, setDate] = useDateParam();
  const act = useGetActivity({ date }, { query: { queryKey: getGetActivityQueryKey({ date }), refetchInterval: 10000 } });
  const [q, setQ] = useState('');
  const [user, setUser] = useState(ALL);
  const [action, setAction] = useState(ALL);

  const data = act.data;
  const users = useMemo(() => [...new Set((data ?? []).map((a) => a.user).filter(Boolean))].sort(), [data]);
  const actions = useMemo(() => [...new Set((data ?? []).map((a) => a.action).filter(Boolean))].sort(), [data]);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (data ?? [])
      .filter((a) => (user === ALL || a.user === user) && (action === ALL || a.action === action))
      .filter((a) => !s || `${a.details} ${a.action} ${a.user}`.toLowerCase().includes(s))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [data, q, user, action]);

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader kicker="Who did what" title="Activity">
        <DateNav date={date} onChange={setDate} />
      </PageHeader>
      <div className="mb-5 grid gap-2 md:grid-cols-[1fr_14rem_14rem]">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
          <Input className="h-12 pl-10 text-base" placeholder="Search details" value={q} onChange={(e) => setQ(e.target.value)} data-testid="input-activity-search" />
        </div>
        <Select value={user} onValueChange={setUser}>
          <SelectTrigger className="h-12 text-base" data-testid="select-user"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value={ALL}>Everyone</SelectItem>{users.map((u) => <SelectItem key={u} value={u}>{u}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={action} onValueChange={setAction}>
          <SelectTrigger className="h-12 text-base" data-testid="select-action"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value={ALL}>All actions</SelectItem>{actions.map((u) => <SelectItem key={u} value={u}>{u.replace(/_/g, ' ')}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      {act.isLoading ? <ListSkeleton /> : act.isError ? <ErrorPanel error={act.error} onRetry={() => act.refetch()} /> : list.length === 0 ? (
        <EmptyState icon={<History className="h-8 w-8" />} title="A quiet log" body="Every pull, clean, rack, import and shift change is recorded here with a name and device." />
      ) : (
        <ol className="overflow-hidden rounded-3xl border bg-card">
          {list.map((a) => {
            const D = DEVICE[a.device] ?? Monitor;
            return (
              <li key={a.id} className="flex items-start gap-4 border-b p-4 last:border-0" data-testid={`row-activity-${a.id}`}>
                <div className="w-16 shrink-0 font-mono text-sm font-bold text-muted-foreground">{instantTime(a.createdAt)}</div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{a.user || 'System'}</span>
                    <span className="text-muted-foreground">{a.action.replace(/_/g, ' ')}</span>
                    {a.status && a.status in STATUS_META && <StatusPill status={a.status as BagStatus} />}
                  </div>
                  <p className="text-base">{a.details}</p>
                </div>
                <D className="mt-1 h-5 w-5 shrink-0 text-muted-foreground" aria-label={a.device} />
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
