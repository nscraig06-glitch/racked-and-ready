import type { BagStatus, BagTask } from '@workspace/api-client-react';
import { MoreHorizontal, Undo2, Clock, MapPin, BellRing, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { STATUS_META, STATUS_ORDER, fmtTime, fmtStamp } from '@/lib/ops';
import { SlotTag, StatusPill } from '@/components/kit';
import { useTaskOps } from '@/components/task-ops';

const NEXT: Record<BagStatus, { primary?: BagStatus; secondary?: BagStatus; label?: string; secLabel?: string }> = {
  to_pull: { primary: 'pulled', label: 'Pulled', secondary: 'staged', secLabel: 'Stage' },
  pulled: { primary: 'staged', label: 'Stage', secondary: 'returned', secLabel: 'Returned' },
  staged: { primary: 'returned', label: 'Returned', secondary: 'cleaned', secLabel: 'Cleaned' },
  returned: { primary: 'cleaned', label: 'Cleaned', secondary: 'racked', secLabel: 'Rack' },
  cleaned: { primary: 'racked', label: 'Rack it' },
  racked: {},
};

const FLAG_LABEL: Record<string, string> = { new: 'New', time_changed: 'Time changed', return_to_rack: 'Return to rack' };

export function TaskCard({
  task,
  selected,
  onSelect,
  big,
  index = 0,
}: {
  task: BagTask;
  selected?: boolean;
  onSelect?: (v: boolean) => void;
  big?: boolean;
  index?: number;
}) {
  const ops = useTaskOps();
  const next = NEXT[task.status];
  const isRequest = task.source === 'request';
  const urgent = isRequest && task.status === 'to_pull';
  const idx = STATUS_ORDER.indexOf(task.status);
  const back = STATUS_ORDER.slice(0, idx).reverse();

  return (
    <div
      className={cn(
        'rise group relative flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-3 transition-colors md:flex-nowrap md:gap-4 md:p-4',
        selected && 'border-primary bg-[hsl(46_95%_58%/0.12)] ring-2 ring-primary/30',
        urgent && 'border-2 border-accent shadow-[0_0_0_4px_hsl(9_78%_52%/0.12)]',
        task.status === 'racked' && 'opacity-60',
        big && 'p-4 md:p-5',
      )}
      style={{ animationDelay: `${Math.min(index, 12) * 30}ms` }}
      data-testid={`card-task-${task.id}`}
    >
      {urgent && <span className="absolute -top-3 left-4 flex items-center gap-1 rounded-full bg-accent px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider text-accent-foreground flash"><BellRing className="h-3 w-3" /> Request</span>}
      {onSelect && (
        <button
          type="button"
          onClick={() => onSelect(!selected)}
          className={cn('flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-2 transition-colors', selected ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-background')}
          aria-label="Select bag"
          data-testid={`checkbox-task-${task.id}`}
        >
          {selected && <Check className="h-6 w-6" />}
        </button>
      )}
      <div className="w-16 shrink-0 text-center">
        <div className="font-mono text-xl font-bold tabular-nums" data-testid={`text-time-${task.id}`}>{fmtTime(task.teeTime)}</div>
        <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{isRequest ? 'needed' : 'tee'}</div>
      </div>
      <SlotTag slot={task.slot} size={big ? 'lg' : 'md'} />
      <div className="min-w-0 flex-1 basis-40">
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn('font-display font-bold', big ? 'text-2xl' : 'text-lg')} data-testid={`text-name-${task.id}`}>{task.name}</span>
          {task.memberNumber && <span className="font-mono text-sm text-muted-foreground">#{task.memberNumber}</span>}
          {task.flags.map((f) => (
            <span key={f} className={cn('rounded-md px-1.5 py-0.5 text-xs font-bold uppercase tracking-wide', f === 'time_changed' ? 'bg-[hsl(46_95%_58%)] text-primary' : f === 'return_to_rack' ? 'bg-accent/15 text-accent' : 'bg-primary/10 text-primary')}>
              {FLAG_LABEL[f] ?? f}
            </span>
          ))}
        </div>
        <div className="truncate text-base text-muted-foreground">{task.description || 'No description'}</div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground">
          {task.location && <span className="flex items-center gap-1 font-semibold text-foreground/80"><MapPin className="h-3.5 w-3.5" />{task.location}</span>}
          {task.updatedBy && <span>{task.updatedBy} &middot; {fmtStamp(task.updatedAt)}</span>}
        </div>
      </div>
      <div className="flex w-full items-center gap-2 md:w-auto">
        <StatusPill status={task.status} className="hidden lg:inline-flex" />
        {next.secondary && (
          <Button variant="secondary" className="flex-1 md:flex-none" disabled={ops.pending} onClick={() => ops.setStatus([task], next.secondary!)} data-testid={`button-secondary-${task.id}`}>
            {next.secLabel}
          </Button>
        )}
        {next.primary ? (
          <Button
            className={cn('min-w-[7.5rem] flex-1 md:flex-none', next.primary === 'racked' && 'bg-[hsl(172_45%_32%)] border-[hsl(172_45%_28%)]', urgent && 'bg-accent border-accent')}
            disabled={ops.pending}
            onClick={() => ops.setStatus([task], next.primary!)}
            data-testid={`button-advance-${task.id}`}
          >
            {next.label}
          </Button>
        ) : (
          <span className="flex min-h-12 flex-1 items-center justify-center rounded-xl bg-muted px-4 font-semibold text-muted-foreground md:flex-none">Racked</span>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="More" data-testid={`button-menu-${task.id}`}>
              <MoreHorizontal className="!size-5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56 rounded-xl">
            {task.status !== 'cleaned' && task.status !== 'racked' && (
              <DropdownMenuItem className="min-h-11 text-base" onClick={() => ops.setStatus([task], 'cleaned')}>
                Skip to Cleaned
              </DropdownMenuItem>
            )}
            <DropdownMenuItem className="min-h-11 text-base" onClick={() => ops.editTime(task)}>
              <Clock className="mr-2 h-4 w-4" /> Change time
            </DropdownMenuItem>
            {back.length > 0 && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-xs uppercase tracking-wider text-muted-foreground">Move back to</DropdownMenuLabel>
                {back.map((s) => (
                  <DropdownMenuItem key={s} className="min-h-11 text-base" onClick={() => ops.setStatus([task], s)} data-testid={`menu-back-${s}-${task.id}`}>
                    <Undo2 className="mr-2 h-4 w-4" /> {STATUS_META[s].label}
                  </DropdownMenuItem>
                ))}
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
