import { createFileRoute, Outlet, useNavigate, Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useState, lazy, Suspense } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Users, Bell, HandCoins, User, Search, Sparkles } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "@/hooks/auth-context";
import { useSupabaseRealtime } from "@/hooks/use-supabase-realtime";
import { useNetworkStatus } from "@/hooks/use-network-status";
import { applyMotionModeToDom, readMotionMode } from "@/hooks/use-ambient-preference";
import { startBackgroundSync } from "@/lib/offline-db";
import { getProfile, getNotifications, getMyGroups, executeSyncAction } from "@/lib/api";
import { useCachedQuery } from "@/hooks/use-cached-query";
import { useSettleBalances } from "@/hooks/use-settle-balances";
import { formatCurrency } from "@/lib/debt";
import type { Group } from "@/lib/app-types";
import { AppLogo } from "@/components/AppLogo";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { defaultGroupAvatar } from "@/components/AvatarPickerDialog";
import { getOptimizedCloudinaryUrl } from "@/lib/utils";
import { cn } from "@/lib/utils";
import { ElasticPill } from "@/components/ElasticPill";
import { ThemeTogglePill } from "@/components/ThemeTogglePill";
import { defaultLogo } from "@/components/AvatarPickerDialog";
import { DashboardSearchContext } from "@/components/DashboardSearch";
import { isDemoMode } from "@/lib/supabase";

const Onboarding = lazy(() =>
  import("@/components/Onboarding").then((m) => ({ default: m.Onboarding })),
);
const GroqAssistantDialog = lazy(() =>
  import("@/components/GroqAssistantDialog").then((m) => ({ default: m.GroqAssistantDialog })),
);

export const Route = createFileRoute("/app")({
  ssr: false,
  component: AppLayout,
});

