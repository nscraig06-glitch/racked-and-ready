import { useState, type ReactNode } from 'react';
import { Link } from 'wouter';
import { useResetOperationsDemo } from '@workspace/api-client-react';
import { ArrowUpRight, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { InlineError } from '@/components/kit';
import { useWorkspace } from '@/hooks/use-workspace';
import { safeHref } from '@/lib/intel';
import { cn } from '@/lib/utils';

/** When embedded in kiosk, links are handed to the kiosk instead of navigating away. */
export type LinkHandler = (href: string) => void;

export function ActionLink({ href, children, onLink, className, testId }: { href: string; children: ReactNode; onLink?: LinkHandler; className?: string; testId?: string }) {
  const safe = safeHref(href);
  const cls = cn('inline-flex min-h-11 items-center gap-1.5 rounded-xl border-2 border-primary bg-card px-3 text-sm font-bold text-primary hover:bg-secondary', className);
  if (!safe) return <span className={cn(cls, 'opacity-60')} data-testid={testId}>{children}</span>;
  if (onLink)
    return (
      <button type="button" className={cls} onClick={() => onLink(safe)} data-testid={testId}>
        {children} <ArrowUpRight className="h-4 w-4" />
      </button>
    );
  return (
    <Link href={safe} className={cls} data-testid={testId}>
      {children} <ArrowUpRight className="h-4 w-4" />
    </Link>
  );
}

export function DemoResetButton() {
  const { data: ws } = useWorkspace();
  const reset = useResetOperationsDemo();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  if (!ws?.demo) return null;
  return (
    <>
      <Button variant="outline" onClick={() => { setOpen(true); setText(''); reset.reset(); }} data-testid="button-demo-reset">
        <RotateCcw /> Reset demo
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md rounded-3xl" data-testid="dialog-demo-reset">
          <DialogHeader>
            <DialogTitle className="font-display text-3xl font-extrabold">Reset this demo</DialogTitle>
            <DialogDescription>
              Restores the fictional bag room, tee times, incidents and reporting history for this browser session only. Your changes in this demo will be lost. Real clubs are never affected.
            </DialogDescription>
          </DialogHeader>
          <label className="text-sm font-semibold">
            Type <span className="font-mono font-bold">RESET DEMO</span> to confirm
            <Input className="mt-2 h-12 font-mono" value={text} onChange={(e) => setText(e.target.value)} data-testid="input-demo-reset" />
          </label>
          <InlineError error={reset.error} />
          <Button
            size="lg"
            variant="destructive"
            disabled={text !== 'RESET DEMO' || reset.isPending}
            onClick={() =>
              reset.mutate({ data: { confirmation: 'RESET DEMO' } }, {
                // Clear local unsaved editors as well as query data after a confirmed reset.
                onSuccess: () => window.location.reload(),
              })
            }
            data-testid="button-confirm-demo-reset"
          >
            {reset.isPending ? 'Resetting' : 'Reset demo data'}
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function SectionTitle({ kicker, title, right }: { kicker?: string; title: string; right?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
      <div>
        {kicker && <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-accent">{kicker}</div>}
        <h2 className="font-display text-2xl font-extrabold leading-tight">{title}</h2>
      </div>
      {right}
    </div>
  );
}

export function Panel({ children, className, testId }: { children: ReactNode; className?: string; testId?: string }) {
  return <section className={cn('rise rounded-3xl border bg-card p-4 md:p-5', className)} data-testid={testId}>{children}</section>;
}

export function BlockSkeleton({ h = 'h-40' }: { h?: string }) {
  return <div className={cn('animate-pulse rounded-3xl border bg-muted/60', h)} data-testid="skeleton" />;
}
