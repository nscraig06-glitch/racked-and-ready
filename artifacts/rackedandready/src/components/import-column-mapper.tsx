import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  allowedImportFields,
  columnAssignmentToFieldMapping,
  fieldMappingToColumnAssignments,
  firstSampleValues,
  IMPORT_FIELD_LABELS,
  type ColumnGuess,
  type ImportField,
  type ImportKind,
} from '@/lib/import-mapping';
import { cn } from '@/lib/utils';

const IGNORE = '__ignore';

export function ImportColumnMapper({
  kind,
  headers,
  rows,
  mapping,
  guesses,
  firstRowContainsHeaders,
  detectedHeaders,
  onHeadersChange,
  onMappingChange,
  usingSavedMapping = false,
  editingSavedMapping = true,
  onEditSavedMapping,
}: {
  kind: ImportKind;
  headers: string[];
  rows: unknown[][];
  mapping: Partial<Record<ImportField, string>>;
  guesses: ColumnGuess[];
  firstRowContainsHeaders: boolean;
  detectedHeaders: boolean;
  onHeadersChange: (checked: boolean) => void;
  onMappingChange: (mapping: Partial<Record<ImportField, string>>) => void;
  usingSavedMapping?: boolean;
  editingSavedMapping?: boolean;
  onEditSavedMapping?: () => void;
}) {
  const assignments = fieldMappingToColumnAssignments(mapping, headers);
  const availableFields = allowedImportFields(kind);

  const assign = (index: number, value: string) => {
    const next: Record<number, ImportField | undefined> = { ...assignments };
    delete next[index];
    if (value !== IGNORE) {
      const field = value as ImportField;
      for (const [column, assigned] of Object.entries(next)) {
        if (assigned === field) delete next[Number(column)];
      }
      next[index] = field;
    }
    onMappingChange(columnAssignmentToFieldMapping(next, headers));
  };

  return (
    <section className="space-y-4 rounded-3xl border bg-card p-5" data-testid={`panel-import-mapping-${kind}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-bold">Match your columns</h2>
          <p className="text-sm text-muted-foreground">
            {firstRowContainsHeaders ? 'Choose which fields each column contains.' : 'Review the detected fields and sample values.'}
          </p>
        </div>
        <label className="flex min-h-11 items-center gap-2 rounded-xl border px-3 text-sm font-semibold">
          <input
            type="checkbox"
            checked={firstRowContainsHeaders}
            onChange={(event) => onHeadersChange(event.currentTarget.checked)}
            data-testid={`checkbox-first-row-headers-${kind}`}
          />
          First row contains headers
        </label>
      </div>

      {usingSavedMapping && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/20 bg-primary/5 p-3" data-testid={`notice-saved-mapping-${kind}`}>
          <span className="text-sm font-semibold">Using your saved mapping</span>
          {!editingSavedMapping && onEditSavedMapping && (
            <Button type="button" variant="outline" size="sm" onClick={onEditSavedMapping} data-testid={`button-edit-saved-mapping-${kind}`}>
              Edit mapping
            </Button>
          )}
        </div>
      )}

      {(!usingSavedMapping || editingSavedMapping) && (
        <div className="space-y-2">
          {headers.map((header, index) => {
            const guess = guesses[index];
            const currentField = assignments[index];
            const samples = firstSampleValues(rows, index);
            return (
              <div key={`${index}-${header}`} className="grid gap-3 rounded-xl border bg-background p-3 md:grid-cols-[minmax(100px,0.8fr)_minmax(180px,1.2fr)_minmax(160px,1fr)] md:items-center" data-testid={`mapping-column-${kind}-${index + 1}`}>
                <div className="min-w-0">
                  <div className="truncate font-semibold" title={header}>{firstRowContainsHeaders ? header : `Column ${index + 1}`}</div>
                  <div className={cn('text-xs font-bold', currentField || guess?.confidence === 'auto' ? 'text-primary' : 'text-accent')} data-testid={`mapping-confidence-${kind}-${index + 1}`}>
                    {guess?.confidence === 'auto' ? 'Auto-detected' : 'Please choose'}
                  </div>
                </div>
                <Select value={currentField ?? IGNORE} onValueChange={(value) => assign(index, value)}>
                  <SelectTrigger className="h-11 text-sm" aria-label={`Map ${firstRowContainsHeaders ? header : `Column ${index + 1}`}`} data-testid={`select-column-field-${kind}-${index + 1}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={IGNORE}>Ignore</SelectItem>
                    {availableFields.map((field) => (
                      <SelectItem key={field} value={field}>{IMPORT_FIELD_LABELS[field]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <div className="min-w-0 text-xs text-muted-foreground">
                  <span className="font-bold uppercase tracking-wide">Samples: </span>
                  {samples.length ? samples.join(' · ') : 'No non-blank values'}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <p className="text-sm text-muted-foreground">
        {rows.length} rows read. {detectedHeaders ? 'A header row was detected automatically.' : 'No header row was detected automatically.'}
      </p>
    </section>
  );
}
