import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSaveBagRoomDraft, usePublishBagRoom, type BagRoom, type StorageLayout, type StorageRack } from '@workspace/api-client-react';
import { Plus, Trash2, Save, Send, Eye, ArrowUp, ArrowDown, ArrowLeft, ArrowRight, AlertTriangle, LayoutGrid } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { InlineError } from '@/components/kit';
import { Panel, SectionTitle } from '@/components/intel-kit';
import { useToast } from '@/hooks/use-toast';
import { invalidateAll } from '@/lib/ops';
import { normSlot } from '@/lib/intel';
import { useRegional } from '@/hooks/use-regional';
import { cn } from '@/lib/utils';

type Pattern = { prefix: string; start: number; style: 'seq' | 'rowcol' };
const EMPTY: StorageLayout = { areas: [], racks: [] };
const uid = (p: string) => `${p}-${Date.now().toString(36)}${Math.floor(Math.random() * 1000).toString(36)}`;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(Number.isFinite(n) ? n : lo)));

export function makeLabels(rows: number, columns: number, p: Pattern): string[] {
  const out: string[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < columns; c++)
      out.push(p.style === 'seq' ? `${p.prefix}${p.start + r * columns + c}` : `${p.prefix}${String.fromCharCode(65 + r)}${c + p.start}`);
  return out.slice(0, 500);
}

function Num({ label, value, min, max, onChange, testId }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void; testId: string }) {
  const [draft, setDraft] = useState(String(value));
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!editing) setDraft(String(value));
  }, [editing, value]);

  const commit = () => {
    const parsed = Number(draft);
    const next = draft.trim() && Number.isFinite(parsed) ? clamp(parsed, min, max) : value;
    setDraft(String(next));
    if (next !== value) onChange(next);
  };

  return (
    <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
      {label}
      <Input
        type="number"
        min={min}
        max={max}
        value={draft}
        onFocus={() => setEditing(true)}
        onChange={(e) => {
          const raw = e.target.value;
          setDraft(raw);
          if (!raw.trim()) return;
          const parsed = Number(raw);
          if (Number.isFinite(parsed)) onChange(clamp(parsed, min, max));
        }}
        onBlur={() => {
          setEditing(false);
          commit();
        }}
        className="mt-1 h-11 font-mono text-base text-foreground"
        data-testid={testId}
      />
    </label>
  );
}

