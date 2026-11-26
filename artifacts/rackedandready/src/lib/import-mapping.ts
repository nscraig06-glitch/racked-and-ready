import { HEADER_ALIASES, headerKey, normalizeTime } from '@/lib/ops';

export type ImportKind = 'tee-sheet' | 'tee-sheet-staff' | 'registry';
export type ImportField = 'playerName' | 'teeTime' | 'memberNumber' | 'slot' | 'description' | 'active' | 'stagingPreference';

export const IMPORT_FIELD_LABELS: Record<ImportField, string> = {
  playerName: 'Name',
  teeTime: 'Tee time',
  memberNumber: 'Member number',
  slot: 'Slot',
  description: 'Bag description',
  active: 'Active',
  stagingPreference: 'Staging preference',
};

export const IMPORT_FIELDS: ImportField[] = [
  'playerName', 'teeTime', 'memberNumber', 'slot', 'description', 'active', 'stagingPreference',
];

const EXTRA_ALIASES: Partial<Record<ImportField, string[]>> = {
  description: ['description', 'bag_description', 'bag_type', 'equipment'],
  active: ['active', 'enabled', 'is_active'],
  stagingPreference: ['staging_preference', 'staging', 'preference', 'stage'],
};

const GUEST_NAME = /^(?:guest(?:\s+of\s+.+)?|g\s*[-–]\s*.+|.+\s+guest(?:\s+\d+)?)$/i;
const BAG_TERMS = /\b(?:bag|stand|cart|staff|carry|titleist|callaway|taylormade|ping|cobra|mizuno|srixon|sun\s*mountain|ogio|vessel|cleveland|jones|wilson|black|white|red|blue|green|grey|gray|navy|cream)\b/i;

export type ImportBagReference = { slot?: string | null; memberNumber?: string | null };

export type ColumnGuess = {
  field?: ImportField;
  confidence: 'auto' | 'choose';
  candidates: ImportField[];
  detectedType: string;
};

export type HeaderlessMapping = {
  headers: string[];
  rows: unknown[][];
  firstRowContainsHeaders: boolean;
  detectedHeaders: boolean;
  headerlessSignature: string;
  columnGuesses: ColumnGuess[];
  mapping: Partial<Record<ImportField, string>>;
  usedSavedMapping: boolean;
};

function aliasesFor(field: ImportField): string[] {
  const aliases = (HEADER_ALIASES as Partial<Record<ImportField, string[]>>)[field] ?? [];
  return [...aliases, ...(EXTRA_ALIASES[field] ?? [])];
}

function fieldForHeader(value: unknown): ImportField | undefined {
  const key = headerKey(String(value ?? ''));
  if (!key) return undefined;
  for (const field of IMPORT_FIELDS) {
    const aliases = aliasesFor(field);
    if (aliases.some((alias) => key === alias || alias.length > 2 && key.includes(alias))) return field;
  }
  return undefined;
}

export function isHeaderRow(row: unknown[] | undefined): boolean {
  if (!row?.length) return false;
  const cells = row.map((value) => String(value ?? '').trim()).filter(Boolean);
  if (!cells.length) return false;
  const recognized = cells.filter((cell) => fieldForHeader(cell)).length;
  return recognized > cells.length / 2;
}

export function allowedImportFields(kind: ImportKind): ImportField[] {
  if (kind === 'tee-sheet-staff') return ['playerName', 'teeTime', 'slot'];
  return kind === 'tee-sheet'
    ? ['playerName', 'teeTime', 'memberNumber', 'slot']
    : ['playerName', 'memberNumber', 'slot', 'description', 'active', 'stagingPreference'];
}

export function guessHeaderMapping(headers: string[], saved: Record<string, string> = {}, kind: ImportKind = 'tee-sheet'): Partial<Record<ImportField, string>> {
  const allowed = new Set(allowedImportFields(kind));
  const result: Partial<Record<ImportField, string>> = {};
  const used = new Set<number>();
  for (const field of allowedImportFields(kind)) {
    const savedHeader = saved[field];
    const savedIndex = savedHeader ? headers.indexOf(savedHeader) : -1;
    if (savedIndex >= 0 && !used.has(savedIndex)) {
      result[field] = headers[savedIndex];
      used.add(savedIndex);
    }
  }

  for (const mode of ['exact', 'loose'] as const) {
    for (const field of IMPORT_FIELDS) {
      if (!allowed.has(field) || result[field]) continue;
      const aliases = aliasesFor(field);
      const index = headers.findIndex((header, i) =>
        !used.has(i) && aliases.some((alias) => {
          const key = headerKey(header);
          return mode === 'exact' ? key === alias : alias.length > 2 && key.includes(alias);
        }),
      );
      if (index >= 0) {
        result[field] = headers[index];
        used.add(index);
      }
    }
  }
  return result;
}

