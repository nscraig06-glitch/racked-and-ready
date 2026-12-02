import type { ReactNode } from 'react';
import { ChevronLeft, ChevronRight, AlertTriangle, RotateCw, CalendarDays } from 'lucide-react';
import type { BagStatus } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { STATUS_META, shiftDate, errMsg } from '@/lib/ops';
import { useRegional } from '@/hooks/use-regional';

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      <rect width="64" height="64" rx="16" fill="hsl(222 45% 17%)" />
      <rect x="14" y="12" width="10" height="40" rx="5" fill="hsl(46 95% 58%)" />
      <rect x="27" y="12" width="10" height="40" rx="5" fill="hsl(42 45% 93%)" />
      <rect x="40" y="12" width="10" height="40" rx="5" fill="hsl(9 78% 52%)" />
      <circle cx="19" cy="19" r="2.4" fill="hsl(222 45% 17%)" />
      <circle cx="32" cy="19" r="2.4" fill="hsl(222 45% 17%)" />
      <circle cx="45" cy="19" r="2.4" fill="hsl(222 45% 17%)" />
    </svg>
  );
}

export function Wordmark({ light }: { light?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <LogoMark className="h-10 w-10 shrink-0" />
      <div className="leading-none">
        <div className={cn('font-display text-xl font-extrabold', light ? 'text-sidebar-foreground' : 'text-foreground')}>
          Racked <span className="text-[hsl(46_95%_58%)]" style={light ? undefined : { color: 'hsl(9 78% 52%)' }}>&amp;</span> Ready
        </div>
        <div className={cn('mt-1 text-[11px] uppercase tracking-[0.18em]', light ? 'text-sidebar-foreground/60' : 'text-muted-foreground')}>
          Every bag ready. Every bag racked.
        </div>
      </div>
    </div>
  );
}

export function SlotTag({ slot, size = 'md', className }: { slot: string; size?: 'md' | 'lg' | 'xl'; className?: string }) {
  return (
    <span
      data-testid="text-slot"
      className={cn(
        'tag-hole relative inline-flex items-center justify-center rounded-lg border-2 border-primary/80 bg-[hsl(46_95%_58%)] font-mono font-bold text-primary shadow-[2px_2px_0_hsl(222_45%_22%/0.85)]',
        size === 'md' && 'min-h-10 min-w-[4.5rem] pl-5 pr-2.5 text-base',
        size === 'lg' && 'min-h-14 min-w-[6rem] pl-7 pr-4 text-2xl',
        size === 'xl' && 'min-h-24 min-w-[10rem] pl-9 pr-6 text-5xl',
        className,
      )}
    >
      {slot || '--'}
    </span>
  );
}

export function StatusPill({ status, className }: { status: BagStatus; className?: string }) {
  const m = STATUS_META[status];
  return (
    <span data-testid={`status-${status}`} className={cn('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-sm font-semibold', m.chip, className)}>
      <span className={cn('h-2 w-2 rounded-full', m.dot)} />
      {m.label}
    </span>
  );
}

export function DateNav({ date, onChange }: { date: string; onChange: (d: string) => void }) {
  const { prettyDate, todayISO } = useRegional();
  const isToday = date === todayISO();
  return (
    <div className="flex items-center gap-1 rounded-2xl border bg-card p-1">
      <Button variant="ghost" size="icon" onClick={() => onChange(shiftDate(date, -1))} data-testid="button-prev-day" aria-label="Previous day">
        <ChevronLeft className="!size-5" />
      </Button>
      <label className="relative flex min-h-12 cursor-pointer items-center gap-2 px-2">
        <CalendarDays className="h-4 w-4 text-muted-foreground" />
        <span className="font-semibold">{prettyDate(date)}</span>
        {isToday && <span className="rounded-full bg-[hsl(46_95%_58%)] px-2 py-0.5 text-xs font-bold text-primary">Today</span>}
        <input
          type="date"
          value={date}
          onChange={(e) => e.target.value && onChange(e.target.value)}
          className="absolute inset-0 cursor-pointer opacity-0"
          data-testid="input-date"
        />
      </label>
      <Button variant="ghost" size="icon" onClick={() => onChange(shiftDate(date, 1))} data-testid="button-next-day" aria-label="Next day">
        <ChevronRight className="!size-5" />
      </Button>
      {!isToday && (
        <Button variant="secondary" size="sm" onClick={() => onChange(todayISO())} data-testid="button-today">
          Today
        </Button>
      )}
    </div>
  );
}

export function ErrorPanel({ error, onRetry, title = 'Could not load this' }: { error: unknown; onRetry?: () => void; title?: string }) {
  return (
    <div className="rise flex flex-col items-start gap-3 rounded-2xl border-2 border-destructive/40 bg-destructive/5 p-5" data-testid="error-panel">
      <div className="flex items-center gap-2 font-display text-lg font-bold text-destructive">
        <AlertTriangle className="h-5 w-5" /> {title}
      </div>
      <p className="text-base text-foreground/80">{errMsg(error)}</p>
      {onRetry && (
        <Button variant="outline" onClick={onRetry} data-testid="button-retry">
          <RotateCw /> Try again
        </Button>
      )}
    </div>
  );
}

export function InlineError({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <div className="flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/5 px-3 py-2.5 text-sm font-medium text-destructive" role="alert" data-testid="text-error">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {errMsg(error)}
    </div>
  );
}

export function EmptyState({ title, body, action, icon }: { title: string; body: string; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="rise dimple-bg flex flex-col items-center gap-3 rounded-2xl border border-dashed px-6 py-12 text-center" data-testid="empty-state">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-secondary text-primary">{icon}</div>
      <h3 className="font-display text-xl font-bold">{title}</h3>
      <p className="max-w-md text-base text-muted-foreground">{body}</p>
      {action}
    </div>
  );
}

export function PageHeader({ kicker, title, description, children }: { kicker?: string; title: string; description?: ReactNode; children?: ReactNode }) {
  return (
    <div className="rise mb-6 flex flex-col gap-4 border-b pb-5 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        {kicker && <div className="mb-1.5 text-sm font-medium text-muted-foreground" data-testid="text-page-kicker">{kicker}</div>}
        <h1 className="font-display text-3xl font-bold leading-tight md:text-4xl" data-testid="text-page-title">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-base text-muted-foreground">{description}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export function Stat({ label, value, tone, onClick, active }: { label: string; value: number | string; tone?: string; onClick?: () => void; active?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className={cn(
        'min-h-12 rounded-xl border bg-card px-4 py-3 text-left transition-[transform,border-color] enabled:hover:border-primary/40 active:scale-[0.98] disabled:cursor-default',
        active && 'border-primary ring-2 ring-primary/15',
      )}
      data-testid={`stat-${label.toLowerCase().replace(/\s+/g, '-')}`}
    >
      <div className="text-sm font-medium text-muted-foreground">{label}</div>
      <div className={cn('mt-0.5 font-display text-3xl font-bold tabular-nums', tone)}>{value}</div>
    </button>
  );
}

export function ListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-3" data-testid="skeleton">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex h-20 animate-pulse items-center gap-4 rounded-2xl border bg-card px-4" style={{ animationDelay: `${i * 80}ms` }}>
          <div className="h-8 w-16 rounded-lg bg-muted" />
          <div className="h-10 w-20 rounded-lg bg-muted" />
          <div className="flex-1 space-y-2">
            <div className="h-4 w-1/3 rounded bg-muted" />
            <div className="h-3 w-1/2 rounded bg-muted" />
          </div>
        </div>
      ))}
    </div>
  );
}
