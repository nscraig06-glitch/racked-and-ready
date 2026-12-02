import { useEffect, useState } from 'react';
import { useLocation, useSearch } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { useSaveSettings, useSaveStaff, useManageShift, useHealthCheck, getHealthCheckQueryKey, usePreviewOperationalReset, useResetOperations, type OperationalResetInput, type OperationalResetPreview, type StaffInput, type Role } from '@workspace/api-client-react';
import { Plus, Pencil, Tablet, ShieldCheck, Activity as Pulse, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { invalidateAll } from '@/lib/ops';
import { useRegional } from '@/hooks/use-regional';
import { ErrorPanel, InlineError, ListSkeleton, PageHeader } from '@/components/kit';
import { useWorkspace, isSupervisor } from '@/hooks/use-workspace';
import { AppearanceSettings } from '@/components/appearance-settings';
import { RegionalSettingsSection } from '@/components/regional-settings';

export default function SettingsPage() {
  const { fmtStamp } = useRegional();
  const ws = useWorkspace();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [, nav] = useLocation();
  const settings = useSaveSettings();
  const shift = useManageShift();
  const health = useHealthCheck({ query: { queryKey: getHealthCheckQueryKey(), refetchInterval: 30000 } });
  const [club, setClub] = useState('');
  const [standard, setStandard] = useState('');
  const [pinEvery, setPinEvery] = useState(false);
  const [code, setCode] = useState('');
  const [staffEdit, setStaffEdit] = useState<StaffInput | null>(null);
  const [resetInput, setResetInput] = useState<OperationalResetInput>({
    range: 'all', markBagsRacked: true, clearRequests: true, closeReports: false,
  });
  const [resetPreview, setResetPreview] = useState<OperationalResetPreview | null>(null);
  const [resetConfirmation, setResetConfirmation] = useState('');
  const resetPreviewMutation = usePreviewOperationalReset();
  const resetMutation = useResetOperations();
  const section = new URLSearchParams(useSearch()).get('section');
  const loaded = !!ws.data;
  // /settings?section=appearance|staff|reset scrolls the matching section into view.
  useEffect(() => {
    if (!loaded || (section !== 'appearance' && section !== 'regional' && section !== 'staff' && section !== 'reset')) return;
    const t = setTimeout(() => document.getElementById(`settings-${section}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
    return () => clearTimeout(t);
  }, [section, loaded]);
  const init = ws.data?.clubName;
  useEffect(() => {
    if (!ws.data) return;
    setClub(ws.data.clubName);
    setStandard(ws.data.cleaningStandard);
    setPinEvery(ws.data.pinEveryAction);
  }, [init]); // eslint-disable-line react-hooks/exhaustive-deps

  if (ws.isLoading) return <ListSkeleton rows={4} />;
  if (ws.isError || !ws.data) return <ErrorPanel error={ws.error} onRetry={() => ws.refetch()} />;
  const w = ws.data;
  const canEdit = w.role === 'admin' && !w.kiosk;
  const canBrand = isSupervisor(w.role) && !w.kiosk;

  const saveClub = () =>
    settings.mutate({ data: { clubName: club.trim(), cleaningStandard: standard.trim(), pinEveryAction: pinEvery, accessCode: code.trim() || undefined } }, {
      onSuccess: () => { toast({ title: 'Settings saved' }); setCode(''); },
      onSettled: () => invalidateAll(qc),
    });

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader kicker={w.clubName} title={section === 'appearance' ? 'Club identity' : 'Settings'} description="Club details, colours, staff and the shared kiosk.">
        <Button
          variant="outline"
          disabled={shift.isPending}
          onClick={() => shift.mutate({ data: { action: 'kiosk_on' } }, { onSuccess: () => nav('/kiosk'), onError: (e) => toast({ title: 'Kiosk failed', description: (e as Error).message, variant: 'destructive' }), onSettled: () => invalidateAll(qc) })}
          data-testid="button-kiosk-on"
        >
          <Tablet /> Start kiosk on this device
        </Button>
      </PageHeader>
      {!canEdit && <div className="flex items-center gap-2 rounded-2xl bg-secondary p-4 font-semibold"><ShieldCheck className="h-5 w-5" /> Admin access is needed to change club settings and staff.</div>}

      <section className="rise grid gap-4 rounded-2xl border bg-card p-5 md:grid-cols-2">
        <h2 className="font-display text-2xl font-bold md:col-span-2">Club</h2>
        <div className="space-y-1.5"><Label>Club name</Label><Input className="h-12 text-base" value={club} disabled={!canEdit} onChange={(e) => setClub(e.target.value)} data-testid="input-club-name" /></div>
        <div className="space-y-1.5"><Label>New club access code (6+ chars, leave blank to keep)</Label><Input className="h-12 font-mono text-base" value={code} disabled={!canEdit} onChange={(e) => setCode(e.target.value)} data-testid="input-access-code" /></div>
        <div className="space-y-1.5 md:col-span-2"><Label>Cleaning standard (shown at every clean and rack)</Label><Textarea className="min-h-28 text-base" value={standard} disabled={!canEdit} onChange={(e) => setStandard(e.target.value)} data-testid="input-cleaning-standard" /></div>
        <label className="flex items-center gap-3 font-semibold md:col-span-2"><Switch checked={pinEvery} disabled={!canEdit} onCheckedChange={setPinEvery} data-testid="switch-pin-every" /> Require staff PIN for every status change</label>
        <div className="md:col-span-2"><InlineError error={settings.error} /></div>
        <Button className="md:w-fit" disabled={!canEdit || settings.isPending || (!!code && code.trim().length < 6)} onClick={saveClub} data-testid="button-save-settings">{settings.isPending ? 'Saving...' : 'Save club settings'}</Button>
      </section>

      <div id="settings-regional" className="scroll-mt-20">
        <RegionalSettingsSection regional={w.regional} canEdit={canEdit} />
      </div>

      <div id="settings-appearance" className="scroll-mt-20">
        <AppearanceSettings appearance={w.appearance} canEdit={canBrand} />
      </div>

      <section id="settings-staff" className="rise scroll-mt-20 rounded-2xl border bg-card p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-2xl font-bold">Staff</h2>
          <Button disabled={!canEdit} onClick={() => setStaffEdit({ name: '', role: 'staff', active: true, pin: '', email: '' })} data-testid="button-add-staff"><Plus /> Add staff</Button>
        </div>
        <div className="space-y-2">
          {w.staff.map((s) => (
            <div key={s.id} className={cn('flex flex-wrap items-center gap-3 rounded-2xl border p-3', !s.active && 'opacity-55')} data-testid={`row-staff-${s.id}`}>
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary font-display font-bold text-primary-foreground">{s.name.split(' ').map((p) => p[0]).slice(0, 2).join('')}</div>
              <div className="min-w-0 flex-1">
                <div className="font-display text-lg font-bold">{s.name}</div>
                <div className="text-sm capitalize text-muted-foreground">{s.role}{!s.active && ' · inactive'}</div>
              </div>
              <span className={cn('rounded-full px-3 py-1 text-sm font-bold', s.onShift ? 'bg-[hsl(172_45%_35%/0.15)] text-[hsl(172_55%_22%)]' : 'bg-muted text-muted-foreground')}>
                {s.onShift ? `On shift${s.expiresAt ? ` until ${fmtStamp(s.expiresAt)}` : ''}` : 'Off shift'}
              </span>
              {s.onShift && (
                <Button variant="outline" size="sm" disabled={shift.isPending || !canEdit} onClick={() => shift.mutate({ data: { action: 'check_out', staffId: s.id } }, { onError: (e) => toast({ title: 'Check out failed', description: (e as Error).message, variant: 'destructive' }), onSettled: () => invalidateAll(qc) })} data-testid={`button-checkout-${s.id}`}>Check out</Button>
              )}
              <Button variant="ghost" size="icon" disabled={!canEdit} aria-label="Edit staff" onClick={() => setStaffEdit({ id: s.id, name: s.name, role: s.role, active: s.active, pin: '', email: s.email ?? '' })} data-testid={`button-edit-staff-${s.id}`}><Pencil className="!size-5" /></Button>
            </div>
          ))}
        </div>
      </section>

      {canEdit && (
        <section id="settings-reset" className="rise scroll-mt-20 space-y-4 rounded-2xl border-2 border-destructive/30 bg-card p-5">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-1 h-6 w-6 shrink-0 text-destructive" />
            <div>
              <h2 className="font-display text-2xl font-bold">Reset tee sheets and bag statuses</h2>
              <p className="mt-1 text-sm text-muted-foreground">Remove selected tee sheet imports and their tasks. Activity history stays; the Bag Registry, staff, settings, saved mappings and remembered matches are not changed.</p>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Which tee sheets?</Label>
              <Select value={resetInput.range} onValueChange={(range) => { setResetInput({ ...resetInput, range: range as OperationalResetInput['range'] }); setResetPreview(null); setResetConfirmation(''); }}>
                <SelectTrigger className="h-12 text-base" data-testid="select-reset-range"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All dates</SelectItem>
                  <SelectItem value="before">Dates before…</SelectItem>
                  <SelectItem value="single">A single date…</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {resetInput.range !== 'all' && (
              <div className="space-y-1.5">
                <Label>{resetInput.range === 'before' ? 'Clear dates before' : 'Clear this date'}</Label>
                <Input type="date" className="h-12 text-base" value={resetInput.date ?? ''} onChange={(e) => { setResetInput({ ...resetInput, date: e.target.value }); setResetPreview(null); setResetConfirmation(''); }} data-testid="input-reset-date" />
              </div>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex items-center gap-3 rounded-xl border p-3 font-semibold">
              <Switch checked={resetInput.markBagsRacked} onCheckedChange={(checked) => { setResetInput({ ...resetInput, markBagsRacked: checked }); setResetPreview(null); setResetConfirmation(''); }} data-testid="switch-reset-racked" />
              Mark every active bag Racked in its assigned slot
            </label>
            <label className="flex items-center gap-3 rounded-xl border p-3 font-semibold">
              <Switch checked={resetInput.clearRequests} onCheckedChange={(checked) => { setResetInput({ ...resetInput, clearRequests: checked }); setResetPreview(null); setResetConfirmation(''); }} data-testid="switch-reset-requests" />
              Also clear on-demand bag requests
            </label>
            <label className="flex items-center gap-3 rounded-xl border p-3 font-semibold sm:col-span-2">
              <Switch checked={resetInput.closeReports} onCheckedChange={(checked) => { setResetInput({ ...resetInput, closeReports: checked }); setResetPreview(null); setResetConfirmation(''); }} data-testid="switch-reset-reports" />
              Also close open misplaced bag reports and cleaning complaints
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="outline"
              disabled={resetPreviewMutation.isPending || (resetInput.range !== 'all' && !resetInput.date)}
              onClick={() => resetPreviewMutation.mutate({ data: resetInput }, {
                onSuccess: (result) => { setResetPreview(result); setResetConfirmation(''); },
                onError: (e) => toast({ title: 'Could not preview reset', description: (e as Error).message, variant: 'destructive' }),
              })}
              data-testid="button-preview-reset"
            >{resetPreviewMutation.isPending ? 'Counting…' : 'Preview reset'}</Button>
            <InlineError error={resetPreviewMutation.error} />
          </div>
          {resetPreview && (
            <div className="space-y-3 rounded-xl border-2 border-destructive/25 bg-destructive/[0.04] p-4" data-testid="panel-reset-preview">
              <h3 className="font-display text-lg font-bold">This is what will change</h3>
              <p className="text-sm leading-relaxed">{resetPreview.summary}</p>
              <div className="max-w-sm space-y-1.5">
                <Label>Type RESET to confirm</Label>
                <Input value={resetConfirmation} onChange={(e) => setResetConfirmation(e.target.value)} autoComplete="off" className="h-12 font-mono text-lg" placeholder="RESET" data-testid="input-reset-confirmation" />
              </div>
              <InlineError error={resetMutation.error} />
              <Button
                variant="destructive"
                disabled={resetConfirmation !== 'RESET' || resetMutation.isPending}
                onClick={() => resetMutation.mutate({ data: { ...resetInput, confirmation: resetConfirmation } }, {
                  onSuccess: (result) => {
                    toast({ title: 'Reset complete', description: result.message });
                    setResetPreview(null); setResetConfirmation('');
                  },
                  onSettled: () => invalidateAll(qc),
                })}
                data-testid="button-confirm-reset"
              >{resetMutation.isPending ? 'Resetting…' : 'Reset tee sheets and bag statuses'}</Button>
            </div>
          )}
        </section>
      )}

      <div className="flex items-center gap-2 text-sm text-muted-foreground" data-testid="text-health">
        <Pulse className={cn('h-4 w-4', health.data ? 'text-[hsl(172_50%_30%)]' : 'text-accent')} />
        Service {health.isError ? 'unreachable' : health.data?.status ?? 'checking'}
        {w.demo && ' · Demo workspace'}
      </div>

      <StaffDialog value={staffEdit} onClose={() => setStaffEdit(null)} />
    </div>
  );
}

function StaffDialog({ value, onClose }: { value: StaffInput | null; onClose: () => void }) {
  const save = useSaveStaff();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [v, setV] = useState<StaffInput | null>(value);
  useEffect(() => { setV(value); save.reset(); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!v) return null;
  const pinBad = !!v.pin && !/^\d{4}$/.test(v.pin);
  return (
    <Dialog open={!!value} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg rounded-3xl" data-testid="dialog-staff">
        <DialogHeader>
          <DialogTitle className="font-display text-3xl font-extrabold">{v.id ? 'Edit staff' : 'Add staff'}</DialogTitle>
          <DialogDescription>Supervisors and admins can be invited by email to sign in. Leave PIN blank to keep the current one.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5"><Label>Full name</Label><Input className="h-12 text-base" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} data-testid="input-staff-name" /></div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label>Role</Label>
            <Select value={v.role} onValueChange={(r) => setV({ ...v, role: r as Role })}>
              <SelectTrigger className="h-12 text-base" data-testid="select-staff-role"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="staff">Staff</SelectItem><SelectItem value="supervisor">Supervisor</SelectItem><SelectItem value="admin">Admin</SelectItem></SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5"><Label>{v.id ? 'Reset PIN' : 'PIN'} (4 digits)</Label><Input inputMode="numeric" maxLength={4} className="h-12 font-mono text-lg tracking-[0.4em]" value={v.pin ?? ''} onChange={(e) => setV({ ...v, pin: e.target.value.replace(/\D/g, '') })} data-testid="input-staff-pin" /></div>
        </div>
        {v.role !== 'staff' && <div className="space-y-1.5"><Label>Invitation email</Label><Input type="email" className="h-12 text-base" value={v.email ?? ''} onChange={(e) => setV({ ...v, email: e.target.value })} data-testid="input-staff-email" /></div>}
        <label className="flex items-center gap-2 font-semibold"><Switch checked={v.active} onCheckedChange={(a) => setV({ ...v, active: a })} /> Active</label>
        <InlineError error={save.error} />
        <Button
          size="lg"
          disabled={!v.name.trim() || pinBad || save.isPending}
            onClick={() => save.mutate({ data: { ...v, name: v.name.trim(), pin: v.pin || undefined, email: v.email?.trim() ?? '' } }, {
            onSuccess: () => { toast({ title: 'Staff saved' }); onClose(); },
            onSettled: () => invalidateAll(qc),
          })}
          data-testid="button-save-staff"
        >
          {save.isPending ? 'Saving...' : 'Save'}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