export function columnAssignmentToFieldMapping(assignments: Record<number, ImportField | undefined>, headers: string[]): Partial<Record<ImportField, string>> {
  const result: Partial<Record<ImportField, string>> = {};
  for (const [indexText, field] of Object.entries(assignments)) {
    const header = headers[Number(indexText)];
    if (field && header && !result[field]) result[field] = header;
  }
  return result;
}

export function fieldMappingToColumnAssignments(mapping: Partial<Record<ImportField, string>>, headers: string[]): Record<number, ImportField> {
  const assignments: Record<number, ImportField> = {};
  const used = new Set<ImportField>();
  for (const field of IMPORT_FIELDS) {
    const header = mapping[field];
    const index = header ? headers.indexOf(header) : -1;
    if (index >= 0 && !used.has(field) && !Object.values(assignments).includes(field)) {
      assignments[index] = field;
      used.add(field);
    }
  }
  return assignments;
}

function valuesForColumn(rows: unknown[][], index: number): string[] {
  return rows.map((row) => row[index]).filter((value) => value != null && String(value).trim() !== '').map((value) => String(value).trim());
}

function validTime(value: unknown): boolean {
  if (value instanceof Date) return Number.isFinite(value.getTime());
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 && value < 1;
  const raw = String(value ?? '').trim();
  if (/^(?:[01]\d|2[0-3])[0-5]\d$/.test(raw)) return true;
  if (/^\d*\.?\d+$/.test(raw) && Number(raw) >= 0 && Number(raw) < 1) return true;
  if (/(?:1899|1900)/.test(raw) && Number.isFinite(Date.parse(raw))) return true;
  const normalized = normalizeTime(raw);
  return /^\d{2}:\d{2}$/.test(normalized) && Number(normalized.slice(0, 2)) < 24 && Number(normalized.slice(3, 5)) < 60;
}

function compactTimeMinutes(value: string): number | undefined {
  if (!/^(?:[01]\d|2[0-3])[0-5]\d$/.test(value)) return undefined;
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(2));
}

function isGuestName(value: string): boolean {
  return GUEST_NAME.test(value.trim());
}

function looksLikeName(value: string): boolean {
  const trimmed = value.trim();
  if (isGuestName(trimmed)) return true;
  const words = trimmed.replace(/,/g, ' ').split(/\s+/).filter(Boolean);
  return words.length >= 2 && /^[\p{L}][\p{L}'’.-]*(?:\s*,?\s*[\p{L}][\p{L}'’.-]*)+$/u.test(trimmed);
}

function uniqueRatio(values: string[]): number {
  return values.length ? new Set(values.map((value) => value.toLowerCase())).size / values.length : 0;
}

function registryMatchCount(values: string[], bags: ImportBagReference[] | undefined, field: 'slot' | 'memberNumber'): number {
  if (!bags?.length) return 0;
  const existing = new Set(bags.map((bag) => String(bag[field] ?? '').trim().toLowerCase()).filter(Boolean));
  return values.filter((value) => existing.has(value.trim().toLowerCase())).length;
}

