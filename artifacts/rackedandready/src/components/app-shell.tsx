import { useState, type ComponentType, type ReactNode } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { useAuth, useClerk } from '@clerk/react';
import { useQueryClient } from '@tanstack/react-query';
import { useManageShift } from '@workspace/api-client-react';
import {
  ClipboardList, Sparkles, FileSpreadsheet, Archive, Flag, History, Settings, Tablet, BarChart3, Radar, Map as MapIcon, PackageSearch, LogOut, LogIn, Menu, X, UserRound,
  LayoutDashboard, Warehouse, Wrench, Briefcase, ChevronDown, ChevronRight, MapPinOff, Droplets, Palette,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { useWorkspace, isSupervisor } from '@/hooks/use-workspace';
import { invalidateAll } from '@/lib/ops';
import { Wordmark, LogoMark } from '@/components/kit';

type Item = { href: string; label: string; icon: ComponentType<{ className?: string }>; testId: string; supervisor?: boolean; admin?: boolean };
type Group = { id: string; label: string; icon: ComponentType<{ className?: string }>; items: Item[] };

export const NAV_GROUPS: Group[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard, items: [
    { href: '/overview', label: 'Today', icon: LayoutDashboard, testId: 'overview' },
    { href: '/racked-ai', label: 'Racked AI alerts', icon: Radar, testId: 'racked-ai' },
  ] },
  { id: 'operations', label: 'Operations', icon: ClipboardList, items: [
    { href: '/pull-list', label: 'Pull list & requests', icon: ClipboardList, testId: 'pull-list' },
    { href: '/cleaning', label: 'Clean & rack', icon: Sparkles, testId: 'cleaning' },
    { href: '/tee-sheet', label: 'Tee sheet', icon: FileSpreadsheet, testId: 'tee-sheet' },
  ] },
  { id: 'bagroom', label: 'Bag Room', icon: Warehouse, items: [
    { href: '/bag-room-map', label: 'Interactive map', icon: MapIcon, testId: 'bag-room-map' },
    { href: '/registry', label: 'Bag registry', icon: Archive, testId: 'registry' },
    { href: '/reports?type=misplaced', label: 'Storage issues', icon: MapPinOff, testId: 'reports-misplaced' },
  ] },
  { id: 'equipment', label: 'Equipment & Reports', icon: Wrench, items: [
    { href: '/lost-found', label: 'Lost & Found', icon: PackageSearch, testId: 'lost-found' },
    { href: '/reports', label: 'Incident reports', icon: Flag, testId: 'reports' },
    { href: '/reports?type=cleaning', label: 'Cleaning complaints', icon: Droplets, testId: 'reports-cleaning' },
  ] },
  { id: 'management', label: 'Management', icon: Briefcase, items: [
    { href: '/analytics', label: 'Analytics', icon: BarChart3, testId: 'analytics', supervisor: true },
    { href: '/activity', label: 'Activity history', icon: History, testId: 'activity' },
    { href: '/settings?section=appearance', label: 'Club identity', icon: Palette, testId: 'settings-appearance', supervisor: true },
    { href: '/settings', label: 'Settings & staff', icon: Settings, testId: 'settings', admin: true },
  ] },
];

/** Which nav item matches the current path + query. Query-specific items win over the bare path. */
function matchItem(loc: string, search: string): { group: Group; item: Item } | null {
  const params = new URLSearchParams(search);
  const path = loc === '/' ? '/overview' : loc;
  let fallback: { group: Group; item: Item } | null = null;
  for (const g of NAV_GROUPS) for (const it of g.items) {
    const [p, qs] = it.href.split('?');
    if (p !== path) continue;
    if (qs) {
      const want = new URLSearchParams(qs);
      if ([...want].every(([k, v]) => params.get(k) === v)) return { group: g, item: it };
    } else fallback = { group: g, item: it };
  }
  return fallback;
}

export function useNavMatch() {
  const [loc] = useLocation();
  const search = useSearch();
  return matchItem(loc, search);
}

function basePath() {
  return import.meta.env.BASE_URL.replace(/\/$/, '');
}

