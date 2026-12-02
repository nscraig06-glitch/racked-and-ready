import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  useGetLostFoundConfig, getGetLostFoundConfigQueryKey, useSaveLostFoundConfig,
  useGetLostItems, getGetLostItemsQueryKey, useGetLostItem, getGetLostItemQueryKey, useChangeLostItemStatus,
  type LostItem, type LostStatus, type LostStatusInputAction, type LostFoundConfig, type LostPhoto,
} from '@workspace/api-client-react';
import {
  Plus, LayoutGrid, List, Search, X, Hourglass, PackageSearch, Pencil, PackageCheck, Undo2, Archive, HeartHandshake, Trash2, Lock, Clock, MapPin, User, Loader2, ChevronLeft, ChevronRight, CalendarDays,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { EmptyState, ErrorPanel, InlineError, PageHeader, Stat } from '@/components/kit';
import { BlockSkeleton } from '@/components/intel-kit';
import {
  CATEGORIES, STATUSES, CLOSED, STATUS_META, StatusBadge, CategoryIcon, IntakeForm, photoSrc, invalidateLost,
} from '@/components/lost-found-kit';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { useRegional } from '@/hooks/use-regional';

type View = 'grid' | 'list';
type StatusFilter = 'active' | 'all' | LostStatus;
type Filters = { q: string; category: string; status: StatusFilter; from: string; to: string; location: string; owner: string };
const EMPTY: Filters = { q: '', category: '', status: 'active', from: '', to: '', location: '', owner: '' };

function haystack(i: LostItem) {
  return [i.id, i.description, i.category, i.brand, i.colour, i.locationFound, i.dateFound, STATUS_META[i.status].label, i.suspectedOwner, i.identifyingMarks, i.cartNumber, i.storageLocation]
    .filter(Boolean).join(' ').toLowerCase();
}

function nextAction(i: LostItem, retention: number) {
  if (i.status === 'awaiting_pickup') return 'Follow up with the owner about pickup';
  if (i.memberId || i.suspectedOwner) return 'Contact the suspected owner before any disposal';
  if (i.ageDays >= retention * 2) return 'Supervisor: record retain, donate or discard';
  return 'Supervisor review: retain, donate or discard';
}

/* ---------- small pieces ---------- */

function Thumb({ item, className }: { item: LostItem; className?: string }) {
  const p = item.photos[0];
  return p ? (
    <img src={photoSrc(p.url)} alt={`Photo of ${item.description}`} loading="lazy" className={cn('object-cover', className)} />
  ) : (
    <div className={cn('dimple-bg flex items-center justify-center bg-secondary text-primary/70', className)} aria-hidden>
      <CategoryIcon category={item.category} className="h-1/3 w-1/3 max-h-10 max-w-10" />
    </div>
  );
}

function ItemCard({ item, onOpen, i }: { item: LostItem; onOpen: () => void; i: number }) {
  const { fmtDay } = useRegional();
  return (
    <button type="button" onClick={onOpen} className="rise group flex flex-col overflow-hidden rounded-2xl border bg-card text-left transition-transform hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-ring" style={{ animationDelay: `${Math.min(i, 12) * 25}ms` }} data-testid={`card-lost-${item.id}`}>
      <div className="relative">
        <Thumb item={item} className="aspect-[4/3] w-full" />
        <span className="absolute left-2 top-2 rounded-md bg-foreground/85 px-1.5 py-0.5 font-mono text-xs font-bold text-background">{item.id}</span>
        {item.photos.length > 1 && <span className="absolute right-2 top-2 rounded-md bg-foreground/70 px-1.5 text-[11px] font-semibold text-background">{item.photos.length} photos</span>}
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-3">
        <div className="flex flex-col items-start gap-1.5 sm:flex-row sm:flex-wrap sm:justify-between">
          <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">{item.category}</span>
          <StatusBadge status={item.status} />
        </div>
        <p className="line-clamp-2 font-semibold leading-snug" data-testid={`text-description-${item.id}`}>{item.description}</p>
        <div className="mt-auto flex flex-wrap gap-x-3 gap-y-0.5 pt-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1"><CalendarDays className="h-3 w-3" />{fmtDay(item.dateFound)}</span>
          <span className="inline-flex min-w-0 items-center gap-1"><MapPin className="h-3 w-3 shrink-0" /><span className="truncate">{item.locationFound}</span></span>
        </div>
      </div>
    </button>
  );
}

function ItemRow({ item, onOpen }: { item: LostItem; onOpen: () => void }) {
  const { fmtDay } = useRegional();
  return (
    <tr className="cursor-pointer border-t hover:bg-muted/40" onClick={onOpen} data-testid={`row-lost-${item.id}`}>
      <td className="py-2 pl-3 pr-2"><Thumb item={item} className="h-11 w-11 rounded-lg" /></td>
      <td className="px-2 py-2">
        <button type="button" onClick={(e) => { e.stopPropagation(); onOpen(); }} className="font-mono text-sm font-bold underline-offset-2 hover:underline" data-testid={`button-open-${item.id}`}>{item.id}</button>
      </td>
      <td className="max-w-[22rem] px-2 py-2">
        <div className="truncate font-medium">{item.description}</div>
        <div className="truncate text-xs text-muted-foreground">{item.category}{item.suspectedOwner ? ` · Owner? ${item.suspectedOwner}` : ''}</div>
      </td>
      <td className="whitespace-nowrap px-2 py-2 text-sm">{fmtDay(item.dateFound)}</td>
      <td className="hidden max-w-[12rem] truncate px-2 py-2 text-sm md:table-cell">{item.locationFound}</td>
      <td className="px-2 py-2 pr-3"><StatusBadge status={item.status} /></td>
    </tr>
  );
}

function Select({ id, label, value, onChange, children }: { id: string; label: string; value: string; onChange: (v: string) => void; children: ReactNode }) {
  return (
    <label htmlFor={id} className="flex min-w-0 flex-col gap-1">
      <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">{label}</span>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className="h-10 w-full rounded-lg border border-input bg-background px-2 text-sm font-medium" data-testid={`filter-${id}`}>
        {children}
      </select>
    </label>
  );
}

/* ---------- photo viewer ---------- */

function PhotoViewer({ photos, index, onClose }: { photos: LostPhoto[]; index: number | null; onClose: () => void }) {
  const [i, setI] = useState(index ?? 0);
  useEffect(() => { if (index !== null) setI(index); }, [index]);
  const p = photos[i];
  return (
    <Dialog open={index !== null && !!p} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-4xl rounded-3xl p-3" data-testid="dialog-photo-viewer">
        <DialogHeader className="px-2 pt-1">
          <DialogTitle className="font-display">Photo {i + 1} of {photos.length}</DialogTitle>
          <DialogDescription className="truncate">{p?.name}</DialogDescription>
        </DialogHeader>
        {p && <img src={photoSrc(p.url)} alt={p.name} className="max-h-[75dvh] w-full rounded-2xl bg-muted object-contain" />}
        {photos.length > 1 && (
          <div className="flex justify-between">
            <Button variant="outline" onClick={() => setI((i - 1 + photos.length) % photos.length)} data-testid="button-photo-prev"><ChevronLeft /> Previous</Button>
            <Button variant="outline" onClick={() => setI((i + 1) % photos.length)} data-testid="button-photo-next">Next <ChevronRight /></Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/* ---------- status dialog ---------- */

const ACTION_META: Record<LostStatusInputAction, { title: string; verb: string; body: string; needsNotes?: boolean; supervisor?: boolean }> = {
  awaiting_pickup: { title: 'Mark awaiting pickup', verb: 'Mark awaiting pickup', body: 'The owner has been identified and will collect the item.' },
  available: { title: 'Move back to unclaimed', verb: 'Move to unclaimed', body: 'Pickup fell through. The item returns to the active unclaimed list.' },
  returned: { title: 'Record return', verb: 'Record return', body: 'The item leaves active inventory. The record and return details are kept permanently.' },
  retain: { title: 'Retain item', verb: 'Record retain decision', body: 'Keep the item past the retention period. Record why.', needsNotes: true, supervisor: true },
  donated: { title: 'Record donation', verb: 'Record donation', body: 'The item is closed as donated. This cannot be reopened.', needsNotes: true, supervisor: true },
  discarded: { title: 'Record discard', verb: 'Record discard', body: 'The item is closed as discarded. This cannot be reopened.', needsNotes: true, supervisor: true },
};

function StatusDialog({ item, action, onClose }: { item: LostItem; action: LostStatusInputAction; onClose: () => void }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const change = useChangeLostItemStatus();
  const meta = ACTION_META[action];
  const [recipient, setRecipient] = useState('');
  const [useMember, setUseMember] = useState(false);
  const [notes, setNotes] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [err, setErr] = useState('');

  const submit = () => {
    setErr('');
    if (action === 'returned' && !recipient.trim() && !useMember) return setErr('Enter who collected the item, or use the linked member.');
    if (meta.needsNotes && !notes.trim()) return setErr('Notes are required for this decision.');
    if (!confirmed) return setErr('Tick the confirmation box to continue.');
    change.mutate(
      {
        id: item.id,
        data: {
          action, revision: item.revision, confirmed: true,
          recipient: action === 'returned' ? recipient.trim() || undefined : undefined,
          memberId: action === 'returned' && useMember ? item.memberId : undefined,
          notes: notes.trim() || undefined,
        },
      },
      {
        onSuccess: (updated) => {
          qc.setQueryData(getGetLostItemQueryKey(item.id), updated);
          invalidateLost(qc);
          toast({ title: `${item.id}: ${STATUS_META[updated.status].label}` });
          onClose();
        },
      },
    );
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md rounded-3xl" data-testid={`dialog-status-${action}`}>
        <DialogHeader>
          <DialogTitle className="font-display text-2xl font-extrabold">{meta.title}</DialogTitle>
          <DialogDescription><span className="font-mono font-bold">{item.id}</span> · {item.description}</DialogDescription>
        </DialogHeader>
        <p className="text-sm">{meta.body}</p>
        {action === 'returned' && (
          <div className="space-y-2">
            <Label htmlFor="lf-recipient" className="font-semibold">Recipient name <span className="text-accent">*</span></Label>
            <Input id="lf-recipient" value={recipient} maxLength={160} onChange={(e) => setRecipient(e.target.value)} placeholder="Who collected it" className="h-11" data-testid="input-recipient" />
            {item.memberId && (
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={useMember} onCheckedChange={(v) => setUseMember(v === true)} data-testid="checkbox-use-member" />
                Returned to linked member {item.suspectedOwner ? `(${item.suspectedOwner})` : ''}
              </label>
            )}
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="lf-status-notes" className="font-semibold">Notes {meta.needsNotes ? <span className="text-accent">*</span> : <span className="font-normal text-muted-foreground">(optional)</span>}</Label>
          <Textarea id="lf-status-notes" value={notes} maxLength={1000} rows={3} onChange={(e) => setNotes(e.target.value)} placeholder={meta.needsNotes ? 'Policy reason, charity name, who approved' : 'ID checked, called member'} data-testid="input-status-notes" />
        </div>
        <label className="flex items-start gap-2 rounded-xl border bg-muted/40 p-3 text-sm">
          <Checkbox checked={confirmed} onCheckedChange={(v) => setConfirmed(v === true)} className="mt-0.5" data-testid="checkbox-confirm-status" />
          <span>I confirm this decision. It will be recorded under my name with the time.</span>
        </label>
        {err && <p className="text-sm font-medium text-destructive" role="alert" data-testid="text-status-error">{err}</p>}
        <InlineError error={change.error} />
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} data-testid="button-cancel-status">Cancel</Button>
          <Button onClick={submit} disabled={change.isPending} variant={action === 'discarded' ? 'destructive' : 'default'} data-testid="button-confirm-status">
            {change.isPending && <Loader2 className="animate-spin" />} {meta.verb}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ---------- detail ---------- */

function Fact({ label, value, mono }: { label: string; value?: string | null; mono?: boolean }) {
  if (!value) return null;
  return (
    <div>
      <dt className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">{label}</dt>
      <dd className={cn('text-sm', mono && 'font-mono')}>{value}</dd>
    </div>
  );
}

function ItemDetail({ id, config, onEdit, onClose }: { id: string; config?: LostFoundConfig; onEdit: (item: LostItem) => void; onClose: () => void }) {
  const { fmtDay, fmtWhen } = useRegional();
  const q = useGetLostItem(id, { query: { queryKey: getGetLostItemQueryKey(id), refetchInterval: 5000 } });
  const [action, setAction] = useState<LostStatusInputAction | null>(null);
  const [viewer, setViewer] = useState<number | null>(null);
  const item = q.data;
  const manage = !!config?.canManage;
  const closed = item ? CLOSED.includes(item.status) : false;

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-xl" data-testid="sheet-lost-detail">
        {q.isLoading ? (
          <div className="space-y-3 pt-6"><BlockSkeleton h="h-56" /><BlockSkeleton h="h-32" /><BlockSkeleton h="h-40" /></div>
        ) : q.isError || !item ? (
          <div className="pt-8"><ErrorPanel title="Item did not load" error={q.error} onRetry={() => q.refetch()} /></div>
        ) : (
          <div className="space-y-5">
            <SheetHeader className="text-left">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-primary px-2 py-0.5 font-mono text-sm font-bold text-primary-foreground" data-testid="text-item-id">{item.id}</span>
                <StatusBadge status={item.status} />
                <span className="text-xs text-muted-foreground">{item.ageDays} {item.ageDays === 1 ? 'day' : 'days'} old</span>
              </div>
              <SheetTitle className="font-display text-2xl font-extrabold leading-tight" data-testid="text-item-description">{item.description}</SheetTitle>
              <SheetDescription className="flex items-center gap-1.5"><CategoryIcon category={item.category} className="h-4 w-4" />{item.category}</SheetDescription>
            </SheetHeader>

            {item.photos.length > 0 ? (
              <div className={cn('grid gap-2', item.photos.length === 1 ? 'grid-cols-1' : 'grid-cols-3')}>
                {item.photos.map((p, i) => (
                  <button key={p.id} type="button" onClick={() => setViewer(i)} className={cn('overflow-hidden rounded-xl border bg-muted focus-visible:outline-2 focus-visible:outline-ring', item.photos.length > 1 && i === 0 && 'col-span-3')} aria-label={`View photo ${i + 1} full size`} data-testid={`button-view-photo-${i}`}>
                    <img src={photoSrc(p.url)} alt={p.name} className={cn('w-full object-cover', item.photos.length > 1 && i > 0 ? 'aspect-square' : 'aspect-[4/3]')} />
                  </button>
                ))}
              </div>
            ) : (
              <div className="dimple-bg flex h-28 items-center justify-center rounded-xl border border-dashed text-sm text-muted-foreground">No photos recorded</div>
            )}

            {closed ? (
              <p className="flex items-start gap-2 rounded-xl border bg-muted/50 p-3 text-sm" data-testid="text-closed-record"><Lock className="mt-0.5 h-4 w-4 shrink-0" />This record is closed and kept for history. It can no longer be edited or changed.</p>
            ) : (
              <div className="grid grid-cols-2 gap-2" data-testid="item-actions">
                <Button variant="outline" onClick={() => onEdit(item)} className="h-11" data-testid="button-edit-item"><Pencil /> Edit details</Button>
                {item.status === 'available' && <Button variant="outline" onClick={() => setAction('awaiting_pickup')} className="h-11" data-testid="button-action-awaiting"><Clock /> Awaiting pickup</Button>}
                {item.status === 'awaiting_pickup' && <Button variant="outline" onClick={() => setAction('available')} className="h-11" data-testid="button-action-available"><Undo2 /> Back to unclaimed</Button>}
                <Button onClick={() => setAction('returned')} className="col-span-2 h-12" data-testid="button-action-returned"><PackageCheck /> Mark returned</Button>
                {manage ? (
                  <div className="col-span-2 rounded-xl border p-2">
                    <div className="mb-1.5 px-1 text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">Supervisor disposal decision</div>
                    <div className="grid grid-cols-3 gap-1.5">
                      <Button variant="ghost" className="h-10 border" onClick={() => setAction('retain')} data-testid="button-action-retain"><Archive /> Retain</Button>
                      <Button variant="ghost" className="h-10 border" onClick={() => setAction('donated')} data-testid="button-action-donated"><HeartHandshake /> Donate</Button>
                      <Button variant="ghost" className="h-10 border text-destructive" onClick={() => setAction('discarded')} data-testid="button-action-discarded"><Trash2 /> Discard</Button>
                    </div>
                  </div>
                ) : (
                  <p className="col-span-2 text-xs text-muted-foreground">Retain, donate and discard decisions are recorded by a supervisor.</p>
                )}
              </div>
            )}

            {item.returnRecord && (
              <section className="rounded-2xl border border-[hsl(172_45%_32%/0.4)] bg-[hsl(172_45%_32%/0.07)] p-4" data-testid="section-return-record">
                <h3 className="mb-2 font-display text-lg font-bold">Return record</h3>
                <dl className="grid grid-cols-2 gap-3">
                  <Fact label="Recipient" value={item.returnRecord.recipient} />
                  <Fact label="Returned" value={fmtWhen(item.returnRecord.at)} />
                  <Fact label="Handled by" value={item.returnRecord.staffName} />
                  <Fact label="Member reference" value={item.returnRecord.memberId} mono />
                  <div className="col-span-2"><Fact label="Notes" value={item.returnRecord.notes} /></div>
                </dl>
              </section>
            )}

            <section>
              <h3 className="mb-2 font-display text-lg font-bold">Details</h3>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-2xl border bg-card p-4">
                <Fact label="Date found" value={fmtDay(item.dateFound)} />
                <Fact label="Location found" value={item.locationFound} />
                <Fact label="Brand" value={item.brand} />
                <Fact label="Colour" value={item.colour} />
                <Fact label="Cart" value={item.cartNumber} mono />
                <Fact label="Storage" value={item.storageLocation} />
                <Fact label="Suspected owner" value={item.suspectedOwner ? `${item.suspectedOwner}${item.memberId ? ' (linked record)' : ''}` : undefined} />
                <Fact label="Logged by" value={`${item.loggedBy} · ${fmtWhen(item.createdAt)}`} />
                <div className="col-span-2"><Fact label="Identifying marks" value={item.identifyingMarks} /></div>
                <div className="col-span-2"><Fact label="Notes" value={item.notes} /></div>
              </dl>
            </section>

            <section data-testid="section-history">
              <h3 className="mb-2 font-display text-lg font-bold">Activity history</h3>
              {item.history.length === 0 ? (
                <p className="text-sm text-muted-foreground">No activity recorded.</p>
              ) : (
                <ol className="relative space-y-3 border-l-2 border-border pl-4">
                  {[...item.history].reverse().map((h) => (
                    <li key={h.id} className="relative" data-testid={`history-${h.id}`}>
                      <span className="absolute -left-[1.3rem] top-1.5 h-2.5 w-2.5 rounded-full bg-primary" aria-hidden />
                      <div className="text-sm font-semibold">{h.action}</div>
                      <div className="text-xs text-muted-foreground">{h.staffName} · {fmtWhen(h.at)}</div>
                      {h.note && <p className="mt-0.5 text-sm">{h.note}</p>}
                    </li>
                  ))}
                </ol>
              )}
            </section>
            {action && <StatusDialog key={action} item={item} action={action} onClose={() => setAction(null)} />}
            <PhotoViewer photos={item.photos} index={viewer} onClose={() => setViewer(null)} />
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

/* ---------- retention ---------- */

function RetentionControl({ days }: { days: number }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const save = useSaveLostFoundConfig();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState(String(days));
  const n = Number(v);
  const valid = Number.isInteger(n) && n >= 1 && n <= 3650;
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => { setV(String(days)); setOpen(true); }} data-testid="button-edit-retention">Change threshold</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm rounded-3xl" data-testid="dialog-retention">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl font-extrabold">Unclaimed threshold</DialogTitle>
            <DialogDescription>Items older than this appear in the aging list for review. Nothing is disposed of automatically.</DialogDescription>
          </DialogHeader>
          <Label htmlFor="lf-retention" className="font-semibold">Days</Label>
          <Input id="lf-retention" type="number" inputMode="numeric" min={1} max={3650} value={v} onChange={(e) => setV(e.target.value)} className="h-11" data-testid="input-retention" />
          {!valid && <p className="text-sm text-destructive">Enter a whole number from 1 to 3650.</p>}
          <InlineError error={save.error} />
          <Button disabled={!valid || save.isPending} onClick={() => save.mutate({ data: { retentionDays: n } }, { onSuccess: () => { invalidateLost(qc); toast({ title: `Threshold set to ${n} days` }); setOpen(false); } })} data-testid="button-save-retention">
            {save.isPending && <Loader2 className="animate-spin" />} Save
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}

/* ---------- page ---------- */

export default function LostFoundPage() {
  const { todayISO } = useRegional();
  const qc = useQueryClient();
  const { toast } = useToast();
  const config = useGetLostFoundConfig({ query: { queryKey: getGetLostFoundConfigQueryKey() } });
  const inv = useGetLostItems({ query: { queryKey: getGetLostItemsQueryKey(), refetchInterval: 5000 } });
  const [view, setView] = useState<View>(() => (localStorage.getItem('lf-view') === 'list' ? 'list' : 'grid'));
  const [f, setF] = useState<Filters>(EMPTY);
  const [openId, setOpenId] = useState<string | null>(null);
  const [intake, setIntake] = useState<{ item?: LostItem } | null>(null);

  useEffect(() => { localStorage.setItem('lf-view', view); }, [view]);
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setF((p) => ({ ...p, [k]: v }));

  const items = inv.data?.items;
  const retention = inv.data?.retentionDays ?? config.data?.retentionDays ?? 30;
  const locations = useMemo(() => Array.from(new Set((items ?? []).map((i) => i.locationFound.trim()).filter(Boolean))).sort(), [items]);

  const filtered = useMemo(() => {
    const terms = f.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const owner = f.owner.trim().toLowerCase();
    return (items ?? [])
      .filter((i) => (f.status === 'all' ? true : f.status === 'active' ? !CLOSED.includes(i.status) : i.status === f.status))
      .filter((i) => !f.category || i.category === f.category)
      .filter((i) => !f.location || i.locationFound.trim() === f.location)
      .filter((i) => (!f.from || i.dateFound >= f.from) && (!f.to || i.dateFound <= f.to))
      .filter((i) => !owner || (owner === '__any' ? !!(i.suspectedOwner || i.memberId) : (i.suspectedOwner ?? '').toLowerCase().includes(owner)))
      .filter((i) => { if (!terms.length) return true; const h = haystack(i); return terms.every((t) => h.includes(t)); })
      .sort((a, b) => b.dateFound.localeCompare(a.dateFound) || b.id.localeCompare(a.id));
  }, [items, f]);

  const aging = useMemo(() => (items ?? []).filter((i) => !CLOSED.includes(i.status) && i.ageDays > retention).sort((a, b) => b.ageDays - a.ageDays), [items, retention]);
  const dirty = JSON.stringify(f) !== JSON.stringify(EMPTY);

  if (config.data && !config.data.canBrowse)
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader kicker="Backshop" title="Lost & Found" />
        <EmptyState icon={<Lock className="h-8 w-8" />} title="Inventory is limited" body="Your role can log found items but cannot browse the inventory. Ask a supervisor about a specific item." action={<Button onClick={() => setIntake({})} data-testid="button-add-item-limited"><Plus /> Add found item</Button>} />
        {intake && <IntakeDialog intake={intake} config={config.data} onClose={() => setIntake(null)} onSaved={(it) => { invalidateLost(qc); toast({ title: `${it.id} logged` }); setIntake(null); }} />}
      </div>
    );

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader kicker="Backshop" title="Lost & Found">
        <Button size="lg" onClick={() => setIntake({})} className="h-12 text-base" data-testid="button-add-item"><Plus /> Add found item</Button>
      </PageHeader>

      {inv.isLoading ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">{Array.from({ length: 5 }).map((_, i) => <BlockSkeleton key={i} h="h-20" />)}</div>
          <BlockSkeleton h="h-16" />
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <BlockSkeleton key={i} h="h-56" />)}</div>
        </div>
      ) : inv.isError || !inv.data ? (
        <ErrorPanel title="Lost & Found did not load" error={inv.error} onRetry={() => inv.refetch()} />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5" data-testid="lost-summary">
            <Stat label="Active items" value={inv.data.active} onClick={() => setF({ ...EMPTY, status: 'active' })} active={f.status === 'active' && !dirty} />
            <Stat label="Found today" value={inv.data.foundToday} onClick={() => setF({ ...EMPTY, status: 'all', from: todayISO(), to: todayISO() })} active={f.from === todayISO() && f.to === todayISO()} />
            <Stat label="Returned this month" value={inv.data.returnedThisMonth} onClick={() => setF({ ...EMPTY, status: 'returned' })} active={f.status === 'returned'} />
            <Stat label="Awaiting pickup" value={inv.data.awaitingPickup} tone="text-[hsl(40_90%_32%)]" onClick={() => setF({ ...EMPTY, status: 'awaiting_pickup' })} active={f.status === 'awaiting_pickup'} />
            <Stat label={`Over ${retention} days`} value={inv.data.aging} tone={inv.data.aging ? 'text-accent' : undefined} onClick={() => document.getElementById('lf-aging')?.scrollIntoView({ behavior: 'smooth' })} />
          </div>

          <section className="rise space-y-3 rounded-3xl border bg-card p-3 md:p-4" aria-label="Search and filters" data-testid="lost-filters">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input type="search" value={f.q} onChange={(e) => set('q', e.target.value)} placeholder="Search ID, description, brand, colour, owner. Try: black rangefinder" className="h-12 pl-10 text-base" aria-label="Search lost items" data-testid="input-search-lost" />
              </div>
              <div className="flex rounded-xl border bg-muted/60 p-1" role="group" aria-label="View">
                <button type="button" onClick={() => setView('grid')} aria-pressed={view === 'grid'} className={cn('flex h-10 w-11 items-center justify-center rounded-lg', view === 'grid' && 'bg-card shadow-sm')} aria-label="Grid view" data-testid="button-view-grid"><LayoutGrid className="h-5 w-5" /></button>
                <button type="button" onClick={() => setView('list')} aria-pressed={view === 'list'} className={cn('flex h-10 w-11 items-center justify-center rounded-lg', view === 'list' && 'bg-card shadow-sm')} aria-label="List view" data-testid="button-view-list"><List className="h-5 w-5" /></button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-6">
              <Select id="status" label="Status" value={f.status} onChange={(v) => set('status', v as StatusFilter)}>
                <option value="active">Active (unclaimed + pickup)</option>
                <option value="all">All records</option>
                {STATUSES.map((s) => <option key={s} value={s}>{STATUS_META[s].label}</option>)}
              </Select>
              <Select id="category" label="Category" value={f.category} onChange={(v) => set('category', v)}>
                <option value="">All categories</option>
                {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </Select>
              <Select id="location" label="Location" value={f.location} onChange={(v) => set('location', v)}>
                <option value="">All locations</option>
                {locations.map((l) => <option key={l} value={l}>{l}</option>)}
              </Select>
              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">Found from</span>
                <Input type="date" value={f.from} max={f.to || undefined} onChange={(e) => set('from', e.target.value)} className="h-10" data-testid="filter-from" />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">Found to</span>
                <Input type="date" value={f.to} min={f.from || undefined} onChange={(e) => set('to', e.target.value)} className="h-10" data-testid="filter-to" />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">Suspected owner</span>
                <Input value={f.owner === '__any' ? '' : f.owner} onChange={(e) => set('owner', e.target.value)} placeholder={f.owner === '__any' ? 'Any owner recorded' : 'Name'} className="h-10" data-testid="filter-owner" />
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="text-muted-foreground" data-testid="text-result-count" aria-live="polite">{filtered.length} of {items?.length ?? 0} records</span>
              <div className="flex gap-2">
                <Button size="sm" variant={f.owner === '__any' ? 'default' : 'outline'} onClick={() => set('owner', f.owner === '__any' ? '' : '__any')} data-testid="button-filter-has-owner"><User /> Has suspected owner</Button>
                {dirty && <Button size="sm" variant="ghost" onClick={() => setF(EMPTY)} data-testid="button-clear-filters"><X /> Clear</Button>}
              </div>
            </div>
          </section>

          {filtered.length === 0 ? (
            items?.length ? (
              <EmptyState icon={<Search className="h-8 w-8" />} title="No matches" body="Nothing matches these filters. Try fewer words or switch status to All records." action={<Button variant="outline" onClick={() => setF({ ...EMPTY, status: 'all', q: f.q })} data-testid="button-search-all">Search all records</Button>} />
            ) : (
              <EmptyState icon={<PackageSearch className="h-8 w-8" />} title="Nothing logged yet" body="When staff find a headcover, phone or rangefinder, log it here so the owner can get it back." action={<Button onClick={() => setIntake({})} data-testid="button-add-first"><Plus /> Add found item</Button>} />
            )
          ) : view === 'grid' ? (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4" data-testid="grid-lost-items">
              {filtered.map((i, n) => <ItemCard key={i.id} item={i} i={n} onOpen={() => setOpenId(i.id)} />)}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border bg-card" data-testid="list-lost-items">
              <table className="w-full text-left">
                <thead className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                  <tr>
                    <th className="py-2 pl-3 pr-2"><span className="sr-only">Photo</span></th>
                    <th className="px-2 py-2">ID</th><th className="px-2 py-2">Item</th><th className="px-2 py-2">Found</th>
                    <th className="hidden px-2 py-2 md:table-cell">Location</th><th className="px-2 py-2 pr-3">Status</th>
                  </tr>
                </thead>
                <tbody>{filtered.map((i) => <ItemRow key={i.id} item={i} onOpen={() => setOpenId(i.id)} />)}</tbody>
              </table>
            </div>
          )}

          <section id="lf-aging" className="rise rounded-3xl border bg-card p-4 md:p-5" data-testid="section-aging">
            <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
              <div>
                <div className="text-xs font-bold uppercase tracking-[0.2em] text-accent">Unclaimed management</div>
                <h2 className="font-display text-2xl font-extrabold">Unclaimed over {retention} days</h2>
                <p className="text-sm text-muted-foreground">Review only. Nothing is ever disposed of automatically.</p>
              </div>
              {config.data?.canManage && <RetentionControl days={retention} />}
            </div>
            {aging.length === 0 ? (
              <div className="flex items-center gap-3 rounded-2xl border border-dashed p-5 text-sm text-muted-foreground" data-testid="empty-aging"><Hourglass className="h-5 w-5" /> No active items have passed the {retention}-day threshold.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                    <tr><th className="py-2 pr-2">Item</th><th className="px-2 py-2">Age</th><th className="hidden px-2 py-2 md:table-cell">Category</th><th className="hidden px-2 py-2 md:table-cell">Storage</th><th className="px-2 py-2">Status</th><th className="px-2 py-2">Suggested next action</th></tr>
                  </thead>
                  <tbody>
                    {aging.map((i) => (
                      <tr key={i.id} className="border-t" data-testid={`row-aging-${i.id}`}>
                        <td className="py-2 pr-2">
                          <button type="button" onClick={() => setOpenId(i.id)} className="text-left hover:underline" data-testid={`button-aging-open-${i.id}`}>
                            <span className="font-mono font-bold">{i.id}</span> <span className="line-clamp-1">{i.description}</span>
                          </button>
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 font-mono font-bold tabular-nums text-accent">{i.ageDays}d</td>
                        <td className="hidden px-2 py-2 md:table-cell">{i.category}</td>
                        <td className="hidden px-2 py-2 md:table-cell">{i.storageLocation || <span className="text-muted-foreground">Not recorded</span>}</td>
                        <td className="px-2 py-2"><StatusBadge status={i.status} /></td>
                        <td className="px-2 py-2">{nextAction(i, retention)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {openId && !intake && <ItemDetail id={openId} config={config.data} onClose={() => setOpenId(null)} onEdit={(item) => setIntake({ item })} />}
      {intake && (
        <IntakeDialog
          intake={intake}
          config={config.data}
          onClose={() => setIntake(null)}
          onSaved={(it) => {
            qc.setQueryData(getGetLostItemQueryKey(it.id), it);
            invalidateLost(qc);
            toast({ title: intake.item ? `${it.id} updated` : `${it.id} logged`, description: intake.item ? undefined : 'The item ID stays with this record for its whole life.' });
            setIntake(null);
            setOpenId(it.id);
          }}
        />
      )}
    </div>
  );
}

function IntakeDialog({ intake, config, onClose, onSaved }: { intake: { item?: LostItem }; config?: LostFoundConfig; onClose: () => void; onSaved: (i: LostItem) => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] max-w-2xl overflow-y-auto rounded-3xl" onInteractOutside={(e) => e.preventDefault()} data-testid="dialog-lost-intake">
        <DialogHeader>
          <DialogTitle className="font-display text-3xl font-extrabold">{intake.item ? `Edit ${intake.item.id}` : 'Add found item'}</DialogTitle>
          <DialogDescription>{intake.item ? 'Changes are saved against the current version. If someone else saved first you will be asked to reload.' : 'Four required fields. An item ID is assigned when you save.'}</DialogDescription>
        </DialogHeader>
        <IntakeForm item={intake.item} config={config} onDone={onSaved} onCancel={onClose} />
      </DialogContent>
    </Dialog>
  );
}
