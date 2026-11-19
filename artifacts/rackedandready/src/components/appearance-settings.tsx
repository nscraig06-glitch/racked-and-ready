import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSaveAppearance, getGetWorkspaceQueryKey, type AppearanceInput } from '@workspace/api-client-react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { InlineError } from '@/components/kit';
import { DEFAULT_ACCENT, DEFAULT_PRIMARY, checkColor, normalizeHex } from '@/lib/theme';

type Field = 'primaryColor' | 'accentColor';

function ColorField({ id, label, hint, value, onChange, disabled }: { id: string; label: string; hint: string; value: string; onChange: (v: string) => void; disabled: boolean }) {
  const norm = normalizeHex(value);
  const check = norm ? checkColor(norm) : null;
  return (
    <div className="space-y-2">
      <Label htmlFor={`${id}-hex`}>{label}</Label>
      <div className="flex items-center gap-3">
        <input
          type="color"
          aria-label={`${label} picker`}
          className="h-12 w-14 shrink-0 cursor-pointer rounded-xl border bg-card p-1 disabled:cursor-not-allowed disabled:opacity-50"
          value={norm ?? '#000000'}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          data-testid={`picker-${id}`}
        />
        <Input
          id={`${id}-hex`}
          className="h-12 font-mono text-base uppercase"
          value={value}
          maxLength={7}
          disabled={disabled}
          aria-invalid={!norm}
          aria-describedby={`${id}-msg`}
          onChange={(e) => onChange(e.target.value)}
          data-testid={`input-${id}`}
        />
        {norm && check && (
          <span className="flex h-12 min-w-16 items-center justify-center rounded-xl px-3 font-display font-bold" style={{ background: norm, color: check.foreground }} aria-hidden data-testid={`swatch-${id}`}>Aa</span>
        )}
      </div>
      <p id={`${id}-msg`} className="text-sm text-muted-foreground" aria-live="polite">
        {!norm ? <span className="font-semibold text-destructive">Use a hex code like #1F2E51.</span>
          : check && !check.safeAsText ? (
            <span className="flex items-start gap-1.5 font-semibold text-[hsl(38_70%_30%)]" data-testid={`warn-${id}`}>
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> Too light for text on cream ({check.onCream.toFixed(1)}:1, needs 4.5:1). The app uses darker ink for links and labels; your chosen button color is preserved.
            </span>
          ) : hint}
      </p>
    </div>
  );
}

export function AppearanceSettings({ appearance, canEdit }: { appearance?: AppearanceInput; canEdit: boolean }) {
  const save = useSaveAppearance();
  const qc = useQueryClient();
  const { toast } = useToast();
  const saved = { primaryColor: appearance?.primaryColor?.toUpperCase() ?? DEFAULT_PRIMARY, accentColor: appearance?.accentColor?.toUpperCase() ?? DEFAULT_ACCENT };
  const [form, setForm] = useState(saved);
  const dirty = useRef(false);
  // Sync from server only when the user has no unsaved edits.
  useEffect(() => {
    if (!dirty.current) setForm({ primaryColor: saved.primaryColor, accentColor: saved.accentColor });
  }, [saved.primaryColor, saved.accentColor]);

  const set = (k: Field, v: string) => { dirty.current = true; setForm((f) => ({ ...f, [k]: v })); };
  const p = normalizeHex(form.primaryColor), a = normalizeHex(form.accentColor);
  const changed = p !== saved.primaryColor || a !== saved.accentColor;
  const isDefault = p === DEFAULT_PRIMARY && a === DEFAULT_ACCENT;

  const submit = () => {
    if (!p || !a) return;
    save.mutate({ data: { primaryColor: p, accentColor: a } }, {
      onSuccess: () => {
        dirty.current = false;
        qc.setQueryData(getGetWorkspaceQueryKey(), (old: unknown) => old ? { ...(old as object), appearance: { primaryColor: p, accentColor: a } } : old);
        toast({ title: 'Club colors saved', description: 'Every signed-in device picks them up within a few seconds.' });
      },
      onError: (e) => toast({ title: 'Colors not saved', description: (e as Error).message, variant: 'destructive' }),
      onSettled: () => qc.invalidateQueries({ queryKey: getGetWorkspaceQueryKey() }),
    });
  };

  return (
    <section className="rise grid gap-5 rounded-3xl border bg-card p-5 md:grid-cols-2" data-testid="section-appearance">
      <div className="md:col-span-2">
        <h2 className="font-display text-2xl font-bold">Appearance</h2>
        <p className="text-sm text-muted-foreground">Club colors for the app, phones and the bag room tablet. Text on top of them switches between dark and light ink automatically.</p>
      </div>
      {!canEdit && <div className="rounded-2xl bg-secondary p-3 text-sm font-semibold md:col-span-2">Supervisors and admins can change club colors.</div>}
      <ColorField id="primary-color" label="Primary color" hint="Sidebar, main buttons and selected controls." value={form.primaryColor} onChange={(v) => set('primaryColor', v)} disabled={!canEdit} />
      <ColorField id="accent-color" label="Accent color" hint="Highlights, urgent tags and call-to-action buttons." value={form.accentColor} onChange={(v) => set('accentColor', v)} disabled={!canEdit} />
      <div className="md:col-span-2"><InlineError error={save.error} /></div>
      <div className="flex flex-wrap gap-3 md:col-span-2">
        <Button disabled={!canEdit || !p || !a || !changed || save.isPending} onClick={submit} data-testid="button-save-appearance">{save.isPending ? 'Saving...' : 'Save colors'}</Button>
        <Button variant="outline" disabled={!canEdit || isDefault || save.isPending} onClick={() => { set('primaryColor', DEFAULT_PRIMARY); set('accentColor', DEFAULT_ACCENT); }} data-testid="button-reset-appearance"><RotateCcw /> Reset to defaults</Button>
        {changed && p && a && <span className="self-center text-sm font-semibold text-muted-foreground" data-testid="text-appearance-unsaved">Unsaved changes</span>}
      </div>
    </section>
  );
}