export function DemoBanner() {
  return (
    <div className="print:hidden flex flex-wrap items-center justify-between gap-2 border-b border-[hsl(46_80%_45%/0.35)] bg-[hsl(46_95%_58%/0.28)] px-4 py-1.5 text-primary md:px-8" data-testid="banner-demo">
      <p className="text-sm font-medium">
        <span className="mr-2 rounded bg-primary px-1.5 py-0.5 text-[11px] font-bold tracking-wide text-primary-foreground">DEMO</span>
        Sample backshop with fictional members. Changes here never touch a real club.
      </p>
      <div className="flex gap-2">
        <Link href="/sign-in" className="inline-flex min-h-9 items-center rounded-lg border border-primary/40 px-3 text-sm font-semibold" data-testid="link-demo-sign-in">Sign in</Link>
        <Link href="/sign-up" className="inline-flex min-h-9 items-center rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground" data-testid="link-demo-create">Create your club</Link>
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
    <div className="border-t border-sidebar-border pt-4">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sidebar-accent font-display text-sm font-bold text-sidebar-foreground ring-1 ring-sidebar-border">
          {me ? me.name.split(' ').map((p) => p[0]).slice(0, 2).join('') : <UserRound className="h-5 w-5" />}
        </div>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate text-sm font-semibold" data-testid="text-current-staff">{me?.name ?? (ws?.demo ? 'Demo attendant' : 'No one selected')}</div>
          <div className="truncate text-xs capitalize text-sidebar-foreground/60">{ws?.role}</div>
        </div>
        {ws?.demo ? (
          <Link href="/sign-in" onClick={onNavigate} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-sidebar-foreground hover:bg-sidebar-accent" data-testid="link-sidebar-sign-in">
            <LogIn className="h-4 w-4" /> Sign in
          </Link>
        ) : (
          <button type="button" onClick={logout} disabled={shift.isPending} aria-label="Sign out" className="inline-flex min-h-10 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-foreground" data-testid="button-sign-out">
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        )}
      </div>
    </div>
  );
}

