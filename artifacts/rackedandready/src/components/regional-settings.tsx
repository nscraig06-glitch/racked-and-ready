import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSaveSettings, type RegionalSettings, type OperatingDay } from '@workspace/api-client-react';
import { Globe2, Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { invalidateAll } from '@/lib/ops';
import { InlineError } from '@/components/kit';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MAX = { address: 300, city: 100, provinceState: 100, country: 100 } as const;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const YMD = /^\d{4}-\d{2}-\d{2}$/;

type IntlWithSupported = typeof Intl & { supportedValuesOf?: (k: string) => string[] };

function supported(kind: 'timeZone' | 'currency', fallback: string[]): string[] {
  try {
    const fn = (Intl as IntlWithSupported).supportedValuesOf;
    if (fn) return fn(kind);
  } catch { /* fall through */ }
  return fallback;
}

function normalize(r: RegionalSettings): RegionalSettings {
  const hours: OperatingDay[] = DAYS.map((_, day) => {
    const d = r.operatingHours?.find((h) => h.day === day);
    return { day, closed: d?.closed ?? false, opens: d?.opens ?? '', closes: d?.closes ?? '' };
  });
  return { ...r, operatingHours: hours };
}

function validDate(s: string) {
  if (!YMD.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

const selectCls = 'flex h-12 w-full rounded-md border border-input bg-background px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50';

export function RegionalSettingsSection({ regional, canEdit }: { regional: RegionalSettings; canEdit: boolean }) {
  const save = useSaveSettings();
  const qc = useQueryClient();
  const { toast } = useToast();
  const serverKey = JSON.stringify(normalize(regional));
  const [draft, setDraft] = useState<RegionalSettings>(() => normalize(regional));
  const dirty = useRef(false);
  const lastKey = useRef(serverKey);

  // Re-initialize only when the server value actually changes and there are no unsaved edits.
  useEffect(() => {
    if (serverKey === lastKey.current) return;
    lastKey.current = serverKey;
    if (!dirty.current) setDraft(JSON.parse(serverKey) as RegionalSettings);
  }, [serverKey]);

  const zones = useMemo(() => {
    const list = new Set(supported('timeZone', ['America/Denver', 'America/Toronto', 'America/Vancouver', 'America/New_York', 'America/Chicago', 'America/Los_Angeles']));
    list.add('UTC');
    if (draft.timeZone) list.add(draft.timeZone);
    return [...list].sort();
  }, [draft.timeZone]);
  const currencies = useMemo(() => {
    const list = new Set(supported('currency', ['CAD', 'USD', 'EUR', 'GBP', 'AUD']).map((c) => c.toUpperCase()));
    list.add('CAD'); list.add('USD');
    if (draft.currency) list.add(draft.currency);
    return [...list].sort();
  }, [draft.currency]);

  const set = <K extends keyof RegionalSettings>(k: K, v: RegionalSettings[K]) => { dirty.current = true; setDraft((d) => ({ ...d, [k]: v })); };
  const setDay = (day: number, patch: Partial<OperatingDay>) => {
    dirty.current = true;
    setDraft((d) => ({ ...d, operatingHours: d.operatingHours.map((h) => (h.day === day ? { ...h, ...patch } : h)) }));
  };

  const dayErrors = draft.operatingHours.map((h) => {
    if (h.closed) return '';
    if (!h.opens && !h.closes) return '';
    if (!h.opens || !h.closes) return 'Enter both opening and closing times, or leave both blank.';
    if (!HHMM.test(h.opens) || !HHMM.test(h.closes)) return 'Use a 24-hour time like 06:30.';
    if (h.opens === h.closes) return 'Opening and closing times cannot be the same.';
    return '';
  });
  let seasonError = '';
  if (draft.seasonOpens && !validDate(draft.seasonOpens)) seasonError = 'Season opening date is not a valid calendar date.';
  else if (draft.seasonCloses && !validDate(draft.seasonCloses)) seasonError = 'Season closing date is not a valid calendar date.';
  else if (draft.seasonOpens && draft.seasonCloses && draft.seasonCloses < draft.seasonOpens) seasonError = 'Season closing date must be on or after the opening date.';
  const currencyError = /^[A-Z]{3}$/.test(draft.currency) ? '' : 'Choose a three-letter currency code.';
  const invalid = dayErrors.some(Boolean) || !!seasonError || !!currencyError || !draft.timeZone;
  const changed = JSON.stringify(draft) !== serverKey;

  const submit = () => {
    if (invalid) return;
    const payload: RegionalSettings = {
      ...draft,
      address: draft.address.trim(), city: draft.city.trim(), provinceState: draft.provinceState.trim(), country: draft.country.trim(),
      language: 'en',
      operatingHours: draft.operatingHours.map((h) => (h.closed ? { ...h, opens: '', closes: '' } : h)),
    };
    save.mutate({ data: { regional: payload } }, {
      onSuccess: () => {
        dirty.current = false;
        lastKey.current = JSON.stringify(normalize(payload));
        setDraft(normalize(payload));
        toast({ title: 'Location and regional settings saved' });
        invalidateAll(qc);
      },
      onError: (e) => toast({ title: 'Regional settings not saved', description: (e as Error).message, variant: 'destructive' }),
    });
  };

  const text = (k: keyof typeof MAX, label: string, id: string, span = false) => (
    <div className={cn('space-y-1.5', span && 'md:col-span-2')}>
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} className="h-12 text-base" value={draft[k]} maxLength={MAX[k]} disabled={!canEdit} onChange={(e) => set(k, e.target.value)} data-testid={id} />
    </div>
  );

  return (
    <section className="rise grid gap-4 rounded-2xl border bg-card p-5 md:grid-cols-2" data-testid="section-regional" aria-labelledby="regional-heading">
      <div className="md:col-span-2">
        <h2 id="regional-heading" className="flex items-center gap-2 font-display text-2xl font-bold"><Globe2 className="h-6 w-6" /> Location &amp; regional settings</h2>
        <p className="text-sm text-muted-foreground">Where the club is, its local clock and how dates, times and money read across the app.</p>
      </div>
      {!canEdit && <div className="rounded-2xl bg-secondary p-3 text-sm font-semibold md:col-span-2" data-testid="text-regional-readonly">Only admins can change location and regional settings. Kiosk sessions are read-only.</div>}

      {text('address', 'Street address', 'input-regional-address', true)}
      {text('city', 'City', 'input-regional-city')}
      {text('provinceState', 'Province or state', 'input-regional-province')}
      {text('country', 'Country', 'input-regional-country')}

      <div className="space-y-1.5">
        <Label htmlFor="select-regional-timezone">Time zone</Label>
        <select id="select-regional-timezone" className={selectCls} value={draft.timeZone} disabled={!canEdit} onChange={(e) => set('timeZone', e.target.value)} data-testid="select-regional-timezone">
          {zones.map((z) => <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>)}
        </select>
      </div>
      <div className="flex items-start gap-2 rounded-xl bg-secondary/60 p-3 text-sm md:col-span-2" data-testid="text-regional-timezone-note">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        <span>IANA time zones adjust for daylight saving automatically. Tee times stay in the club's local time, and changing the zone does not rewrite historical records.</span>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="select-regional-date-format">Date format</Label>
        <select id="select-regional-date-format" className={selectCls} value={draft.dateFormat} disabled={!canEdit} onChange={(e) => set('dateFormat', e.target.value as RegionalSettings['dateFormat'])} data-testid="select-regional-date-format">
          <option value="DD/MM/YYYY">DD/MM/YYYY (31/12/2025)</option>
          <option value="MM/DD/YYYY">MM/DD/YYYY (12/31/2025)</option>
        </select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="select-regional-time-format">Time format</Label>
        <select id="select-regional-time-format" className={selectCls} value={draft.timeFormat} disabled={!canEdit} onChange={(e) => set('timeFormat', e.target.value as RegionalSettings['timeFormat'])} data-testid="select-regional-time-format">
          <option value="12h">12-hour (2:30 PM)</option>
          <option value="24h">24-hour (14:30)</option>
        </select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="select-regional-currency">Currency</Label>
        <select id="select-regional-currency" className={cn(selectCls, 'font-mono')} value={draft.currency} disabled={!canEdit} aria-invalid={!!currencyError} onChange={(e) => set('currency', e.target.value.toUpperCase())} data-testid="select-regional-currency">
          {currencies.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        {currencyError && <p className="text-sm font-semibold text-destructive">{currencyError}</p>}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="select-regional-language">Language</Label>
        <select id="select-regional-language" className={selectCls} value="en" disabled={!canEdit} aria-describedby="regional-language-note" onChange={() => set('language', 'en')} data-testid="select-regional-language">
          <option value="en">English</option>
        </select>
        <p id="regional-language-note" className="text-sm text-muted-foreground">English is the only supported language for now. Other languages are not available yet.</p>
      </div>

      <fieldset className="space-y-3 md:col-span-2" data-testid="fieldset-regional-hours">
        <legend className="font-display text-lg font-bold">Operating hours</legend>
        <p className="text-sm text-muted-foreground">Leave both times blank if hours are not set. A closing time earlier than the opening time means the club closes after midnight, the next day.</p>
        {draft.operatingHours.map((h, i) => {
          const overnight = !h.closed && HHMM.test(h.opens) && HHMM.test(h.closes) && h.closes < h.opens;
          const unset = !h.closed && !h.opens && !h.closes;
          return (
            <div key={h.day} className="grid items-center gap-3 rounded-xl border p-3 sm:grid-cols-[8rem_auto_1fr_1fr]" data-testid={`row-regional-day-${h.day}`}>
              <div className="font-semibold">{DAYS[h.day]}</div>
              <label className="flex items-center gap-2 text-sm font-semibold">
                <Switch checked={h.closed} disabled={!canEdit} aria-label={`${DAYS[h.day]} closed`} onCheckedChange={(c) => setDay(h.day, { closed: c })} data-testid={`switch-regional-closed-${h.day}`} /> Closed
              </label>
              <div className="space-y-1">
                <Label htmlFor={`input-regional-opens-${h.day}`} className="text-xs">Opens</Label>
                <Input id={`input-regional-opens-${h.day}`} type="time" className="h-12 text-base" value={h.opens} disabled={!canEdit || h.closed} aria-label={`${DAYS[h.day]} opens`} aria-invalid={!!dayErrors[i]} onChange={(e) => setDay(h.day, { opens: e.target.value })} data-testid={`input-regional-opens-${h.day}`} />
              </div>
              <div className="space-y-1">
                <Label htmlFor={`input-regional-closes-${h.day}`} className="text-xs">Closes</Label>
                <Input id={`input-regional-closes-${h.day}`} type="time" className="h-12 text-base" value={h.closes} disabled={!canEdit || h.closed} aria-label={`${DAYS[h.day]} closes`} aria-invalid={!!dayErrors[i]} onChange={(e) => setDay(h.day, { closes: e.target.value })} data-testid={`input-regional-closes-${h.day}`} />
              </div>
              <div className="text-sm sm:col-span-4" aria-live="polite" data-testid={`text-regional-day-status-${h.day}`}>
                {dayErrors[i] ? <span className="font-semibold text-destructive">{dayErrors[i]}</span>
                  : h.closed ? <span className="text-muted-foreground">Closed all day</span>
                  : unset ? <span className="text-muted-foreground">Hours not set</span>
                  : overnight ? <span className="text-muted-foreground">Closes the next day</span> : null}
              </div>
            </div>
          );
        })}
      </fieldset>

      <div className="space-y-1.5">
        <Label htmlFor="input-regional-season-opens">Season opens</Label>
        <Input id="input-regional-season-opens" type="date" className="h-12 text-base" value={draft.seasonOpens} disabled={!canEdit} aria-invalid={!!seasonError} onChange={(e) => set('seasonOpens', e.target.value)} data-testid="input-regional-season-opens" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="input-regional-season-closes">Season closes</Label>
        <Input id="input-regional-season-closes" type="date" className="h-12 text-base" value={draft.seasonCloses} disabled={!canEdit} aria-invalid={!!seasonError} onChange={(e) => set('seasonCloses', e.target.value)} data-testid="input-regional-season-closes" />
      </div>
      {seasonError && <p className="text-sm font-semibold text-destructive md:col-span-2" data-testid="text-regional-season-error">{seasonError}</p>}
      <p className="text-sm text-muted-foreground md:col-span-2" data-testid="text-regional-informational">Operating hours and season dates are for reference only. They do not block bag pulls, cleaning or any other operation.</p>

      <div className="md:col-span-2"><InlineError error={save.error} /></div>
      <div className="flex flex-wrap items-center gap-3 md:col-span-2">
        <Button disabled={!canEdit || invalid || !changed || save.isPending} onClick={submit} data-testid="button-save-regional">{save.isPending ? 'Saving...' : 'Save regional settings'}</Button>
        {changed && canEdit && <span className="text-sm font-semibold text-muted-foreground" data-testid="text-regional-unsaved">Unsaved changes</span>}
      </div>
    </section>
  );
}
