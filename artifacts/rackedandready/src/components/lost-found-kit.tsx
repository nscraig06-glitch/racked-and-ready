import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import {
  LostCategory, LostStatus,
  requestLostPhotoUpload, completeLostPhotoUpload, identifyLostPhoto,
  useCreateLostItem, useUpdateLostItem, useSearchLostFoundMembers, getSearchLostFoundMembersQueryKey,
  useGetLostFoundMetrics, getGetLostFoundMetricsQueryKey,
  type LostItem, type LostItemInput, type LostPhoto, type LostFoundConfig, type LostCount,
} from '@workspace/api-client-react';
import {
  Camera, ImagePlus, X, Loader2, ShieldAlert, Sparkles, Flag, Shirt, Smartphone, KeyRound, Wallet, Crosshair, Package, Shapes, Gem, UserCheck, Info, PackageSearch,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { InlineError } from '@/components/kit';
import { Panel, SectionTitle, BlockSkeleton } from '@/components/intel-kit';
import { cn } from '@/lib/utils';
import { errMsg, todayISO } from '@/lib/ops';

/* ---------- shared vocabulary ---------- */

export const CATEGORIES = Object.values(LostCategory) as LostCategory[];
export const STATUSES = Object.values(LostStatus) as LostStatus[];
export const CLOSED: LostStatus[] = ['returned', 'donated', 'discarded'];

export const STATUS_META: Record<LostStatus, { label: string; chip: string; dot: string }> = {
  available: { label: 'Unclaimed', chip: 'bg-secondary text-secondary-foreground border-[hsl(38_30%_70%)]', dot: 'bg-[hsl(38_40%_55%)]' },
  awaiting_pickup: { label: 'Awaiting pickup', chip: 'bg-[hsl(46_95%_58%/0.35)] text-primary border-[hsl(46_80%_45%)]', dot: 'bg-[hsl(46_95%_50%)]' },
  returned: { label: 'Returned', chip: 'bg-[hsl(172_45%_32%/0.12)] text-[hsl(172_55%_22%)] border-[hsl(172_45%_32%/0.4)]', dot: 'bg-[hsl(172_45%_32%)]' },
  donated: { label: 'Donated', chip: 'bg-primary/10 text-primary border-primary/30', dot: 'bg-primary' },
  discarded: { label: 'Discarded', chip: 'bg-muted text-muted-foreground border-border', dot: 'bg-muted-foreground' },
};

const CAT_ICON: Record<string, typeof Package> = {
  'Golf clubs': Flag, 'Golf headcovers': Shapes, Rangefinders: Crosshair, 'Golf accessories': Gem, Clothing: Shirt,
  'Phones and electronics': Smartphone, Keys: KeyRound, 'Wallets and personal belongings': Wallet, Other: Package,
};
export function CategoryIcon({ category, className }: { category: string; className?: string }) {
  const I = CAT_ICON[category] ?? Package;
  return <I className={className} aria-hidden />;
}

const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');
/** Photo URLs come back as /api/lost-found/photos/:id; prefix with the app base path. */
export function photoSrc(url: string) {
  if (/^(https?:|blob:|data:)/.test(url)) return url;
  return `${BASE}${url.startsWith('/') ? url : `/${url}`}`;
}

export function StatusBadge({ status, className }: { status: LostStatus; className?: string }) {
  const m = STATUS_META[status];
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-bold', m.chip, className)} data-testid={`status-${status}`}>
      <span className={cn('h-1.5 w-1.5 rounded-full', m.dot)} /> {m.label}
    </span>
  );
}

