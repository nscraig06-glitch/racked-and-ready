import { useEffect, useRef, type ComponentType, type ReactNode } from 'react';
import { ClerkProvider, SignIn, SignUp, useAuth, useClerk } from '@clerk/react';
import { publishableKeyFromHost } from '@clerk/react/internal';
import { shadcn } from '@clerk/themes';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { Redirect, Route, Switch, useLocation, useSearch, Router as WouterRouter } from 'wouter';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import NotFound from '@/pages/not-found';
import PullListPage from '@/pages/pull-list';
import CleaningPage from '@/pages/cleaning';
import TeeSheetPage from '@/pages/tee-sheet';
import RegistryPage from '@/pages/registry';
import ReportsPage from '@/pages/reports';
import ActivityPage from '@/pages/activity';
import SettingsPage from '@/pages/settings';
import KioskPage from '@/pages/kiosk';
import AnalyticsPage from '@/pages/analytics';
import RackedAiPage from '@/pages/racked-ai';
import BagRoomMapPage from '@/pages/bag-room-map';
import LostFoundPage from '@/pages/lost-found';
import OverviewPage from '@/pages/overview';
import { AuthFrame, NoAccess, SetupPage, StaffSignInPage } from '@/pages/access';
import { AppShell } from '@/components/app-shell';
import { TaskOpsProvider } from '@/components/task-ops';
import { ErrorPanel, LogoMark } from '@/components/kit';
import { useWorkspace } from '@/hooks/use-workspace';
import { applyTheme } from '@/lib/theme';
import { useClubTheme } from '@/hooks/use-club-theme';
import { RegionalProvider } from '@/hooks/use-regional';

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1 } } });

const clerkPubKey = publishableKeyFromHost(
  window.location.hostname,
  import.meta.env.VITE_CLERK_PUBLISHABLE_KEY,
);

const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;

const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');

function stripBase(path: string): string {
  return basePath && path.startsWith(basePath)
    ? path.slice(basePath.length) || '/'
    : path;
}

if (!clerkPubKey) {
  throw new Error('Missing VITE_CLERK_PUBLISHABLE_KEY in .env file');
}

const clerkAppearance = {
  theme: shadcn,
  cssLayerName: 'clerk',
  options: {
    logoPlacement: 'inside' as const,
    logoLinkUrl: basePath || '/',
    logoImageUrl: `${window.location.origin}${basePath}/logo.svg`,
  },
  variables: {
    colorPrimary: 'hsl(222 45% 22%)',
    colorForeground: 'hsl(222 38% 15%)',
    colorMutedForeground: 'hsl(222 12% 38%)',
    colorDanger: 'hsl(2 70% 45%)',
    colorBackground: 'hsl(40 50% 98%)',
    colorInput: 'hsl(42 38% 95%)',
    colorInputForeground: 'hsl(222 38% 15%)',
    colorNeutral: 'hsl(222 38% 15%)',
    fontFamily: "'Instrument Sans', system-ui, sans-serif",
    borderRadius: '0.875rem',
  },
  elements: {
    rootBox: 'w-full flex justify-center',
    cardBox: 'bg-[hsl(40_50%_98%)] rounded-3xl w-[440px] max-w-full overflow-hidden border border-[hsl(38_24%_82%)] shadow-[0_20px_60px_-30px_hsl(222_45%_20%/0.5)]',
    card: '!shadow-none !border-0 !bg-transparent !rounded-none',
    footer: '!shadow-none !border-0 !bg-transparent !rounded-none',
    headerTitle: "text-[hsl(222_38%_15%)] text-3xl font-extrabold [font-family:'Bricolage_Grotesque',sans-serif]",
    headerSubtitle: 'text-[hsl(222_12%_38%)] text-base',
    socialButtonsBlockButtonText: 'text-[hsl(222_38%_15%)] font-semibold text-base',
    formFieldLabel: 'text-[hsl(222_38%_15%)] font-semibold text-sm',
    footerActionLink: 'text-[hsl(9_70%_44%)] font-bold',
    footerActionText: 'text-[hsl(222_12%_38%)]',
    dividerText: 'text-[hsl(222_12%_38%)]',
    identityPreviewEditButton: 'text-[hsl(9_70%_44%)]',
    formFieldSuccessText: 'text-[hsl(172_55%_25%)]',
    alertText: 'text-[hsl(222_38%_15%)]',
    logoBox: 'h-14 justify-center',
    logoImage: 'h-14 w-14',
    socialButtonsBlockButton: 'min-h-12 border border-[hsl(38_24%_80%)] bg-[hsl(42_38%_95%)]',
    formButtonPrimary: 'min-h-12 bg-[hsl(222_45%_22%)] text-[hsl(42_45%_96%)] text-base font-bold',
    formFieldInput: 'min-h-12 text-base bg-[hsl(42_38%_95%)] border-[hsl(38_20%_76%)]',
    footerAction: 'justify-center',
    dividerLine: 'bg-[hsl(38_24%_82%)]',
    alert: 'border border-[hsl(2_70%_45%/0.4)] bg-[hsl(2_70%_45%/0.06)]',
    otpCodeFieldInput: 'min-h-12 border-[hsl(38_20%_76%)]',
    formFieldRow: 'gap-3',
    main: 'gap-5',
  },
};

