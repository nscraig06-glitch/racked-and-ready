import { useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useGetBags, getGetBagsQueryKey, useRequestBag, useCheckInBag, type Bag } from '@workspace/api-client-react';
import { Search, BellPlus, Target, LogIn } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { errMsg, invalidateAll } from '@/lib/ops';
import { SlotTag, InlineError } from '@/components/kit';
import { useRegional } from '@/hooks/use-regional';
import { dateParts } from '@workspace/club-regional';

export function BagPicker({ value, onChange, autoFocus }: { value: Bag | null; onChange: (b: Bag | null) => void; autoFocus?: boolean }) {
  const [q, setQ] = useState('');
  const bags = useGetBags({ query: { queryKey: getGetBagsQueryKey(), refetchInterval: 5000 } });
  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    const list = (bags.data ?? []).filter((b) => b.active && !b.takenHome);
    if (!s) return list.slice(0, 6);
    return list.filter((b) => `${b.name} ${b.slot} ${b.description}`.toLowerCase().includes(s)).slice(0, 8);
  }, [q, bags.data]);

  if (value)
    return (
      <div className="flex items-center gap-3 rounded-2xl border-2 border-primary bg-secondary/40 p-3">
        <SlotTag slot={value.slot} />
        <div className="min-w-0 flex-1">
          <div className="font-display text-lg font-bold">{value.name}</div>
          <div className="truncate text-sm text-muted-foreground">{value.description}</div>
        </div>
        <Button variant="ghost" onClick={() => onChange(null)} data-testid="button-change-bag">Change</Button>
      </div>
    );

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
        <Input autoFocus={autoFocus} className="h-12 pl-10 text-base" placeholder="Name, slot or description" value={q} onChange={(e) => setQ(e.target.value)} data-testid="input-bag-search" />
      </div>
      {bags.isError && <InlineError error={bags.error} />}
      <div className="max-h-64 space-y-1.5 overflow-y-auto">
        {bags.isLoading && <div className="h-14 animate-pulse rounded-xl bg-muted" />}
        {results.map((b) => (
          <button
            type="button"
            key={b.id}
            onClick={() => onChange(b)}
            className="flex min-h-14 w-full items-center gap-3 rounded-xl border bg-card px-3 text-left transition-colors hover:border-primary"
            data-testid={`option-bag-${b.id}`}
          >
            <SlotTag slot={b.slot} />
            <span className="font-semibold">{b.name}</span>
            <span className="truncate text-sm text-muted-foreground">{b.description}</span>
          </button>
        ))}
        {!bags.isLoading && results.length === 0 && <p className="py-4 text-center text-muted-foreground">No bag in the room matches. Taken-home bags must be checked in first.</p>}
      </div>
    </div>
  );
}

