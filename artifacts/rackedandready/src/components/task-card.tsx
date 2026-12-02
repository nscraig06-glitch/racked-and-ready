import type { BagStatus, BagTask } from '@workspace/api-client-react';
import { MoreHorizontal, Undo2, Clock, MapPin, BellRing, Check, Ban, Home, Target, AlertTriangle, ShoppingCart } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { STATUS_META, BACK_ORDER } from '@/lib/ops';
import { useRegional } from '@/hooks/use-regional';
import { SlotTag, StatusPill } from '@/components/kit';
import { useTaskOps } from '@/components/task-ops';

const NEXT: Record<BagStatus, { primary?: BagStatus; secondary?: BagStatus; label?: string; secLabel?: string }> = {
  to_pull: { primary: 'pulled', label: 'Pulled' },
  pulled: { primary: 'staged', label: 'Staged' },
  staged: { primary: 'on_course', label: 'On course', secondary: 'returned', secLabel: 'Returned' },
  on_course: { primary: 'returned', label: 'Returned', secondary: 'taken_home', secLabel: 'Taken home' },
  returned: { primary: 'cleaned', label: 'Cleaned', secondary: 'taken_home', secLabel: 'Taken home' },
  cleaned: { primary: 'racked', label: 'Rack it' },
  racked: {},
  taken_home: {},
};