function SignInPage() {
  return (
    <AuthFrame>
      <SignIn routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`} />
    </AuthFrame>
  );
}

function SignUpPage() {
  return (
    <AuthFrame>
      <SignUp routing="path" path={`${basePath}/sign-up`} signInUrl={`${basePath}/sign-in`} />
    </AuthFrame>
  );
}

function ClerkQueryClientCacheInvalidator() {
  const { addListener } = useClerk();
  const qc = useQueryClient();
  const prevUserIdRef = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    const unsubscribe = addListener(({ user }) => {
      const userId = user?.id ?? null;
      if (prevUserIdRef.current !== undefined && prevUserIdRef.current !== userId) {
        applyTheme(null);
        qc.clear();
      }
      prevUserIdRef.current = userId;
    });
    return unsubscribe;
  }, [addListener, qc]);

  return null;
}

function Splash() {
  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-4" data-testid="splash">
      <LogoMark className="h-16 w-16 animate-pulse" />
      <div className="font-display text-xl font-bold text-muted-foreground">Opening the bag room</div>
    </div>
  );
}

/** Waits for GET /workspace so the session cookie exists before any dependent query runs. */
function WorkspaceGate({ children }: { children: ReactNode }) {
  const ws = useWorkspace();
  const ap = !ws.isError ? ws.data?.appearance : undefined;
  useClubTheme(ap?.primaryColor, ap?.accentColor);
  if (ws.isLoading) return <Splash />;
  if (ws.isError && (ws.error as { status?: number })?.status === 403) return <NoAccess />;
  if (ws.isError || !ws.data)
    return (
      <div className="mx-auto flex min-h-[100dvh] max-w-lg items-center px-4">
        <ErrorPanel title="Could not reach the bag room" error={ws.error} onRetry={() => ws.refetch()} />
      </div>
    );
  return <RegionalProvider regional={ws.data.regional}>{children}</RegionalProvider>;
}

function Ops({ page: Page, kiosk }: { page: ComponentType; kiosk?: boolean }) {
  const { data: ws } = useWorkspace();
  const { isSignedIn } = useAuth();
  const [loc] = useLocation();
  const search = useSearch();
  if (ws?.needsSetup) return isSignedIn ? <Redirect to="/setup" /> : <Redirect to="/sign-in" />;
  if (!kiosk && ws?.kiosk && !ws.demo) {
    // Controlled kiosk entry points: map and alerts open inside the kiosk, everything else returns to it.
    const slot = new URLSearchParams(search).get('slot');
    if (loc === '/bag-room-map') return <Redirect to={`/kiosk?view=map${slot ? `&slot=${encodeURIComponent(slot)}` : ''}`} />;
    if (loc === '/racked-ai') return <Redirect to="/kiosk?view=ai" />;
    const focus = new URLSearchParams(search).get('q');
    if ((loc === '/pull-list' || loc === '/cleaning') && focus)
      return <Redirect to={`/kiosk?view=${loc === '/cleaning' ? 'cleaning' : 'board'}&q=${encodeURIComponent(focus)}`} />;
    return <Redirect to="/kiosk" />;
  }
  if (kiosk) return <Page />;
  return (
    <AppShell>
      <Page />
    </AppShell>
  );
}

function Home() {
  const { data: ws } = useWorkspace();
  const { isSignedIn, isLoaded } = useAuth();
  if (!isLoaded) return <Splash />;
  if (isSignedIn || (ws && ws.authenticated && !ws.demo)) {
    if (ws?.needsSetup) return <Redirect to="/setup" />;
    return <Redirect to="/overview" />;
  }
  return (
    <AppShell>
      <OverviewPage />
    </AppShell>
  );
}

function Setup() {
  const { data: ws } = useWorkspace();
  const { isSignedIn, isLoaded } = useAuth();
  if (!isLoaded) return <Splash />;
  if (!isSignedIn) return <Redirect to="/sign-in" />;
  if (ws?.needsSetup) return <SetupPage />;
  if (ws?.demo) return <NoAccess />;
  return <Redirect to="/overview" />;
}

const page = (P: ComponentType, kiosk?: boolean) => () => <Ops page={P} kiosk={kiosk} />;
const PullRoute = page(PullListPage);
const CleaningRoute = page(CleaningPage);
const TeeRoute = page(TeeSheetPage);
const RegistryRoute = page(RegistryPage);
const ReportsRoute = page(ReportsPage);
const ActivityRoute = page(ActivityPage);
const SettingsRoute = page(SettingsPage);
const KioskRoute = page(KioskPage, true);
const AnalyticsRoute = page(AnalyticsPage);
const AiRoute = page(RackedAiPage);
const MapRoute = page(BagRoomMapPage);
const LostFoundRoute = page(LostFoundPage);
const OverviewRoute = page(OverviewPage);

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  useEffect(() => {
    const titles: Record<string, string> = {
      "/": "Overview", "/overview": "Overview", "/pull-list": "Pull list", "/cleaning": "Clean & rack",
      "/tee-sheet": "Tee sheet", "/registry": "Bag registry", "/reports": "Reports",
      "/activity": "Activity", "/settings": "Settings", "/analytics": "Club analytics", "/racked-ai": "Racked AI", "/bag-room-map": "Bag room map", "/lost-found": "Lost & Found", "/kiosk": "Bag room kiosk",
      "/setup": "Set up your club", "/staff-sign-in": "Staff sign-in",
      "/sign-in": "Sign in", "/sign-up": "Create your club",
    };
    document.title = `${titles[location] ?? "Backshop operations"} | Racked & Ready`;
  }, [location]);
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function AppRoutes() {
  return (
    <RoutedErrorBoundary>
      <Switch>
        <Route path="/sign-in/*?" component={SignInPage} />
        <Route path="/sign-up/*?" component={SignUpPage} />
        <Route>
          <WorkspaceGate>
            <TaskOpsProvider>
              <Switch>
                <Route path="/" component={Home} />
                <Route path="/overview" component={OverviewRoute} />
                <Route path="/pull-list" component={PullRoute} />
                <Route path="/cleaning" component={CleaningRoute} />
                <Route path="/tee-sheet" component={TeeRoute} />
                <Route path="/registry" component={RegistryRoute} />
                <Route path="/reports" component={ReportsRoute} />
                <Route path="/activity" component={ActivityRoute} />
                <Route path="/settings" component={SettingsRoute} />
                <Route path="/analytics" component={AnalyticsRoute} />
                <Route path="/racked-ai" component={AiRoute} />
                <Route path="/bag-room-map" component={MapRoute} />
                <Route path="/lost-found" component={LostFoundRoute} />
                <Route path="/kiosk" component={KioskRoute} />
                <Route path="/staff-sign-in" component={StaffSignInPage} />
                <Route path="/setup" component={Setup} />
                <Route component={NotFound} />
              </Switch>
            </TaskOpsProvider>
          </WorkspaceGate>
        </Route>
      </Switch>
    </RoutedErrorBoundary>
  );
}

function ClerkProviderWithRoutes() {
  const [, setLocation] = useLocation();

  return (
    <ClerkProvider
      publishableKey={clerkPubKey}
      proxyUrl={clerkProxyUrl}
      appearance={clerkAppearance}
      signInUrl={`${basePath}/sign-in`}
      signUpUrl={`${basePath}/sign-up`}
      localization={{
        signIn: { start: { title: 'Back to the bag room', subtitle: 'Supervisors and admins sign in here' } },
        signUp: { start: { title: 'Set up your club', subtitle: 'Create an account, then claim your backshop' } },
      }}
      routerPush={(to) => setLocation(stripBase(to))}
      routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
    >
      <QueryClientProvider client={queryClient}>
        <ClerkQueryClientCacheInvalidator />
        <TooltipProvider>
          <AppRoutes />
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    </ClerkProvider>
  );
}

function App() {
  return (
    <WouterRouter base={basePath}>
      <ClerkProviderWithRoutes />
    </WouterRouter>
  );
}

export default App;
