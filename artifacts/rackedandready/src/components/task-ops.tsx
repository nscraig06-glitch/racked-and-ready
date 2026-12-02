import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useChangeTaskStatus, useEditTask, type BagStatus, type BagTask, type StatusInput } from '@workspace/api-client-react';
import { Sparkles, ShieldAlert, MapPin, KeyRound, Users } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { useWorkspace, isSupervisor } from '@/hooks/use-workspace';
import { STATUS_META, STAGING_CHOICES, deviceKind, errMsg, invalidateAll } from '@/lib/ops';
import { useRegional } from '@/hooks/use-regional';
import { SlotTag, InlineError } from '@/components/kit';
import { cn } from '@/lib/utils';

type Ops = {
  setStatus: (tasks: BagTask[], status: BagStatus, correctionFrom?: BagStatus) => void;
  confirmPreviousRacked: (tasks: BagTask[]) => void;
  editTime: (task: BagTask) => void;
  pending: boolean;
};

const Ctx = createContext<Ops | null>(null);

export function useTaskOps() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useTaskOps outside provider');
  return c;
}

export function CleaningReminder({ compact }: { compact?: boolean }) {
  const { data: ws } = useWorkspace();
  if (!ws?.cleaningStandard) return null;
  return (
    <div className={`flex items-start gap-3 rounded-2xl border border-[hsl(172_45%_35%/0.35)] bg-[hsl(172_45%_35%/0.08)] ${compact ? 'p-3' : 'p-4'}`} data-testid="text-cleaning-standard">
      <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-[hsl(172_50%_28%)]" />
      <div>
        <div className="text-xs font-bold uppercase tracking-[0.16em] text-[hsl(172_50%_25%)]">Club cleaning standard</div>
        <p className="whitespace-pre-line text-base">{ws.cleaningStandard}</p>
      </div>
    </div>
  );
}

