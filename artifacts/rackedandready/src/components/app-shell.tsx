import { useState, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { useAuth, useClerk } from '@clerk/react';
import { useQueryClient } from '@tanstack/react-query';
import { useManageShift } from '@workspace/api-client-react';
import {
  ClipboardList, Sparkles, FileSpreadsheet, Archive, Flag, History, Settings, Tablet, BarChart3, Radar, Map as MapIcon, PackageSearch, LogOut, LogIn, Menu, X, UserRound,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useWorkspace, isSupervisor } from '@/hooks/use-workspace';
import { invalidateAll } from '@/lib/ops';
import { Wordmark, LogoMark } from '@/components/kit';

const NAV = [
  { href: '/pull-list', label: 'Pull list', icon: ClipboardList },
  { href: '/cleaning', label: 'Clean & rack', icon: Sparkles },
  { href: '/tee-sheet', label: 'Tee sheet', icon: FileSpreadsheet },
  { href: '/registry', label: 'Bag registry', icon: Archive },
  { href: '/reports', label: 'Reports', icon: Flag },
  { href: '/racked-ai', label: 'Racked AI', icon: Radar },
  { href: '/bag-room-map', label: 'Bag room map', icon: MapIcon },
  { href: '/lost-found', label: 'Lost & Found', icon: PackageSearch },
  { href: '/analytics', label: 'Analytics', icon: BarChart3, supervisor: true },
  { href: '/activity', label: 'Activity', icon: History },
  { href: '/settings', label: 'Settings', icon: Settings },
  { href: '/kiosk', label: 'Kiosk mode', icon: Tablet },
];

const MOBILE = NAV.slice(0, 4);

function basePath() {
  return import.meta.env.BASE_URL.replace(/\/$/, '');
}

export function DemoBanner() {
  return (
    <div className="print:hidden flex flex-wrap items-center justify-between gap-3 border-b border-[hsl(46_80%_45%/0.5)] bg-[hsl(46_95%_58%)] px-4 py-2.5 text-primary md:px-8" data-testid="banner-demo">
      <p className="text-sm font-semibold md:text-base">
        <span className="mr-2 rounded-md bg-primary px-2 py-0.5 text-xs font-bold uppercase tracking-widest text-primary-foreground">Demo</span>
        Sample backshop with fictional members. Changes here never touch a real club.
      </p>
      <div className="flex gap-2">
        <Link href="/sign-in" className="inline-flex min-h-11 items-center rounded-xl border-2 border-primary px-4 text-sm font-bold" data-testid="link-demo-sign-in">Sign in</Link>
        <Link href="/sign-up" className="inline-flex min-h-11 items-center rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground" data-testid="link-demo-create">Create your club</Link>
      </div>
    </div>
  );
}

function Identity({ onNavigate }: { onNavigate?: () => void }) {
  const { data: ws } = useWorkspace();
  const { isSignedIn } = useAuth();
  const { signOut } = useClerk();
  const shift = useManageShift();
  const qc = useQueryClient();
  const [, setLoc] = useLocation();
  const me = ws?.staff.find((s) => s.id === ws.selectedStaffId);

  const logout = () => {
    shift.mutate(
      { data: { action: 'logout' } },
      {
        onSettled: async () => {
          await invalidateAll(qc);
          if (isSignedIn) await signOut({ redirectUrl: basePath() || '/' });
          else setLoc('/');
        },
      },
    );
  };

  return (
    <div className="rounded-2xl bg-sidebar-accent p-3">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sidebar-primary font-display font-bold text-sidebar-primary-foreground">
          {me ? me.name.split(' ').map((p) => p[0]).slice(0, 2).join('') : <UserRound className="h-5 w-5" />}
        </div>
        <div className="min-w-0 leading-tight">
          <div className="truncate font-semibold" data-testid="text-current-staff">{me?.name ?? (ws?.demo ? 'Demo attendant' : 'No one selected')}</div>
          <div className="text-xs uppercase tracking-wider text-sidebar-foreground/60">{ws?.clubName} &middot; {ws?.role}</div>
        </div>
      </div>
      {ws?.demo ? (
        <Link href="/sign-in" onClick={onNavigate} className="mt-3 flex min-h-12 items-center justify-center gap-2 rounded-xl bg-sidebar-primary font-bold text-sidebar-primary-foreground" data-testid="link-sidebar-sign-in">
          <LogIn className="h-4 w-4" /> Sign in
        </Link>
      ) : (
        <button type="button" onClick={logout} disabled={shift.isPending} className="mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-sidebar-border font-semibold hover:bg-sidebar/40" data-testid="button-sign-out">
          <LogOut className="h-4 w-4" /> Sign out
        </button>
      )}
    </div>
  );
}

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  const [loc] = useLocation();
  const { data: ws } = useWorkspace();
  const sup = isSupervisor(ws?.role);
  return (
    <nav className="flex flex-col gap-1">
      {NAV.filter((n) => !('supervisor' in n) || sup).map((n) => {
        const active = loc === n.href || (n.href === '/pull-list' && loc === '/');
        return (
          <Link
            key={n.href}
            href={n.href}
            onClick={onNavigate}
            className={cn(
              'flex min-h-12 items-center gap-3 rounded-xl px-3 text-base font-semibold transition-colors',
              active ? 'bg-sidebar-primary text-sidebar-primary-foreground' : 'text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-foreground',
            )}
            data-testid={`link-nav-${n.href.slice(1)}`}
          >
            <n.icon className="h-5 w-5" /> {n.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { data: ws } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [loc] = useLocation();

  return (
    <div className="flex min-h-[100dvh] bg-background">
      <aside className="print:hidden sticky top-0 hidden h-[100dvh] w-72 shrink-0 flex-col gap-6 bg-sidebar p-5 text-sidebar-foreground lg:flex">
        <Wordmark light />
        <div className="flex-1 overflow-y-auto">
          <NavList />
        </div>
        <Identity />
      </aside>

      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-primary/50" onClick={() => setOpen(false)} />
          <div className="rise absolute inset-y-0 left-0 flex w-80 max-w-[85vw] flex-col gap-6 bg-sidebar p-5 text-sidebar-foreground">
            <div className="flex items-start justify-between">
              <Wordmark light />
              <Button variant="ghost" size="icon" className="text-sidebar-foreground" onClick={() => setOpen(false)} aria-label="Close menu">
                <X className="!size-5" />
              </Button>
            </div>
            <div className="flex-1 overflow-y-auto">
              <NavList onNavigate={() => setOpen(false)} />
            </div>
            <Identity onNavigate={() => setOpen(false)} />
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {ws?.demo && <DemoBanner />}
        <header className="print:hidden sticky top-0 z-30 flex items-center justify-between border-b bg-background/90 px-4 py-2 backdrop-blur lg:hidden">
          <div className="flex items-center gap-2">
            <LogoMark className="h-9 w-9" />
            <span className="font-display text-lg font-extrabold">Racked &amp; Ready</span>
          </div>
          <Button variant="ghost" size="icon" onClick={() => setOpen(true)} aria-label="Open menu" data-testid="button-open-menu">
            <Menu className="!size-6" />
          </Button>
        </header>
        <main className="flex-1 px-4 pb-28 pt-6 md:px-8 lg:pb-12" key={loc}>
          {children}
        </main>
        <nav className="print:hidden fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t bg-card/95 backdrop-blur lg:hidden">
          {MOBILE.map((n) => {
            const active = loc === n.href;
            return (
              <Link key={n.href} href={n.href} className={cn('flex min-h-16 flex-col items-center justify-center gap-1 text-xs font-bold', active ? 'text-accent' : 'text-muted-foreground')} data-testid={`link-tab-${n.href.slice(1)}`}>
                <n.icon className="h-6 w-6" />
                {n.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