function scoreColumn(values: string[], bags?: ImportBagReference[]): Map<ImportField, number> {
  const scores = new Map<ImportField, number>();
  if (!values.length) return scores;

  const ratio = (test: (value: string) => boolean) => values.filter(test).length / values.length;
  const timeRatio = ratio((value) => validTime(value));
  const compactTimes = values.map(compactTimeMinutes);
  const compactTimeRatio = compactTimes.filter((value) => value !== undefined).length / values.length;
  const intervals = compactTimes.slice(1).flatMap((value, index) => {
    const previous = compactTimes[index];
    if (value === undefined || previous === undefined) return [];
    return [Math.abs(value - previous)];
  });
  const teeCadence = intervals.length > 0 && intervals.filter((interval) => interval >= 5 && interval <= 90).length / intervals.length >= 0.5;
  const nameRatio = ratio(looksLikeName);
  const guestRatio = ratio(isGuestName);
  const numericRatio = ratio((value) => /^\d{3,}$/.test(value));
  const slotRatio = ratio((value) => /^(?:\d{1,5}|[a-z]{1,3}-?\d{1,5})$/i.test(value));
  const unique = uniqueRatio(values);

  if (timeRatio >= 0.6) {
    const timeScore = compactTimeRatio >= 0.6
      ? compactTimeRatio * (teeCadence ? 12 : 6)
      : timeRatio * 12;
    scores.set('teeTime', timeScore);
  }
  const descriptionSignals = ratio((value) => BAG_TERMS.test(value));
  if (nameRatio >= 0.5 || guestRatio > 0) {
    const nameScore = Math.max(nameRatio, guestRatio) * 11;
    scores.set('playerName', Math.max(0, nameScore - (descriptionSignals >= 0.5 ? 5 : 0)));
  }

  if (unique >= 0.75 && numericRatio >= 0.6) {
    scores.set('memberNumber', numericRatio * 9 + unique);
  }
  if (unique >= 0.75 && slotRatio >= 0.7) {
    scores.set('slot', slotRatio * 9 + unique);
  }
  const described = ratio((value) => value.length >= 18 || BAG_TERMS.test(value));
  const averageLength = values.reduce((total, value) => total + value.length, 0) / values.length;
  if (described >= 0.5 && averageLength >= 10) scores.set('description', described * 9 + Math.min(2, averageLength / 30));

  const slotsMatched = registryMatchCount(values, bags, 'slot');
  const membersMatched = registryMatchCount(values, bags, 'memberNumber');
  if (slotsMatched > membersMatched && scores.has('slot') && scores.has('memberNumber')) {
    scores.set('slot', scores.get('slot')! + 4 + Math.min(2, slotsMatched));
  } else if (membersMatched > slotsMatched && scores.has('slot') && scores.has('memberNumber')) {
    scores.set('memberNumber', scores.get('memberNumber')! + 4 + Math.min(2, membersMatched));
  }
  return scores;
}