export function fmtDay(iso: string) {
  if (!iso) return '';
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
}
export function fmtWhen(iso: string) {
  if (!iso) return '';
  return new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** Invalidate everything Lost & Found touches, plus activity and analytics. */
export function invalidateLost(qc: QueryClient) {
  return qc.invalidateQueries({
    predicate: (q) => {
      const k = String(q.queryKey[0] ?? '');
      return k.startsWith('/api/lost-found') || k.startsWith('/api/activity') || k.startsWith('/api/analytics');
    },
  });
}

/* ---------- photo handling ---------- */

const ALLOWED = ['image/jpeg', 'image/png', 'image/webp'] as const;
type Allowed = (typeof ALLOWED)[number];
const MAX_BYTES = 5 * 1024 * 1024;
const COMPRESS_OVER = 1.5 * 1024 * 1024;
const MAX_EDGE = 2400;
export const MAX_PHOTOS = 3;

async function compress(file: File): Promise<File> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('This image could not be read. Use a JPEG, PNG or WebP photo.'));
      i.src = url;
    });
    const scale = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/jpeg', 0.84));
    if (!blob) throw new Error('Could not prepare this photo.');
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function prepare(file: File): Promise<File> {
  const ok = (ALLOWED as readonly string[]).includes(file.type);
  if (!ok || file.size > COMPRESS_OVER) {
    try {
      const out = await compress(file);
      if (ok && out.size >= file.size && file.size <= MAX_BYTES) return file;
      return out;
    } catch (e) {
      if (!ok) throw new Error('Only JPEG, PNG or WebP photos are accepted.');
      if (file.size > MAX_BYTES) throw e;
    }
  }
  return file;
}

async function uploadPhoto(raw: File): Promise<LostPhoto> {
  const file = await prepare(raw);
  if (file.size > MAX_BYTES) throw new Error('Photo is larger than 5 MB even after compression.');
  const name = (file.name || 'photo.jpg').slice(0, 150);
  const { uploadId, uploadURL } = await requestLostPhotoUpload({ name, size: file.size, contentType: file.type as Allowed });
  const put = await fetch(uploadURL, { method: 'PUT', body: file, headers: { 'Content-Type': file.type } });
  if (!put.ok) throw new Error(`Upload failed (${put.status}). Try again.`);
  return completeLostPhotoUpload({ uploadId });
}

type Draft = { key: string; preview: string; state: 'uploading' | 'ready' | 'error'; photo?: LostPhoto; error?: string; idMsg?: string; idBusy?: boolean };

/* ---------- member suggestions ---------- */