function KioskLauncher({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <Link
      href="/kiosk"
      onClick={onNavigate}
      className="group flex min-h-14 items-center gap-3 rounded-xl border border-sidebar-primary/40 bg-sidebar-primary/10 px-3 text-sidebar-foreground transition-colors hover:bg-sidebar-primary hover:text-sidebar-primary-foreground"
      data-testid="link-nav-kiosk"
    >
      <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground"><Tablet className="h-5 w-5" /></span>
      <span className="leading-tight">
        <span className="block text-sm font-bold">Launch Staff Kiosk</span>
        <span className="block text-xs opacity-70 group-hover:opacity-90">Shared tablet, PIN check-in</span>
      </span>
    </Link>
  );
}

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  const { data: ws } = useWorkspace();
  const sup = isSupervisor(ws?.role);
  const match = useNavMatch();
  const [open, setOpen] = useState<Record<string, boolean>>(() => (match ? { [match.group.id]: true } : { overview: true }));

  return (
    <nav className="flex flex-col gap-1" aria-label="Main">
      {NAV_GROUPS.map((g, gi) => {
        const items = g.items.filter((i) => (!i.supervisor || sup) && (!i.admin || ws?.role === 'admin'));
        if (!items.length) return null;
        const isOpen = !!open[g.id];
        const activeGroup = match?.group.id === g.id;
        return (
          <div key={g.id} data-testid={`nav-group-${g.id}`}>
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setOpen((o) => ({ ...o, [g.id]: !o[g.id] }))}
              className={cn(
                'flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-[15px] font-semibold transition-colors',
                activeGroup ? 'text-sidebar-foreground' : 'text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground',
              )}
              data-testid={`button-nav-group-${g.id}`}
            >
              <span className="w-5 font-mono text-[11px] text-sidebar-foreground/45">0{gi + 1}</span>
              <span className="flex-1">{g.label}</span>
              {activeGroup && !isOpen && <span className="h-1.5 w-1.5 rounded-full bg-sidebar-primary" />}
              <ChevronDown className={cn('h-4 w-4 opacity-60 transition-transform', !isOpen && '-rotate-90')} />
            </button>
            {isOpen && (
              <div className="mb-2 ml-[22px] mt-0.5 flex flex-col border-l border-sidebar-border pl-2">
                {items.map((n) => {
                  const active = match?.item.href === n.href;
                  return (
                    <Link
                      key={n.href}
                      href={n.href}
                      onClick={onNavigate}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'relative flex min-h-10 items-center gap-2.5 rounded-lg px-3 text-sm font-medium transition-colors',
                        active ? 'bg-sidebar-accent text-sidebar-foreground' : 'text-sidebar-foreground/70 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground',
                      )}
                      data-testid={`link-nav-${n.testId}`}
                    >
                      {active && <span className="absolute -left-[9px] top-2 bottom-2 w-[2px] rounded bg-sidebar-primary" />}
                      <n.icon className="h-4 w-4 opacity-80" /> {n.label}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}

function Breadcrumbs() {
  const match = useNavMatch();
  if (!match) return null;
  return (
    <nav aria-label="Breadcrumb" className="mb-3 hidden items-center gap-1.5 text-sm text-muted-foreground sm:flex" data-testid="breadcrumbs">
      <span>{match.group.label}</span>
      <ChevronRight className="h-3.5 w-3.5 opacity-60" />
      <span className="font-medium text-foreground" aria-current="page">{match.item.label}</span>
    </nav>
  );
}

const MOBILE = [
  { href: '/overview', label: 'Today', icon: LayoutDashboard, id: 'overview' },
  { href: '/pull-list', label: 'Pull', icon: ClipboardList, id: 'pull-list' },
  { href: '/cleaning', label: 'Clean', icon: Sparkles, id: 'cleaning' },
  { href: '/bag-room-map', label: 'Find bag', icon: MapIcon, id: 'bag-room-map' },
];

function SidebarBody({ onNavigate }: { onNavigate?: () => void }) {
  const { data: ws } = useWorkspace();
  return (
    <>
      <div className="flex-1 space-y-5 overflow-y-auto pr-1">
        {ws?.clubName && <div className="px-3 text-xs font-medium text-sidebar-foreground/55" data-testid="text-sidebar-club">{ws.clubName}</div>}
        <NavList onNavigate={onNavigate} />
      </div>
      <KioskLauncher onNavigate={onNavigate} />
      <Identity onNavigate={onNavigate} />
    </>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { data: ws } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [loc] = useLocation();
  const match = useNavMatch();

  return (
    <div className="flex min-h-[100dvh] bg-background">
      <aside className="print:hidden sticky top-0 hidden h-[100dvh] w-[268px] shrink-0 flex-col gap-5 bg-sidebar px-4 py-5 text-sidebar-foreground lg:flex">
        <div className="px-1"><Wordmark light /></div>
        <SidebarBody />
      </aside>

      <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent side="left" className="flex w-80 max-w-[86vw] flex-col gap-5 bg-sidebar px-4 py-5 text-sidebar-foreground [&>button]:hidden">
            <SheetTitle className="sr-only">Navigation</SheetTitle>
            <div className="flex items-start justify-between px-1">
              <Wordmark light />
              <Button variant="ghost" size="icon" className="text-sidebar-foreground hover:bg-sidebar-accent" onClick={() => setOpen(false)} aria-label="Close menu" data-testid="button-close-menu">
                <X className="!size-5" />
              </Button>
            </div>
            <SidebarBody onNavigate={() => setOpen(false)} />
          </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        {ws?.demo && <DemoBanner />}
        <header className="print:hidden sticky top-0 z-30 flex items-center justify-between gap-3 border-b bg-background/90 px-4 py-2 backdrop-blur lg:hidden">
          <div className="flex min-w-0 items-center gap-2">
            <LogoMark className="h-8 w-8 shrink-0" />
            <div className="min-w-0 leading-tight">
              <div className="truncate font-display text-base font-bold">{match?.item.label ?? 'Racked & Ready'}</div>
              {match && <div className="truncate text-xs text-muted-foreground">{match.group.label}</div>}
            </div>
          </div>
          <Button variant="ghost" size="icon" onClick={() => setOpen(true)} aria-label="Open menu" aria-expanded={open} data-testid="button-open-menu">
            <Menu className="!size-6" />
          </Button>
        </header>
        <main className="flex-1 px-4 pb-28 pt-5 md:px-8 md:pt-7 lg:pb-12" key={loc}>
          <div className="mx-auto max-w-6xl"><Breadcrumbs /></div>
          {children}
        </main>
        <nav className="print:hidden fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden" aria-label="Quick">
          {MOBILE.map((n) => {
            const active = loc === n.href || (n.href === '/overview' && loc === '/');
            return (
              <Link key={n.href} href={n.href} aria-current={active ? 'page' : undefined} className={cn('flex min-h-16 flex-col items-center justify-center gap-1 text-xs font-semibold', active ? 'text-primary' : 'text-muted-foreground')} data-testid={`link-tab-${n.id}`}>
                <n.icon className="h-5 w-5" />
                {n.label}
                {active && <span className="h-0.5 w-6 rounded bg-accent" />}
              </Link>
            );
          })}
          <button type="button" onClick={() => setOpen(true)} className="flex min-h-16 flex-col items-center justify-center gap-1 text-xs font-semibold text-muted-foreground" data-testid="link-tab-more">
            <Menu className="h-5 w-5" /> More
          </button>
        </nav>
      </div>
    </div>
  );
}
