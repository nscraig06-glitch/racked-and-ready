import { useState, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { useCreateWorkspace, useManageShift } from '@workspace/api-client-react';
import { useClerk } from '@clerk/react';
import { ArrowRight, Smartphone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { invalidateAll } from '@/lib/ops';
import { InlineError, Wordmark } from '@/components/kit';

export function AuthFrame({ children, side }: { children: ReactNode; side?: ReactNode }) {
  return (
    <div className="grid min-h-[100dvh] lg:grid-cols-[1.05fr_1fr]">
      <aside className="dimple-bg relative hidden flex-col justify-between overflow-hidden bg-sidebar p-10 text-sidebar-foreground lg:flex">
        <Link href="/" className="w-fit"><Wordmark light /></Link>
        <div className="relative z-10">
          {side ?? (
            <>
              <h2 className="font-display text-6xl font-extrabold leading-[0.95]">
                The 7:04 is <span className="text-[hsl(46_95%_58%)]">on the rack.</span>
              </h2>
              <p className="mt-5 max-w-md text-lg text-sidebar-foreground/75">One shared board for the backshop. Pull by tee time, clean to standard, rack to the right slot, with a name on every move.</p>
            </>
          )}
        </div>
        <div className="flex gap-2" aria-hidden>
          {['A-01', 'A-02', 'A-03', 'A-04', 'A-05', 'A-06'].map((s, i) => (
            <div key={s} className="flex h-32 w-12 items-end justify-center rounded-t-full border border-sidebar-border pb-2 font-mono text-[10px]" style={{ background: i === 2 ? 'hsl(9 78% 52%)' : i % 2 ? 'hsl(222 35% 24%)' : 'hsl(46 95% 58% / .15)' }}>{s}</div>
          ))}
        </div>
      </aside>
      <main className="flex items-center justify-center bg-background px-4 py-10">
        <div className="w-full max-w-[440px]">
          <div className="mb-8 lg:hidden"><Link href="/"><Wordmark /></Link></div>
          {children}
        </div>
      </main>
    </div>
  );
}

export function StaffSignInPage() {
  const [, nav] = useLocation();
  const qc = useQueryClient();
  const { toast } = useToast();
  const shift = useManageShift();
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const [code, setCode] = useState('');

  return (
    <AuthFrame side={<><h2 className="font-display text-6xl font-extrabold leading-[0.95]">Your phone, <span className="text-[hsl(46_95%_58%)]">your shift.</span></h2><p className="mt-5 max-w-md text-lg text-sidebar-foreground/75">Attendants sign in with their name, PIN and the club code. Shifts close on their own after 10 hours.</p></>}>
      <div className="rise rounded-3xl border bg-card p-6 shadow-[0_20px_60px_-30px_hsl(222_45%_20%/0.5)]">
        <div className="mb-1 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-accent"><Smartphone className="h-4 w-4" /> Staff phone access</div>
        <h1 className="font-display text-4xl font-extrabold">Clock in</h1>
        <form
          className="mt-6 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            shift.mutate({ data: { action: 'phone_login', staffId: name.trim(), pin, accessCode: code.trim() } }, {
              onSuccess: (ws) => { toast({ title: `Welcome, ${name.trim().split(' ')[0]}`, description: ws.clubName }); nav('/pull-list'); },
              onSettled: () => invalidateAll(qc),
            });
          }}
        >
          <div className="space-y-1.5"><Label htmlFor="n">Full name</Label><Input id="n" autoComplete="name" className="h-14 text-lg" placeholder="As your supervisor entered it" value={name} onChange={(e) => setName(e.target.value)} data-testid="input-staff-signin-name" /></div>
          <div className="space-y-1.5"><Label htmlFor="p">PIN</Label><Input id="p" type="password" inputMode="numeric" maxLength={4} className="h-14 font-mono text-2xl tracking-[0.5em]" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} data-testid="input-staff-signin-pin" /></div>
          <div className="space-y-1.5"><Label htmlFor="c">Club code</Label><Input id="c" autoCapitalize="characters" className="h-14 font-mono text-lg" value={code} onChange={(e) => setCode(e.target.value)} data-testid="input-staff-signin-code" /></div>
          <InlineError error={shift.error} />
          <Button type="submit" size="lg" className="w-full" disabled={!name.trim() || pin.length !== 4 || code.trim().length < 6 || shift.isPending} data-testid="button-staff-signin">
            {shift.isPending ? 'Checking...' : 'Start my shift'} <ArrowRight />
          </Button>
        </form>
        <div className="mt-6 flex flex-wrap justify-between gap-2 text-sm">
          <Link href="/sign-in" className="font-semibold text-primary underline-offset-4 hover:underline">Supervisor sign in</Link>
          <Link href="/" className="font-semibold text-muted-foreground underline-offset-4 hover:underline">Try the demo</Link>
        </div>
      </div>
    </AuthFrame>
  );
}