function MemberSuggest({ q, onPick, big }: { q: string; onPick: (m: { id: string; name: string; slot: string }) => void; big?: boolean }) {
  const [debounced, setDebounced] = useState(q.trim());
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  const params = { q: debounced };
  const enabled = debounced.length >= 2;
  const res = useSearchLostFoundMembers(params, { query: { queryKey: getSearchLostFoundMembersQueryKey(params), enabled, staleTime: 30_000 } });
  if (!enabled) return null;
  if (res.isLoading) return <p className="mt-1.5 text-xs text-muted-foreground" data-testid="text-member-loading">Checking member records</p>;
  if (res.isError) return <p className="mt-1.5 text-xs text-muted-foreground">Member suggestions are unavailable for your role. The typed name is kept.</p>;
  const list = res.data ?? [];
  if (!list.length) return <p className="mt-1.5 text-xs text-muted-foreground" data-testid="text-member-none">No matching member records. The typed name is kept as written.</p>;
  return (
    <div className="mt-2 rounded-xl border bg-background p-2" data-testid="list-member-suggestions">
      <div className="mb-1 px-1 text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Possible matches. Link only if certain.</div>
      <div className="flex flex-wrap gap-1.5">
        {list.slice(0, 6).map((m) => (
          <button key={m.id} type="button" onClick={() => onPick(m)} className={cn('rounded-lg border bg-card px-2.5 text-left text-sm hover:border-primary focus-visible:outline-2 focus-visible:outline-ring', big ? 'min-h-12' : 'min-h-9')} data-testid={`button-member-${m.id}`}>
            <span className="font-semibold">{m.name}</span>
            <span className="ml-1.5 font-mono text-xs text-muted-foreground">{m.slot}{m.memberNumber ? ` · #${m.memberNumber}` : ''}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/* ---------- intake / edit form ---------- */

type FormState = {
  category: LostCategory | ''; description: string; locationFound: string; dateFound: string;
  brand: string; colour: string; identifyingMarks: string; cartNumber: string; suspectedOwner: string;
  memberId: string; storageLocation: string; notes: string;
};

function initial(item?: LostItem): FormState {
  return {
    category: item?.category ?? '', description: item?.description ?? '', locationFound: item?.locationFound ?? '',
    dateFound: item?.dateFound ?? todayISO(), brand: item?.brand ?? '', colour: item?.colour ?? '',
    identifyingMarks: item?.identifyingMarks ?? '', cartNumber: item?.cartNumber ?? '', suspectedOwner: item?.suspectedOwner ?? '',
    memberId: item?.memberId ?? '', storageLocation: item?.storageLocation ?? '', notes: item?.notes ?? '',
  };
}

function Field({ id, label, required, hint, error, children }: { id: string; label: string; required?: boolean; hint?: ReactNode; error?: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={id} className="text-sm font-semibold">
        {label} {required ? <span className="text-accent" aria-hidden>*</span> : <span className="font-normal text-muted-foreground">(optional)</span>}
      </Label>
      {children}
      {error && <p className="text-sm font-medium text-destructive" role="alert" data-testid={`error-${id}`}>{error}</p>}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function IntakeForm({
  item, config, kiosk, staffReady = true, staffName, onDone, onCancel,
}: {
  item?: LostItem; config?: LostFoundConfig; kiosk?: boolean; staffReady?: boolean; staffName?: string;
  onDone: (item: LostItem) => void; onCancel: () => void;
}) {
  const editing = !!item;
  const [f, setF] = useState<FormState>(() => initial(item));
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({});
  const [kept, setKept] = useState<LostPhoto[]>(() => item?.photos ?? []);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [linked, setLinked] = useState<{ id: string; name: string; slot: string } | null>(() => (item?.memberId ? { id: item.memberId, name: item.suspectedOwner || 'Linked member', slot: '' } : null));
  const [photoErr, setPhotoErr] = useState('');
  const [showMore, setShowMore] = useState(editing || !kiosk);
  const cameraRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const previews = useRef<string[]>([]);
  const create = useCreateLostItem();
  const update = useUpdateLostItem();
  const mutation = editing ? update : create;

  useEffect(() => () => previews.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => {
    setF((p) => ({ ...p, [k]: v }));
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const count = kept.length + drafts.length;
  const uploading = drafts.some((d) => d.state === 'uploading');

  const addFiles = (list: FileList | null) => {
    setPhotoErr('');
    if (!list?.length) return;
    const room = MAX_PHOTOS - count;
    const files = Array.from(list).slice(0, Math.max(0, room));
    if (list.length > room) setPhotoErr(`Up to ${MAX_PHOTOS} photos per item. Extra photos were skipped.`);
    files.forEach((file) => {
      const key = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const preview = URL.createObjectURL(file);
      previews.current.push(preview);
      setDrafts((d) => [...d, { key, preview, state: 'uploading' }]);
      uploadPhoto(file)
        .then((photo) => setDrafts((d) => d.map((x) => (x.key === key ? { ...x, state: 'ready', photo } : x))))
        .catch((e) => setDrafts((d) => d.map((x) => (x.key === key ? { ...x, state: 'error', error: errMsg(e) } : x))));
    });
  };

  const identify = (key: string, photoId: string) => {
    setDrafts((d) => d.map((x) => (x.key === key ? { ...x, idBusy: true } : x)));
    identifyLostPhoto({ uploadId: photoId })
      .then((r) => {
        const s = r.suggestions;
        if (r.available && s) {
          // Suggestions only fill empty fields; staff review everything before saving.
          setF((p) => ({
            ...p,
            category: p.category || s.category || '',
            description: p.description || s.description || '',
            brand: p.brand || s.brand || '',
            colour: p.colour || s.colour || '',
            identifyingMarks: p.identifyingMarks || s.identifyingMarks || '',
          }));
          setShowMore(true);
        }
        setDrafts((d) => d.map((x) => (x.key === key ? { ...x, idBusy: false, idMsg: r.available ? 'Suggestions added to empty fields. Review them before saving.' : r.message || 'Racked AI image identification is not configured. Enter details manually.' } : x)));
      })
      .catch((e) => setDrafts((d) => d.map((x) => (x.key === key ? { ...x, idBusy: false, idMsg: `Identification unavailable: ${errMsg(e)}. Enter details manually.` } : x))));
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const errs: typeof errors = {};
    if (!f.category) errs.category = 'Choose a category.';
    if (!f.description.trim()) errs.description = 'Describe the item so a member could recognise it.';
    if (!f.locationFound.trim()) errs.locationFound = 'Where was it found?';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.dateFound)) errs.dateFound = 'Enter the date found.';
    else if (f.dateFound > todayISO()) errs.dateFound = 'Date found cannot be in the future.';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    if (uploading) return;
    const photoIds = [...kept.map((p) => p.id), ...drafts.filter((d) => d.state === 'ready' && d.photo).map((d) => d.photo!.id)].slice(0, MAX_PHOTOS);
    const opt = (v: string) => (editing ? v.trim() : v.trim() || undefined);
    const data: LostItemInput = {
      category: f.category as LostCategory,
      description: f.description.trim(),
      locationFound: f.locationFound.trim(),
      dateFound: f.dateFound,
      brand: opt(f.brand), colour: opt(f.colour), identifyingMarks: opt(f.identifyingMarks), cartNumber: opt(f.cartNumber),
      suspectedOwner: opt(f.suspectedOwner),
      memberId: linked ? linked.id : editing ? '' : undefined,
      storageLocation: opt(f.storageLocation), notes: opt(f.notes),
      photoIds,
    };
    if (editing && item) update.mutate({ id: item.id, data: { ...data, revision: item.revision } }, { onSuccess: onDone });
    else create.mutate({ data }, { onSuccess: onDone });
  };

  const big = kiosk;
  const inputCls = big ? 'h-14 text-lg' : 'h-11';
  const canRemovePersisted = !!config?.canManage;
  const storageOff = config && !config.storageAvailable;

  return (
    <form onSubmit={submit} noValidate className="space-y-5" data-testid="form-lost-intake">
      {/* Photos */}
      <section aria-labelledby="lf-photos" className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 id="lf-photos" className="font-display text-lg font-bold">Photos <span className="text-sm font-normal text-muted-foreground">({count}/{MAX_PHOTOS}, optional)</span></h3>
          <span className="text-xs text-muted-foreground">JPEG, PNG or WebP, up to 5 MB. Large photos are compressed.</span>
        </div>
        <div className="flex items-start gap-2 rounded-xl border border-[hsl(46_80%_45%/0.6)] bg-[hsl(46_95%_58%/0.15)] px-3 py-2 text-sm" data-testid="text-photo-warning">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>Do not photograph card numbers, ID documents, phone screens or other sensitive personal details. Photograph the item, not its contents.</span>
        </div>
        {storageOff ? (
          <p className="rounded-xl border bg-muted/50 px-3 py-2 text-sm text-muted-foreground" data-testid="text-storage-off">Photo storage is not available right now. You can still log the item without photos.</p>
        ) : (
          <div className={cn('grid gap-2', big ? 'grid-cols-2' : 'grid-cols-2 sm:flex sm:flex-wrap')}>
            <Button type="button" variant="outline" disabled={count >= MAX_PHOTOS} onClick={() => cameraRef.current?.click()} className={cn(big ? 'h-16 text-lg' : 'h-11')} data-testid="button-photo-camera">
              <Camera /> Take photo
            </Button>
            <Button type="button" variant="outline" disabled={count >= MAX_PHOTOS} onClick={() => fileRef.current?.click()} className={cn(big ? 'h-16 text-lg' : 'h-11')} data-testid="button-photo-upload">
              <ImagePlus /> Upload file
            </Button>
            <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} data-testid="input-photo-camera" />
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} data-testid="input-photo-file" />
          </div>
        )}
        {photoErr && <p className="text-sm font-medium text-destructive" role="alert">{photoErr}</p>}
        {(kept.length > 0 || drafts.length > 0) && (
          <div className="grid grid-cols-3 gap-2">
            {kept.map((p) => (
              <div key={p.id} className="relative overflow-hidden rounded-xl border bg-muted" data-testid={`photo-kept-${p.id}`}>
                <img src={photoSrc(p.url)} alt={p.name} className="aspect-square w-full object-cover" />
                {canRemovePersisted ? (
                  <button type="button" onClick={() => setKept((k) => k.filter((x) => x.id !== p.id))} className="absolute right-1.5 top-1.5 flex h-9 w-9 items-center justify-center rounded-full bg-foreground/80 text-background" aria-label={`Remove saved photo ${p.name}`} data-testid={`button-remove-kept-${p.id}`}>
                    <X className="h-4 w-4" />
                  </button>
                ) : (
                  <span className="absolute bottom-1 left-1 rounded bg-foreground/70 px-1.5 text-[10px] font-semibold text-background">Saved</span>
                )}
              </div>
            ))}
            {drafts.map((d) => (
              <div key={d.key} className="space-y-1" data-testid={`photo-draft-${d.key}`}>
                <div className="relative overflow-hidden rounded-xl border bg-muted">
                  <img src={d.preview} alt="New photo preview" className={cn('aspect-square w-full object-cover', d.state !== 'ready' && 'opacity-60')} />
                  {d.state === 'uploading' && <span className="absolute inset-0 flex items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-primary" /><span className="sr-only">Uploading</span></span>}
                  {d.state === 'error' && <span className="absolute inset-x-1 bottom-1 rounded bg-destructive px-1.5 py-0.5 text-[11px] font-semibold text-destructive-foreground">{d.error}</span>}
                  <button type="button" onClick={() => setDrafts((all) => all.filter((x) => x.key !== d.key))} className="absolute right-1.5 top-1.5 flex h-9 w-9 items-center justify-center rounded-full bg-foreground/80 text-background" aria-label="Remove new photo" data-testid={`button-remove-draft-${d.key}`}>
                    <X className="h-4 w-4" />
                  </button>
                </div>
                {d.state === 'ready' && d.photo && !d.idMsg && (
                  <Button type="button" size="sm" variant="ghost" className="h-9 w-full text-xs" disabled={d.idBusy} onClick={() => identify(d.key, d.photo!.id)} data-testid={`button-identify-${d.key}`}>
                    {d.idBusy ? <Loader2 className="animate-spin" /> : <Sparkles />} Identify with Racked AI
                  </Button>
                )}
                {d.idMsg && <p className="text-[11px] leading-snug text-muted-foreground" data-testid="text-identify-message">{d.idMsg}</p>}
              </div>
            ))}
          </div>
        )}
        {config && !config.visionAvailable && drafts.length === 0 && (
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground" data-testid="text-vision-off"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />{config.visionMessage || 'Racked AI image identification is optional and not configured. Enter details manually.'}</p>
        )}
      </section>

      {/* Required */}
      <section className="grid gap-4 sm:grid-cols-2">
        <div className={cn(big && 'sm:col-span-2')}>
        <Field id="lf-category" label="Category" required error={errors.category}>
          {big ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Category">
              {CATEGORIES.map((c) => (
                <button key={c} type="button" role="radio" aria-checked={f.category === c} onClick={() => set('category', c)} className={cn('flex min-h-16 min-w-0 items-center gap-2 rounded-2xl border-2 px-3 py-2 text-left font-semibold', f.category === c ? 'border-primary bg-primary text-primary-foreground' : 'bg-card')} data-testid={`option-category-${c}`}>
                  <CategoryIcon category={c} className="h-5 w-5 shrink-0" /> <span className="min-w-0 break-words">{c}</span>
                </button>
              ))}
            </div>
          ) : (
            <select id="lf-category" value={f.category} onChange={(e) => set('category', e.target.value as LostCategory)} className={cn('w-full rounded-md border border-input bg-background px-3 text-base', inputCls)} aria-invalid={!!errors.category} data-testid="select-category">
              <option value="">Choose a category</option>
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          )}
        </Field>
        </div>
        <Field id="lf-date" label="Date found" required error={errors.dateFound}>
          <Input id="lf-date" type="date" value={f.dateFound} max={todayISO()} onChange={(e) => set('dateFound', e.target.value)} className={inputCls} aria-invalid={!!errors.dateFound} data-testid="input-date-found" />
        </Field>
        <div className="sm:col-span-2">
          <Field id="lf-description" label="Description" required error={errors.description} hint="Colour, brand and what it is. Example: Black Titleist driver headcover, white lettering.">
            <Textarea id="lf-description" value={f.description} maxLength={500} rows={big ? 3 : 2} onChange={(e) => set('description', e.target.value)} className={cn(big && 'text-lg')} aria-invalid={!!errors.description} data-testid="input-description" />
          </Field>
        </div>
        <Field id="lf-location" label="Location found" required error={errors.locationFound}>
          <Input id="lf-location" value={f.locationFound} maxLength={160} onChange={(e) => set('locationFound', e.target.value)} placeholder="Range tee, 9th green, locker room" className={inputCls} aria-invalid={!!errors.locationFound} list="lf-location-hints" data-testid="input-location" />
          <datalist id="lf-location-hints">
            {['Driving range', 'Practice green', 'Pro shop', 'Bag room', 'Locker room', 'Clubhouse', 'Halfway house', 'Cart barn', 'Parking lot'].map((l) => <option key={l} value={l} />)}
          </datalist>
        </Field>
        <Field id="lf-cart" label="Cart number" hint={config?.carts.length ? 'Pick a cart or type the number.' : 'No cart registry is set up. Type the number shown on the cart.'}>
          <Input id="lf-cart" value={f.cartNumber} maxLength={40} onChange={(e) => set('cartNumber', e.target.value)} placeholder="Leave blank if not on a cart" className={inputCls} list={config?.carts.length ? 'lf-carts' : undefined} data-testid="input-cart" />
          {!!config?.carts.length && <datalist id="lf-carts">{config.carts.map((c) => <option key={c} value={c} />)}</datalist>}
        </Field>
      </section>

      {!showMore ? (
        <Button type="button" variant="ghost" className="h-12 w-full border border-dashed text-base" onClick={() => setShowMore(true)} data-testid="button-more-details">
          Add brand, colour or notes (optional)
        </Button>
      ) : (
        <section className="grid gap-4 sm:grid-cols-2">
          <Field id="lf-brand" label="Brand">
            <Input id="lf-brand" value={f.brand} maxLength={100} onChange={(e) => set('brand', e.target.value)} className={inputCls} data-testid="input-brand" />
          </Field>
          <Field id="lf-colour" label="Colour">
            <Input id="lf-colour" value={f.colour} maxLength={80} onChange={(e) => set('colour', e.target.value)} className={inputCls} data-testid="input-colour" />
          </Field>
          <div className="sm:col-span-2">
            <Field id="lf-marks" label="Identifying marks" hint="Engraving, initials, stickers, damage.">
              <Input id="lf-marks" value={f.identifyingMarks} maxLength={500} onChange={(e) => set('identifyingMarks', e.target.value)} className={inputCls} data-testid="input-marks" />
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Field id="lf-owner" label="Suspected owner" hint={kiosk ? 'Type a name or member number if one is written on the item.' : 'A name or member number seen on the item. Suggestions never assign ownership automatically.'}>
              <Input id="lf-owner" value={f.suspectedOwner} maxLength={160} onChange={(e) => set('suspectedOwner', e.target.value)} className={inputCls} autoComplete="off" data-testid="input-suspected-owner" />
              {linked ? (
                <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-[hsl(172_45%_32%/0.4)] bg-[hsl(172_45%_32%/0.08)] px-3 py-2 text-sm" data-testid="text-linked-member">
                  <span className="flex items-center gap-2"><UserCheck className="h-4 w-4" /> Linked to member record: <b>{linked.name}</b>{linked.slot && <span className="font-mono text-xs">{linked.slot}</span>}</span>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setLinked(null)} data-testid="button-unlink-member">Unlink</Button>
                </div>
              ) : (
                !kiosk && config?.canBrowse && (
                  <MemberSuggest q={f.suspectedOwner} onPick={(m) => { setLinked(m); if (!f.suspectedOwner.trim()) set('suspectedOwner', m.name); }} />
                )
              )}
            </Field>
          </div>
          <Field id="lf-storage" label="Storage location" hint="Where the item is kept now.">
            <Input id="lf-storage" value={f.storageLocation} maxLength={160} onChange={(e) => set('storageLocation', e.target.value)} placeholder="Lost & found bin, shelf B" className={inputCls} data-testid="input-storage" />
          </Field>
          <Field id="lf-notes" label="Notes">
            <Textarea id="lf-notes" value={f.notes} maxLength={2000} rows={2} onChange={(e) => set('notes', e.target.value)} data-testid="input-notes" />
          </Field>
        </section>
      )}

      <InlineError error={mutation.error} />
      {kiosk && !staffReady && (
        <p className="rounded-xl border-2 border-accent bg-accent/10 px-3 py-3 text-base font-semibold" role="status" data-testid="text-kiosk-select-staff">Tap your name tile at the top of the screen before saving. Your details here are kept.</p>
      )}
      <div className={cn('flex gap-2', big ? 'flex-col-reverse sm:flex-row' : 'flex-col-reverse sm:flex-row sm:justify-end')}>
        <Button type="button" variant="outline" onClick={onCancel} className={cn(big ? 'h-16 text-lg sm:flex-1' : 'h-11')} data-testid="button-cancel-intake">Cancel</Button>
        <Button type="submit" disabled={mutation.isPending || uploading || (kiosk && !staffReady)} className={cn(big ? 'h-16 text-xl sm:flex-[2]' : 'h-11')} data-testid="button-save-item">
          {mutation.isPending && <Loader2 className="animate-spin" />}
          {uploading ? 'Waiting for photos' : editing ? 'Save changes' : kiosk && staffName ? `Log item as ${staffName}` : 'Log found item'}
        </Button>
      </div>
    </form>
  );
}

/* ---------- analytics section ---------- */

function CountTable({ title, rows, testId, unit = 'items' }: { title: string; rows: LostCount[]; testId: string; unit?: string }) {
  return (
    <div data-testid={testId}>
      <div className="mb-2 text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">{title}</div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing recorded in this range.</p>
      ) : (
        <table className="w-full text-sm">
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-t first:border-t-0">
                <td className="py-1.5 pr-2 font-medium">{r.label}</td>
                <td className="w-14 py-1.5 text-right font-mono tabular-nums">{r.count}<span className="sr-only"> {unit}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export function LostFoundAnalytics({ from, to }: { from?: string; to?: string }) {
  const params = { from, to };
  const m = useGetLostFoundMetrics(params, { query: { queryKey: getGetLostFoundMetricsQueryKey(params), refetchInterval: 15_000 } });
  return (
    <Panel testId="panel-lost-found-metrics" className="break-inside-avoid">
      <SectionTitle kicker="Lost & Found" title="Found, returned and still waiting" />
      {m.isLoading ? (
        <BlockSkeleton h="h-40" />
      ) : m.isError || !m.data ? (
        <InlineError error={m.error ?? new Error('Lost & Found metrics did not load')} />
      ) : m.data.totalFound === 0 && m.data.unclaimed === 0 ? (
        <div className="flex items-center gap-3 rounded-2xl border border-dashed p-5 text-sm text-muted-foreground" data-testid="empty-lost-metrics">
          <PackageSearch className="h-6 w-6" /> No found items were logged in this range.
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              { k: 'found', l: 'Items found', v: m.data.totalFound.toLocaleString() },
              { k: 'returned', l: 'Returned', v: m.data.totalReturned.toLocaleString() },
              { k: 'rate', l: 'Return rate', v: `${m.data.returnRate.toFixed(1)}%` },
              { k: 'unclaimed', l: 'Unclaimed now', v: m.data.unclaimed.toLocaleString() },
            ].map((x) => (
              <div key={x.k} className="rounded-2xl border bg-background p-3" data-testid={`lost-metric-${x.k}`}>
                <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">{x.l}</div>
                <div className="font-display text-3xl font-extrabold tabular-nums">{x.v}</div>
              </div>
            ))}
          </div>
          <div className="grid gap-5 md:grid-cols-3">
            <CountTable title="Common categories" rows={m.data.categories} testId="table-lost-categories" />
            <CountTable title="Common found locations" rows={m.data.locations} testId="table-lost-locations" />
            <CountTable title="Returns over time" rows={m.data.trends} testId="table-lost-trends" unit="returns" />
          </div>
          {m.data.definition && <p className="text-xs text-muted-foreground" data-testid="text-lost-definition">{m.data.definition}</p>}
        </div>
      )}
    </Panel>
  );
}