export function TaskOpsProvider({ children }: { children: ReactNode }) {
  const { fmtTime } = useRegional();
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data: ws } = useWorkspace();
  const change = useChangeTaskStatus();
  const edit = useEditTask();

  const [rackTask, setRackTask] = useState<BagTask | null>(null);
  const [elsewhere, setElsewhere] = useState(false);
  const [actualSlot, setActualSlot] = useState('');
  const [override, setOverride] = useState('');
  const [stage, setStage] = useState<BagTask[] | null>(null);
  const [stageCorrectionFrom, setStageCorrectionFrom] = useState<BagStatus>();
  const [choice, setChoice] = useState<string>('');
  const [note, setNote] = useState('');
  const [pinOpen, setPinOpen] = useState(false);
  const [pin, setPin] = useState('');
  const [timeTask, setTimeTask] = useState<BagTask | null>(null);
  const [newTime, setNewTime] = useState('');
  const [dialogErr, setDialogErr] = useState<unknown>(null);
  const pendingInput = useRef<StatusInput | null>(null);

  const needsPin = !!ws && ws.pinEveryAction && !ws.demo;

  const send = useCallback(
    (input: StatusInput, onDone?: () => void) => {
      change.mutate(
        { data: { ...input, device: deviceKind() } },
        {
          onSuccess: (r) => {
            toast({ title: STATUS_META[input.status].label, description: r.message || `${input.taskIds.length} bag(s) updated` });
            setDialogErr(null);
            onDone?.();
          },
          onError: (e) => {
            setDialogErr(e);
            toast({ title: 'Update failed', description: errMsg(e), variant: 'destructive' });
          },
          onSettled: () => invalidateAll(qc),
        },
      );
    },
    [change, qc, toast],
  );

  const run = useCallback(
    (input: StatusInput, onDone?: () => void) => {
      if (needsPin) {
        pendingInput.current = input;
        setPin('');
        setDialogErr(null);
        setPinOpen(true);
        return;
      }
      send(input, onDone);
    },
    [needsPin, send],
  );

  const closeAll = () => {
    setRackTask(null);
    setStage(null);
    setStageCorrectionFrom(undefined);
    setPinOpen(false);
    setElsewhere(false);
    setActualSlot('');
    setOverride('');
    setChoice('');
    setNote('');
    setDialogErr(null);
  };

  const setStatus = useCallback(
    (tasks: BagTask[], status: BagStatus, correctionFrom?: BagStatus) => {
      if (!tasks.length) return;
      setDialogErr(null);
      if (status === 'racked') {
        setRackTask(tasks[0]);
        setElsewhere(false);
        setActualSlot('');
        setOverride('');
        return;
      }
      if (status === 'staged') {
        // On-course bags are moving back to Staged, not skipping the pull step.
        const ok = tasks.filter((t) => !t.cancelled && (correctionFrom === 'on_course'
          ? t.status === 'on_course' : t.status === 'pulled' || t.status === 'staged'));
        const skipped = tasks.length - ok.length;
        if (skipped) toast({ title: 'Cannot stage these bags', description: `${skipped} bag(s) were left out. Pull bags before staging; cancelled or returned bags cannot be staged.`, variant: 'destructive' });
        if (!ok.length) return;
        const prefs = new Set(ok.map((t) => t.stagingPreference ?? ''));
        const single = ok.length === 1 ? ok[0] : null;
        setStage(ok);
        setStageCorrectionFrom(correctionFrom);
        setNote('');
        if (single?.alternateLocation && single.location) {
          setChoice('other');
          setNote(single.location);
        } else if (single && (STAGING_CHOICES as readonly string[]).includes(single.location)) setChoice(single.location);
        else if (prefs.size === 1) setChoice([...prefs][0]);
        else setChoice('prefs');
        return;
      }
      run({ taskIds: tasks.map((t) => t.id), status, correctionFrom });
    },
    [run, toast],
  );

  const supervisor = ws?.demo || isSupervisor(ws?.role);
  const notCleaned = rackTask && rackTask.status !== 'cleaned';

  const submitRack = (mode: 'confirm' | 'elsewhere') => {
    if (!rackTask) return;
    const input: StatusInput = { taskIds: [rackTask.id], status: 'racked' };
    if (mode === 'confirm') input.confirmedSlot = rackTask.slot;
    else input.actualSlot = actualSlot.trim();
    if (notCleaned) input.overrideReason = override.trim();
    if (needsPin) {
      setRackTask(null);
      run(input, closeAll);
    } else send(input, closeAll);
  };

  const value = useMemo<Ops>(
    () => ({
      setStatus,
      confirmPreviousRacked: (tasks) => {
        const eligible = tasks.filter((task) => task.previousDate && task.status === 'to_pull' && !task.cancelled);
        if (!eligible.length) return;
        run({ taskIds: eligible.map((task) => task.id), status: 'racked', closePreviousTasks: true });
      },
      editTime: (t) => {
        setTimeTask(t);
        setNewTime(t.teeTime);
        setDialogErr(null);
      },
      pending: change.isPending,
    }),
    [setStatus, run, change.isPending],
  );

  return (
    <Ctx.Provider value={value}>
      {children}

      {/* Rack confirmation */}
      <Dialog open={!!rackTask} onOpenChange={(o) => !o && closeAll()}>
        <DialogContent className="max-w-lg rounded-3xl" data-testid="dialog-rack">
          {rackTask && (
            <>
              <DialogHeader>
                <DialogTitle className="font-display text-3xl font-extrabold">{rackTask.name}</DialogTitle>
                <DialogDescription className="text-base text-foreground/80">
                  {rackTask.description || 'No bag description on file'}
                </DialogDescription>
              </DialogHeader>
              <div className="dimple-bg flex flex-col items-center gap-2 rounded-2xl border bg-secondary/50 py-6">
                <div className="text-xs font-bold uppercase tracking-[0.2em] text-muted-foreground">Assigned slot</div>
                <SlotTag slot={rackTask.slot} size="xl" />
              </div>
              <CleaningReminder compact />
              {notCleaned &&
                (supervisor ? (
                  <div className="space-y-2 rounded-2xl border-2 border-accent/40 bg-accent/5 p-3">
                    <div className="flex items-center gap-2 font-semibold text-accent">
                      <ShieldAlert className="h-5 w-5" /> Not marked cleaned ({STATUS_META[rackTask.status].label}). Supervisor override.
                    </div>
                    <Input className="h-12 text-base" placeholder="Reason, e.g. member declined cleaning" value={override} onChange={(e) => setOverride(e.target.value)} data-testid="input-override-reason" />
                  </div>
                ) : (
                  <div className="flex flex-col gap-2 rounded-2xl border-2 border-accent/40 bg-accent/5 p-3">
                    <div className="flex items-center gap-2 font-semibold text-accent">
                      <ShieldAlert className="h-5 w-5" /> This bag must be cleaned before it is racked.
                    </div>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        const t = rackTask;
                        closeAll();
                        run({ taskIds: [t.id], status: 'cleaned' });
                      }}
                      data-testid="button-mark-cleaned-first"
                    >
                      Mark cleaned now
                    </Button>
                  </div>
                ))}
              {elsewhere && (
                <div className="space-y-2">
                  <Label htmlFor="actual">Where did it go? A misplaced report is filed automatically.</Label>
                  <Input id="actual" autoFocus className="h-14 font-mono text-xl" placeholder="e.g. C-14" value={actualSlot} onChange={(e) => setActualSlot(e.target.value)} data-testid="input-actual-slot" />
                </div>
              )}
              <InlineError error={dialogErr} />
              <DialogFooter className="flex-col gap-2 sm:flex-col sm:space-x-0">
                {!elsewhere ? (
                  <>
                    <Button
                      size="lg"
                      className="h-16 w-full text-xl"
                      disabled={change.isPending || (!!notCleaned && (!supervisor || !override.trim()))}
                      onClick={() => submitRack('confirm')}
                      data-testid="button-put-in-slot"
                    >
                      Put in {rackTask.slot}
                    </Button>
                    <Button variant="outline" size="lg" className="w-full" disabled={!!notCleaned && !supervisor} onClick={() => setElsewhere(true)} data-testid="button-put-elsewhere">
                      Put somewhere else
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      size="lg"
                      className="h-16 w-full bg-accent text-accent-foreground text-xl"
                      disabled={change.isPending || !actualSlot.trim() || (!!notCleaned && !override.trim())}
                      onClick={() => submitRack('elsewhere')}
                      data-testid="button-confirm-elsewhere"
                    >
                      Put in {actualSlot.trim() || '...'}
                    </Button>
                    <Button variant="ghost" className="w-full" onClick={() => setElsewhere(false)}>
                      Back
                    </Button>
                  </>
                )}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Stage: fixed choices, somewhere else, or per-member preferences */}
      <Dialog open={!!stage} onOpenChange={(o) => !o && closeAll()}>
        <DialogContent className="max-w-md rounded-3xl" data-testid="dialog-stage">
          {stage && (() => {
            const mixed = new Set(stage.map((t) => t.stagingPreference ?? '')).size > 1;
            const missingPref = stage.filter((t) => !t.stagingPreference).length;
            const canSubmit = choice === 'prefs' ? missingPref === 0 : choice === 'other' ? !!note.trim() : !!choice;
            return (
              <>
                <DialogHeader>
                  <DialogTitle className="font-display text-2xl font-bold">Stage {stage.length > 1 ? `${stage.length} bags` : stage[0].name}</DialogTitle>
                  <DialogDescription>Where will the member find it?</DialogDescription>
                </DialogHeader>
                {stage.length > 1 && (
                  <div className="max-h-32 space-y-1 overflow-y-auto rounded-xl border bg-secondary/40 p-2 text-sm" data-testid="list-stage-prefs">
                    {stage.map((t) => (
                      <div key={t.id} className="flex justify-between gap-2"><span className="font-semibold">{t.name}</span><span className={cn(!t.stagingPreference && 'text-muted-foreground')}>{t.stagingPreference ?? 'No preference'}</span></div>
                    ))}
                  </div>
                )}
                {stage.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setChoice('prefs')}
                    className={cn('flex min-h-14 items-center gap-3 rounded-2xl border-2 px-4 text-left font-semibold', choice === 'prefs' ? 'border-primary bg-primary text-primary-foreground' : 'bg-card')}
                    data-testid="option-stage-prefs"
                  >
                    <Users className="h-5 w-5 shrink-0" />
                    <span>Each member's own preference{mixed && <span className="block text-sm font-normal opacity-80">Preferences differ in this batch</span>}</span>
                  </button>
                )}
                <div className="grid grid-cols-3 gap-2">
                  {STAGING_CHOICES.map((l) => (
                    <button key={l} type="button" onClick={() => setChoice(l)} className={cn('min-h-14 rounded-2xl border-2 font-bold', choice === l ? 'border-primary bg-primary text-primary-foreground' : 'bg-card')} data-testid={`option-stage-${l.replace(' ', '-').toLowerCase()}`}>
                      {l}
                    </button>
                  ))}
                </div>
                <button type="button" onClick={() => setChoice('other')} className={cn('flex min-h-12 items-center justify-center gap-2 rounded-2xl border-2 border-dashed font-bold', choice === 'other' ? 'border-accent bg-accent text-accent-foreground' : 'text-accent')} data-testid="option-stage-other">
                  <MapPin className="h-4 w-4" /> Somewhere else
                </button>
                {choice === 'other' && (
                  <Input autoFocus className="h-12 text-base" placeholder="Where exactly? e.g. Behind the starter hut" value={note} onChange={(e) => setNote(e.target.value)} data-testid="input-stage-note" />
                )}
                {choice === 'prefs' && missingPref > 0 && (
                  <p className="text-sm font-semibold text-accent">{missingPref} bag(s) have no saved preference. Pick one spot for all, or stage them separately.</p>
                )}
                {stage.length > 1 && choice !== 'prefs' && choice && mixed && (
                  <p className="text-sm text-muted-foreground">Every selected bag will go to <b>{choice === 'other' ? note || 'the custom spot' : choice}</b>, overriding their preferences.</p>
                )}
                <InlineError error={dialogErr} />
                <DialogFooter>
                  <Button
                    size="lg"
                    className="w-full"
                    disabled={change.isPending || !canSubmit}
                    onClick={() => {
                      const input: StatusInput = { taskIds: stage.map((t) => t.id), status: 'staged', correctionFrom: stageCorrectionFrom };
                      if (choice === 'prefs') input.usePreferences = true;
                      else if (choice === 'other') { input.location = note.trim(); input.alternateLocation = true; }
                      else { input.location = choice; input.alternateLocation = false; }
                      if (needsPin) {
                        setStage(null);
                        run(input, closeAll);
                      } else send(input, closeAll);
                    }}
                    data-testid="button-confirm-stage"
                  >
                    Staged
                  </Button>
                </DialogFooter>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* PIN */}
      <Dialog open={pinOpen} onOpenChange={(o) => !o && closeAll()}>
        <DialogContent className="max-w-sm rounded-3xl" data-testid="dialog-pin">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 font-display text-2xl font-bold">
              <KeyRound className="h-5 w-5" /> Your PIN
            </DialogTitle>
            <DialogDescription>This club confirms every action with a staff PIN.</DialogDescription>
          </DialogHeader>
          <Input
            autoFocus
            inputMode="numeric"
            maxLength={4}
            type="password"
            className="h-16 text-center font-mono text-3xl tracking-[0.6em]"
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            data-testid="input-action-pin"
          />
          <InlineError error={dialogErr} />
          <Button
            size="lg"
            disabled={pin.length !== 4 || change.isPending}
            onClick={() => pendingInput.current && send({ ...pendingInput.current, pin }, closeAll)}
            data-testid="button-confirm-pin"
          >
            Confirm
          </Button>
        </DialogContent>
      </Dialog>

      {/* Edit tee time */}
      <Dialog open={!!timeTask} onOpenChange={(o) => !o && setTimeTask(null)}>
        <DialogContent className="max-w-sm rounded-3xl" data-testid="dialog-edit-time">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl font-bold">Change time</DialogTitle>
            <DialogDescription>
              {timeTask?.name}, currently {fmtTime(timeTask?.teeTime || '')}
            </DialogDescription>
          </DialogHeader>
          <Input type="time" className="h-14 text-xl" value={newTime} onChange={(e) => setNewTime(e.target.value)} data-testid="input-new-time" />
          <InlineError error={dialogErr} />
          <Button
            size="lg"
            disabled={!newTime || edit.isPending}
            onClick={() =>
              timeTask &&
              edit.mutate(
                { data: { taskId: timeTask.id, teeTime: newTime } },
                {
                  onSuccess: () => {
                    toast({ title: 'Time updated' });
                    setTimeTask(null);
                  },
                  onError: (e) => setDialogErr(e),
                  onSettled: () => invalidateAll(qc),
                },
              )
            }
            data-testid="button-save-time"
          >
            Save time
          </Button>
        </DialogContent>
      </Dialog>
    </Ctx.Provider>
  );
}