function AppLayout() {
  const { session, loading, isPasswordRecovery, signOut } = useAuth();
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [assistantOpen, setAssistantOpen] = useState(false);
  const userId = session?.user.id;
  const queryClient = useQueryClient();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { isOnline, pendingSyncCount } = useNetworkStatus();

  useEffect(() => {
    if (!loading && isPasswordRecovery) {
      navigate({ to: "/reset-password" });
      return;
    }
    if (!loading && !session) navigate({ to: "/auth" });
  }, [loading, session, isPasswordRecovery, navigate]);

  // Sync unified motion & performance preference (Auto / Full / Lite)
  useEffect(() => {
    applyMotionModeToDom(readMotionMode());
  }, []);

  // Background 30-second silent sync
  useEffect(() => {
    startBackgroundSync(executeSyncAction);
    const handleSynced = () => {
      queryClient.invalidateQueries();
    };
    window.addEventListener("splity:synced", handleSynced);
    return () => window.removeEventListener("splity:synced", handleSynced);
  }, [queryClient]);

  const profileQuery = useCachedQuery(`profile:${userId ?? ""}`, {
    queryKey: ["profile", userId] as const,
    queryFn: () => getProfile(userId!),
    enabled: !!userId && !isPasswordRecovery,
  });

  const notifQuery = useQuery({
    queryKey: ["notifications", userId],
    queryFn: () => getNotifications(userId!),
    enabled: !!userId && !isPasswordRecovery,
  });

  const groupsQuery = useCachedQuery(`groups:${userId ?? ""}`, {
    queryKey: ["my-groups", userId] as const,
    queryFn: () => getMyGroups(userId!),
    enabled: !!userId && !isPasswordRecovery,
  });

  const settleQuery = useSettleBalances(
    userId && !isPasswordRecovery ? userId : "",
    groupsQuery.data,
  );

  // Global realtime synchronization
  useSupabaseRealtime(userId && !isPasswordRecovery ? userId : undefined);

  // Block render only when we have no profile data at all (genuine cold start).
  // When placeholderData is served from IDB, isPlaceholderData=true and
  // isLoading=false, so we fall through immediately to the app shell.
  if (
    loading ||
    isPasswordRecovery ||
    !session ||
    (profileQuery.isLoading && !profileQuery.isPlaceholderData)
  ) {
    return (
      <div className="min-h-[100dvh] bg-background flex">
        <aside className="hidden lg:flex w-56 shrink-0 flex-col gap-4 border-r border-border bg-card p-3 pt-6">
          <Skeleton className="h-10 w-10 rounded-xl" />
          {[0, 1, 2, 3].map((n) => (
            <Skeleton key={n} className="h-10 w-full rounded-xl" />
          ))}
        </aside>
        <div className="min-w-0 flex-1">
          <div className="hidden lg:flex h-16 items-center border-b border-border px-6">
            <Skeleton className="h-4 w-32" />
          </div>
          <main className="w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 md:pt-8 space-y-6">
            <Skeleton className="h-10 w-40 rounded-xl" />
            <div className="grid gap-6 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.4fr)]">
              <Skeleton className="h-40 w-full rounded-[20px]" />
              <Skeleton className="h-56 w-full rounded-[18px]" />
            </div>
          </main>
        </div>
        <div className="bottom-nav fixed inset-x-0 bottom-0 h-16 border-t border-border bg-card lg:hidden" />
      </div>
    );
  }

  if (profileQuery.isError) {
    return (
      <div className="flex min-h-screen items-center justify-center px-5">
        <div className="max-w-sm text-center">
          <h1 className="font-display text-xl font-bold">Profile could not load</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {(profileQuery.error as Error).message}
          </p>
          <div className="mt-5 flex items-center justify-center gap-3">
            <Button variant="outline" onClick={() => profileQuery.refetch()}>
              Try again
            </Button>
            <Button variant="secondary" onClick={() => signOut()}>
              Sign out
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const profile = profileQuery.data;
  const needsOnboarding = !profile || !profile.username || !profile.upi_id;

  if (needsOnboarding) {
    return (
      <Suspense fallback={null}>
        <Onboarding
          userId={userId!}
          email={session.user.email ?? ""}
          existing={profile ?? undefined}
          onDone={() => profileQuery.refetch()}
        />
      </Suspense>
    );
  }

  const pendingCount = (notifQuery.data ?? []).filter((n) => n.status === "pending").length;
  const sidebarGroups = groupsQuery.data ?? [];
  const totalOwe = (settleQuery.data?.iOwe ?? []).reduce((s, b) => s + b.amount, 0);
  const totalOwed = (settleQuery.data?.owedToMe ?? []).reduce((s, b) => s + b.amount, 0);
  const netBalance = totalOwed - totalOwe;

  return (
    <DashboardSearchContext.Provider value={{ search, setSearch }}>
      <div className="min-h-[100dvh] w-full text-foreground">
        {isDemoMode && (
          <div className="border-b border-warning/20 bg-warning/10 px-4 py-1 text-center text-[11px] font-medium text-warning">
            Local demo · Sample data
          </div>
        )}
        {!isOnline && (
          <div className="sticky top-0 z-50 bg-secondary px-4 py-2 text-center text-xs text-foreground">
            Offline · Changes will sync {pendingSyncCount > 0 && `· ${pendingSyncCount} queued`}
          </div>
        )}
        <div className="workspace-outer">
          <div className="workspace-frame">
            <DesktopSidebar
              pathname={pathname}
              pendingCount={pendingCount}
              groups={sidebarGroups}
              groupBalances={settleQuery.data?.groupBalances}
              netBalance={netBalance}
              hasBalances={!!settleQuery.data}
              onOpenAssistant={() => setAssistantOpen(true)}
            />
            <div className="min-w-0 flex-1">
              <WorkspaceHeader
                pathname={pathname}
                pendingCount={pendingCount}
                displayName={profile?.full_name || profile?.username || "Profile"}
                avatarUrl={profile?.avatar_url || defaultLogo(userId ?? "")}
                search={search}
                setSearch={setSearch}
                onOpenAssistant={() => setAssistantOpen(true)}
              />
              <main key={pathname} className="workspace-main ui-route-fade">
                <Outlet />
              </main>
            </div>
          </div>
        </div>
        <BottomNav pendingCount={pendingCount} />
        {assistantOpen && userId && (
          <Suspense fallback={null}>
            <GroqAssistantDialog
              open={assistantOpen}
              onOpenChange={setAssistantOpen}
              userId={userId}
            />
          </Suspense>
        )}
      </div>
    </DashboardSearchContext.Provider>
  );
}

const NAV_ITEMS: {
  to: "/app" | "/app/activity" | "/app/settle" | "/app/profile";
  label: string;
  icon: LucideIcon;
}[] = [
  { to: "/app", label: "Groups", icon: Users },
  { to: "/app/activity", label: "Activity", icon: Bell },
  { to: "/app/settle", label: "Settle Up", icon: HandCoins },
  { to: "/app/profile", label: "Profile", icon: User },
];

function isNavActive(pathname: string, to: string) {
  return to === "/app"
    ? pathname === "/app" || pathname === "/app/" || pathname.startsWith("/app/group")
    : pathname.startsWith(to);
}

function WorkspaceHeader({
  pathname,
  pendingCount,
  displayName,
  avatarUrl,
  search,
  setSearch,
  onOpenAssistant,
}: {
  pathname: string;
  pendingCount: number;
  displayName: string;
  avatarUrl: string | null;
  search: string;
  setSearch: (value: string) => void;
  onOpenAssistant: () => void;
}) {
  const dashboard = pathname === "/app" || pathname === "/app/";
  const current = pathname.startsWith("/app/group")
    ? "Group detail"
    : (NAV_ITEMS.find((item) => isNavActive(pathname, item.to))?.label ?? "Groups");
  return (
    <header className="workspace-toolbar">
      <Link
        to="/app"
        className="flex shrink-0 items-center gap-2 font-display text-lg font-semibold lg:hidden"
      >
        <AppLogo className="h-9 w-9" />
        <span className="hidden sm:inline">SplityPay</span>
      </Link>
      <div className="hidden min-w-0 flex-1 lg:flex">
        {dashboard ? (
          <label
            htmlFor="desktop-group-search"
            className="glass-pill flex w-full max-w-sm items-center gap-2 px-4"
          >
            <Search size={17} className="shrink-0 text-muted-foreground" />
            <input
              id="desktop-group-search"
              name="group-search"
              aria-label="Search groups"
              placeholder="Search groups"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
          </label>
        ) : (
          <p className="text-sm text-muted-foreground">
            Workspace / <span className="text-foreground">{current}</span>
          </p>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <ThemeTogglePill />
        <button
          type="button"
          onClick={onOpenAssistant}
          aria-label="Open Ask AI assistant"
          className="glass-pill inline-flex h-10 items-center gap-1.5 px-3 text-xs font-semibold text-foreground hover:text-primary"
        >
          <Sparkles size={15} className="text-primary" />
          <span className="hidden sm:inline">Ask AI</span>
        </button>
        <Link
          to="/app/activity"
          aria-label={`Activity, ${pendingCount} pending`}
          className="glass-pill relative flex h-10 w-10 items-center justify-center"
        >
          <Bell size={19} />
          {pendingCount > 0 && (
            <span className="absolute -right-1 -top-1 rounded-full bg-warning px-1.5 text-[10px] font-bold text-warning-foreground tabular-nums">
              {pendingCount > 9 ? "9+" : pendingCount}
            </span>
          )}
        </Link>
        <Link
          to="/app/profile"
          aria-label="Open profile"
          className="glass-pill flex items-center gap-2 p-1 sm:pr-3"
        >
          {avatarUrl ? (
            <img src={avatarUrl} alt="" className="h-8 w-8 rounded-full object-cover" />
          ) : (
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/15 font-semibold text-primary">
              {displayName.slice(0, 1).toUpperCase()}
            </span>
          )}
          <span className="hidden max-w-32 truncate text-sm font-semibold sm:block">
            {displayName}
          </span>
        </Link>
      </div>
    </header>
  );
}

function DesktopSidebar({
  pathname,
  pendingCount,
  groups,
  groupBalances,
  netBalance,
  hasBalances,
  onOpenAssistant,
}: {
  pathname: string;
  pendingCount: number;
  groups: Group[];
  groupBalances?: Record<string, number>;
  netBalance: number;
  hasBalances: boolean;
  onOpenAssistant: () => void;
}) {
  const activeTo = NAV_ITEMS.find((item) => isNavActive(pathname, item.to))?.to ?? "/app";
  return (
    <aside className="workspace-sidebar">
      <Link to="/app" aria-label="SplityPay home" className="workspace-brand">
        <AppLogo className="h-10 w-10 shrink-0" />
        <span className="hidden min-w-0 lg:block">
          <span className="block font-display text-lg font-semibold">SplityPay</span>
          <span className="block text-xs text-muted-foreground">Shared expenses</span>
        </span>
      </Link>

      <p className="mb-2.5 mt-7 hidden px-3 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground lg:block">
        Workspace
      </p>
      <nav className="relative isolate space-y-1" aria-label="Main navigation">
        <ElasticPill
          activeKey={activeTo}
          className="bg-primary shadow-[0_0_24px_color-mix(in_srgb,var(--primary)_32%,transparent)]"
          radius={9999}
        />
        {NAV_ITEMS.map(({ to, label, icon: Icon }) => {
          const active = isNavActive(pathname, to);
          return (
            <Link
              key={to}
              to={to}
              title={label}
              aria-label={label}
              aria-current={active ? "page" : undefined}
              data-pill-active={active ? "true" : undefined}
              className={cn(
                "relative mx-auto flex h-11 w-11 items-center justify-center gap-3 rounded-full text-sm font-semibold transition-colors duration-200 lg:mx-0 lg:h-auto lg:w-full lg:justify-start lg:px-3.5 lg:py-2.5",
                active ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon size={19} className="shrink-0" />
              <span className="hidden lg:block">{label}</span>
            </Link>
          );
        })}
      </nav>

      {/* Quick jump to real groups (fills the empty rail purposefully) */}
      {groups.length > 0 && (
        <div className="mt-6 hidden min-h-0 flex-1 flex-col lg:flex">
          <div className="mb-2 flex items-center justify-between px-3">
            <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
              Your groups
            </p>
            <span className="text-[10px] font-semibold text-muted-foreground tabular-nums">
              {groups.length}
            </span>
          </div>
          <div className="space-y-1 overflow-y-auto pr-0.5">
            {groups.slice(0, 4).map((g) => {
              const isCurrent = pathname === `/app/group/${g.id}`;
              const net = groupBalances?.[g.id];
              return (
                <Link
                  key={g.id}
                  to="/app/group/$groupId"
                  params={{ groupId: g.id }}
                  className={cn(
                    "flex items-center gap-2.5 rounded-2xl px-2.5 py-2 text-xs transition-colors",
                    isCurrent
                      ? "bg-[var(--surface-hover)] text-foreground font-semibold"
                      : "text-muted-foreground hover:bg-[var(--surface-tint)] hover:text-foreground",
                  )}
                >
                  <Avatar className="h-7 w-7 shrink-0 rounded-xl">
                    <AvatarImage
                      src={getOptimizedCloudinaryUrl(g.avatar_url) || defaultGroupAvatar(g.id)}
                      alt=""
                    />
                    <AvatarFallback className="rounded-xl bg-primary/15 text-[10px] font-bold text-primary">
                      {g.name.slice(0, 2).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <span className="min-w-0 flex-1 truncate font-medium">{g.name}</span>
                  {net != null && Math.abs(net) > 0.005 && (
                    <span
                      className={cn(
                        "shrink-0 text-[10px] font-semibold tabular-nums",
                        net < 0 ? "text-warning" : "text-primary",
                      )}
                    >
                      {net < 0 ? "−" : "+"}
                      {formatCurrency(Math.abs(net))}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        </div>
      )}

      {/* Quick AI shortcut + live Net Balance / Pending summary */}
      <div className="mt-auto space-y-2 pt-4">
        <button
          type="button"
          onClick={onOpenAssistant}
          className="hidden w-full items-center gap-2 rounded-2xl border border-primary/20 bg-primary/10 px-3 py-2.5 text-left text-xs font-semibold text-primary transition-colors hover:bg-primary/15 lg:flex"
        >
          <Sparkles size={15} className="shrink-0" />
          <span className="min-w-0 flex-1 truncate">Ask AI</span>
        </button>

        <Link
          to="/app/settle"
          className="workspace-activity-link !mt-0 flex-col !items-stretch gap-2"
          aria-label={`Net balance and ${pendingCount} pending activity items`}
        >
          <span className="hidden lg:block">
            <span className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span>Net balance</span>
              {pendingCount > 0 && (
                <span className="rounded-full bg-warning/20 px-1.5 py-0.5 text-[10px] font-bold text-warning tabular-nums">
                  {pendingCount} pending
                </span>
              )}
            </span>
            <span
              className={cn(
                "mt-1 block font-display text-lg font-semibold tabular-nums",
                !hasBalances
                  ? "text-muted-foreground"
                  : netBalance < -0.005
                    ? "text-warning"
                    : "text-primary",
              )}
            >
              {!hasBalances
                ? "—"
                : `${netBalance < -0.005 ? "−" : netBalance > 0.005 ? "+" : ""}${formatCurrency(Math.abs(netBalance))}`}
            </span>
            <span className="mt-0.5 flex items-center justify-between text-[11px] text-muted-foreground">
              <span>
                {pendingCount === 0
                  ? "No pending alerts"
                  : `${pendingCount} unread alert${pendingCount === 1 ? "" : "s"}`}
              </span>
              <span>→</span>
            </span>
          </span>
          <Bell size={19} className="mx-auto lg:hidden" />
        </Link>
      </div>
    </aside>
  );
}

function BottomNav({ pendingCount }: { pendingCount: number }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const activeTo = NAV_ITEMS.find((item) => isNavActive(pathname, item.to))?.to ?? "/app";
  return (
    <nav
      aria-label="Mobile navigation"
      className="bottom-nav glass-panel fixed inset-x-0 bottom-0 z-30 rounded-t-3xl rounded-b-none border-x-0 border-b-0 bg-[var(--glass-elevated)] p-1.5 pt-2 lg:hidden"
    >
      <div className="relative isolate flex items-center justify-around">
        <ElasticPill
          activeKey={activeTo}
          className="bg-primary shadow-[0_0_24px_color-mix(in_srgb,var(--primary)_32%,transparent)]"
          radius={9999}
        />
        {NAV_ITEMS.map(({ to, label, icon: Icon }) => {
          const active = isNavActive(pathname, to);
          return (
            <Link
              key={to}
              to={to}
              aria-current={active ? "page" : undefined}
              data-pill-active={active ? "true" : undefined}
              className={cn(
                "relative flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-full px-1 py-2 text-[10px] font-semibold transition-colors duration-200",
                active ? "text-primary-foreground" : "text-muted-foreground",
              )}
            >
              <span className="relative">
                <Icon size={19} />
                {to === "/app/activity" && pendingCount > 0 && (
                  <span className="absolute -right-2 -top-1 h-2 w-2 rounded-full bg-warning" />
                )}
              </span>
              {label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