export function RequestBagDialog({ date, trigger }: { date: string; trigger?: ReactNode }) {
  const { regional } = useRegional();
  const [open, setOpen] = useState(false);
  const [bag, setBag] = useState<Bag | null>(null);
  const [neededBy, setNeededBy] = useState(() => {
    const p = dateParts(new Date(Date.now() + 20 * 60000), regional.timeZone);
    return `${p.hour}:${p.minute}`;
  });
  const [location, setLocation] = useState('Bag drop');
  const req = useRequestBag();
  const qc = useQueryClient();
  const { toast } = useToast();

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) {
          setBag(null);
          req.reset();
        }
      }}
    >
      <DialogTrigger asChild>
        {trigger ?? (
          <Button className="bg-accent border-accent text-accent-foreground" data-testid="button-request-bag">
            <BellPlus /> Request a bag
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-w-lg rounded-3xl" data-testid="dialog-request">
        <DialogHeader>
          <DialogTitle className="font-display text-3xl font-extrabold">Request a bag</DialogTitle>
          <DialogDescription>Pins to the top of the pull list and alerts the backshop.</DialogDescription>
        </DialogHeader>
        <BagPicker value={bag} onChange={setBag} autoFocus />
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label>Needed by</Label>
            <Input type="time" className="h-12 text-base" value={neededBy} onChange={(e) => setNeededBy(e.target.value)} data-testid="input-needed-by" />
          </div>
          <div className="space-y-1.5">
            <Label>Deliver to</Label>
            <Input className="h-12 text-base" value={location} onChange={(e) => setLocation(e.target.value)} data-testid="input-request-location" />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {['Bag drop', 'Range', 'First tee', 'Pro shop'].map((l) => (
            <button key={l} type="button" onClick={() => setLocation(l)} className={cn('min-h-10 rounded-full border px-3 text-sm font-semibold', location === l && 'border-primary bg-primary text-primary-foreground')}>
              {l}
            </button>
          ))}
        </div>
        <InlineError error={req.error} />
        <Button
          size="lg"
          disabled={!bag || !neededBy || req.isPending}
          onClick={() =>
            bag &&
            req.mutate(
              { data: { bagId: bag.id, date, neededBy, location } },
              {
                onSuccess: (r) => {
                  toast({ title: 'Bag requested', description: r.message || `${bag.name} by ${neededBy}` });
                  setOpen(false);
                  setBag(null);
                },
                onSettled: () => invalidateAll(qc),
              },
            )
          }
          data-testid="button-submit-request"
        >
          {req.isPending ? 'Sending...' : 'Send request'}
        </Button>
      </DialogContent>
    </Dialog>
  );
}

export function RangeOnlyDialog({ date, trigger }: { date: string; trigger?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [bag, setBag] = useState<Bag | null>(null);
  const req = useRequestBag();
  const qc = useQueryClient();
  const { toast } = useToast();
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) { setBag(null); req.reset(); } }}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant="secondary" className="border-[hsl(140_40%_38%/0.5)]" data-testid="button-range-only">
            <Target /> Range only
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-w-lg rounded-3xl" data-testid="dialog-range-only">
        <DialogHeader>
          <DialogTitle className="font-display text-3xl font-extrabold">Range only</DialogTitle>
          <DialogDescription>Member is hitting balls, not teeing off. No tee time needed. The bag lands in its own Range Only group.</DialogDescription>
        </DialogHeader>
        <BagPicker value={bag} onChange={setBag} autoFocus />
        <InlineError error={req.error} />
        <Button
          size="lg"
          className="bg-[hsl(140_40%_32%)] border-[hsl(140_40%_28%)]"
          disabled={!bag || req.isPending}
          onClick={() =>
            bag &&
            req.mutate(
              { data: { bagId: bag.id, date, location: 'Range', rangeOnly: true } },
              {
                onSuccess: (r) => {
                  toast({ title: 'Added to Range Only', description: r.message || bag.name });
                  setOpen(false);
                  setBag(null);
                },
                onSettled: () => invalidateAll(qc),
              },
            )
          }
          data-testid="button-submit-range"
        >
          {req.isPending ? 'Adding...' : 'Add to range list'}
        </Button>
      </DialogContent>
    </Dialog>
  );
}

/** One-click re-introduce for taken-home bags. Server moves them to Returned for the normal clean/rack path. */
export function CheckInButton({ bag, className }: { bag: Bag; className?: string }) {
  const checkIn = useCheckInBag();
  const qc = useQueryClient();
  const { toast } = useToast();
  return (
    <Button
      className={cn('bg-[hsl(24_80%_46%)] border-[hsl(24_80%_40%)] text-[hsl(42_45%_97%)]', className)}
      disabled={checkIn.isPending}
      onClick={() =>
        checkIn.mutate(
          { data: { bagId: bag.id } },
          {
            onSuccess: (r) => toast({ title: `${bag.name} checked in`, description: r.message || 'Back in the room. Clean and rack it as usual.' }),
            onError: (e) => toast({ title: 'Check-in failed', description: errMsg(e), variant: 'destructive' }),
            onSettled: () => invalidateAll(qc),
          },
        )
      }
      data-testid={`button-check-in-${bag.id}`}
    >
      <LogIn /> {checkIn.isPending ? 'Checking in...' : 'Check in'}
    </Button>
  );
}