export function BagRoomEditor({ room, onRefresh, onPreview }: { room: BagRoom; onRefresh: () => Promise<unknown>; onPreview: (l: StorageLayout) => void }) {
  const { stamp } = useRegional();
  const save = useSaveBagRoomDraft();
  const publish = usePublishBagRoom();
  const qc = useQueryClient();
  const { toast } = useToast();
  const server = room.draft ?? room.published ?? EMPTY;
  const unpublishedDraft = !!room.draft && JSON.stringify(room.draft) !== JSON.stringify(room.published);
  const [layout, setLayout] = useState<StorageLayout>(server);
  const [baseRevision, setBaseRevision] = useState(room.revision);
  const [dirty, setDirty] = useState(false);
  const conflict = dirty && baseRevision !== room.revision;
  const [patterns, setPatterns] = useState<Record<string, Pattern>>({});
  const [newArea, setNewArea] = useState('');

  // Keep in sync with the server only while there are no local edits.
  useEffect(() => {
    if (!dirty) {
      setLayout(room.draft ?? room.published ?? EMPTY);
      setBaseRevision(room.revision);
    }
  }, [room.revision, room.draft, room.published, dirty]);

  const edit = (fn: (l: StorageLayout) => StorageLayout) => { setLayout((l) => fn(l)); setDirty(true); };
  const updRack = (id: string, patch: Partial<StorageRack>) => edit((l) => ({ ...l, racks: l.racks.map((r) => (r.id === id ? { ...r, ...patch } : r)) }));
  const pat = (id: string): Pattern => patterns[id] ?? { prefix: '', start: 1, style: 'seq' };

  const dupes = useMemo(() => {
    const seen = new Map<string, number>();
    layout.racks.forEach((r) => r.slots.forEach((s) => { const k = normSlot(s); seen.set(k, (seen.get(k) ?? 0) + 1); }));
    return [...seen.entries()].filter(([, n]) => n > 1).map(([k]) => k);
  }, [layout]);
  const totalSlots = layout.racks.reduce((n, r) => n + r.slots.length, 0);
  const placed = useMemo(() => new Set(layout.racks.flatMap((r) => r.slots.map(normSlot))), [layout]);
  const registryMissing = room.slots.filter((s) => s.bagId && !placed.has(normSlot(s.label))).length;
  const problems = [
    ...(dupes.length ? [`Duplicate slot labels: ${dupes.slice(0, 8).join(', ')}${dupes.length > 8 ? '...' : ''}`] : []),
    ...layout.racks.filter((r) => !r.name.trim()).map(() => 'Every rack needs a name'),
    ...layout.areas.filter((a) => !a.name.trim()).map(() => 'Every area needs a name'),
    ...layout.racks.filter((r) => r.slots.length > r.rows * r.columns).map((r) => `${r.name} has more labels than positions`),
  ];

  const addArea = () => {
    const name = newArea.trim() || `Area ${layout.areas.length + 1}`;
    edit((l) => ({ ...l, areas: [...l.areas, { id: uid('area'), name: name.slice(0, 80) }] }));
    setNewArea('');
  };
  const addRack = (areaId: string) => {
    const id = uid('rack');
    const n = layout.racks.length + 1;
    const p: Pattern = { prefix: String.fromCharCode(64 + Math.min(26, n)), start: 1, style: 'seq' };
    setPatterns((ps) => ({ ...ps, [id]: p }));
    edit((l) => {
      let position = 0;
      while (position < 25 && l.racks.some(r => r.areaId === areaId &&
        Math.abs(r.x - (position % 5) * 20) < 18 && Math.abs(r.y - Math.floor(position / 5) * 20) < 16)) position++;
      return { ...l, racks: [...l.racks, { id, areaId, name: `Rack ${n}`, x: (position % 5) * 20,
        y: Math.floor(position / 5) * 20, rows: 4, columns: 8, slots: makeLabels(4, 8, p) }] };
    });
  };

  const doSave = () =>
    save.mutate({ data: { revision: baseRevision, layout } }, {
      onSuccess: async (r) => { setDirty(false); await onRefresh(); toast({ title: 'Draft saved', description: r.message }); },
      onError: (e) => toast({ title: 'Draft not saved', description: (e as Error).message, variant: 'destructive' }),
    });
  const doPublish = () =>
    publish.mutate({ data: { revision: room.revision } }, {
      onSuccess: (r) => toast({ title: 'Layout published', description: r.message }),
      onSettled: () => invalidateAll(qc),
    });

  return (
    <div className="space-y-5" data-testid="bag-room-editor">
      <div className="sticky top-14 z-20 flex flex-wrap items-center gap-3 rounded-2xl border-2 border-primary bg-card/95 p-3 backdrop-blur lg:top-2">
        <div className="min-w-0 flex-1 text-sm">
          <div className="font-bold" data-testid="text-editor-state">{dirty ? 'Unsaved changes' : unpublishedDraft ? 'Draft saved, not yet published' : 'Matches the published map'}</div>
          <div className="text-muted-foreground">{layout.areas.length} areas &middot; {layout.racks.length} racks &middot; {totalSlots} slots &middot; revision {room.revision}{room.publishedAt && ` · published ${stamp(room.publishedAt)}`}</div>
        </div>
        <Button variant="outline" onClick={() => onPreview(layout)} disabled={layout.racks.length === 0} data-testid="button-preview-draft"><Eye /> Preview</Button>
        <Button onClick={doSave} disabled={!dirty || conflict || save.isPending || problems.length > 0} data-testid="button-save-draft"><Save /> {save.isPending ? 'Saving' : 'Save draft'}</Button>
        <Button onClick={doPublish} disabled={dirty || !unpublishedDraft || publish.isPending} className="border-accent bg-accent text-accent-foreground" data-testid="button-publish"><Send /> {publish.isPending ? 'Publishing' : 'Publish'}</Button>
        {(save.error || publish.error) && <div className="w-full"><InlineError error={save.error ?? publish.error} /></div>}
        {dirty && room.draft && <div className="w-full text-xs text-muted-foreground">Save your draft before publishing. Publishing uses the last saved draft.</div>}
      </div>

      {conflict && (
        <div className="rounded-2xl border-2 border-accent bg-accent/10 p-4" role="alert" data-testid="alert-layout-conflict">
          <p className="font-bold">The saved layout changed while you were editing.</p>
          <p className="mt-1 text-sm">Your local edits are still here. Copy any changes you want to keep before loading the latest layout. Saving is blocked to avoid overwriting someone else's work.</p>
          <Button variant="outline" className="mt-3" data-testid="button-load-latest-layout" onClick={() => {
            setLayout(room.draft ?? room.published ?? EMPTY);
            setBaseRevision(room.revision);
            setDirty(false);
          }}>Discard local edits and load latest</Button>
        </div>
      )}

      {problems.length > 0 && (
        <div className="rounded-2xl border-2 border-destructive/50 bg-destructive/5 p-3 text-sm font-semibold text-destructive" role="alert" data-testid="text-layout-problems">
          {problems.map((p, i) => <div key={i} className="flex items-center gap-2"><AlertTriangle className="h-4 w-4" />{p}</div>)}
        </div>
      )}
      {registryMissing > 0 && <p className="text-sm text-muted-foreground" data-testid="text-registry-missing">{registryMissing} registry slots with bags are not placed in this layout. They stay listed under "Not on the map yet". Editing the layout never changes registry assignments.</p>}

      <Panel>
        <SectionTitle kicker="Step 1" title="Storage areas" />
        <div className="flex flex-wrap gap-2">
          {layout.areas.map((a) => (
            <div key={a.id} className="flex items-center gap-1 rounded-xl border bg-background p-1">
              <Input value={a.name} maxLength={80} onChange={(e) => edit((l) => ({ ...l, areas: l.areas.map((x) => (x.id === a.id ? { ...x, name: e.target.value } : x)) }))} className="h-10 w-44 border-0" data-testid={`input-area-${a.id}`} />
              <Button variant="ghost" size="icon" disabled={layout.racks.some((r) => r.areaId === a.id)} title="Remove its racks first" onClick={() => edit((l) => ({ ...l, areas: l.areas.filter((x) => x.id !== a.id) }))} aria-label={`Delete ${a.name}`} data-testid={`button-delete-area-${a.id}`}><Trash2 /></Button>
            </div>
          ))}
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); addArea(); }}>
            <Input value={newArea} maxLength={80} onChange={(e) => setNewArea(e.target.value)} placeholder="Back room, cart barn" className="h-12 w-52" data-testid="input-new-area" />
            <Button type="submit" variant="secondary" className="h-12" disabled={layout.areas.length >= 30} data-testid="button-add-area"><Plus /> Area</Button>
          </form>
        </div>
      </Panel>

      {layout.areas.length === 0 ? (
        <div className="dimple-bg flex flex-col items-center gap-2 rounded-3xl border-2 border-dashed p-10 text-center" data-testid="empty-editor">
          <LayoutGrid className="h-8 w-8 text-muted-foreground" />
          <p className="font-display text-xl font-bold">Start with a real storage area</p>
          <p className="max-w-md text-sm text-muted-foreground">Add the rooms where bags are stored, then the racks inside them. Slot labels should match the labels in your bag registry.</p>
        </div>
      ) : layout.areas.map((a) => (
        <Panel key={a.id}>
          <SectionTitle kicker="Step 2" title={`Racks in ${a.name || 'this area'}`} right={<Button variant="secondary" onClick={() => addRack(a.id)} disabled={layout.racks.length >= 100} data-testid={`button-add-rack-${a.id}`}><Plus /> Rack</Button>} />
          <div className="space-y-3">
            {layout.racks.filter((r) => r.areaId === a.id).length === 0 && <p className="text-sm text-muted-foreground">No racks yet.</p>}
            {layout.racks.filter((r) => r.areaId === a.id).map((r) => {
              const p = pat(r.id);
              const mismatch = r.slots.length !== r.rows * r.columns;
              return (
                <div key={r.id} className="rounded-2xl border bg-background p-3" data-testid={`editor-rack-${r.id}`}>
                  <div className="grid gap-3 md:grid-cols-[1.4fr_1fr_repeat(4,80px)]">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Rack name
                      <Input value={r.name} maxLength={80} onChange={(e) => updRack(r.id, { name: e.target.value })} className="mt-1 h-11 text-base text-foreground" data-testid={`input-rack-name-${r.id}`} />
                    </label>
                    <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Area
                      <select value={r.areaId} onChange={(e) => updRack(r.id, { areaId: e.target.value })} className="mt-1 h-11 w-full rounded-md border bg-background px-2 text-base text-foreground" data-testid={`select-rack-area-${r.id}`}>
                        {layout.areas.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                      </select>
                    </label>
                    <Num label="Rows" value={r.rows} min={1} max={20} onChange={(n) => updRack(r.id, { rows: n })} testId={`input-rows-${r.id}`} />
                    <Num label="Columns" value={r.columns} min={1} max={25} onChange={(n) => updRack(r.id, { columns: n })} testId={`input-cols-${r.id}`} />
                    <Num label="Grid X" value={r.x} min={0} max={100} onChange={(n) => updRack(r.id, { x: n })} testId={`input-x-${r.id}`} />
                    <Num label="Grid Y" value={r.y} min={0} max={100} onChange={(n) => updRack(r.id, { y: n })} testId={`input-y-${r.id}`} />
                  </div>
                  <div className="mt-3 flex flex-wrap items-end gap-2">
                    <div className="flex gap-1">
                      <Button variant="outline" size="icon" onClick={() => updRack(r.id, { x: clamp(r.x - 2, 0, 100) })} aria-label="Move left" data-testid={`button-left-${r.id}`}><ArrowLeft /></Button>
                      <Button variant="outline" size="icon" onClick={() => updRack(r.id, { y: clamp(r.y - 2, 0, 100) })} aria-label="Move up" data-testid={`button-up-${r.id}`}><ArrowUp /></Button>
                      <Button variant="outline" size="icon" onClick={() => updRack(r.id, { y: clamp(r.y + 2, 0, 100) })} aria-label="Move down" data-testid={`button-down-${r.id}`}><ArrowDown /></Button>
                      <Button variant="outline" size="icon" onClick={() => updRack(r.id, { x: clamp(r.x + 2, 0, 100) })} aria-label="Move right" data-testid={`button-right-${r.id}`}><ArrowRight /></Button>
                    </div>
                    <span className="mx-1 h-8 w-px bg-border" />
                    <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Prefix
                      <Input value={p.prefix} maxLength={10} onChange={(e) => setPatterns((ps) => ({ ...ps, [r.id]: { ...p, prefix: e.target.value } }))} className="mt-1 h-11 w-20 font-mono text-foreground" data-testid={`input-prefix-${r.id}`} />
                    </label>
                    <Num label="Start" value={p.start} min={0} max={9999} onChange={(n) => setPatterns((ps) => ({ ...ps, [r.id]: { ...p, start: n } }))} testId={`input-start-${r.id}`} />
                    <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Numbering
                      <select value={p.style} onChange={(e) => setPatterns((ps) => ({ ...ps, [r.id]: { ...p, style: e.target.value as Pattern['style'] } }))} className="mt-1 h-11 rounded-md border bg-background px-2 text-sm text-foreground" data-testid={`select-style-${r.id}`}>
                        <option value="seq">Sequential (A1, A2)</option>
                        <option value="rowcol">Row letter (AA1, AB1)</option>
                      </select>
                    </label>
                    <Button variant="secondary" className="h-11" onClick={() => updRack(r.id, { slots: makeLabels(r.rows, r.columns, p) })} data-testid={`button-apply-labels-${r.id}`}>Apply labels</Button>
                    <Button variant="ghost" className="ml-auto h-11 text-destructive" onClick={() => edit((l) => ({ ...l, racks: l.racks.filter((x) => x.id !== r.id) }))} data-testid={`button-delete-rack-${r.id}`}><Trash2 /> Remove rack</Button>
                  </div>
                  <label className="mt-3 block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Slot labels in reading order {mismatch && <span className="ml-2 normal-case tracking-normal text-accent">{r.slots.length} labels for {r.rows * r.columns} positions</span>}
                    <textarea
                      value={r.slots.join(', ')}
                      onChange={(e) => updRack(r.id, { slots: e.target.value.split(/[,\n]/).map((s) => s.trim()).filter(Boolean).slice(0, 500).map((s) => s.slice(0, 40)) })}
                      rows={2}
                      className="mt-1 w-full rounded-xl border bg-card p-2 font-mono text-sm text-foreground"
                      data-testid={`input-slots-${r.id}`}
                    />
                  </label>
                  <div className="mt-2 flex flex-wrap gap-1" aria-label="Label preview">
                    {r.slots.slice(0, 60).map((s, i) => <span key={`${s}-${i}`} className={cn('rounded border px-1.5 py-0.5 font-mono text-[11px] font-bold', dupes.includes(normSlot(s)) ? 'border-destructive bg-destructive/10 text-destructive' : 'bg-card')}>{s}</span>)}
                    {r.slots.length > 60 && <span className="text-xs text-muted-foreground">+{r.slots.length - 60}</span>}
                  </div>
                </div>
              );
            })}
          </div>
        </Panel>
      ))}
    </div>
  );
}