const FLAG_LABEL: Record<string, string> = { new: 'New', new_member: 'New member', time_changed: 'Time changed', return_to_rack: 'Return to rack' };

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
  const { fmtTime, fmtStamp, prettyDate } = useRegional();
  const cancelled = !!task.cancelled;
  const cancelledPulled = cancelled && ['pulled', 'staged', 'on_course'].includes(task.status);
  const next = cancelled
    ? cancelledPulled
      ? { primary: 'returned' as BagStatus, label: 'Return to room' }
      : task.status === 'to_pull' ? {} : NEXT[task.status]
    : NEXT[task.status];
  const isRequest = task.source === 'request';
  const isRange = task.source === 'range_only';
  const urgent = isRequest && task.status === 'to_pull' && !cancelled;
  const recent = !!task.recentChange;
  const idx = BACK_ORDER.indexOf(task.status);
  const back = task.status === 'taken_home' ? [] : BACK_ORDER.slice(0, Math.max(0, idx)).reverse().filter((s) => {
    if (cancelled && ['to_pull', 'pulled', 'staged', 'on_course'].includes(s)) return false;
    if (s === 'pulled') return task.status === 'staged';
    if (s === 'staged') return task.status === 'on_course';
    if (s === 'on_course') return task.status === 'returned';
    return true;
  });
  const changeFlags = task.flags.filter((f) => f !== 'return_to_rack' && f !== 'new_member');
  const otherFlags = task.flags.filter((f) => f === 'return_to_rack');

  return (
    <div
      className={cn(
        'rise group relative flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-3 transition-colors md:gap-4 md:p-4',
        selected && 'border-primary bg-[hsl(46_95%_58%/0.12)] ring-2 ring-primary/30',
        urgent && 'border-2 border-accent shadow-[0_0_0_4px_hsl(var(--accent)/0.12)]',
        recent && !urgent && 'border-2 border-[hsl(46_90%_45%)] bg-[hsl(46_95%_58%/0.1)] shadow-[0_0_0_4px_hsl(46_95%_58%/0.18)]',
        cancelled && 'border-2 border-dashed border-destructive/60 bg-destructive/[0.04]',
        (task.status === 'racked' || task.status === 'taken_home' || (cancelled && task.status === 'to_pull')) && 'opacity-60',
        big && 'p-4 md:p-5',
      )}
      style={{ animationDelay: `${Math.min(index, 12) * 30}ms` }}
      data-testid={`card-task-${task.id}`}
    >
      {urgent && <span className="absolute -top-3 left-4 flex items-center gap-1 rounded-full bg-accent px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider text-accent-foreground flash"><BellRing className="h-3 w-3" /> Request</span>}
      {recent && !urgent && (
        <span className="absolute -top-3 left-4 flex items-center gap-1 rounded-full bg-[hsl(46_95%_58%)] px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider text-primary" data-testid={`badge-recent-${task.id}`}>
          <AlertTriangle className="h-3 w-3" /> {cancelled ? 'Just cancelled' : changeFlags.includes('time_changed') ? 'Time just moved' : changeFlags.includes('new') ? 'Just added' : 'Just changed'}
        </span>
      )}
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
        {isRange ? (
          <div className="flex flex-col items-center text-[hsl(140_45%_26%)]" data-testid={`text-time-${task.id}`}><Target className="h-6 w-6" /><span className="text-[11px] font-bold uppercase tracking-wider">Range</span></div>
        ) : (
          <>
            <div className={cn('font-mono text-xl font-bold tabular-nums', cancelled && 'line-through decoration-2')} data-testid={`text-time-${task.id}`}>{fmtTime(task.teeTime)}</div>
            {task.oldTeeTime && task.oldTeeTime !== task.teeTime ? (
              <div className="font-mono text-[11px] font-semibold text-muted-foreground line-through" data-testid={`text-old-time-${task.id}`}>{fmtTime(task.oldTeeTime)}</div>
            ) : (
              <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{isRequest ? 'needed' : 'tee'}</div>
            )}
          </>
        )}
      </div>
      <SlotTag slot={task.slot} size={big ? 'lg' : 'md'} />
      <div className="min-w-0 flex-1 basis-40">
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn('font-display font-bold', big ? 'text-2xl' : 'text-lg')} data-testid={`text-name-${task.id}`}>{task.name}</span>
          {cancelled && <span className="flex items-center gap-1 rounded-md bg-accent px-1.5 py-0.5 text-xs font-bold uppercase tracking-wide text-accent-foreground" data-testid={`badge-cancelled-${task.id}`}><Ban className="h-3 w-3" /> Cancelled</span>}
          {isRange && <span className="rounded-md bg-[hsl(140_40%_38%)] px-1.5 py-0.5 text-xs font-bold uppercase tracking-wide text-[hsl(42_45%_97%)]" data-testid={`badge-range-${task.id}`}>Range only</span>}
          {task.flags.includes('new_member') && <span className="rounded-md bg-[hsl(199_60%_45%/0.14)] px-1.5 py-0.5 text-xs font-extrabold uppercase tracking-wide text-[hsl(199_65%_28%)]" data-testid={`badge-new-member-${task.id}`}>New member</span>}
          {recent && changeFlags.map((f) => (
            <span key={f} className={cn('rounded-md px-1.5 py-0.5 text-xs font-bold uppercase tracking-wide', f === 'time_changed' ? 'bg-[hsl(46_95%_58%)] text-primary' : 'bg-primary/10 text-primary')}>
              {FLAG_LABEL[f] ?? f}
            </span>
          ))}
          {otherFlags.map((f) => (
            <span key={f} className="rounded-md bg-accent/15 px-1.5 py-0.5 text-xs font-bold uppercase tracking-wide text-accent">{FLAG_LABEL[f] ?? f}</span>
          ))}
          {task.alternateLocation && task.location && (
            <span className="flex items-center gap-1 rounded-md border-2 border-accent bg-accent/10 px-1.5 py-0.5 text-xs font-extrabold uppercase tracking-wide text-accent" data-testid={`badge-alternate-${task.id}`}>
              <MapPin className="h-3 w-3" /> Elsewhere: {task.location}
            </span>
          )}
        </div>
        <div className="truncate text-base text-muted-foreground">{task.description || 'No description'}</div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground">
          {task.stagingPreference && <span className="flex items-center gap-1 font-semibold text-primary" data-testid={`text-pref-${task.id}`}><ShoppingCart className="h-3.5 w-3.5" />Prefers {task.stagingPreference}</span>}
          {task.location && !task.alternateLocation && <span className="flex items-center gap-1 font-semibold text-foreground/80"><MapPin className="h-3.5 w-3.5" />{task.location}</span>}
          {cancelled && task.status === 'to_pull' && <span className="font-semibold text-accent">No pull needed. Kept here as a notice.</span>}
          {cancelledPulled && <span className="font-semibold text-accent">Already pulled. Bring it back to the room.</span>}
          {task.updatedBy && <span>{task.updatedBy} &middot; {fmtStamp(task.updatedAt)}</span>}
        </div>
        {task.previousStatus && task.previousDate && (
          <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-400/10 px-2.5 py-2 text-sm font-semibold text-amber-950 dark:text-amber-200" data-testid={`warning-previous-task-${task.id}`}>
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              {task.previousStatus === 'taken_home'
                ? `Taken home on ${prettyDate(task.previousDate)}. Check it's back before pulling`
                : `Still marked ${STATUS_META[task.previousStatus].label} from ${prettyDate(task.previousDate)}`}
            </span>
            {task.previousStatus !== 'taken_home' && task.status === 'to_pull' && !cancelled && (
              <Button
                variant="outline"
                size="sm"
                className="min-h-9 border-amber-600/50 bg-background text-amber-950 hover:bg-amber-100 dark:text-amber-200"
                disabled={ops.pending}
                onClick={() => ops.confirmPreviousRacked([task])}
                data-testid={`button-confirm-previous-racked-${task.id}`}
              >It's racked</Button>
            )}
          </div>
        )}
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
            className={cn('min-w-[7.5rem] flex-1 md:flex-none', next.primary === 'racked' && 'bg-[hsl(172_45%_32%)] border-[hsl(172_45%_28%)] text-white', urgent && 'bg-accent border-accent text-accent-foreground')}
            disabled={ops.pending}
            onClick={() => ops.setStatus([task], next.primary!)}
            data-testid={`button-advance-${task.id}`}
          >
            {next.label}
          </Button>
        ) : (
          <span className="flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-xl bg-muted px-4 font-semibold text-muted-foreground md:flex-none">
            {task.status === 'taken_home' ? <><Home className="h-4 w-4" /> Taken home</> : cancelled && task.status === 'to_pull' ? <><Ban className="h-4 w-4" /> Cancelled</> : 'Racked'}
          </span>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="More" data-testid={`button-menu-${task.id}`}>
              <MoreHorizontal className="!size-5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56 rounded-xl">
            {['staged', 'on_course', 'returned'].includes(task.status) && (
              <DropdownMenuItem className="min-h-11 text-base" onClick={() => ops.setStatus([task], 'cleaned')}>
                Skip to Cleaned
              </DropdownMenuItem>
            )}
            {['staged', 'on_course', 'returned', 'cleaned'].includes(task.status) && (
              <DropdownMenuItem className="min-h-11 text-base" onClick={() => ops.setStatus([task], 'taken_home')} data-testid={`menu-taken-home-${task.id}`}>
                <Home className="mr-2 h-4 w-4" /> Taken home
              </DropdownMenuItem>
            )}
            {task.status === 'staged' && (
              <DropdownMenuItem className="min-h-11 text-base" onClick={() => ops.setStatus([task], 'staged')} data-testid={`menu-restage-${task.id}`}>
                <MapPin className="mr-2 h-4 w-4" /> Change staging spot
              </DropdownMenuItem>
            )}
            {!isRange && <DropdownMenuItem className="min-h-11 text-base" onClick={() => ops.editTime(task)}>
              <Clock className="mr-2 h-4 w-4" /> Change time
            </DropdownMenuItem>}
            {back.length > 0 && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-xs uppercase tracking-wider text-muted-foreground">Move back to</DropdownMenuLabel>
                {back.map((s) => (
                  <DropdownMenuItem key={s} className="min-h-11 text-base" onClick={() => ops.setStatus([task], s,
                    ['pulled', 'staged', 'on_course'].includes(s) ? task.status : undefined)} data-testid={`menu-back-${s}-${task.id}`}>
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
