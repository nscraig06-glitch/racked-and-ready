import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  useGetImports, getGetImportsQueryKey, useGetBags, getGetBagsQueryKey, usePreviewImport, useCommitImport,
  type ImportInputSource, type ImportPreview, type TeeRow, type ImportChange, type GuestChange,
} from '@workspace/api-client-react';
import { Upload, ClipboardPaste, Plus, Trash2, ArrowRight, Check, History, AlertTriangle, FileSpreadsheet, Download, Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { CSV_HEADERS, downloadCsvTemplate, invalidateAll, normalizeTime, parseDelimited } from '@/lib/ops';
import { useRegional } from '@/hooks/use-regional';
import { DateNav, EmptyState, ErrorPanel, InlineError, ListSkeleton, PageHeader, SlotTag } from '@/components/kit';
import { useWorkspace, isSupervisor } from '@/hooks/use-workspace';
import { AddAsMemberDialog, type AddMemberDetails } from '@/components/add-as-member-dialog';
import { useDateParam } from '@/pages/pull-list';
import { ImportColumnMapper } from '@/components/import-column-mapper';
import { buildImportTable, saveHeaderlessMapping, type ImportField } from '@/lib/import-mapping';

type Table = { rawRows: unknown[][] };
const FIELDS = [
  { key: 'playerName', label: 'Player name', required: true },
  { key: 'teeTime', label: 'Tee time', required: true },
  { key: 'memberNumber', label: 'Member #', required: false },
  { key: 'slot', label: 'Bag slot', required: false },
] as const;
const NONE = '__none';

function CsvGuide({ staffOnly = false }: { staffOnly?: boolean }) {
  return (
    <div className="rise rounded-3xl border bg-card p-5 md:col-span-2" data-testid="panel-csv-guide">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-xs font-bold uppercase tracking-[0.16em] text-muted-foreground">Standard CSV format</div>
          <code className="mt-1 block rounded-lg bg-secondary px-3 py-2 font-mono text-base font-semibold" data-testid="text-csv-headers">{staffOnly ? 'player_name,tee_time,slot' : CSV_HEADERS}</code>
        </div>
        <Button variant="secondary" onClick={() => downloadCsvTemplate(!staffOnly)} data-testid="button-download-template"><Download /> Download Sample CSV Template</Button>
      </div>
      <ul className="mt-3 grid gap-1 text-sm text-muted-foreground md:grid-cols-2">
        <li><b className="text-foreground">player_name</b> required. Names with commas go in quotes: "Okafor, Dele".</li>
        <li><b className="text-foreground">tee_time</b> required. 07:30, 7:30, 7:30 AM, 1:15 PM or 13:15.</li>
        {!staffOnly && <li><b className="text-foreground">member_number</b> optional; it can help match a bag. Leave blank if unknown.</li>}
        <li><b className="text-foreground">slot</b> optional; use the bag’s assigned slot. It can also be included with the player name.</li>
        <li>{staffOnly ? 'Headers like Player, Name, Time, Stall, and Bag also work. Excel-saved CSV files are accepted.' : 'Headers like Player, Name, Time, Member #, Stall, and Bag also work. Excel-saved files (BOM, Windows line endings) are fine.'}</li>
      </ul>
    </div>
  );
}

function Changes({ title, items, tone }: { title: string; items: ImportChange[]; tone: string }) {
  const { fmtTime } = useRegional();
  if (!items.length) return null;
  return (
    <div className="rounded-2xl border bg-card p-3">
      <div className={cn('mb-2 text-xs font-bold uppercase tracking-[0.16em]', tone)}>{title} ({items.length})</div>
      <ul className="space-y-1 text-base">
        {items.map((c, i) => (
          <li key={i} className="flex justify-between gap-2">
            <span className="font-semibold">{c.name}{c.slot && <span className="ml-2 font-mono text-sm text-muted-foreground">· {c.slot}</span>}</span>
            <span className="font-mono text-sm">
              {c.oldTime && fmtTime(c.oldTime)}
              {c.oldTime && c.newTime && ' > '}
              {c.newTime && fmtTime(c.newTime)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function GuestChanges({ title, items }: { title: string; items: GuestChange[] }) {
  const { fmtTime } = useRegional();
  if (!items.length) return null;
  return (
    <div className="rounded-2xl border border-dashed bg-muted/30 p-3">
      <div className="mb-2 text-xs font-bold uppercase tracking-[0.16em] text-muted-foreground">{title} ({items.length})</div>
      <ul className="space-y-1 text-sm">
        {items.map((guest) => (
          <li key={guest.guestId} className="flex justify-between gap-2">
            <span className="font-semibold">{guest.name}</span>
            <span className="font-mono text-muted-foreground">{guest.oldTime && fmtTime(guest.oldTime)}{guest.oldTime && guest.newTime && ' > '}{guest.newTime && fmtTime(guest.newTime)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function TeeSheetPage() {
  const [date, setDate] = useDateParam();
  const { data: ws } = useWorkspace();
  const sup = !!ws && (ws.demo || isSupervisor(ws.role));
  const [mode, setMode] = useState<'import' | 'manual' | 'history'>('import');
  const tabs = ([['import', sup ? 'Import' : 'CSV upload'], ['manual', 'Manual entry'], ['history', 'Versions']] as const).filter(([k]) => sup || k !== 'manual');
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader kicker="Tomorrow starts here" title="Tee sheet">
        <DateNav date={date} onChange={setDate} />
      </PageHeader>
      <div className="mb-6 inline-flex rounded-2xl border bg-card p-1">
        {tabs.map(([k, l]) => (
          <button key={k} type="button" onClick={() => setMode(k)} className={cn('min-h-12 rounded-xl px-5 font-bold', mode === k && 'bg-primary text-primary-foreground')} data-testid={`tab-${k}`}>
            {l}
          </button>
        ))}
      </div>
      {!sup && (
        <p className="mb-4 flex items-center gap-2 text-sm font-semibold text-muted-foreground" data-testid="text-staff-csv-only"><Lock className="h-4 w-4" /> Staff can upload the standard CSV. Excel, paste and manual entry need a supervisor.</p>
      )}
      {mode === 'import' && <ImportFlow date={date} csvOnly={!sup} onDone={() => setMode('history')} />}
      {mode === 'manual' && sup && <ManualFlow date={date} onDone={() => setMode('history')} />}
      {mode === 'history' && <VersionHistory date={date} />}
    </div>
  );
}

export function ImportFlow({ date, onDone, csvOnly }: { date: string; onDone: () => void; csvOnly?: boolean }) {
  const { data: ws } = useWorkspace();
  const canAddMembers = !!ws && (ws.demo || isSupervisor(ws.role));
  const bagsQuery = useGetBags({ query: { queryKey: getGetBagsQueryKey() } });
  const mappingKind = csvOnly ? 'tee-sheet-staff' : 'tee-sheet';
  const [table, setTable] = useState<Table | null>(null);
  const [source, setSource] = useState<ImportInputSource>('csv');
  const [paste, setPaste] = useState('');
  const [mapping, setMapping] = useState<Partial<Record<ImportField, string>>>({});
  const [headerChoice, setHeaderChoice] = useState<boolean | undefined>(undefined);
  const [editingSavedMapping, setEditingSavedMapping] = useState(true);
  const [parseErr, setParseErr] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const bagMatchKey = JSON.stringify((bagsQuery.data ?? []).map((bag) => [bag.slot, bag.memberNumber ?? '']));
  const savedMappingKey = JSON.stringify(ws?.columnMapping ?? {});
  const tableView = useMemo(
    () => table ? buildImportTable(table.rawRows, ws?.columnMapping ?? {}, mappingKind, bagsQuery.data ?? [], headerChoice) : null,
    [table, ws?.columnMapping, mappingKind, bagsQuery.data, bagMatchKey, headerChoice],
  );

  const load = (t: Table, src: ImportInputSource) => {
    setTable(t);
    setSource(src);
    setHeaderChoice(undefined);
    setParseErr(null);
  };

  useEffect(() => {
    if (!tableView) return;
    setMapping(tableView.mapping);
    setEditingSavedMapping(!tableView.usedSavedMapping);
  }, [table, headerChoice, savedMappingKey, bagMatchKey]);

  const onFile = async (f: File) => {
    setFileName(f.name);
    try {
      if (csvOnly && !/\.(csv|txt)$/i.test(f.name)) throw new Error('Upload a .csv file. Save Excel sheets as CSV, or ask a supervisor.');
      if (/\.xlsx$/i.test(f.name)) {
        const mod = await import('read-excel-file/browser');
        const raw = (await mod.readSheet(f)) as unknown as unknown[][];
        const data = raw.filter((r) => r.some((c) => c != null && String(c).trim() !== ''));
        if (!data.length) throw new Error('The sheet has no data rows.');
        load({ rawRows: data }, 'xlsx');
      } else {
        const rows = parseDelimited(await f.text());
        if (!rows.length) throw new Error('The file has no data rows.');
        load({ rawRows: rows }, 'csv');
      }
    } catch (e) {
      setParseErr(e instanceof Error ? e.message : 'Could not read that file');
    }
  };

  const rows: TeeRow[] = useMemo(() => {
    if (!tableView) return [];
    const idx = (field: ImportField) => (mapping[field] ? tableView.headers.indexOf(mapping[field]!) : -1);
    const [n, t, m, s] = [idx('playerName'), idx('teeTime'), idx('memberNumber'), idx('slot')];
    if (n < 0 || t < 0) return [];
    return tableView.rows.map((r) => {
      const row: TeeRow = { playerName: String(r[n] ?? '').trim(), teeTime: normalizeTime(r[t]) };
      if (m >= 0 && r[m] != null && String(r[m]).trim()) row.memberNumber = String(r[m]).trim();
      if (s >= 0 && r[s] != null && String(r[s]).trim()) row.slot = String(r[s]).trim();
      return row;
    });
  }, [tableView, mapping]);

  const columnMappingForCommit = useMemo(() => {
    if (!tableView) return {};
    if (!tableView.firstRowContainsHeaders) {
      return saveHeaderlessMapping(ws?.columnMapping ?? {}, mappingKind, tableView.headerlessSignature, mapping);
    }
    return {
      ...(ws?.columnMapping ?? {}),
      ...Object.fromEntries(Object.entries(mapping).filter(([, header]) => !!header)),
    };
  }, [tableView, ws?.columnMapping, mappingKind, mapping]);

  if (!table)
    return (
      <div className="grid gap-4 md:grid-cols-2">
        <label className="rise dimple-bg flex min-h-64 cursor-pointer flex-col items-center justify-center gap-3 rounded-3xl border-2 border-dashed border-primary/40 p-6 text-center transition-colors hover:border-primary" data-testid="dropzone-file">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary text-primary-foreground"><Upload className="h-8 w-8" /></div>
          <div className="font-display text-2xl font-bold">Upload tee sheet</div>
          <p className="text-muted-foreground">{csvOnly ? 'Standard CSV file' : 'CSV or Excel (.xlsx) export from your tee sheet system'}</p>
          {fileName && <p className="font-mono text-sm">{fileName}</p>}
          <input type="file" accept={csvOnly ? '.csv,.txt,text/csv' : '.csv,.xlsx,.txt'} className="sr-only" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} data-testid="input-file" />
        </label>
        {!csvOnly && <div className="rise flex flex-col gap-3 rounded-3xl border bg-card p-5">
          <div className="flex items-center gap-2 font-display text-2xl font-bold"><ClipboardPaste className="h-6 w-6" /> Paste from a spreadsheet</div>
          <Textarea className="min-h-40 font-mono text-sm" placeholder={'Player\tTime\tMember #\nHarlan Webb\t7:30 AM\t1042'} value={paste} onChange={(e) => setPaste(e.target.value)} data-testid="input-paste" />
          <Button
            disabled={!paste.trim()}
            onClick={() => {
              const r = parseDelimited(paste);
              if (!r.length) return setParseErr('Include at least one player row.');
              load({ rawRows: r }, 'paste');
            }}
            data-testid="button-parse-paste"
          >
            Read pasted rows
          </Button>
        </div>}
        <CsvGuide staffOnly={csvOnly} />
        {parseErr && <div className="md:col-span-2"><InlineError error={new Error(parseErr)} /></div>}
      </div>
    );

  return (
    <div className="space-y-6">
      <section className="rise rounded-3xl border bg-card p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-2xl font-bold">Map the tee-sheet columns</h2>
          <Button variant="ghost" onClick={() => setTable(null)}>Start over</Button>
        </div>
      </section>
      {tableView?.firstRowContainsHeaders && (
        <section className="rise rounded-3xl border bg-card p-5">
          <label className="mb-4 flex min-h-11 w-fit items-center gap-2 rounded-xl border px-3 text-sm font-semibold">
            <input
              type="checkbox"
              checked={tableView.firstRowContainsHeaders}
              onChange={(event) => setHeaderChoice(event.currentTarget.checked)}
              data-testid="checkbox-first-row-headers-tee-sheet"
            />
            First row contains headers
          </label>
          <div className={cn('grid gap-3', csvOnly ? 'md:grid-cols-2' : 'md:grid-cols-4')}>
            {FIELDS.filter((field) => !csvOnly || field.key !== 'memberNumber').map((field) => (
              <div key={field.key} className="space-y-1.5">
                <Label>{field.label}{field.required && ' *'}</Label>
                <Select value={mapping[field.key] ?? NONE} onValueChange={(value) => setMapping((current) => {
                  const next = { ...current };
                  if (value === NONE) delete next[field.key];
                  else next[field.key] = value;
                  return next;
                })}>
                  <SelectTrigger className="h-12 text-base" data-testid={`select-map-${field.key}`}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Not in file</SelectItem>
                    {tableView.headers.map((header, index) => header && (!csvOnly || header !== mapping.memberNumber) && <SelectItem key={index} value={header}>{header}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            ))}
          </div>
          <p className="mt-3 text-sm text-muted-foreground">{tableView.rows.length} rows read. Mapping is saved for next time when you commit.</p>
        </section>
      )}
      {tableView && !tableView.firstRowContainsHeaders && (
        <ImportColumnMapper
          kind={mappingKind}
          headers={tableView.headers}
          rows={tableView.rows}
          mapping={mapping}
          guesses={tableView.columnGuesses}
          firstRowContainsHeaders={tableView.firstRowContainsHeaders}
          detectedHeaders={tableView.detectedHeaders}
          onHeadersChange={setHeaderChoice}
          onMappingChange={setMapping}
          usingSavedMapping={tableView.usedSavedMapping}
          editingSavedMapping={editingSavedMapping}
          onEditSavedMapping={() => setEditingSavedMapping(true)}
        />
      )}
      {rows.length > 0 ? (
        <PreviewCommit date={date} source={source} baseRows={rows} columnMapping={columnMappingForCommit} canAddMembers={canAddMembers} onDone={onDone} />
      ) : (
        <InlineError error={new Error(mapping.playerName && mapping.teeTime ? 'No tee-sheet rows were found.' : 'Map Name and Tee time to continue.')} />
      )}
    </div>
  );
}

function ManualFlow({ date, onDone }: { date: string; onDone: () => void }) {
  const [rows, setRows] = useState<TeeRow[]>([{ playerName: '', teeTime: '', memberNumber: '' }]);
  const [ready, setReady] = useState<TeeRow[] | null>(null);
  const valid = rows.filter((r) => r.playerName.trim() && r.teeTime);
  const upd = (i: number, k: keyof TeeRow, v: string) => {
    setReady(null);
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  };
  return (
    <div className="space-y-6">
      <section className="rise rounded-3xl border bg-card p-5">
        <h2 className="mb-1 font-display text-2xl font-bold">Manual tee times</h2>
        <p className="mb-4 text-muted-foreground">Same matching and preview as an import. Walk-ins, phone bookings, late adds.</p>
        <div className="space-y-2">
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[2fr_1fr_1fr_auto]">
              <Input className="col-span-2 h-12 text-base sm:col-span-1" placeholder="Player name" value={r.playerName} onChange={(e) => upd(i, 'playerName', e.target.value)} data-testid={`input-manual-name-${i}`} />
              <Input type="time" className="h-12 text-base" value={r.teeTime} onChange={(e) => upd(i, 'teeTime', e.target.value)} data-testid={`input-manual-time-${i}`} />
              <Input className="h-12 text-base" placeholder="Member #" value={r.memberNumber ?? ''} onChange={(e) => upd(i, 'memberNumber', e.target.value)} />
              <Button variant="ghost" size="icon" aria-label="Remove row" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))} disabled={rows.length === 1}>
                <Trash2 className="!size-5" />
              </Button>
            </div>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setRows((rs) => [...rs, { playerName: '', teeTime: rs[rs.length - 1]?.teeTime ?? '', memberNumber: '' }])} data-testid="button-add-row">
            <Plus /> Add player
          </Button>
          <Button disabled={!valid.length} onClick={() => setReady(valid.map((r) => ({ ...r, playerName: r.playerName.trim(), memberNumber: r.memberNumber?.trim() || undefined })))} data-testid="button-manual-preview">
            Preview <ArrowRight />
          </Button>
        </div>
      </section>
      {ready && <PreviewCommit date={date} source="manual" baseRows={ready} canAddMembers onDone={onDone} />}
    </div>
  );
}

function PreviewCommit({ date, source, baseRows, columnMapping, canAddMembers = false, onDone }: { date: string; source: ImportInputSource; baseRows: TeeRow[]; columnMapping?: Record<string, string>; canAddMembers?: boolean; onDone: () => void }) {
  const { fmtTime } = useRegional();
  const qc = useQueryClient();
  const { toast } = useToast();
  const previewM = usePreviewImport();
  const commitM = useCommitImport();
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [edits, setEdits] = useState<TeeRow[]>(baseRows);
  const [key, setKey] = useState(() => JSON.stringify(baseRows));
  const [guestToAddIndex, setGuestToAddIndex] = useState<number | null>(null);

  const incoming = JSON.stringify(baseRows);
  if (incoming !== key) {
    setKey(incoming);
    setEdits(baseRows);
    setPreview(null);
  }

  const finalRows = (): TeeRow[] => edits;
  const runPreview = (rows = finalRows()) =>
    previewM.mutate({ data: { date, source, rows, columnMapping } }, {
      onSuccess: (p) => {
        setPreview(p);
        setEdits(p.rows.map((r, i) => ({
          playerName: r.playerName, sourceName: r.sourceName, teeTime: r.teeTime, memberNumber: r.memberNumber || undefined,
          slot: r.teeSheetSlot || undefined, bagId: r.bagId || undefined, guestId: r.guestId,
          addToRegistry: r.addToRegistry, makeMember: rows[i]?.makeMember,
          newMemberName: rows[i]?.newMemberName, newMemberDescription: r.newMemberDescription ?? rows[i]?.newMemberDescription,
          skip: r.skip || rows[i]?.skip,
        })));
      },
    });

  const upd = (i: number, patch: Partial<TeeRow>) => setEdits((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const unresolved = preview ? preview.rows.filter((r, i) => !edits[i]?.skip && (r.error || ((r.confidence === 'ambiguous' || r.confidence === 'slot_check') && !edits[i]?.bagId))).length : 0;
  const newMembers = preview?.rows.map((row, index) => ({ row, index })).filter(({ row }) => row.classification === 'new_member') ?? [];
  const guests = preview?.rows.map((row, index) => ({ row, index })).filter(({ row }) => row.classification === 'guest') ?? [];

  return (
    <section className="rise space-y-4">
      {!preview ? (
        <div className="flex flex-wrap items-center gap-3 rounded-3xl border bg-card p-5">
          <span className="flex-1 text-lg"><b>{baseRows.length}</b> players ready to match against the bag registry.</span>
          <Button size="lg" disabled={previewM.isPending} onClick={() => runPreview(baseRows)} data-testid="button-preview">
            {previewM.isPending ? 'Matching...' : 'Preview matches'}
          </Button>
          <div className="w-full"><InlineError error={previewM.error} /></div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-2xl border bg-card p-4"><div className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Matched</div><div className="font-display text-3xl font-extrabold text-[hsl(172_50%_28%)]">{preview.matched}</div></div>
            <div className="rounded-2xl border bg-card p-4"><div className="text-xs font-bold uppercase tracking-widest text-muted-foreground">No bag</div><div className="font-display text-3xl font-extrabold">{preview.noBag}</div></div>
            <div className="rounded-2xl border bg-card p-4"><div className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Errors</div><div className="font-display text-3xl font-extrabold text-accent">{preview.errors}</div></div>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            <Changes title="Added" items={preview.added} tone="text-[hsl(172_50%_28%)]" />
            <Changes title="Moved" items={preview.moved} tone="text-[hsl(38_70%_30%)]" />
            <Changes title="Removed" items={preview.removed} tone="text-accent" />
          </div>
          {(preview.guestAdded?.length || preview.guestRemoved?.length || preview.guestMoved?.length) ? (
            <section className="space-y-2 rounded-2xl border border-dashed bg-muted/20 p-3" data-testid="guest-change-summary">
              <h3 className="font-display text-lg font-bold">Guests</h3>
              <div className="grid gap-3 md:grid-cols-3">
                <GuestChanges title="Added" items={preview.guestAdded ?? []} />
                <GuestChanges title="Moved" items={preview.guestMoved ?? []} />
                <GuestChanges title="Removed" items={preview.guestRemoved ?? []} />
              </div>
            </section>
          ) : null}
          {newMembers.length > 0 && (
            <section className="space-y-2 rounded-2xl border-2 border-primary/20 bg-card p-4" data-testid="section-new-members">
              <div>
                <h3 className="font-display text-xl font-extrabold">New members</h3>
                <p className="text-sm text-muted-foreground">{canAddMembers ? 'Will be added to the Bag Registry' : 'A supervisor must add these members to the Bag Registry.'}</p>
              </div>
              {newMembers.map(({ row, index }) => {
                const edit = edits[index] ?? { playerName: row.playerName, teeTime: row.teeTime };
                const checked = canAddMembers && (edit.addToRegistry ?? row.addToRegistry ?? true);
                return (
                  <div key={index} className={cn('flex flex-wrap items-center gap-3 rounded-xl border p-3', row.error && 'border-2 border-accent/60', edit.skip && 'opacity-50')} data-testid={`row-new-member-${index}`}>
                    <span className="w-16 font-mono font-bold">{fmtTime(row.teeTime)}</span>
                    <Input className="h-11 min-w-32 flex-1 text-base" value={edit.playerName} onChange={(event) => upd(index, { playerName: event.target.value, ...(edit.makeMember ? { newMemberName: event.target.value } : {}) })} aria-label="New member name" />
                    <Input className="h-11 w-32 font-mono text-base" value={edit.slot ?? row.teeSheetSlot ?? ''} onChange={(event) => upd(index, { slot: event.target.value })} aria-label="New member bag slot" />
                    {canAddMembers ? (
                      <label className="flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm font-semibold">
                        <input type="checkbox" checked={checked} onChange={(event) => upd(index, { addToRegistry: event.target.checked })} data-testid={`checkbox-add-new-member-${index}`} />
                        Add to registry
                      </label>
                    ) : <span className="text-sm font-semibold text-muted-foreground">Supervisor action required</span>}
                    {row.error && <span className="w-full text-sm font-semibold text-accent"><AlertTriangle className="mr-1 inline h-4 w-4" />{row.error}</span>}
                  </div>
                );
              })}
            </section>
          )}
          {guests.length > 0 && (
            <section className="space-y-2 rounded-2xl border border-dashed bg-muted/20 p-4" data-testid="section-import-guests">
              <div>
                <h3 className="font-display text-xl font-extrabold">Guests (no bag on file)</h3>
                <p className="text-sm text-muted-foreground">For information only. Guests are not added to the Bag Registry or pull list.</p>
              </div>
              {guests.map(({ row, index }) => (
                <div key={row.guestId ?? index} className="flex flex-wrap items-center gap-3 rounded-xl border bg-background p-3" data-testid={`row-import-guest-${index}`}>
                  <span className="w-16 font-mono font-semibold">{fmtTime(row.teeTime)}</span>
                  <span className="min-w-32 flex-1 font-semibold">{row.playerName}</span>
                  <span className="rounded-md border bg-muted px-2 py-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">Guest</span>
                  {canAddMembers && <Button variant="outline" size="sm" onClick={() => setGuestToAddIndex(index)}>Add as member</Button>}
                </div>
              ))}
            </section>
          )}
          <div className="space-y-2">
            {preview.rows.map((r, i) => ({ row: r, index: i })).filter(({ row }) => row.classification !== 'new_member' && row.classification !== 'guest').map(({ row: r, index: i }) => {
              const e = edits[i] ?? { playerName: r.playerName, teeTime: r.teeTime };
              const bad = !!r.error;
              const amb = r.confidence === 'ambiguous';
              const slotCheck = r.confidence === 'slot_check';
              return (
                <div key={i} className={cn('flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-3', e.skip && 'opacity-50', bad && !e.skip && 'border-2 border-accent/60', amb && !e.skip && 'border-2 border-[hsl(46_90%_45%)]', slotCheck && !e.skip && 'border-2 border-amber-500')} data-testid={`row-preview-${i}`}>
                  {bad ? (
                    <>
                      <Input className="h-12 min-w-40 flex-1 text-base" value={e.playerName} onChange={(ev) => upd(i, { playerName: ev.target.value })} />
                      <Input className="h-12 w-32 text-base" type="time" value={normalizeTime(e.teeTime)} onChange={(ev) => upd(i, { teeTime: ev.target.value })} />
                      <span className="flex w-full items-center gap-1 text-sm font-semibold text-accent"><AlertTriangle className="h-4 w-4" />{r.error}</span>
                    </>
                  ) : (
                    <>
                      <span className="w-16 font-mono text-lg font-bold">{fmtTime(r.teeTime)}</span>
                      {r.teeSheetSlot && <span className="rounded-lg border border-dashed px-2.5 py-2 font-mono text-sm text-muted-foreground" title="Slot from tee sheet">Sheet: {r.teeSheetSlot}</span>}
                      {r.slot ? <SlotTag slot={r.slot} /> : <span className="rounded-lg bg-muted px-3 py-2 text-sm font-semibold text-muted-foreground">No bag</span>}
                      <span className="min-w-32 flex-1 font-display text-lg font-bold">{r.playerName}</span>
                      <span className={cn('rounded-full px-2.5 py-1 text-xs font-bold uppercase tracking-wider', r.confidence === 'exact' ? 'bg-[hsl(172_45%_35%/0.15)] text-[hsl(172_55%_22%)]' : r.confidence === 'name' ? 'bg-primary/10 text-primary' : r.confidence === 'ambiguous' ? 'bg-[hsl(46_95%_58%)] text-primary' : 'bg-muted text-muted-foreground')}>
                        {r.confidence === 'exact' ? 'Confirmed match' : r.confidence === 'name' ? 'Name match' : r.confidence === 'ambiguous' ? 'Pick bag' : slotCheck ? 'Check slot' : 'No match'}
                      </span>
                      {slotCheck && <span className="w-full text-sm font-semibold text-amber-800">Check: slot belongs to {r.candidates.map((candidate) => candidate.name).join(' or ')}</span>}
                    </>
                  )}
                  {(amb || slotCheck) && (
                    <Select value={e.bagId ?? ''} onValueChange={(v) => upd(i, { bagId: v })}>
                      <SelectTrigger className="h-12 w-full text-base md:w-72" data-testid={`select-candidate-${i}`}><SelectValue placeholder={slotCheck ? 'Confirm bag for this slot' : 'Which bag?'} /></SelectTrigger>
                      <SelectContent>
                        {r.candidates.map((c) => <SelectItem key={c.id} value={c.id}>{c.slot} &middot; {c.name}{c.description ? ` · ${c.description}` : ''}{c.memberNumber ? ` · #${c.memberNumber}` : ''}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  )}
                  {slotCheck && r.candidates.length === 1 && !e.bagId && (
                    <Button variant="secondary" onClick={() => upd(i, { bagId: r.candidates[0]!.id })} data-testid={`button-confirm-slot-${i}`}>Confirm {r.candidates[0]!.name}</Button>
                  )}
                  {slotCheck && r.candidates.length > 1 && e.bagId && (
                    <Button variant="secondary" onClick={() => upd(i, { bagId: e.bagId })}>Confirm selected bag</Button>
                  )}
                  <Button variant={e.skip ? 'secondary' : 'ghost'} size="sm" onClick={() => upd(i, { skip: !e.skip })} data-testid={`button-skip-${i}`}>
                    {e.skip ? 'Include' : 'Skip'}
                  </Button>
                </div>
              );
            })}
          </div>
          <InlineError error={previewM.error || commitM.error} />
          <AddAsMemberDialog
            open={guestToAddIndex !== null}
            onOpenChange={(open) => !open && setGuestToAddIndex(null)}
            guestName={guestToAddIndex === null ? '' : preview.rows[guestToAddIndex]?.playerName ?? ''}
            onSubmit={(details: AddMemberDetails) => {
              if (guestToAddIndex === null) return;
              const next = finalRows().map((row, index) => index === guestToAddIndex ? {
                ...row, makeMember: true, newMemberName: details.name, slot: details.slot,
                newMemberDescription: details.description, addToRegistry: true, guestId: undefined,
              } : row);
              setGuestToAddIndex(null);
              runPreview(next);
            }}
          />
          <div className="sticky bottom-20 flex flex-wrap items-center gap-2 rounded-2xl bg-primary p-3 text-primary-foreground lg:bottom-4">
            <span className="flex-1 px-2 font-semibold">{unresolved ? `${unresolved} row(s) need a fix, pick, or skip` : 'Ready to commit. Existing statuses are kept.'}</span>
            <Button variant="ghost" className="text-primary-foreground" disabled={previewM.isPending} onClick={() => runPreview()} data-testid="button-repreview">Re-check</Button>
            <Button
              className="bg-[hsl(46_95%_58%)] border-[hsl(46_95%_50%)] text-primary"
              disabled={!!unresolved || commitM.isPending}
              onClick={() =>
                commitM.mutate({ data: { date, source, rows: finalRows(), columnMapping } }, {
                  onSuccess: (v) => {
                    toast({ title: `Version ${v.version} committed`, description: `${v.rowCount} rows. +${v.added.length} / -${v.removed.length} / ${v.moved.length} moved` });
                    onDone();
                  },
                  onSettled: () => invalidateAll(qc),
                })
              }
              data-testid="button-commit"
            >
              <Check /> {commitM.isPending ? 'Committing...' : 'Commit tee sheet'}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}

function VersionHistory({ date }: { date: string }) {
  const { fmtStamp } = useRegional();
  const imports = useGetImports({ date }, { query: { queryKey: getGetImportsQueryKey({ date }) } });
  if (imports.isLoading) return <ListSkeleton rows={3} />;
  if (imports.isError) return <ErrorPanel error={imports.error} onRetry={() => imports.refetch()} />;
  const list = [...(imports.data ?? [])].sort((a, b) => b.version - a.version);
  if (!list.length) return <EmptyState icon={<FileSpreadsheet className="h-8 w-8" />} title="No versions yet" body="Every import or manual commit for this date lands here with what changed." />;
  return (
    <ol className="relative space-y-4 border-l-2 border-dashed border-primary/30 pl-6">
      {list.map((v) => (
        <li key={v.id} className="rise relative rounded-3xl border bg-card p-5" data-testid={`card-version-${v.version}`}>
          <span className="absolute -left-[38px] top-5 flex h-7 w-7 items-center justify-center rounded-full bg-primary font-mono text-xs font-bold text-primary-foreground">{v.version}</span>
          <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-display text-xl font-bold">Version {v.version}</span>
            <span className="rounded-full bg-secondary px-2.5 py-0.5 text-sm font-semibold uppercase">{v.source}</span>
            <span className="text-muted-foreground"><History className="mr-1 inline h-4 w-4" />{fmtStamp(v.importedAt)} by {v.importedBy}</span>
            <span className="text-muted-foreground">{v.rowCount} rows</span>
          </div>
          {v.added.length + v.removed.length + v.moved.length === 0 && !(v.guestAdded?.length || v.guestRemoved?.length || v.guestMoved?.length) ? (
            <p className="text-muted-foreground">No changes from the previous version.</p>
          ) : (
            <>
              {v.added.length + v.removed.length + v.moved.length > 0 && (
                <div className="grid gap-3 md:grid-cols-3">
                  <Changes title="Added" items={v.added} tone="text-[hsl(172_50%_28%)]" />
                  <Changes title="Moved" items={v.moved} tone="text-[hsl(38_70%_30%)]" />
                  <Changes title="Removed" items={v.removed} tone="text-accent" />
                </div>
              )}
              {(v.guestAdded?.length || v.guestRemoved?.length || v.guestMoved?.length) ? (
                <section className="mt-3 space-y-2 rounded-2xl border border-dashed bg-muted/20 p-3">
                  <h3 className="font-display text-lg font-bold">Guests</h3>
                  <div className="grid gap-3 md:grid-cols-3">
                    <GuestChanges title="Added" items={v.guestAdded ?? []} />
                    <GuestChanges title="Moved" items={v.guestMoved ?? []} />
                    <GuestChanges title="Removed" items={v.guestRemoved ?? []} />
                  </div>
                </section>
              ) : null}
            </>
          )}
        </li>
      ))}
    </ol>
  );
}