function typeName(scores: Map<ImportField, number>): string {
  if (!scores.size) return 'unknown';
  const slot = scores.get('slot') ?? 0;
  const member = scores.get('memberNumber') ?? 0;
  if (slot && member) return 'slot-or-member-number';
  return [...scores.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

export function headerlessMappingKey(kind: ImportKind, signature: string): string {
  const mappingScope = kind === 'tee-sheet-staff' ? 'tee-sheet' : kind;
  return `__headerless_v1__${mappingScope}__${signature}`;
}

export function readHeaderlessMapping(saved: Record<string, string>, kind: ImportKind, signature: string): Partial<Record<ImportField, string>> | undefined {
  const raw = saved[headerlessMappingKey(kind, signature)];
  if (!raw) return undefined;
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    const mapping: Partial<Record<ImportField, string>> = {};
    for (const field of IMPORT_FIELDS) {
      if (typeof value[field] === 'string') mapping[field] = value[field] as string;
    }
    return mapping;
  } catch {
    return undefined;
  }
}

export function buildImportTable(
  rawRows: unknown[][],
  saved: Record<string, string> = {},
  kind: ImportKind = 'tee-sheet',
  bags?: ImportBagReference[],
  headerChoice?: boolean,
): HeaderlessMapping {
  const rowsWithData = rawRows.filter((row) => row.some((value) => value != null && String(value).trim() !== ''));
  const detectedHeaders = isHeaderRow(rowsWithData[0]);
  const firstRowContainsHeaders = headerChoice ?? detectedHeaders;
  const sourceHeaders = firstRowContainsHeaders
    ? (rowsWithData[0] ?? []).map((value) => String(value ?? '').trim())
    : [];
  const width = Math.max(0, ...rowsWithData.map((row) => row.length));
  const headers = firstRowContainsHeaders
    ? Array.from({ length: width }, (_, index) => sourceHeaders[index] || `Column ${index + 1}`)
    : Array.from({ length: width }, (_, index) => `Column ${index + 1}`);
  const dataRows = firstRowContainsHeaders ? rowsWithData.slice(1) : rowsWithData;

  const columnValues = headers.map((_, index) => valuesForColumn(dataRows, index));
  const columnScores = columnValues.map((values) => scoreColumn(values, bags));
  const typeSignature = columnValues.map((values) => typeName(scoreColumn(values))).join(',');
  const headerlessSignature = `${headers.length}:${typeSignature}`;
  const savedMapping = !firstRowContainsHeaders
    ? readHeaderlessMapping(saved, kind, headerlessSignature)
    : undefined;

  let mapping: Partial<Record<ImportField, string>>;
  let columnGuesses: ColumnGuess[];
  if (savedMapping) {
    const allowed = new Set(allowedImportFields(kind));
    mapping = Object.fromEntries(Object.entries(savedMapping).filter(([field, header]) =>
      allowed.has(field as ImportField) && headers.includes(String(header)),
    )) as Partial<Record<ImportField, string>>;
    const assigned = fieldMappingToColumnAssignments(mapping, headers);
    columnGuesses = headers.map((_, index) => ({
      ...(assigned[index] ? { field: assigned[index] } : {}),
      confidence: assigned[index] ? 'auto' : 'choose',
      candidates: assigned[index] ? [assigned[index]] : [],
      detectedType: typeName(columnScores[index]),
    }));
  } else if (firstRowContainsHeaders) {
    mapping = guessHeaderMapping(headers, saved, kind);
    const assigned = fieldMappingToColumnAssignments(mapping, headers);
    columnGuesses = headers.map((_, index) => ({
      ...(assigned[index] ? { field: assigned[index] } : {}),
      confidence: assigned[index] ? 'auto' : 'choose',
      candidates: assigned[index] ? [assigned[index]] : [],
      detectedType: typeName(columnScores[index]),
    }));
  } else {
    const allowed = new Set(allowedImportFields(kind));
    const assigned: Record<number, ImportField> = {};
    const unresolved: ColumnGuess[] = [];
    const byField = new Map<ImportField, { index: number; score: number }[]>();

    columnScores.forEach((scores, index) => {
      const candidates = [...scores.entries()]
        .filter(([field]) => allowed.has(field))
        .sort((a, b) => b[1] - a[1]);
      const best = candidates[0]?.[1] ?? 0;
      const tied = candidates.filter((candidate) => Math.abs(candidate[1] - best) < 0.01).map(([field]) => field);
      unresolved[index] = {
        confidence: !best || tied.length !== 1 ? 'choose' : 'auto',
        candidates: tied.length ? tied : candidates.slice(0, 2).map(([field]) => field),
        detectedType: typeName(scores),
      };
      if (best && tied.length === 1) {
        const [field, score] = candidates[0];
        byField.set(field, [...(byField.get(field) ?? []), { index, score }]);
      }
    });

    for (const [field, contenders] of byField) {
      const sorted = contenders.sort((a, b) => b.score - a.score);
      if (sorted.length > 1 && Math.abs(sorted[0].score - sorted[1].score) < 0.01) {
        sorted.forEach(({ index }) => {
          unresolved[index].confidence = 'choose';
          unresolved[index].candidates = [field];
        });
        continue;
      }
      if (sorted[0]) assigned[sorted[0].index] = field;
      sorted.slice(1).forEach(({ index }) => {
        unresolved[index].confidence = 'choose';
        unresolved[index].candidates = [field];
      });
    }

    mapping = columnAssignmentToFieldMapping(assigned, headers);
    columnGuesses = headers.map((_, index) => ({
      ...unresolved[index],
      ...(assigned[index] ? { field: assigned[index] } : {}),
    }));
  }

  return {
    headers,
    rows: dataRows,
    firstRowContainsHeaders,
    detectedHeaders,
    headerlessSignature,
    columnGuesses,
    mapping,
    usedSavedMapping: !!savedMapping,
  };
}

export function saveHeaderlessMapping(
  existing: Record<string, string>,
  kind: ImportKind,
  signature: string,
  mapping: Partial<Record<ImportField, string>>,
): Record<string, string> {
  const key = headerlessMappingKey(kind, signature);
  let preserve: Partial<Record<ImportField, string>> = {};
  if (kind === 'tee-sheet-staff') {
    try {
      preserve = JSON.parse(existing[key] ?? '{}') as Partial<Record<ImportField, string>>;
    } catch {
      preserve = {};
    }
  }
  return {
    ...existing,
    [key]: JSON.stringify({ ...preserve, ...mapping }),
  };
}

export function firstSampleValues(rows: unknown[][], index: number): string[] {
  return valuesForColumn(rows, index).slice(0, 3);
}
