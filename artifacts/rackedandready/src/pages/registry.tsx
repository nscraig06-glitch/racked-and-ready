import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useGetBags, getGetBagsQueryKey, useSaveBags, type Bag, type BagInput } from '@workspace/api-client-react';
import { Search, Plus, Upload, Pencil, Archive, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { invalidateAll, parseDelimited } from '@/lib/ops';
import { EmptyState, ErrorPanel, InlineError, ListSkeleton, PageHeader, SlotTag } from '@/components/kit';

const blank: BagInput = { name: '', memberNumber: '', slot: '', description: '', active: true };

export default function RegistryPage() {
  const bags = useGetBags({ query: { queryKey: getGetBagsQueryKey() } });
  const save = useSaveBags();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [q, setQ] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [edit, setEdit] = useState<BagInput | null>(null);
  const [bulk, setBulk] = useState(false);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (bags.data ?? [])
      .filter((b) => showInactive || b.active)
      .filter((b) => !s || `${b.name} ${b.memberNumber} ${b.slot} ${b.description}`.toLowerCase().includes(s))
      .sort((a, b) => a.slot.localeCompare(b.slot, undefined, { numeric: true }));
  }, [bags.data, q, showInactive]);

  const persist = (items: BagInput[], msg: string, done?: () => void) =>
    save.mutate({ data: { bags: items } }, {
      onSuccess: (r) => { toast({ title: msg, description: r.message }); done?.(); },
      onError: (e) => toast({ title: 'Save failed', description: (e as Error).message, variant: 'destructive' }),
      onSettled: () => invalidateAll(qc),
    });

  const toInput = (b: Bag): BagInput => ({ id: b.id, name: b.name, memberNumber: b.memberNumber, slot: b.slot, description: b.description, active: b.active });

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader kicker="Every slot, one owner" title="Bag registry">
        <Button variant="secondary" onClick={() => { save.reset(); setBulk(true); }} data-testid="button-bulk-import"><Upload /> CSV import</Button>
        <Button onClick={() => { save.reset(); setEdit({ ...blank }); }} data-testid="button-add-bag"><Plus /> Add bag</Button>
      </PageHeader>
      <div className="mb-4 flex flex-col gap-2 md:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
          <Input className="h-12 pl-10 text-base" placeholder="Search name, member #, slot, description" value={q} onChange={(e) => setQ(e.target.value)} data-testid="input-registry-search" />
        </div>
        <label className="flex min-h-12 items-center gap-2 rounded-xl border bg-card px-4 font-semibold">
          <Switch checked={showInactive} onCheckedChange={setShowInactive} data-testid="switch-inactive" /> Show inactive
        </label>
      </div>
      {bags.isLoading ? <ListSkeleton /> : bags.isError ? <ErrorPanel error={bags.error} onRetry={() => bags.refetch()} /> : list.length === 0 ? (
        <EmptyState icon={<Archive className="h-8 w-8" />} title={bags.data?.length ? 'No bag matches' : 'The room is empty'} body="Add bags one at a time or import your whole storage map from a CSV." />
      ) : (
        <div className="grid gap-2 md:grid-cols-2">
          {list.map((b, i) => (
            <div key={b.id} className={cn('rise flex items-center gap-3 rounded-2xl border bg-card p-3', !b.active && 'opacity-55')} style={{ animationDelay: `${Math.min(i, 14) * 20}ms` }} data-testid={`card-bag-${b.id}`}>
              <SlotTag slot={b.slot} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2"><span className="truncate font-display text-lg font-bold">{b.name}</span>{b.memberNumber && <span className="font-mono text-sm text-muted-foreground">#{b.memberNumber}</span>}</div>
                <div className="truncate text-muted-foreground">{b.active ? b.description || 'No description' : 'Inactive'}</div>
              </div>
              <Button variant="ghost" size="icon" aria-label="Edit" onClick={() => { save.reset(); setEdit(toInput(b)); }} data-testid={`button-edit-bag-${b.id}`}><Pencil className="!size-5" /></Button>
              <Button variant="ghost" size="icon" aria-label={b.active ? 'Deactivate' : 'Reactivate'} disabled={save.isPending} onClick={() => persist([{ ...toInput(b), active: !b.active }], b.active ? 'Bag deactivated' : 'Bag reactivated')} data-testid={`button-toggle-bag-${b.id}`}>
                {b.active ? <Archive className="!size-5" /> : <RotateCcw className="!size-5" />}
              </Button>
            </div>
          ))}
        </div>
      )}

      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent className="max-w-lg rounded-3xl" data-testid="dialog-bag">
          <DialogHeader>
            <DialogTitle className="font-display text-3xl font-extrabold">{edit?.id ? 'Edit bag' : 'New bag'}</DialogTitle>
            <DialogDescription>Slots are unique across active bags.</DialogDescription>
          </DialogHeader>
          {edit && (
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); persist([{ ...edit, name: edit.name.trim(), slot: edit.slot.trim() }], 'Bag saved', () => setEdit(null)); }}>
              <div className="space-y-1.5"><Label>Member name</Label><Input required className="h-12 text-base" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} data-testid="input-bag-name" /></div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5"><Label>Member #</Label><Input className="h-12 text-base" value={edit.memberNumber} onChange={(e) => setEdit({ ...edit, memberNumber: e.target.value })} data-testid="input-bag-member" /></div>
                <div className="space-y-1.5"><Label>Slot</Label><Input required className="h-12 font-mono text-lg" value={edit.slot} onChange={(e) => setEdit({ ...edit, slot: e.target.value })} data-testid="input-bag-slot" /></div>
              </div>
              <div className="space-y-1.5"><Label>Description</Label><Input className="h-12 text-base" placeholder="Black Titleist stand bag, red headcovers" value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} data-testid="input-bag-description" /></div>
              <label className="flex items-center gap-2 font-semibold"><Switch checked={edit.active} onCheckedChange={(v) => setEdit({ ...edit, active: v })} /> Active</label>
              <InlineError error={save.error} />
              <Button type="submit" size="lg" className="w-full" disabled={save.isPending} data-testid="button-save-bag">{save.isPending ? 'Saving...' : 'Save bag'}</Button>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <BulkDialog open={bulk} onOpenChange={setBulk} existing={bags.data ?? []} onSave={(items) => persist(items, `${items.length} bags saved`, () => setBulk(false))} pending={save.isPending} error={save.error} />
    </div>
  );
}

