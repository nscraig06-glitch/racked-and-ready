import { useEffect, useMemo, useState } from 'react';
import { useSearch } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { useGetBags, getGetBagsQueryKey, useSaveBags, type Bag, type BagInput } from '@workspace/api-client-react';
import { Search, Plus, Upload, Pencil, Archive, RotateCcw, MapPin, Home } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { STAGING_CHOICES, invalidateAll, matchRegistryBag, parseDelimited, stageLabel, type StagingChoice } from '@/lib/ops';
import { useWorkspace } from '@/hooks/use-workspace';
import { ImportColumnMapper } from '@/components/import-column-mapper';
import { buildImportTable, saveHeaderlessMapping, type ImportField } from '@/lib/import-mapping';
import { CheckInButton } from '@/components/request-bag';
import { EmptyState, ErrorPanel, InlineError, ListSkeleton, PageHeader, SlotTag } from '@/components/kit';

const blank: BagInput = { name: '', memberNumber: '', slot: '', description: '', active: true, stagingPreference: 'On Rack' };
const CREATE_NEW_BAG = '__create_new_bag__';
type RegistryImportRow = BagInput & { matchState: 'new' | 'matched' | 'ambiguous'; candidates: Bag[] };

export default function RegistryPage() {
  const bags = useGetBags({ query: { queryKey: getGetBagsQueryKey(), refetchInterval: 5000 } });
  const workspace = useWorkspace();
  const save = useSaveBags();
  const qc = useQueryClient();
  const { toast } = useToast();
  const search = useSearch();
  const [q, setQ] = useState(() => new URLSearchParams(search).get('q') ?? '');
  useEffect(() => { const qq = new URLSearchParams(search).get('q'); if (qq) setQ(qq); }, [search]);
  const [showInactive, setShowInactive] = useState(false);
  const [onlyHome, setOnlyHome] = useState(false);
  const [edit, setEdit] = useState<BagInput | null>(null);
  const [bulk, setBulk] = useState(false);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (bags.data ?? [])
      .filter((b) => showInactive || b.active)
      .filter((b) => !onlyHome || b.takenHome)
      .filter((b) => !s || `${b.name} ${b.memberNumber} ${b.slot} ${b.description}`.toLowerCase().includes(s))
      .sort((a, b) => a.slot.localeCompare(b.slot, undefined, { numeric: true }));
  }, [bags.data, q, showInactive, onlyHome]);

  const persist = (items: BagInput[], msg: string, done?: () => void, columnMapping?: Record<string, string>) =>
    save.mutate({ data: { bags: items, ...(columnMapping ? { columnMapping } : {}) } }, {
      onSuccess: (r) => { toast({ title: msg, description: r.message }); done?.(); },
      onError: (e) => toast({ title: 'Save failed', description: (e as Error).message, variant: 'destructive' }),
      onSettled: () => invalidateAll(qc),
    });

  const toInput = (b: Bag): BagInput => ({ id: b.id, name: b.name, memberNumber: b.memberNumber, slot: b.slot, description: b.description, active: b.active, ...(b.stagingPreference ? { stagingPreference: b.stagingPreference } : {}) });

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
        <label className="flex min-h-12 items-center gap-2 rounded-xl border bg-card px-4 font-semibold">
          <Switch checked={onlyHome} onCheckedChange={setOnlyHome} data-testid="switch-taken-home" /> Taken home only ({(bags.data ?? []).filter((b) => b.takenHome).length})
        </label>
      </div>
      {bags.isLoading ? <ListSkeleton /> : bags.isError ? <ErrorPanel error={bags.error} onRetry={() => bags.refetch()} /> : list.length === 0 ? (
        <EmptyState icon={<Archive className="h-8 w-8" />} title={bags.data?.length ? 'No bag matches' : 'The room is empty'} body="Add bags one at a time or import your whole storage map from a CSV." />
      ) : (
        <div className="grid gap-2 md:grid-cols-2">
          {list.map((b, i) => (
            <div key={b.id} className={cn('rise flex items-center gap-3 rounded-2xl border bg-card p-3', !b.active && 'opacity-55', b.takenHome && 'border-2 border-[hsl(24_80%_50%/0.45)]')} style={{ animationDelay: `${Math.min(i, 14) * 20}ms` }} data-testid={`card-bag-${b.id}`}>
              <SlotTag slot={b.slot} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2"><span className="truncate font-display text-lg font-bold">{b.name}</span>{b.memberNumber && <span className="font-mono text-sm text-muted-foreground">#{b.memberNumber}</span>}</div>
                <div className="truncate text-muted-foreground">{b.active ? b.description || 'No description' : 'Inactive'}</div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-sm">
                  <StageChip bag={b} />
                  {b.currentLocation && !b.takenHome && <span className="flex items-center gap-1 font-semibold text-foreground/80" data-testid={`text-bag-location-${b.id}`}><MapPin className="h-3.5 w-3.5" />{b.currentLocation}</span>}
                  {b.stagingPreference && <span className="rounded-md bg-primary/10 px-1.5 py-0.5 text-xs font-bold text-primary" data-testid={`text-bag-pref-${b.id}`}>{b.stagingPreference}</span>}
                </div>
                {b.takenHome && b.active && <CheckInButton bag={b} className="mt-2 min-h-11" />}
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
                <div className="space-y-1.5"><Label>Member # (optional)</Label><Input className="h-12 text-base" value={edit.memberNumber ?? ''} onChange={(e) => setEdit({ ...edit, memberNumber: e.target.value })} data-testid="input-bag-member" /></div>
                <div className="space-y-1.5"><Label>Slot</Label><Input required className="h-12 font-mono text-lg" value={edit.slot} onChange={(e) => setEdit({ ...edit, slot: e.target.value })} data-testid="input-bag-slot" /></div>
              </div>
              <div className="space-y-1.5"><Label>Description (optional)</Label><Input className="h-12 text-base" placeholder="Black Titleist stand bag, red headcovers" value={edit.description ?? ''} onChange={(e) => setEdit({ ...edit, description: e.target.value })} data-testid="input-bag-description" /></div>
              <div className="space-y-1.5">
                <Label>Default staging</Label>
                <div className="grid grid-cols-3 gap-2">
                  {STAGING_CHOICES.map((c) => (
                    <button key={c} type="button" onClick={() => setEdit({ ...edit, stagingPreference: c })} className={cn('min-h-12 rounded-xl border-2 text-sm font-bold', edit.stagingPreference === c ? 'border-primary bg-primary text-primary-foreground' : 'bg-card')} data-testid={`option-pref-${c.replace(' ', '-').toLowerCase()}`}>{c}</button>
                  ))}
                </div>
              </div>
              <label className="flex items-center gap-2 font-semibold"><Switch checked={edit.active} onCheckedChange={(v) => setEdit({ ...edit, active: v })} /> Active</label>
              <InlineError error={save.error} />
              <Button type="submit" size="lg" className="w-full" disabled={save.isPending} data-testid="button-save-bag">{save.isPending ? 'Saving...' : 'Save bag'}</Button>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <BulkDialog
        open={bulk}
        onOpenChange={setBulk}
        existing={bags.data ?? []}
        savedColumnMapping={workspace.data?.columnMapping ?? {}}
        onSave={(items, columnMapping) => persist(items, `${items.length} bags saved`, () => setBulk(false), columnMapping)}
        pending={save.isPending}
        error={save.error}
      />
    </div>
  );
}

function BulkDialog({ open, onOpenChange, existing, savedColumnMapping, onSave, pending, error }: { open: boolean; onOpenChange: (o: boolean) => void; existing: Bag[]; savedColumnMapping: Record<string, string>; onSave: (b: BagInput[], columnMapping: Record<string, string>) => void; pending: boolean; error: unknown }) {
  const [text, setText] = useState('');
  const [choices, setChoices] = useState<Record<number, string>>({});
  const [headerChoice, setHeaderChoice] = useState<boolean | undefined>(undefined);
  const [mapping, setMapping] = useState<Partial<Record<ImportField, string>>>({});
  const [editingSavedMapping, setEditingSavedMapping] = useState(true);
  const rawRows = useMemo(() => parseDelimited(text), [text]);
  const bagMatchKey = JSON.stringify(existing.map((bag) => [bag.slot, bag.memberNumber ?? '']));
  const savedMappingKey = JSON.stringify(savedColumnMapping);
  const table = useMemo(
    () => buildImportTable(rawRows, savedColumnMapping, 'registry', existing, headerChoice),
    [rawRows, savedColumnMapping, existing, headerChoice],
  );
  useEffect(() => {
    setHeaderChoice(undefined);
  }, [text]);
  useEffect(() => {
    setMapping(table.mapping);
    setChoices({});
    setEditingSavedMapping(!table.usedSavedMapping);
  }, [text, headerChoice, bagMatchKey, savedMappingKey]);
  const parsed = useMemo<RegistryImportRow[]>(() => {
    const index = (field: ImportField) => {
      const header = mapping[field];
      return header ? table.headers.indexOf(header) : -1;
    };
    const [n, m, s, d, a, p] = ['playerName', 'memberNumber', 'slot', 'description', 'active', 'stagingPreference'].map((field) => index(field as ImportField));
    if (n < 0 || s < 0) return [];
    return table.rows.map((r): RegistryImportRow => {
      const memberNumber = m >= 0 ? String(r[m] ?? '').trim() : '';
      const name = String(r[n] ?? '').trim();
      const slot = String(r[s] ?? '').trim();
      const match = matchRegistryBag(name, slot, memberNumber, existing);
      const matchedBag = match.bag;
      const prefRaw = p >= 0 ? String(r[p] ?? '').trim().toLowerCase().replace(/[^a-z]/g, '') : '';
      const pref = STAGING_CHOICES.find((c) => c.toLowerCase().replace(/[^a-z]/g, '') === prefRaw) ?? matchedBag?.stagingPreference as StagingChoice | undefined;
      return {
        ...(pref ? { stagingPreference: pref } : {}),
        ...(matchedBag?.id ? { id: matchedBag.id } : {}),
        ...(memberNumber ? { memberNumber } : {}),
        name,
        slot,
        ...(d >= 0 ? { description: String(r[d] ?? '') } : matchedBag?.description !== undefined ? { description: matchedBag.description } : {}),
        active: a >= 0 ? !/^(no|false|0|inactive)$/i.test(String(r[a] ?? '')) : true,
        matchState: match.candidates.length ? 'ambiguous' : matchedBag ? 'matched' : 'new',
        candidates: match.candidates,
      };
    }).filter((b) => b.name && b.slot);
  }, [table, mapping, existing]);
  const validChoice = (row: RegistryImportRow, choice: string | undefined) =>
    choice === CREATE_NEW_BAG || !!choice && row.candidates.some((candidate) => candidate.id === choice);
  const unresolved = parsed.some((row, i) => row.matchState === 'ambiguous' && !validChoice(row, choices[i]));
  const toSave = () => parsed.map((row, i) => {
    const { matchState, candidates, ...item } = row;
    if (matchState !== 'ambiguous') return item;
    const choice = choices[i];
    return choice === CREATE_NEW_BAG ? item : { ...item, id: choice };
  });
  const headerlessSave = table.firstRowContainsHeaders
    ? { ...savedColumnMapping, ...Object.fromEntries(Object.entries(mapping).filter(([, header]) => !!header)) }
    : saveHeaderlessMapping(savedColumnMapping, 'registry', table.headerlessSignature, mapping);
  const requiredMappingMissing = !mapping.playerName || !mapping.slot;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl rounded-3xl" data-testid="dialog-bulk">
        <DialogHeader>
          <DialogTitle className="font-display text-3xl font-extrabold">Bulk import bags</DialogTitle>
          <DialogDescription>Name and slot are required. Member number, description, active and staging (Cart, Push Cart, On Rack) are optional. Existing bags update in place; active = no deactivates.</DialogDescription>
        </DialogHeader>
        <label className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed font-semibold">
          <Upload className="h-5 w-5" /> Choose CSV file
          <input type="file" accept=".csv,.txt" className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText(await f.text()); }} data-testid="input-bulk-file" />
        </label>
        <Textarea className="min-h-36 font-mono text-sm" placeholder={'name,member number,slot,description\n"Okafor, Dele",2210,B-07,Navy Ping cart bag'} value={text} onChange={(e) => setText(e.target.value)} data-testid="input-bulk-text" />
        {rawRows.length > 0 && (
          <ImportColumnMapper
            kind="registry"
            headers={table.headers}
            rows={table.rows}
            mapping={mapping}
            guesses={table.columnGuesses}
            firstRowContainsHeaders={table.firstRowContainsHeaders}
            detectedHeaders={table.detectedHeaders}
            onHeadersChange={setHeaderChoice}
            onMappingChange={setMapping}
            usingSavedMapping={table.usedSavedMapping}
            editingSavedMapping={editingSavedMapping}
            onEditSavedMapping={() => setEditingSavedMapping(true)}
          />
        )}
        <div className="max-h-48 overflow-y-auto rounded-xl border">
          {parsed.length === 0 ? <p className="p-4 text-center text-muted-foreground">{text ? requiredMappingMissing ? 'Map Name and Slot to continue.' : 'No valid registry rows found.' : 'Preview appears here.'}</p> : parsed.map((b, i) => (
            <div key={i} className="space-y-2 border-b px-3 py-2 last:border-0">
              <div className="flex items-center gap-3">
                <span className="w-16 shrink-0 font-mono font-bold">{b.slot}</span>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">{b.name}</div>
                  <div className="truncate text-sm text-muted-foreground">{b.description || 'No description'}</div>
                </div>
                <span className={cn('rounded-full px-2 py-0.5 text-xs font-bold uppercase', b.matchState === 'ambiguous' ? 'bg-[hsl(46_95%_58%)] text-primary' : b.id ? 'bg-primary/10 text-primary' : 'bg-[hsl(172_45%_35%/0.15)] text-[hsl(172_55%_22%)]')}>
                  {b.matchState === 'ambiguous' ? 'Confirm match' : b.id ? (b.active ? 'Update' : 'Deactivate') : 'New'}
                </span>
              </div>
              {b.matchState === 'ambiguous' && (
                <div className="space-y-2 rounded-xl border bg-background p-3">
                  <p className="text-sm font-semibold">More than one stored bag matches this name. Confirm the correct bag or create a new record.</p>
                  <Select value={validChoice(b, choices[i]) ? choices[i] : ''} onValueChange={(value) => setChoices((current) => ({ ...current, [i]: value }))}>
                    <SelectTrigger className="h-12 text-base" data-testid={`select-registry-match-${i}`}><SelectValue placeholder="Choose a matching bag" /></SelectTrigger>
                    <SelectContent>
                      {b.candidates.map((candidate) => (
                        <SelectItem key={candidate.id} value={candidate.id}>
                          {candidate.name} · {candidate.slot}{candidate.description ? ` · ${candidate.description}` : ''}{candidate.memberNumber ? ` · #${candidate.memberNumber}` : ''}
                        </SelectItem>
                      ))}
                      <SelectItem value={CREATE_NEW_BAG}>Create a new bag</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
          ))}
        </div>
        <InlineError error={error} />
        {unresolved && <p className="text-sm font-semibold text-accent">Confirm every possible match before saving.</p>}
        <Button size="lg" disabled={!parsed.length || requiredMappingMissing || unresolved || pending} onClick={() => onSave(toSave(), headerlessSave)} data-testid="button-save-bulk">{pending ? 'Saving...' : `Save ${parsed.length} bags`}</Button>
      </DialogContent>
    </Dialog>
  );
}

function StageChip({ bag }: { bag: Bag }) {
  const label = stageLabel(bag.currentStatus, bag.takenHome);
  const tone =
    label === 'Taken home' ? 'bg-[hsl(24_80%_50%/0.14)] text-[hsl(24_75%_32%)] border-[hsl(24_80%_50%/0.45)]'
    : label === 'Stored' ? 'bg-[hsl(222_20%_50%/0.1)] text-[hsl(222_25%_35%)] border-[hsl(222_20%_50%/0.3)]'
    : label === 'On course' ? 'bg-[hsl(140_40%_38%/0.14)] text-[hsl(140_45%_24%)] border-[hsl(140_40%_38%/0.4)]'
    : 'bg-[hsl(46_95%_58%/0.25)] text-[hsl(38_70%_26%)] border-[hsl(46_90%_45%/0.5)]';
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-bold uppercase tracking-wide', tone)} data-testid={`status-bag-${bag.id}`}>
      {label === 'Taken home' && <Home className="h-3 w-3" />}{label}
    </span>
  );
}
