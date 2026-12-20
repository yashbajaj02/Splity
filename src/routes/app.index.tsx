import { getCleanErrorMessage, cn, getOptimizedCloudinaryUrl } from "@/lib/utils";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useState, lazy, Suspense, type CSSProperties } from "react";
import { defaultGroupAvatar } from "@/components/AvatarPickerDialog";
import { useDashboardSearch } from "@/components/DashboardSearch";
import { useQuery } from "@tanstack/react-query";
import { getNotifications } from "@/lib/api";
import { useCachedQuery } from "@/hooks/use-cached-query";
import {
  Plus,
  Search,
  Home,
  Compass,
  Briefcase,
  Calendar,
  GraduationCap,
  Users,
  Loader2,
  X,
  ChevronRight,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { useSettleBalances } from "@/hooks/use-settle-balances";
import {
  getAllMyExpenses,
  getMyGroups,
  getProfile,
  getSplitsForGroup,
  isSettlementExpense,
} from "@/lib/api";
import type { ExpenseSplit, Group } from "@/lib/app-types";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { BalanceCard } from "@/components/BalanceCard";
import { Button } from "@/components/ui/button";
import { RecentExpensesCard, SpendingCard } from "@/components/DashboardExpenseInsights";
import { DashboardUserAnalysisCard } from "@/components/DashboardUserAnalysisCard";
import { DashboardAnalyticsGraphs } from "@/components/DashboardAnalyticsGraphs";
import { formatCurrency } from "@/lib/currency";

const AddExpenseDialog = lazy(() =>
  import("@/components/AddExpenseDialog").then((m) => ({ default: m.AddExpenseDialog })),
);
const CreateGroupModal = lazy(() =>
  import("@/components/CreateGroupModal").then((m) => ({ default: m.CreateGroupModal })),
);

function getTimeGreeting(): string {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return "Good Morning";
  if (h >= 12 && h < 17) return "Good Afternoon";
  if (h >= 17 && h < 21) return "Good Evening";
  return "Good Night";
}

export const Route = createFileRoute("/app/")({
  component: GroupsHome,
});

// Category squircle icons & palettes matching the reference mockup
const GROUP_PALETTES = [
  { icon: Home, bg: "bg-primary/10 text-primary" },
  { icon: Compass, bg: "bg-secondary text-muted-foreground" },
  { icon: Briefcase, bg: "bg-secondary text-muted-foreground" },
  { icon: Calendar, bg: "bg-secondary text-muted-foreground" },
  { icon: GraduationCap, bg: "bg-primary/10 text-primary" },
];

function GroupsHome() {
  const { session } = useAuth();
  const userId = session?.user?.id ?? "";
  const navigate = useNavigate();
  const { search: searchQuery, setSearch: setSearchQuery } = useDashboardSearch();
  const notifications = useQuery({
    queryKey: ["notifications", userId],
    queryFn: () => getNotifications(userId),
    enabled: !!userId,
  });
  const pendingCount = (notifications.data ?? []).filter((n) => n.status === "pending").length;
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [addExpenseOpen, setAddExpenseOpen] = useState(false);

  // Profile query — cache-first so greeting name appears on warm loads
  const profileQuery = useCachedQuery(`profile:${userId}`, {
    queryKey: ["profile", userId] as const,
    queryFn: () => getProfile(userId!),
    enabled: !!userId,
    staleTime: 300_000,
  });

  const firstName = useMemo(() => {
    const fullName =
      profileQuery.data?.full_name ??
      (session?.user?.user_metadata?.full_name as string | undefined);
    if (fullName) return fullName.split(" ")[0];
    return profileQuery.data?.username?.replace(/^@/, "") ?? "";
  }, [profileQuery.data, session]);

  const greeting = getTimeGreeting();

  // Groups query — cache-first so list renders immediately on warm loads
  const groupsQuery = useCachedQuery(`groups:${userId}`, {
    queryKey: ["my-groups", userId] as const,
    queryFn: () => getMyGroups(userId),
    enabled: !!userId,
  });

  const settleQuery = useSettleBalances(userId, groupsQuery.data);
  const groups = useMemo(() => groupsQuery.data ?? [], [groupsQuery.data]);
  // Reuse the activity page's query and the API's IndexedDB cache.
  const expensesQuery = useCachedQuery(`all_my_expenses:${userId}`, {
    queryKey: ["my-expenses", userId] as const,
    queryFn: () => getAllMyExpenses(userId),
    enabled: !!userId && !!groupsQuery.data && groups.length > 0,
    staleTime: 60_000,
  });
  const groupNames = useMemo(
    () => new Map((groupsQuery.data ?? []).map((g) => [g.id, g.name])),
    [groupsQuery.data],
  );
  const expenses = useMemo(
    () =>
      (expensesQuery.data ?? [])
        .filter(
          (e) =>
            groupNames.has(e.group_id) &&
            !isSettlementExpense(e.description) &&
            Number.isFinite(Number(e.amount)) &&
            Number(e.amount) > 0 &&
            !Number.isNaN(Date.parse(e.created_at)),
        )
        .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)),
    [expensesQuery.data, groupNames],
  );
  const groupIds = useMemo(() => groups.map((group) => group.id), [groups]);
  const splitsQuery = useCachedQuery<ExpenseSplit[]>(
    `all_group_splits:${userId}:${groupIds.join(",")}`,
    {
      queryKey: ["all-group-splits", userId, groupIds] as const,
      queryFn: async () => {
        const splitArrays = await Promise.all(groups.map((group) => getSplitsForGroup(group.id)));
        return splitArrays.flat();
      },
      enabled: !!userId && groupIds.length > 0,
      staleTime: 60_000,
    },
  );
  const expenseState =
    groupsQuery.isLoading && !groupsQuery.data
      ? "loading"
      : groupsQuery.isError && !groupsQuery.data
        ? "error"
        : groups.length && expensesQuery.isLoading && !expensesQuery.data
          ? "loading"
          : groups.length && expensesQuery.isError && !expensesQuery.data
            ? "error"
            : "ready";
  const spendingState =
    expenseState === "error" || splitsQuery.isError
      ? "error"
      : expenseState === "loading" || splitsQuery.isLoading
        ? "loading"
        : "ready";

  const totalOwe = useMemo(
    () => settleQuery.data?.iOwe.reduce((sum, b) => sum + b.amount, 0) ?? 0,
    [settleQuery.data],
  );

  const totalOwed = useMemo(
    () => settleQuery.data?.owedToMe.reduce((sum, b) => sum + b.amount, 0) ?? 0,
    [settleQuery.data],
  );

  const isBalanceLoading = settleQuery.isLoading && !settleQuery.data;

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter((g) => g.name.toLowerCase().includes(q));
  }, [groups, searchQuery]);

  return (
    <>
      <div className="space-y-7">
        <header className="dashboard-heading ui-content-enter">
          <div>
            {firstName && (
              <p className="mb-1 text-sm text-muted-foreground">
                {greeting}, {firstName}
              </p>
            )}
            <h1 className="font-display text-3xl font-semibold sm:text-4xl">Groups</h1>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                if (!navigator.onLine) {
                  toast.error("Requires internet to create a group");
                  return;
                }
                setCreateDialogOpen(true);
              }}
              className="glass-pill inline-flex min-h-11 items-center gap-2 px-4 text-sm font-semibold"
            >
              <Plus size={16} /> New Group
            </button>
            <button
              type="button"
              disabled={!groups.length}
              onClick={() => setAddExpenseOpen(true)}
              className="ui-interactive inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-40"
            >
              <Plus size={16} /> Add Expense
            </button>
          </div>
        </header>
        <div className="grid gap-5 xl:grid-cols-12">
          <div className="bento-enter min-w-0 xl:col-span-7">
            <BalanceCard
              className="h-full"
              totalOwe={totalOwe}
              totalOwed={totalOwed}
              isLoading={isBalanceLoading}
              footer={
                <Link to="/app/settle" className="dashboard-balance-link">
                  <span>Open balances</span>
                  <span className="flex items-center gap-2 font-semibold text-foreground tabular-nums">
                    {(settleQuery.data?.iOwe.length ?? 0) +
                      (settleQuery.data?.owedToMe.length ?? 0)}
                    <ChevronRight size={16} />
                  </span>
                </Link>
              }
            />
          </div>
          <div
            className="bento-enter min-w-0 xl:col-span-5"
            style={{ "--item-index": 1 } as CSSProperties}
          >
            <SpendingCard
              expenses={expenses}
              splits={splitsQuery.data ?? []}
              groups={groups}
              userId={userId}
              state={spendingState}
              retry={() => void Promise.all([expensesQuery.refetch(), splitsQuery.refetch()])}
            />
          </div>
          <section
            className="glass-panel motion-surface bento-enter min-w-0 p-5 xl:col-span-7"
            style={{ "--item-index": 2 } as CSSProperties}
            aria-label="Your groups"
          >
            <div className="flex items-baseline justify-between">
              <h2 className="font-display text-xl font-semibold">Your groups</h2>
              <span className="text-xs text-muted-foreground tabular-nums">
                {groups.length} total
              </span>
            </div>
            <label
              htmlFor="mobile-group-search"
              className="glass-pill mt-4 flex items-center gap-2 px-3 lg:hidden"
            >
              <Search size={16} className="text-muted-foreground" />
              <input
                id="mobile-group-search"
                name="mobile-group-search"
                aria-label="Search groups"
                placeholder="Search groups"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="min-w-0 flex-1 bg-transparent text-sm outline-none"
              />
            </label>
            <div className="mt-4">
              {groupsQuery.isLoading && !groupsQuery.isPlaceholderData ? (
                <p className="text-sm text-muted-foreground">Loading groups…</p>
              ) : groupsQuery.isError ? (
                <div>
                  <p className="text-sm text-muted-foreground">
                    {(groupsQuery.error as Error).message}
                  </p>
                  <Button className="mt-3" variant="outline" onClick={() => groupsQuery.refetch()}>
                    Try again
                  </Button>
                </div>
              ) : filteredGroups.length === 0 ? (
                <div className="rounded-2xl bg-[var(--surface-tint)] p-4 text-sm text-muted-foreground">
                  {searchQuery
                    ? "No groups found. Try another search."
                    : "Create your first group to share expenses."}
                  {!searchQuery && (
                    <button
                      type="button"
                      onClick={() => setCreateDialogOpen(true)}
                      className="mt-2 block text-primary"
                    >
                      Create New Group
                    </button>
                  )}
                </div>
              ) : (
                <div className="divide-y divide-border">
                  {filteredGroups.map((g, index) => {
                    const Icon = GROUP_PALETTES[index % GROUP_PALETTES.length].icon;
                    const net = settleQuery.data?.groupBalances?.[g.id];
                    return (
                      <Link
                        key={g.id}
                        to="/app/group/$groupId"
                        params={{ groupId: g.id }}
                        className="ui-interactive flex items-center gap-3 rounded-2xl px-1 py-3 hover:bg-[var(--surface-tint)]"
                      >
                        <Avatar className="h-11 w-11 shrink-0 rounded-2xl">
                          <AvatarImage
                            src={
                              getOptimizedCloudinaryUrl(g.avatar_url) || defaultGroupAvatar(g.id)
                            }
                            alt=""
                          />
                          <AvatarFallback className="rounded-2xl bg-primary/10 text-primary">
                            <Icon size={20} />
                          </AvatarFallback>
                        </Avatar>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold">{g.name}</span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {g.description || "Shared expenses"}
                          </span>
                        </span>
                        {net != null && (
                          <span
                            className={cn(
                              "shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums",
                              net < -0.005
                                ? "bg-warning/15 text-warning"
                                : "bg-primary/10 text-primary",
                            )}
                          >
                            {net < -0.005 ? "−" : net > 0.005 ? "+" : ""}
                            {formatCurrency(Math.abs(net))}
                          </span>
                        )}
                        <ChevronRight size={16} className="text-muted-foreground" />
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
          <div
            className="bento-enter min-w-0 self-start xl:col-span-5"
            style={{ "--item-index": 3 } as CSSProperties}
          >
            <RecentExpensesCard
              expenses={expenses}
              groupNames={groupNames}
              state={expenseState}
              userId={userId}
              pendingCount={pendingCount}
            />
          </div>
          <div
            className="bento-enter min-w-0 xl:col-span-12"
            style={{ "--item-index": 4 } as CSSProperties}
          >
            <DashboardUserAnalysisCard
              expenses={expenses}
              groupNames={groupNames}
              state={expenseState}
              iOwe={(settleQuery.data?.iOwe ?? []).map((b) => ({
                name: b.profile?.full_name?.trim() || b.profile?.username?.trim() || "Member",
                amount: b.amount,
                groupName: b.settlementGroupName,
              }))}
              owedToMe={(settleQuery.data?.owedToMe ?? []).map((b) => ({
                name: b.profile?.full_name?.trim() || b.profile?.username?.trim() || "Member",
                amount: b.amount,
                groupName: b.settlementGroupName,
              }))}
            />
          </div>
          <div
            className="bento-enter min-w-0 xl:col-span-12"
            style={{ "--item-index": 5 } as CSSProperties}
          >
            <DashboardAnalyticsGraphs
              expenses={expenses}
              groups={groups}
              groupBalances={settleQuery.data?.groupBalances}
              state={expenseState}
            />
          </div>
        </div>
      </div>

      {createDialogOpen && (
        <Suspense fallback={null}>
          <CreateGroupModal
            userId={userId}
            open={createDialogOpen}
            onOpenChange={setCreateDialogOpen}
          />
        </Suspense>
      )}

      {addExpenseOpen && (
        <Suspense fallback={null}>
          <AddExpenseDialog
            userId={userId}
            groups={groups.map((g) => ({ id: g.id, name: g.name }))}
            open={addExpenseOpen}
            onOpenChange={setAddExpenseOpen}
          />
        </Suspense>
      )}
    </>
  );
}