export function SetupPage() {
  const [, nav] = useLocation();
  const qc = useQueryClient();
  const create = useCreateWorkspace();
  const [v, setV] = useState({ clubName: 'Bearspaw Country Club', name: '', accessCode: '', pin: '' });
  const ok = v.clubName.trim() && v.name.trim() && v.accessCode.trim().length >= 6 && /^\d{4}$/.test(v.pin);

  return (
    <AuthFrame side={<><h2 className="font-display text-6xl font-extrabold leading-[0.95]">Claim your <span className="text-[hsl(46_95%_58%)]">backshop.</span></h2><p className="mt-5 max-w-md text-lg text-sidebar-foreground/75">You become the club admin. Add attendants after, give them the club code, and you are open for the first tee time.</p></>}>
      <div className="rise rounded-3xl border bg-card p-6">
        <div className="mb-1 text-xs font-bold uppercase tracking-[0.2em] text-accent">One-time setup</div>
        <h1 className="font-display text-4xl font-extrabold">Create club workspace</h1>
        <form className="mt-6 space-y-4" onSubmit={(e) => { e.preventDefault(); create.mutate({ data: { ...v, clubName: v.clubName.trim(), name: v.name.trim(), accessCode: v.accessCode.trim() } }, { onSuccess: () => nav('/settings'), onSettled: () => invalidateAll(qc) }); }}>
          <div className="space-y-1.5"><Label>Club name</Label><Input className="h-12 text-base" value={v.clubName} onChange={(e) => setV({ ...v, clubName: e.target.value })} data-testid="input-setup-club" /></div>
          <div className="space-y-1.5"><Label>Your name</Label><Input className="h-12 text-base" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} data-testid="input-setup-name" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>Club code (6+)</Label><Input className="h-12 font-mono text-base" value={v.accessCode} onChange={(e) => setV({ ...v, accessCode: e.target.value })} data-testid="input-setup-code" /></div>
            <div className="space-y-1.5"><Label>Your PIN (4 digits)</Label><Input type="password" inputMode="numeric" maxLength={4} className="h-12 font-mono text-lg tracking-[0.4em]" value={v.pin} onChange={(e) => setV({ ...v, pin: e.target.value.replace(/\D/g, '') })} data-testid="input-setup-pin" /></div>
          </div>
          <p className="text-sm text-muted-foreground">Staff use the club code with their name and PIN to sign in on their phones.</p>
          <InlineError error={create.error} />
          <Button type="submit" size="lg" className="w-full" disabled={!ok || create.isPending} data-testid="button-create-workspace">{create.isPending ? 'Creating...' : 'Create workspace'} <ArrowRight /></Button>
        </form>
      </div>
    </AuthFrame>
  );
}

export function NoAccess() {
  const { signOut } = useClerk();
  return (
    <AuthFrame>
      <div className="rise rounded-3xl border bg-card p-6">
        <h1 className="font-display text-4xl font-extrabold">Not on the roster yet</h1>
        <p className="mt-3 text-lg text-muted-foreground">This club is already set up. Ask an admin to add your email to your staff record, then sign in again.</p>
        <Button className="mt-6" onClick={() => signOut({ redirectUrl: import.meta.env.BASE_URL })}>Sign out and return to demo</Button>
      </div>
    </AuthFrame>
  );
}
