import { useEffect, useMemo, useState } from 'react';
import { useSearch } from 'wouter';
import {
  useGetBagRoom, getGetBagRoomQueryKey, useSearchBagRoom, getSearchBagRoomQueryKey, useGetBagRoomSlot, getGetBagRoomSlotQueryKey,
  type SlotView, type StorageLayout,
} from '@workspace/api-client-react';
import { Search, ZoomIn, ZoomOut, X, Map as MapIcon, PencilRuler, Eye, Clock, AlertTriangle, ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState, ErrorPanel, SlotTag } from '@/components/kit';
import { ActionLink, BlockSkeleton, DemoResetButton, Panel, type LinkHandler } from '@/components/intel-kit';
import { BagRoomCanvas, SlotLegend, STATE_ICON } from '@/components/bag-room-canvas';
import { BagRoomEditor } from '@/components/bag-room-editor';
import { useWorkspace, isSupervisor } from '@/hooks/use-workspace';
import { POLL_MS, SLOT_META, VERIFY_LABEL, slotState } from '@/lib/intel';
import { useRegional } from '@/hooks/use-regional';
import { cn } from '@/lib/utils';

function SlotDetails({ label, fallback, onClose, onLink, onJump }: { label: string; fallback?: SlotView; onClose: () => void; onLink?: LinkHandler; onJump: (l: string) => void }) {
  const { prettyDate, fmtTime, stamp } = useRegional();
  const q = useGetBagRoomSlot({ slot: label }, { query: { queryKey: getGetBagRoomSlotQueryKey({ slot: label }), refetchInterval: POLL_MS } });
  const s = q.data ?? fallback;
  const st = slotState(s);
  const Icon = STATE_ICON[st];
  return (
    <Panel testId="panel-slot-details" className="border-2 border-primary">
      <div className="mb-3 flex items-start justify-between gap-3">
        <SlotTag slot={label} size="lg" />
        <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close details" data-testid="button-close-slot"><X className="!size-5" /></Button>
      </div>
      {q.isLoading && !s ? <BlockSkeleton h="h-40" /> : q.isError && !s ? <ErrorPanel error={q.error} onRetry={() => q.refetch()} /> : !s ? null : (
        <div className="space-y-4">
          <span className={cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-bold', SLOT_META[st].cell)} data-testid="status-slot-state"><Icon className="h-4 w-4" />{SLOT_META[st].label}</span>
          {s.bagId ? (
            <div>
              <div className="font-display text-2xl font-extrabold leading-tight" data-testid="text-slot-member">{s.name}</div>
              <div className="text-sm text-muted-foreground">{s.description || 'No description'}</div>
            </div>
          ) : <p className="text-muted-foreground">No registry bag is assigned to this slot.</p>}
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div><dt className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Assigned slot</dt><dd className="font-mono font-bold">{s.label}</dd></div>
            <div><dt className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Rack</dt><dd className="font-semibold">{s.rackName || 'Not on the map'}</dd></div>
            <div><dt className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Recorded stage</dt><dd className="font-semibold capitalize" data-testid="text-slot-status">{s.status ? s.status.replace(/_/g, ' ') : 'None'}{s.location && ` · ${s.location}`}</dd></div>
            <div><dt className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Tee time</dt><dd className="font-semibold">{s.teeTime ? `${fmtTime(s.teeTime)}${s.date ? ` · ${prettyDate(s.date)}` : ''}` : 'None scheduled'}</dd></div>
            <div className="col-span-2"><dt className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Physical whereabouts</dt>
              <dd className="font-semibold" data-testid="text-slot-verification">{VERIFY_LABEL[s.verification] ?? s.verification}
                {s.verifiedLocation && <span className="block text-xs font-normal text-muted-foreground">Last confirmed at {s.verifiedLocation}{s.verifiedAt && `, ${stamp(s.verifiedAt)}`}</span>}
              </dd></div>
          </dl>
          {s.issues.length > 0 && (
            <div className="space-y-2">
              {s.issues.map((i) => (
                <div key={i.id} className="rounded-2xl border-2 border-accent/60 bg-accent/10 p-3" data-testid={`issue-${i.id}`}>
                  <div className="flex items-center gap-2 text-sm font-bold"><AlertTriangle className="h-4 w-4" /> Open {i.type} report</div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                    <button type="button" className="rounded-lg border bg-card px-2 py-1 font-mono font-bold" onClick={() => onJump(i.assignedSlot)} data-testid={`button-jump-assigned-${i.id}`}>Assigned {i.assignedSlot}</button>
                    {i.foundSlot && <button type="button" className="rounded-lg border-2 border-dashed border-accent bg-card px-2 py-1 font-mono font-bold" onClick={() => onJump(i.foundSlot)} data-testid={`button-jump-found-${i.id}`}>Found {i.foundSlot}</button>}
                    {i.href && <ActionLink href={i.href} onLink={onLink} className="min-h-9" testId={`link-issue-${i.id}`}>Open report</ActionLink>}
                  </div>
                </div>
              ))}
            </div>
          )}
          {s.recentActivity.length > 0 && (
            <div>
              <div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Recent activity</div>
              <ul className="divide-y text-sm">
                {s.recentActivity.map((a, i) => (
                  <li key={i} className="flex items-center justify-between gap-2 py-1.5"><span className="min-w-0 truncate">{a.action}{a.status && ` · ${a.status.replace(/_/g, ' ')}`}</span><span className="shrink-0 text-xs text-muted-foreground"><Clock className="mr-1 inline h-3 w-3" />{stamp(a.createdAt)}</span></li>
                ))}
              </ul>
            </div>
          )}
          {s.bagId && !onLink && <div className="flex flex-wrap gap-2"><ActionLink href={`/registry?q=${encodeURIComponent(s.label)}`} testId="link-slot-registry">Registry</ActionLink>{s.taskId && <ActionLink href={`/pull-list?${new URLSearchParams({ q: s.label, ...(s.date ? { date: s.date } : {}) })}`} testId="link-slot-pull">Pull list</ActionLink>}</div>}
        </div>
      )}
    </Panel>
  );
}

function PhoneBrowser({ layout, slots, onSelect, selected }: { layout: StorageLayout; slots: Map<string, SlotView>; onSelect: (l: string) => void; selected: string | null }) {
  return (
    <div className="space-y-3 md:hidden" data-testid="phone-rack-browser">
      {layout.areas.map((a) => (
        <div key={a.id}>
          <div className="mb-1 text-xs font-bold uppercase tracking-[0.18em] text-accent">{a.name}</div>
          {layout.racks.filter((r) => r.areaId === a.id).map((r) => (
            <details key={r.id} className="group mb-2 rounded-2xl border bg-card" open={!!selected && r.slots.some((l) => l.toUpperCase() === selected)}>
              <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between px-4 font-semibold">{r.name} <span className="flex items-center gap-2 text-xs text-muted-foreground">{r.slots.length} slots<ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" /></span></summary>
              <ul className="divide-y border-t">
                {r.slots.map((l) => {
                  const sv = slots.get(l.toUpperCase());
                  const st = slotState(sv);
                  const Icon = STATE_ICON[st];
                  return (
                    <li key={l}>
                      <button type="button" onClick={() => onSelect(l.toUpperCase())} className={cn('flex min-h-12 w-full items-center gap-3 px-4 text-left', selected === l.toUpperCase() && 'bg-secondary')} data-testid={`row-slot-${l}`}>
                        <span className="w-16 font-mono font-bold">{l}</span>
                        <span className="min-w-0 flex-1 truncate text-sm">{sv?.name || 'Empty'}</span>
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground"><Icon className="h-3.5 w-3.5" />{SLOT_META[st].label}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </details>
          ))}
        </div>
      ))}
    </div>
  );
}

export function BagRoomMapView({ onLink, embedded, initialSlot }: { onLink?: LinkHandler; embedded?: boolean; initialSlot?: string | null }) {
  const { stamp } = useRegional();
  const { data: ws } = useWorkspace();
  const sup = isSupervisor(ws?.role) && !embedded;
  const search = useSearch();
  const room = useGetBagRoom({ query: { queryKey: getGetBagRoomQueryKey(), refetchInterval: POLL_MS } });
  const [selected, setSelected] = useState<string | null>(() => (initialSlot ?? new URLSearchParams(search).get('slot'))?.toUpperCase() || null);
  const [q, setQ] = useState('');
  const [dq, setDq] = useState('');
  const [zoom, setZoom] = useState(1);
  const [area, setArea] = useState('');
  const [mode, setMode] = useState<'view' | 'edit' | 'preview'>('view');
  const [previewLayout, setPreviewLayout] = useState<StorageLayout | null>(null);

  useEffect(() => { if (initialSlot) setSelected(initialSlot.toUpperCase()); }, [initialSlot]);
  useEffect(() => { const s = new URLSearchParams(search).get('slot'); if (s && !initialSlot) setSelected(s.toUpperCase()); }, [search, initialSlot]);
  useEffect(() => { const t = setTimeout(() => setDq(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  const results = useSearchBagRoom({ q: dq }, { query: { queryKey: getSearchBagRoomQueryKey({ q: dq }), enabled: dq.length > 0 } });

  const slotMap = useMemo(() => new Map((room.data?.slots ?? []).map((s) => [s.label.toUpperCase(), s])), [room.data]);
  const layout = mode === 'preview' && previewLayout ? previewLayout : room.data?.published;
  const mapped = useMemo(() => new Set((layout?.racks ?? []).flatMap((r) => r.slots.map((l) => l.toUpperCase()))), [layout]);
  const unmapped = useMemo(() => (room.data?.slots ?? []).filter((s) => !mapped.has(s.label.toUpperCase()) && s.bagId), [room.data, mapped]);
  const found = useMemo(() => new Set((room.data?.slots ?? []).flatMap((s) => s.issues.map((i) => i.foundSlot.toUpperCase())).filter(Boolean)), [room.data]);
  const highlights = useMemo(() => {
    const sv = selected ? slotMap.get(selected) : undefined;
    return new Set((sv?.issues ?? []).flatMap((i) => [i.assignedSlot.toUpperCase(), i.foundSlot.toUpperCase()]).filter(Boolean));
  }, [selected, slotMap]);
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    (room.data?.slots ?? []).forEach((s) => { const k = slotState(s); c[k] = (c[k] ?? 0) + 1; });
    return c;
  }, [room.data]);

  const select = (l: string) => {
    const label = l.toUpperCase();
    setSelected(label);
    const rack = layout?.racks.find((r) => r.slots.some((s) => s.toUpperCase() === label));
    if (rack && area && rack.areaId !== area) setArea('');
  };
  useEffect(() => {
    if (!selected) return;
    const t = setTimeout(() => document.getElementById(`slot-cell-${selected}`)?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' }), 60);
    return () => clearTimeout(t);
  }, [selected, area, zoom, layout]);

  if (room.isLoading) return <div className="space-y-4"><BlockSkeleton h="h-16" /><BlockSkeleton h="h-[60vh]" /></div>;
  if (room.isError || !room.data) return <ErrorPanel title="Bag room map did not load" error={room.error} onRetry={() => room.refetch()} />;
  const r = room.data;

  return (
    <div className={cn('mx-auto max-w-[1500px]', embedded && 'max-w-none')}>
      {!embedded && (
        <div className="rise mb-5 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <div className="mb-1 text-xs font-bold uppercase tracking-[0.2em] text-accent">Where every bag lives</div>
            <h1 className="font-display text-4xl font-extrabold leading-none md:text-5xl" data-testid="text-page-title">Bag room map</h1>
            <p className="mt-2 text-sm text-muted-foreground">{r.publishedAt ? `Published ${stamp(r.publishedAt)} · revision ${r.revision}` : 'Not yet published'} &middot; slots come from the bag registry</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <DemoResetButton />
            {sup && (
              <div className="flex rounded-2xl border bg-card p-1">
                <button type="button" onClick={() => setMode('view')} className={cn('min-h-11 rounded-xl px-4 text-sm font-bold', mode === 'view' ? 'bg-primary text-primary-foreground' : '')} data-testid="button-mode-view"><MapIcon className="mr-1.5 inline h-4 w-4" />Live map</button>
                <button type="button" onClick={() => setMode('edit')} className={cn('min-h-11 rounded-xl px-4 text-sm font-bold', mode === 'edit' ? 'bg-primary text-primary-foreground' : '')} data-testid="button-mode-edit"><PencilRuler className="mr-1.5 inline h-4 w-4" />Edit layout</button>
              </div>
            )}
          </div>
        </div>
      )}

      {sup && (
        <div hidden={mode !== 'edit'}>
          <BagRoomEditor room={r} onRefresh={() => room.refetch()} onPreview={(l) => { setPreviewLayout(l); setMode('preview'); }} />
        </div>
      )}
      {!(sup && mode === 'edit') && (
        <>
          {mode === 'preview' && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-dashed border-primary bg-[hsl(46_95%_58%/0.25)] p-3" data-testid="banner-preview">
              <span className="font-semibold"><Eye className="mr-2 inline h-4 w-4" />Draft preview. Staff still see the published map.</span>
              <Button variant="outline" onClick={() => setMode('edit')} data-testid="button-back-editor">Back to editor</Button>
            </div>
          )}
          <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="relative flex-1">
              <Search className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Member, number, bag description, slot or rack" className="h-14 pl-12 text-base" data-testid="input-map-search" />
              {dq && (
                <div className="absolute inset-x-0 top-full z-30 mt-2 max-h-80 overflow-y-auto rounded-2xl border bg-popover p-1 shadow-lg" data-testid="list-search-results">
                  {results.isLoading ? <div className="p-3 text-sm text-muted-foreground">Searching</div>
                    : results.isError ? <div className="p-3 text-sm text-destructive">Search failed. Try again.</div>
                    : (results.data ?? []).length === 0 ? <div className="p-3 text-sm text-muted-foreground">No slot, member or rack matches "{dq}".</div>
                    : results.data!.map((s) => {
                      const st = slotState(s);
                      const Icon = STATE_ICON[st];
                      return (
                        <button key={s.label} type="button" onClick={() => { select(s.label); setQ(''); }} className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left hover:bg-secondary" data-testid={`result-slot-${s.label}`}>
                          <span className="w-16 font-mono font-bold">{s.label}</span>
                          <span className="min-w-0 flex-1 truncate"><span className="font-semibold">{s.name || 'Empty slot'}</span><span className="text-sm text-muted-foreground"> {s.rackName && `· ${s.rackName}`} {s.description && `· ${s.description}`}</span></span>
                          <span className="inline-flex items-center gap-1 text-xs font-semibold"><Icon className="h-3.5 w-3.5" />{SLOT_META[st].label}</span>
                        </button>
                      );
                    })}
                </div>
              )}
            </div>
            <div className="hidden items-center gap-1 rounded-2xl border bg-card p-1 md:flex">
              <Button variant="ghost" size="icon" className="h-12 w-12" onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.2).toFixed(1)))} aria-label="Zoom out" data-testid="button-zoom-out"><ZoomOut className="!size-5" /></Button>
              <span className="w-12 text-center font-mono text-sm font-bold" data-testid="text-zoom">{Math.round(zoom * 100)}%</span>
              <Button variant="ghost" size="icon" className="h-12 w-12" onClick={() => setZoom((z) => Math.min(1.8, +(z + 0.2).toFixed(1)))} aria-label="Zoom in" data-testid="button-zoom-in"><ZoomIn className="!size-5" /></Button>
            </div>
          </div>

          {!layout || layout.racks.length === 0 ? (
            <EmptyState
              icon={<MapIcon className="h-8 w-8" />}
              title="No bag room layout yet"
              body={sup ? 'Draw your real storage areas and racks, then publish. Registry slots stay discoverable below until they are placed on the map.' : 'A supervisor has not published the bag room layout yet. Use search to find any registry slot.'}
              action={sup ? <Button onClick={() => setMode('edit')} data-testid="button-start-layout">Start layout</Button> : undefined}
            />
          ) : (
            <>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                {[{ id: '', name: 'All areas' }, ...layout.areas].map((a) => (
                  <button key={a.id || 'all'} type="button" onClick={() => setArea(a.id)} className={cn('min-h-11 rounded-full border px-4 text-sm font-bold', area === a.id ? 'border-primary bg-primary text-primary-foreground' : 'bg-card')} data-testid={`filter-area-${a.id || 'all'}`}>{a.name}</button>
                ))}
                <span className="ml-auto hidden gap-3 text-xs font-semibold text-muted-foreground md:flex" data-testid="text-map-counts">
                  {(Object.keys(SLOT_META) as (keyof typeof SLOT_META)[]).filter((k) => counts[k]).map((k) => <span key={k}>{counts[k]} {SLOT_META[k].label.toLowerCase()}</span>)}
                </span>
              </div>
              <div className={cn('grid gap-4', selected && mapped.has(selected) && 'xl:grid-cols-[minmax(0,1fr)_380px]')}>
                <div className="hidden min-w-0 md:block">
                  <div className="h-[62vh] overflow-auto rounded-3xl border-2 bg-background" style={{ touchAction: 'pan-x pan-y' }} data-testid="map-viewport">
                    <BagRoomCanvas layout={layout} slots={slotMap} selected={selected} highlights={highlights} found={found} areaId={area} zoom={zoom} onSelect={select} />
                  </div>
                  <div className="mt-3"><SlotLegend /></div>
                </div>
                <PhoneBrowser layout={layout} slots={slotMap} onSelect={select} selected={selected} />
                {selected && mapped.has(selected) && <div className="xl:sticky xl:top-4 xl:self-start"><SlotDetails label={selected} fallback={slotMap.get(selected)} onClose={() => setSelected(null)} onLink={onLink} onJump={select} /></div>}
              </div>
            </>
          )}

          {unmapped.length > 0 && (
            <Panel testId="panel-unmapped" className="mt-6">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="font-display text-xl font-extrabold">Not on the map yet</h2>
                <span className="font-mono text-sm font-bold">{unmapped.length}</span>
              </div>
              <p className="mb-3 text-sm text-muted-foreground">These registry slots have bags assigned but no rack position in the published layout.</p>
              <div className="flex flex-wrap gap-2">
                {unmapped.slice(0, 200).map((s) => (
                  <button key={s.label} type="button" onClick={() => setSelected(s.label.toUpperCase())} className={cn('min-h-11 rounded-xl border px-3 text-left text-sm', selected === s.label.toUpperCase() && 'border-primary bg-secondary')} data-testid={`button-unmapped-${s.label}`}>
                    <span className="font-mono font-bold">{s.label}</span> <span className="text-muted-foreground">{s.name}</span>
                  </button>
                ))}
                {unmapped.length > 200 && <span className="self-center text-sm text-muted-foreground">and {unmapped.length - 200} more, use search</span>}
              </div>
            </Panel>
          )}
          {selected && !mapped.has(selected) && <div className="mt-4 max-w-md"><SlotDetails label={selected} fallback={slotMap.get(selected)} onClose={() => setSelected(null)} onLink={onLink} onJump={select} /></div>}
        </>
      )}
    </div>
  );
}

export default function BagRoomMapPage() {
  return <BagRoomMapView />;
}