function BulkDialog({ open, onOpenChange, existing, onSave, pending, error }: { open: boolean; onOpenChange: (o: boolean) => void; existing: Bag[]; onSave: (b: BagInput[]) => void; pending: boolean; error: unknown }) {
  const [text, setText] = useState('');
  const parsed = useMemo(() => {
    const rows = parseDelimited(text);
    if (rows.length < 2) return [];
    const h = rows[0].map((x) => x.toLowerCase());
    const col = (...w: string[]) => h.findIndex((x) => w.some((y) => x.includes(y)));
    const [n, m, s, d, a] = [col('name'), col('member', 'number', '#'), col('slot', 'rack', 'location'), col('desc'), col('active')];
    if (n < 0 || s < 0) return [];
    return rows.slice(1).map((r): BagInput => {
      const memberNumber = m >= 0 ? r[m] ?? '' : '';
      const match = existing.find((b) => (memberNumber && b.memberNumber === memberNumber) || (!memberNumber && b.name.toLowerCase() === (r[n] ?? '').toLowerCase()));
      return {
        id: match?.id,
        name: r[n] ?? '',
        memberNumber,
        slot: r[s] ?? '',
        description: d >= 0 ? r[d] ?? '' : '',
        active: a >= 0 ? !/^(no|false|0|inactive)$/i.test(r[a] ?? '') : true,
      };
    }).filter((b) => b.name && b.slot);
  }, [text, existing]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl rounded-3xl" data-testid="dialog-bulk">
        <DialogHeader>
          <DialogTitle className="font-display text-3xl font-extrabold">Bulk import bags</DialogTitle>
          <DialogDescription>Columns: name, member number, slot, description, active (optional). Existing members update in place; active = no deactivates.</DialogDescription>
        </DialogHeader>
        <label className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed font-semibold">
          <Upload className="h-5 w-5" /> Choose CSV file
          <input type="file" accept=".csv,.txt" className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText(await f.text()); }} data-testid="input-bulk-file" />
        </label>
        <Textarea className="min-h-36 font-mono text-sm" placeholder={'name,member number,slot,description\n"Okafor, Dele",2210,B-07,Navy Ping cart bag'} value={text} onChange={(e) => setText(e.target.value)} data-testid="input-bulk-text" />
        <div className="max-h-48 overflow-y-auto rounded-xl border">
          {parsed.length === 0 ? <p className="p-4 text-center text-muted-foreground">{text ? 'Need at least name and slot columns.' : 'Preview appears here.'}</p> : parsed.map((b, i) => (
            <div key={i} className="flex items-center gap-3 border-b px-3 py-2 last:border-0">
              <span className="w-16 font-mono font-bold">{b.slot}</span>
              <span className="flex-1 font-semibold">{b.name}</span>
              <span className={cn('rounded-full px-2 py-0.5 text-xs font-bold uppercase', b.id ? 'bg-primary/10 text-primary' : 'bg-[hsl(172_45%_35%/0.15)] text-[hsl(172_55%_22%)]')}>{b.id ? (b.active ? 'Update' : 'Deactivate') : 'New'}</span>
            </div>
          ))}
        </div>
        <InlineError error={error} />
        <Button size="lg" disabled={!parsed.length || pending} onClick={() => onSave(parsed)} data-testid="button-save-bulk">{pending ? 'Saving...' : `Save ${parsed.length} bags`}</Button>
      </DialogContent>
    </Dialog>
  );
}
