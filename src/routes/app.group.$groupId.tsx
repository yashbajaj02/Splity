import { getCleanErrorMessage, cn } from "@/lib/utils";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, useMemo, useRef, memo, lazy, Suspense } from "react";
import { AnimatePresence } from "framer-motion";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCachedQuery } from "@/hooks/use-cached-query";
import {
  ArrowLeft,
  ArrowUpRight,
  CalendarDays,
  Clock,
  HandCoins,
  Loader2,
  LogOut,
  Pencil,
  Receipt,
  Search,
  Trash2,
  UserPlus,
  Users,
  ChevronDown,
  ChevronRight,
  X,
  Plus,
  Camera,
  MessageSquare,
  Utensils,
  Zap,
  ShoppingBag,
  Car,
  Film,
  Package,
  ArrowLeftRight,
  Check,
} from "lucide-react";
import { format } from "date-fns";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import {
  canDeleteExpense,
  deleteExpense,
  deleteGroup,
  findUserByUsername,
  getGroup,
  getGroupDebtTransfers,
  getGroupExpenses,
  getGroupMembers,
  getProfilesByIds,
  getSplitsForGroup,
  inviteToGroup,
  leaveGroup,
  sendSettlementRequest,
  updateGroupAvatar,
  updateGroupDebtTransferSetting,
  updateGroupName,
  getFriendsNotInGroup,
  getFriends,
  sendFriendRequest,
  searchUsersByName,
} from "@/lib/api";
import { parseExpenseDescription, isSettlementExpense } from "@/lib/api";
import { CategoryIcon } from "@/components/CategoryIcon";
import type {
  DebtTransfer,
  Expense,
  ExpenseSplit,
  PairwiseDebt,
  Profile,
  Group,
  GroupMember,
  Friend,
  UserSearchResult,
} from "@/lib/app-types";
import { computePairwiseDebts, formatCurrency } from "@/lib/debt";
import { getInitials } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import { AddExpenseDialog } from "@/components/AddExpenseDialog";
import { BalanceAmount } from "@/components/BalanceCard";
import { QrPayDialog } from "@/components/QrPayDialog";
import { PaidDialog } from "@/components/PaidDialog";
import { ExpenseBreakdownSheet } from "@/components/ExpenseBreakdownSheet";
import { ExpenseDetailsSheet } from "@/components/ExpenseDetailsSheet";
import { GroupChatPage } from "@/components/GroupChatPage";
import { TransferDebtDialog } from "@/components/TransferDebtDialog";
import { AutoSettleExplainerCard, type ChainCandidate } from "@/components/AutoSettleExplainerCard";
import { AutoSettleTour } from "@/components/AutoSettleTour";
import { MotionReveal } from "@/components/MotionReveal";
import { AvatarPickerDialog, defaultGroupAvatar } from "@/components/AvatarPickerDialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

export type DatePreset = "all" | "today" | "yesterday" | "last7" | "thisMonth" | "custom";

export const PRESETS: { id: DatePreset; label: string }[] = [
  { id: "all", label: "All time" },
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "last7", label: "Last 7 days" },
  { id: "custom", label: "Custom →" },
];

export const Route = createFileRoute("/app/group/$groupId")({
  component: GroupDetail,
});

function GroupDetail() {
  const { groupId } = Route.useParams();
  const { session } = useAuth();
  const userId = session?.user?.id ?? "";
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [datePreset, setDatePreset] = useState<DatePreset>("all");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [visibleExpenseCount, setVisibleExpenseCount] = useState(6);
  const [addExpenseOpen, setAddExpenseOpen] = useState(false);
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<"expenses" | "activity" | "chat">("expenses");

  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [memberBalancesOpen, setMemberBalancesOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [membersListOpen, setMembersListOpen] = useState(false);
  const [editNameOpen, setEditNameOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const [isUpdatingName, setIsUpdatingName] = useState(false);
  const [rangePopoverOpen, setRangePopoverOpen] = useState(false);
  const [avatarMenuOpen, setAvatarMenuOpen] = useState(false);
  const [chatExpenseDraft, setChatExpenseDraft] = useState<
    { description?: string; amount?: string } | undefined
  >(undefined);
  const [quickTransferCandidate, setQuickTransferCandidate] = useState<ChainCandidate | null>(null);

  // Derive fromDate / toDate from the current preset
  const { fromDate, toDate } = (() => {
    const pad = (n: number) => String(n).padStart(2, "0");
    const fmt = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const today = new Date();
    if (datePreset === "today") {
      const t = fmt(today);
      return { fromDate: t, toDate: t };
    }
    if (datePreset === "yesterday") {
      const y = new Date(today);
      y.setDate(y.getDate() - 1);
      const yStr = fmt(y);
      return { fromDate: yStr, toDate: yStr };
    }
    if (datePreset === "last7") {
      const d = new Date(today);
      d.setDate(d.getDate() - 6);
      return { fromDate: fmt(d), toDate: fmt(today) };
    }
    if (datePreset === "thisMonth") {
      const start = new Date(today.getFullYear(), today.getMonth(), 1);
      const end = new Date(today.getFullYear(), today.getMonth() + 1, 0);
      return { fromDate: fmt(start), toDate: fmt(end) };
    }
    if (datePreset === "custom") {
      return { fromDate: customFrom, toDate: customTo };
    }
    return { fromDate: "", toDate: "" };
  })();

  // Group header — cache-first so group name/avatar render on warm loads
  const groupQuery = useCachedQuery(`group:${groupId}`, {
    queryKey: ["group", groupId] as const,
    queryFn: () => getGroup(groupId),
  });
  const membersQuery = useCachedQuery(`group-members:${groupId}`, {
    queryKey: ["group-members", groupId] as const,
    queryFn: () => getGroupMembers(groupId),
  });

  const friendsQuery = useQuery({
    queryKey: ["my-friends", userId],
    queryFn: () => getFriends(userId),
    enabled: !!userId,
  });

  const [requestedUserIds, setRequestedUserIds] = useState<Set<string>>(new Set());

  const addFriendMutation = useMutation({
    mutationFn: (friendId: string) => sendFriendRequest(userId, friendId),
    onSuccess: (_, friendId) => {
      toast.success("Friend request sent");
      setRequestedUserIds((prev) => {
        const next = new Set(prev);
        next.add(friendId);
        return next;
      });
    },
    onError: (err: Error) => {
      toast.error(err.message || "Failed to send friend request");
    },
  });

  const saveGroupAvatar = async (url: string | null) => {
    setIsUploadingAvatar(true);
    try {
      await updateGroupAvatar(groupId, url);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["group", groupId] }),
        queryClient.invalidateQueries({ queryKey: ["my-groups", userId] }),
      ]);
      toast.success(url ? "Group photo updated" : "Group photo removed");
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  const handleUpdateGroupName = async () => {
    const trimmed = newGroupName.trim();
    if (!trimmed || trimmed === group?.name) return;
    setIsUpdatingName(true);
    try {
      await updateGroupName(groupId, trimmed);
      await queryClient.invalidateQueries({ queryKey: ["group", groupId] });
      await queryClient.invalidateQueries({ queryKey: ["groups"] });
      await queryClient.invalidateQueries({ queryKey: ["my-groups", userId] });
      toast.success("Group name updated! 🎉");
      setEditNameOpen(false);
    } catch (err: unknown) {
      toast.error(getCleanErrorMessage(err) || "Failed to update group name");
    } finally {
      setIsUpdatingName(false);
    }
  };
  const expensesQuery = useCachedQuery(`expenses:${groupId}`, {
    queryKey: ["group-expenses", groupId] as const,
    queryFn: () => getGroupExpenses(groupId),
  });

  const memberIds = (membersQuery.data ?? []).map((member) => member.user_id);
  const profilesQuery = useQuery({
    queryKey: ["profiles", memberIds.sort().join(",")],
    queryFn: () => getProfilesByIds(memberIds),
    enabled: memberIds.length > 0,
  });

  const profileMap = useMemo(
    () =>
      new Map<string, Profile>((profilesQuery.data ?? []).map((profile) => [profile.id, profile])),
    [profilesQuery.data],
  );

  const nameOfDisplay = (id: string) => {
    const profile = profileMap.get(id);
    if (id === userId) return "You";
    if (profile?.full_name?.trim()) return profile.full_name.trim();
    if (profile?.username?.trim()) return profile.username.trim();
    return "User";
  };

  const nameOf = (id: string) => {
    const profile = profileMap.get(id);
    if (id === userId) return `You${profile?.username ? ` (@${profile.username})` : ""}`;
    if (profile) {
      if (profile.full_name && profile.username)
        return `${profile.full_name} (@${profile.username})`;
      if (profile.full_name) return profile.full_name;
      if (profile.username) return `@${profile.username}`;
    }
    return "user";
  };

  const splitsQuery = useCachedQuery(`splits:${groupId}`, {
    queryKey: ["group-splits", groupId] as const,
    queryFn: () => getSplitsForGroup(groupId),
  });

  const debtTransfersQuery = useCachedQuery(`debt-transfers:${groupId}`, {
    queryKey: ["group-debt-transfers", groupId] as const,
    queryFn: () => getGroupDebtTransfers(groupId),
  });

  const toggleAutoSettleMutation = useMutation({
    mutationFn: (nextValue: boolean) => updateGroupDebtTransferSetting(groupId, nextValue),
    onMutate: async (nextValue) => {
      await queryClient.cancelQueries({ queryKey: ["group", groupId] });
      const previous = queryClient.getQueryData<Group | null>(["group", groupId]);
      if (previous) {
        queryClient.setQueryData<Group>(["group", groupId], {
          ...previous,
          allow_debt_transfer: nextValue,
        });
      }
      return { previous };
    },
    onError: (err: Error, _nextValue, context) => {
      if (context?.previous) {
        queryClient.setQueryData(["group", groupId], context.previous);
      }
      toast.error(getCleanErrorMessage(err));
    },
    onSuccess: (_data, nextValue) => {
      toast.success(
        nextValue
          ? "Auto Settle enabled — members can transfer owed amounts"
          : "Auto Settle disabled",
      );
      queryClient.invalidateQueries({ queryKey: ["group", groupId] });
      queryClient.invalidateQueries({ queryKey: ["my-groups", userId] });
    },
  });

  useEffect(() => {
    const channel = supabase
      .channel(`group-live-${groupId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "expenses", filter: `group_id=eq.${groupId}` },
        () => {
          queryClient.invalidateQueries({ queryKey: ["group-expenses", groupId] });
          queryClient.invalidateQueries({ queryKey: ["group-splits", groupId] });
          queryClient.invalidateQueries({ queryKey: ["all-group-splits", userId] });
          queryClient.invalidateQueries({ queryKey: ["settle", userId] });
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "debt_transfers", filter: `group_id=eq.${groupId}` },
        () => {
          queryClient.invalidateQueries({ queryKey: ["group-debt-transfers", groupId] });
          queryClient.invalidateQueries({ queryKey: ["settle", userId] });
        },
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "groups", filter: `id=eq.${groupId}` },
        () => {
          queryClient.invalidateQueries({ queryKey: ["group", groupId] });
          queryClient.invalidateQueries({ queryKey: ["my-groups", userId] });
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "group_members", filter: `group_id=eq.${groupId}` },
        () => {
          queryClient.invalidateQueries({ queryKey: ["group-members", groupId] });
          queryClient.invalidateQueries({ queryKey: ["my-groups", userId] });
          queryClient.invalidateQueries({ queryKey: ["settle", userId] });
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [groupId, queryClient, userId]);

  const leaveMutation = useMutation({
    mutationFn: () => leaveGroup(groupId, userId),
    onSuccess: () => {
      toast.success("Left the group");
      queryClient.invalidateQueries({ queryKey: ["my-groups", userId] });
      navigate({ to: "/app" });
    },
    onError: (error: Error) => toast.error(getCleanErrorMessage(error)),
  });

  const deleteMutation = useMutation({
    mutationFn: () => deleteGroup(groupId),
    onSuccess: () => {
      toast.success("Group deleted");
      queryClient.invalidateQueries({ queryKey: ["my-groups", userId] });
      navigate({ to: "/app" });
    },
    onError: (error: Error) => toast.error(getCleanErrorMessage(error)),
  });

  const removeExpenseMutation = useMutation({
    mutationFn: (expenseId: string) => deleteExpense(expenseId, userId),
    onSuccess: () => {
      toast.success("Expense removed");
      queryClient.invalidateQueries({ queryKey: ["my-expenses", userId] });
      queryClient.invalidateQueries({ queryKey: ["group-expenses", groupId] });
      queryClient.invalidateQueries({ queryKey: ["group-splits", groupId] });
      queryClient.invalidateQueries({ queryKey: ["all-group-splits", userId] });
      queryClient.invalidateQueries({ queryKey: ["settle", userId] });
    },
    onError: (error: Error) => toast.error(getCleanErrorMessage(error)),
  });

  const group = groupQuery.data ?? null;
  const members = membersQuery.data ?? [];
  const acceptedMembers = members.filter((member) => member.status === "accepted");
  const pendingMembers = members.filter((member) => member.status === "pending");
  const expenses = expensesQuery.data ?? [];
  const debtTransfers = debtTransfersQuery.data ?? [];

  const filteredExpenses = expenses.filter((expense) => {
    const { cleanDescription } = parseExpenseDescription(expense.description);
    const isSettlement = isSettlementExpense(cleanDescription);
    if (isSettlement) return false;

    const expenseDate = expense.created_at.slice(0, 10);
    if (fromDate && expenseDate < fromDate) return false;
    if (toDate && expenseDate > toDate) return false;
    return true;
  });

  const filteredTransfers = debtTransfers.filter((transfer) => {
    const transferDate = transfer.created_at.slice(0, 10);
    if (fromDate && transferDate < fromDate) return false;
    if (toDate && transferDate > toDate) return false;
    return true;
  });

  const combinedFeed = useMemo(() => {
    type FeedItem =
      | { kind: "expense"; id: string; created_at: string; expense: Expense }
      | { kind: "transfer"; id: string; created_at: string; transfer: DebtTransfer };

    const items: FeedItem[] = [
      ...filteredExpenses.map((expense) => ({
        kind: "expense" as const,
        id: `exp-${expense.id}`,
        created_at: expense.created_at,
        expense,
      })),
      ...filteredTransfers.map((transfer) => ({
        kind: "transfer" as const,
        id: `dt-${transfer.id}`,
        created_at: transfer.created_at,
        transfer,
      })),
    ];

    items.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    return items;
  }, [filteredExpenses, filteredTransfers]);

  const visibleFeedItems = combinedFeed.slice(0, visibleExpenseCount);
  const hasMoreExpenses = combinedFeed.length > visibleExpenseCount;

  const groupedFeed = useMemo(() => {
    const groups: { key: string; label: string; items: typeof visibleFeedItems }[] = [];
    const groupMap = new Map<string, typeof visibleFeedItems>();

    const now = new Date();
    const pad = (n: number) => n.toString().padStart(2, "0");
    const todayStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

    const yDate = new Date(now);
    yDate.setDate(yDate.getDate() - 1);
    const yesterdayStr = `${yDate.getFullYear()}-${pad(yDate.getMonth() + 1)}-${pad(yDate.getDate())}`;

    for (const item of visibleFeedItems) {
      const itemDate = new Date(item.created_at);
      const itemDateStr = `${itemDate.getFullYear()}-${pad(itemDate.getMonth() + 1)}-${pad(itemDate.getDate())}`;

      let key: string;
      let label: string;

      if (itemDateStr === todayStr) {
        key = "today";
        label = "TODAY";
      } else if (itemDateStr === yesterdayStr) {
        key = "yesterday";
        label = "YESTERDAY";
      } else {
        key = itemDateStr;
        const isThisYear = itemDate.getFullYear() === now.getFullYear();
        label = format(itemDate, isThisYear ? "d MMM" : "d MMM yyyy").toUpperCase();
      }

      let list = groupMap.get(key);
      if (!list) {
        list = [];
        groupMap.set(key, list);
        groups.push({ key, label, items: list });
      }
      list.push(item);
    }
    return groups;
  }, [visibleFeedItems]);

  const splitsByExpense: Record<string, ExpenseSplit[]> = {};
  for (const split of splitsQuery.data ?? []) {
    (splitsByExpense[split.expense_id] ??= []).push(split);
  }

  const pairwiseDebts = computePairwiseDebts(expenses, splitsByExpense, debtTransfers);
  const visibleDebts = pairwiseDebts.filter((debt) => debt.from === userId || debt.to === userId);
  const owedToMeInGroup = visibleDebts.filter((debt) => debt.to === userId && debt.amount > 0.009);
  const isCreator = group ? group.created_by === userId : false;
  const isAdmin =
    isCreator ||
    acceptedMembers.some((member) => member.user_id === userId && member.role === "admin");
  const isMember = acceptedMembers.some((member) => member.user_id === userId);

  const groupTotalOwe = useMemo(() => {
    return visibleDebts.filter((d) => d.from === userId).reduce((sum, d) => sum + d.amount, 0);
  }, [visibleDebts, userId]);

  const groupTotalOwed = useMemo(() => {
    return visibleDebts.filter((d) => d.to === userId).reduce((sum, d) => sum + d.amount, 0);
  }, [visibleDebts, userId]);

  // Show spinner only on genuine first-ever cold load (no IDB cache available).
  // When useCachedQuery provides placeholder data, isLoading=false and
  // isPlaceholderData=true, so we fall through to render the cached group.
  if (groupQuery.isLoading && !groupQuery.isPlaceholderData) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  if (groupQuery.isError || !group) {
    return (
      <div className="space-y-3 py-16 text-center">
        <p className="text-sm font-medium text-foreground">Could not load this group.</p>
        <p className="text-sm text-muted-foreground">
          {groupQuery.error ? (groupQuery.error as Error).message : "Group not found."}
        </p>
        <Button variant="outline" size="sm" onClick={() => groupQuery.refetch()}>
          Try again
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-8">
      <header className="glass-panel ui-content-enter flex flex-wrap items-center gap-3 p-4 sm:p-5">
        <div className="order-1 flex min-w-0 flex-1 basis-full items-center gap-2 sm:basis-48">
          <Link
            to="/app"
            className="shrink-0 h-10 rounded-xl flex items-center justify-center gap-1 px-2 text-muted-foreground hover:bg-secondary transition-colors"
            aria-label="Back to groups"
          >
            <ArrowLeft className="w-5 h-5 stroke-[2.2]" />
            <span className="hidden sm:inline text-sm font-semibold">Groups</span>
          </Link>

          <div className="relative shrink-0">
            <Avatar className="h-12 w-12 rounded-2xl bg-primary text-primary-foreground">
              <AvatarImage
                src={group.avatar_url || defaultGroupAvatar(group.id)}
                alt={group.name}
              />
              <AvatarFallback className="rounded-2xl bg-primary font-display font-bold text-primary-foreground">
                {group.name.slice(0, 2).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            {isCreator && (
              <button
                type="button"
                disabled={isUploadingAvatar}
                onClick={() => setAvatarMenuOpen(true)}
                aria-label="Choose group photo"
                className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-primary text-primary-foreground ring-2 ring-background before:absolute before:-inset-2 before:content-['']"
              >
                <Camera size={13} />
              </button>
            )}
          </div>

          <div className="flex flex-col min-w-0">
            {/* Group Name with Pencil Edit Button */}
            <div className="flex items-center gap-1.5 min-w-0">
              <h1 className="font-display font-bold text-xl text-foreground tracking-tight truncate">
                {group.name}
              </h1>
              <button
                type="button"
                onClick={() => {
                  setNewGroupName(group.name);
                  setEditNameOpen(true);
                }}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full hover:bg-secondary text-muted-foreground hover:text-primary transition-colors shrink-0 active:scale-95"
                title="Edit group name"
                aria-label="Edit group name"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Member Count Button — Opens Member List */}
            <button
              type="button"
              onClick={() => setMembersListOpen(true)}
              className="self-start inline-flex h-8 items-center gap-1.5 px-3 mt-1 rounded-full bg-secondary hover:bg-[var(--surface-hover)] text-muted-foreground text-xs font-semibold transition-all active:scale-95 group/btn shadow-2xs border border-border"
            >
              <Users className="w-3.5 h-3.5 text-muted-foreground group-hover/btn:text-primary transition-colors" />
              <span>{acceptedMembers.length + pendingMembers.length} members</span>
              <ChevronRight className="w-3 h-3 text-muted-foreground group-hover/btn:text-muted-foreground transition-colors" />
            </button>
          </div>
        </div>
        {/* ── 2. Action Buttons (Horizontal Row: Add Expense, Settle Up, Chat) ── */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 w-full order-3 xl:order-2 xl:flex xl:w-auto xl:shrink-0 xl:gap-2.5">
          {/* Add Expense (Green, prominent) */}
          <button
            type="button"
            onClick={() => setAddExpenseOpen(true)}
            className="col-span-2 h-11 min-w-0 shrink-0 rounded-xl bg-primary px-3 text-xs font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/85 active:scale-[0.98] select-none sm:col-span-1 sm:px-4 sm:text-sm xl:px-5 flex items-center justify-center gap-1.5 xl:gap-2 whitespace-nowrap"
          >
            <Plus className="w-4 h-4 shrink-0 stroke-[3]" />
            <span>Add Expense</span>
          </button>

          {/* Settle Up (Specific to this group) */}
          <button
            type="button"
            data-tour="group-settle-up"
            onClick={() => setMemberBalancesOpen(true)}
            className="h-11 min-w-0 shrink-0 rounded-xl border border-border bg-card px-2 text-xs font-semibold text-foreground transition-colors hover:bg-secondary sm:px-4 xl:px-5 xl:text-sm flex items-center justify-center gap-1.5 xl:gap-2 whitespace-nowrap"
          >
            <HandCoins className="w-4 h-4 shrink-0 text-primary" />
            <span>Settle Up</span>
          </button>

          {/* Chat (New Feature) */}
          <button
            type="button"
            onClick={() => setChatOpen(true)}
            className="h-11 min-w-0 shrink-0 rounded-xl border border-border bg-card px-2 text-xs font-semibold text-foreground transition-colors hover:bg-secondary active:scale-[0.98] select-none sm:px-4 xl:px-5 xl:text-sm flex items-center justify-center gap-1.5 xl:gap-2 whitespace-nowrap"
          >
            <MessageSquare className="w-4 h-4 shrink-0 text-primary stroke-[2.2]" />
            <span>Chat</span>
          </button>
        </div>

        {/* Top-right: Three-dot More menu */}
        <div className="shrink-0 order-2 xl:order-3">
          <Popover open={moreMenuOpen} onOpenChange={setMoreMenuOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                data-tour="group-more-menu"
                className="w-11 h-11 rounded-xl flex items-center justify-center text-muted-foreground hover:bg-secondary active:scale-90 transition-all"
                aria-label="More options"
              >
                <span className="font-bold text-xl leading-none tracking-wider select-none">
                  ···
                </span>
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-72 p-2 rounded-2xl border-border  bg-card">
              <div className="space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setInviteModalOpen(true);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2.5 text-sm font-semibold text-foreground hover:bg-secondary rounded-xl transition-colors text-left"
                >
                  <UserPlus className="w-4 h-4 shrink-0 text-primary" />
                  <span>Invite Members</span>
                </button>

                {isAdmin && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="px-3 py-3 rounded-xl hover:bg-secondary transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <ArrowLeftRight className="w-4 h-4 shrink-0 text-primary shrink-0" />
                        <span className="text-sm font-semibold text-foreground">Auto Settle</span>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={!!group.allow_debt_transfer}
                        aria-label="Toggle Auto Settle"
                        disabled={toggleAutoSettleMutation.isPending}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleAutoSettleMutation.mutate(!group.allow_debt_transfer);
                        }}
                        className={cn(
                          "relative inline-flex h-6 min-h-0 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none disabled:opacity-60",
                          group.allow_debt_transfer ? "bg-primary" : "bg-secondary",
                        )}
                      >
                        <span
                          className={cn(
                            "pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition-transform duration-200",
                            group.allow_debt_transfer ? "translate-x-5" : "translate-x-0",
                          )}
                        />
                      </button>
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed mt-1.5 pl-6">
                      Allow members to pass owed amounts to others
                    </p>
                  </div>
                )}

                {isMember && !isCreator && (
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <button
                        type="button"
                        className="w-full flex items-center gap-2 px-3 py-2.5 text-sm font-semibold text-destructive hover:bg-destructive/10 rounded-xl transition-colors text-left"
                      >
                        <LogOut className="w-4 h-4 shrink-0" />
                        <span>Leave Group</span>
                      </button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Leave "{group.name}"?</AlertDialogTitle>
                        <AlertDialogDescription>
                          You will no longer see expenses or debts in this group.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                          className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                          onClick={() => leaveMutation.mutate()}
                          disabled={leaveMutation.isPending}
                        >
                          Leave Group
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                )}

                {isCreator && (
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <button
                        type="button"
                        className="w-full flex items-center gap-2 px-3 py-2.5 text-sm font-semibold text-destructive hover:bg-destructive/10 rounded-xl transition-colors text-left"
                      >
                        <Trash2 className="w-4 h-4 shrink-0" />
                        <span>Delete Group</span>
                      </button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Delete "{group.name}"?</AlertDialogTitle>
                        <AlertDialogDescription>
                          This permanently deletes the group, all expenses, and splits. This action
                          cannot be undone.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                          className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                          onClick={() => deleteMutation.mutate()}
                          disabled={deleteMutation.isPending}
                        >
                          Delete Group
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                )}
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </header>
      {isCreator && (
        <AvatarPickerDialog
          open={avatarMenuOpen}
          onOpenChange={setAvatarMenuOpen}
          kind="group"
          value={group.avatar_url}
          onSave={saveGroupAvatar}
        />
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <aside className="space-y-3 xl:col-start-2 xl:row-start-1 xl:sticky xl:top-5 xl:self-start">
          <GroupBalanceCard
            totalOwe={groupTotalOwe}
            totalOwed={groupTotalOwed}
            debts={visibleDebts}
            userId={userId}
            profileMap={profileMap}
            nameOfDisplay={nameOfDisplay}
            onOpenBalances={() => setMemberBalancesOpen(true)}
          />

          <AutoSettleExplainerCard
            iOwe={visibleDebts
              .filter((d) => d.from === userId)
              .map((d) => ({
                id: d.to,
                name: nameOfDisplay(d.to),
                amount: d.amount,
                groupName: group.name,
              }))}
            owedToMe={owedToMeInGroup.map((d) => ({
              id: d.from,
              name: nameOfDisplay(d.from),
              amount: d.amount,
              groupName: group.name,
            }))}
            allowDebtTransfer={!!group.allow_debt_transfer}
            onTransferClick={(candidate) => setQuickTransferCandidate(candidate)}
          />

          <div className="glass-panel p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold">Your settlements</h2>
              <button
                type="button"
                onClick={() => setMemberBalancesOpen(true)}
                className="text-xs font-semibold text-primary"
              >
                View all
              </button>
            </div>
            <div className="mt-3 space-y-2">
              {visibleDebts.length === 0 ? (
                <p className="text-sm text-muted-foreground">No open balances</p>
              ) : (
                visibleDebts.slice(0, 3).map((d) => {
                  const other = d.to === userId ? d.from : d.to;
                  return (
                    <PendingSettlementDropdownRow
                      key={`${d.from}-${d.to}`}
                      debt={d}
                      userId={userId}
                      counterpartyName={nameOfDisplay(other)}
                      counterpartyId={other}
                      counterpartyUsername={profileMap.get(other)?.username ?? null}
                      counterpartyInitials={nameOfDisplay(other).slice(0, 2).toUpperCase()}
                      counterpartyAvatarUrl={profileMap.get(other)?.avatar_url ?? null}
                      groupName={group.name}
                      groupId={groupId}
                      payeeUpiId={profileMap.get(d.to)?.upi_id ?? null}
                      allowDebtTransfer={!!group.allow_debt_transfer}
                      eligibleDebtors={owedToMeInGroup.filter((x) => x.from !== d.to)}
                      profileMap={profileMap}
                    />
                  );
                })
              )}
            </div>
          </div>
        </aside>
        <section className="space-y-4 xl:col-start-1 xl:row-start-1">
          {/* Temporarily hidden; keep GroupAnalyticsCard.tsx available for later re-enabling. */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-base font-bold text-foreground">Expenses</h2>
              {datePreset !== "all" && (
                <span className="text-[11px] font-bold text-primary bg-primary/10 border border-primary/20 px-2 py-0.5 rounded-full">
                  {PRESETS.find((p) => p.id === datePreset)?.label || "Filtered"}
                </span>
              )}
            </div>

            {/* Range Button opposite to Expenses */}
            <Popover open={rangePopoverOpen} onOpenChange={setRangePopoverOpen}>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className={cn(
                    "h-8 px-3 rounded-xl font-semibold text-xs flex items-center gap-1.5 transition-all border shadow-2xs select-none active:scale-95",
                    datePreset !== "all"
                      ? "bg-primary/10 border-primary/25 text-primary font-bold"
                      : "bg-card border-border text-foreground hover:bg-secondary hover:text-foreground",
                  )}
                >
                  <CalendarDays className="w-3.5 h-3.5 text-primary" />
                  <span>
                    {datePreset === "all"
                      ? "Range"
                      : PRESETS.find((p) => p.id === datePreset)?.label || "Range"}
                  </span>
                  <ChevronDown className="w-3 h-3 text-muted-foreground" />
                </button>
              </PopoverTrigger>
              <PopoverContent
                align="end"
                className="w-[280px] p-2.5 rounded-2xl border-border  bg-card space-y-2"
              >
                <div className="flex items-center justify-between px-1 pb-1 border-b border-border">
                  <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                    Select Range
                  </span>
                  {datePreset !== "all" && (
                    <button
                      type="button"
                      onClick={() => {
                        setDatePreset("all");
                        setVisibleExpenseCount(6);
                        setRangePopoverOpen(false);
                      }}
                      className="text-[11px] font-bold text-primary hover:text-primary"
                    >
                      Reset
                    </button>
                  )}
                </div>

                <div className="space-y-1">
                  {PRESETS.map((p) => {
                    const isSelected = datePreset === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setDatePreset(p.id);
                          setVisibleExpenseCount(6);
                          if (p.id !== "custom") {
                            setRangePopoverOpen(false);
                          }
                        }}
                        className={cn(
                          "w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold transition-colors text-left",
                          isSelected
                            ? "bg-primary/10 text-primary font-bold"
                            : "text-foreground hover:bg-secondary",
                        )}
                      >
                        <span>{p.label}</span>
                        {isSelected && <Check className="w-4 h-4 text-primary" />}
                      </button>
                    );
                  })}
                </div>

                {/* Custom Date Range Pickers */}
                {datePreset === "custom" && (
                  <div className="pt-2 border-t border-border space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] font-bold text-muted-foreground">From</label>
                        <input
                          type="date"
                          value={customFrom}
                          onChange={(e) => {
                            setCustomFrom(e.target.value);
                            setVisibleExpenseCount(6);
                          }}
                          className="w-full bg-secondary border border-border rounded-xl px-2.5 py-1.5 text-xs text-foreground outline-none mt-1"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-muted-foreground">To</label>
                        <input
                          type="date"
                          value={customTo}
                          onChange={(e) => {
                            setCustomTo(e.target.value);
                            setVisibleExpenseCount(6);
                          }}
                          className="w-full bg-secondary border border-border rounded-xl px-2.5 py-1.5 text-xs text-foreground outline-none mt-1"
                        />
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      className="w-full h-8 rounded-xl bg-primary hover:bg-primary/85 text-primary-foreground text-xs font-semibold"
                      onClick={() => setRangePopoverOpen(false)}
                    >
                      Apply Range
                    </Button>
                  </div>
                )}
              </PopoverContent>
            </Popover>
          </div>

          {/* Expense & Debt Transfer List */}
          {combinedFeed.length === 0 ? (
            <div className="rounded-2xl bg-card border border-border p-8 text-center">
              <p className="text-sm font-semibold text-foreground">No expenses in this period</p>
              <p className="text-xs text-muted-foreground mt-1">
                {expenses.length === 0 && debtTransfers.length === 0
                  ? "Tap Add Expense to get started"
                  : "Try adjusting your filters"}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {groupedFeed.map((feedGroup) => (
                <MotionReveal key={feedGroup.key} className="space-y-2">
                  <h3
                    className={cn(
                      "flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest px-1",
                      feedGroup.key === "today" ? "text-primary" : "text-muted-foreground",
                    )}
                  >
                    <span
                      className={cn(
                        "w-1.5 h-1.5 rounded-full",
                        feedGroup.key === "today" ? "bg-primary " : "bg-secondary",
                      )}
                    />
                    {feedGroup.label}
                  </h3>
                  <div className="glass-panel overflow-hidden">
                    {feedGroup.items.map((item) => (
                      <div key={item.id} className="inset-row ui-content-enter">
                        {item.kind === "expense" ? (
                          <ExpenseRow
                            expense={item.expense}
                            currentUserId={userId}
                            creatorDisplayName={nameOfDisplay(item.expense.created_by)}
                            canRemove={canDeleteExpense(item.expense, userId)}
                            removeBusy={removeExpenseMutation.isPending}
                            onRemove={() => removeExpenseMutation.mutate(item.expense.id)}
                            initialSplits={splitsByExpense[item.expense.id]}
                            acceptedMembers={acceptedMembers.map((member) => ({
                              id: member.user_id,
                              name: nameOf(member.user_id),
                            }))}
                          />
                        ) : (
                          <DebtTransferRow transfer={item.transfer} nameOfDisplay={nameOfDisplay} />
                        )}
                      </div>
                    ))}
                  </div>
                </MotionReveal>
              ))}

              {hasMoreExpenses && (
                <button
                  type="button"
                  className="w-full py-2.5 rounded-2xl bg-card border border-border text-xs font-bold text-foreground hover:bg-secondary transition-all active:scale-[0.99] shadow-2xs mt-4"
                  onClick={() => setVisibleExpenseCount((count) => count + 6)}
                >
                  Load more expenses
                </button>
              )}
            </div>
          )}
        </section>
      </div>

      {/* ── Add Expense Dialog Controlled ── */}
      <Suspense fallback={null}>
        <AddExpenseDialog
          groupId={groupId}
          userId={userId}
          members={acceptedMembers.map((m) => ({
            id: m.user_id,
            name: nameOfDisplay(m.user_id),
            avatar_url: profileMap.get(m.user_id)?.avatar_url || null,
          }))}
          initialDraft={chatExpenseDraft}
          open={addExpenseOpen}
          onOpenChange={(next) => {
            setAddExpenseOpen(next);
            if (!next) setChatExpenseDraft(undefined);
          }}
        />
      </Suspense>

      {/* ── Invite Member Dialog Controlled ── */}
      <InviteDialog
        groupId={groupId}
        groupName={group.name}
        inviterId={userId}
        open={inviteModalOpen}
        onOpenChange={setInviteModalOpen}
      />

      {/* ── Member Balances Dialog ── */}
      <MemberBalancesDialog
        open={memberBalancesOpen}
        onOpenChange={setMemberBalancesOpen}
        debts={visibleDebts}
        owedToMeInGroup={owedToMeInGroup}
        allowDebtTransfer={!!group.allow_debt_transfer}
        userId={userId}
        profileMap={profileMap}
        nameOfDisplay={nameOfDisplay}
        groupName={group.name}
        groupId={groupId}
      />

      {/* ── Dedicated Group Chat Page ── */}
      <AnimatePresence>
        {chatOpen && (
          <GroupChatPage
            group={group}
            currentUserId={userId}
            members={members}
            profileMap={profileMap}
            onClose={() => setChatOpen(false)}
            onCreateExpenseFromMessage={(draft) => {
              setChatOpen(false);
              setChatExpenseDraft(draft);
              setAddExpenseOpen(true);
            }}
          />
        )}
      </AnimatePresence>

      {quickTransferCandidate && quickTransferCandidate.creditorId && (
        <TransferDebtDialog
          open={!!quickTransferCandidate}
          onOpenChange={(next) => {
            if (!next) setQuickTransferCandidate(null);
          }}
          groupId={groupId}
          currentUserId={userId}
          creditorId={quickTransferCandidate.creditorId}
          creditorName={quickTransferCandidate.creditorName}
          owedToCreditor={quickTransferCandidate.owedToCreditor}
          eligibleDebtors={owedToMeInGroup.filter(
            (x) => x.from !== quickTransferCandidate.creditorId,
          )}
          profileMap={profileMap}
        />
      )}

      {/* ── Edit Group Name Dialog ── */}
      <Dialog open={editNameOpen} onOpenChange={setEditNameOpen}>
        <DialogContent className="max-w-sm rounded-3xl p-6 border-border  bg-card space-y-4">
          <DialogHeader className="p-0">
            <DialogTitle className="font-display font-bold text-lg text-foreground">
              Edit Group Name
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label
              htmlFor="group-name-input"
              className="text-xs font-semibold text-muted-foreground"
            >
              Group Name
            </Label>
            <Input
              id="group-name-input"
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              placeholder="Enter group name"
              className="h-11 rounded-xl border-border focus:border-primary/25 font-medium"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter" && newGroupName.trim() && !isUpdatingName) {
                  handleUpdateGroupName();
                }
              }}
            />
          </div>
          <DialogFooter className="flex gap-2 pt-2 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditNameOpen(false)}
              className="rounded-xl h-10 flex-1 sm:flex-none"
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleUpdateGroupName}
              disabled={
                !newGroupName.trim() || newGroupName.trim() === group.name || isUpdatingName
              }
              className="rounded-xl h-10 bg-primary hover:bg-primary/85 text-primary-foreground font-semibold flex-1 sm:flex-none"
            >
              {isUpdatingName ? <Loader2 className="w-4 h-4 animate-spin" /> : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Group Members List Dialog ── */}
      <GroupMembersDialog
        group={group}
        members={acceptedMembers}
        pendingMembers={pendingMembers}
        profileMap={profileMap}
        currentUserId={userId}
        open={membersListOpen}
        onOpenChange={setMembersListOpen}
        onInviteClick={() => setInviteModalOpen(true)}
        myFriendsIds={new Set((friendsQuery.data ?? []).map((f) => f.friend_id))}
        requestedUserIds={requestedUserIds}
        onAddFriend={(friendId) => addFriendMutation.mutate(friendId)}
        isAddingFriend={
          addFriendMutation.isPending ? (addFriendMutation.variables as string) : null
        }
      />
      {/* ── One-time Auto Settle Feature Walkthrough ── */}
      <AutoSettleTour
        userId={userId}
        isAdmin={isAdmin}
        allowDebtTransfer={!!group.allow_debt_transfer}
        suspended={
          addExpenseOpen ||
          inviteModalOpen ||
          moreMenuOpen ||
          memberBalancesOpen ||
          chatOpen ||
          membersListOpen ||
          editNameOpen ||
          rangePopoverOpen ||
          avatarMenuOpen
        }
      />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// GroupBalanceCard with 3D Tilt, Continuous Wave, Split Bar & Breakdown Toggle
// ─────────────────────────────────────────────────────────────────────────────
function GroupBalanceCard({
  totalOwe,
  totalOwed,
  debts,
  userId,
  nameOfDisplay,
  onOpenBalances,
}: {
  totalOwe: number;
  totalOwed: number;
  debts: PairwiseDebt[];
  userId: string;
  profileMap: Map<string, Profile>;
  nameOfDisplay: (id: string) => string;
  onOpenBalances: () => void;
}) {
  const [showBreakdown, setShowBreakdown] = useState(false);
  const total = totalOwe + totalOwed;
  const oweRatio = total > 0 ? (totalOwe / total) * 100 : 0;
  return (
    <section className="glass-panel p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Balance Summary
        </h2>
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            setShowBreakdown(!showBreakdown);
          }}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-secondary text-muted-foreground transition-colors hover:bg-[var(--surface-hover)] hover:text-foreground"
          aria-label="Toggle balance breakdown"
          aria-pressed={showBreakdown}
        >
          <ArrowLeftRight size={16} />
        </button>
      </div>
      {showBreakdown ? (
        <div className="ui-content-enter mt-3 space-y-2">
          {debts.length ? (
            debts.map((d) => (
              <div key={d.from + d.to} className="flex items-center gap-3 text-sm">
                <span className="min-w-0 flex-1 break-words leading-snug">
                  {nameOfDisplay(d.from === userId ? d.to : d.from)}
                </span>
                <span
                  className={cn(
                    "shrink-0 whitespace-nowrap tabular-nums font-semibold",
                    d.from === userId ? "text-warning" : "text-primary",
                  )}
                >
                  <BalanceAmount value={d.amount} />
                </span>
              </div>
            ))
          ) : (
            <p className="text-sm text-muted-foreground">No pending balances.</p>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={onOpenBalances}
          className="mt-3 grid w-full grid-cols-2 gap-3 text-left"
        >
          <span className="text-xs text-muted-foreground">
            You owe
            <span className="mt-1 block text-lg font-semibold text-warning tabular-nums">
              <BalanceAmount value={totalOwe} />
            </span>
          </span>
          <span className="text-xs text-muted-foreground">
            Owed to you
            <span className="mt-1 block text-lg font-semibold text-primary tabular-nums">
              <BalanceAmount value={totalOwed} />
            </span>
          </span>
        </button>
      )}
      <div className="mt-4 flex h-1.5 overflow-hidden rounded-full bg-secondary">
        <span className="balance-segment bg-warning" style={{ width: oweRatio + "%" }} />
        <span
          className="balance-segment bg-primary"
          style={{ width: (total > 0 ? 100 - oweRatio : 0) + "%" }}
        />
      </div>
      <button
        type="button"
        onClick={onOpenBalances}
        className="mt-3 whitespace-nowrap text-xs font-semibold text-primary"
      >
        Your balance breakdown · View All →
      </button>
    </section>
  );
}

const ExpenseRow = memo(function ExpenseRow({
  expense,
  currentUserId,
  creatorDisplayName,
  canRemove,
  removeBusy,
  onRemove,
  initialSplits,
  acceptedMembers,
}: {
  expense: Expense;
  currentUserId: string;
  creatorDisplayName: string;
  canRemove: boolean;
  removeBusy: boolean;
  onRemove: () => void;
  initialSplits?: ExpenseSplit[];
  acceptedMembers?: { id: string; name: string }[];
}) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const canShowActions = expense.created_by === currentUserId && canRemove;
  const { cleanDescription } = parseExpenseDescription(expense.description);
  const isSettlement = isSettlementExpense(cleanDescription);

  const d = new Date(expense.created_at);
  const timeStr = !isNaN(d.getTime())
    ? d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true })
    : "";

  const subtitle = `Paid by ${creatorDisplayName}${timeStr ? ` • ${timeStr}` : ""}`;

  return (
    <>
      <div
        role="button"
        tabIndex={0}
        onClick={() => setDetailsOpen(true)}
        onKeyDown={(event) => {
          if (
            event.target === event.currentTarget &&
            (event.key === "Enter" || event.key === " ")
          ) {
            event.preventDefault();
            setDetailsOpen(true);
          }
        }}
        className="flex flex-wrap items-center justify-between gap-2 p-4 bg-transparent hover:bg-[var(--surface-hover)] transition-colors cursor-pointer select-none"
      >
        <div className="flex min-w-0 flex-1 basis-[9rem] items-center gap-3">
          <CategoryIcon description={cleanDescription} size="md" />
          <div className="min-w-0 flex-1">
            <p className="break-words font-display text-sm font-bold leading-snug text-foreground">
              {cleanDescription}
            </p>
            <p className="mt-0.5 break-words text-xs font-medium leading-snug text-muted-foreground">
              {subtitle}
            </p>
          </div>
        </div>

        <div className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-2">
          <div className="shrink-0 text-right">
            <p className="whitespace-nowrap font-display text-sm font-bold tabular-nums text-foreground sm:text-base">
              {formatCurrency(Number(expense.amount))}
            </p>
          </div>

          {canShowActions && (
            <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
              <Suspense fallback={null}>
                <AddExpenseDialog
                  userId={currentUserId}
                  groupId={expense.group_id}
                  mode="edit"
                  initialExpense={expense}
                  initialSplits={initialSplits}
                  members={acceptedMembers}
                  trigger={
                    <button
                      type="button"
                      className="flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary"
                      title="Edit"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  }
                />
              </Suspense>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <button
                    type="button"
                    disabled={removeBusy}
                    className="flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                    title="Delete"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </AlertDialogTrigger>
                <AlertDialogContent onClick={(e) => e.stopPropagation()}>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Remove this expense?</AlertDialogTitle>
                    <AlertDialogDescription>
                      You can remove an expense only within 5 hours of adding it.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction onClick={onRemove} disabled={removeBusy}>
                      Remove
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          )}
        </div>
      </div>

      <ExpenseDetailsSheet
        open={detailsOpen}
        onOpenChange={setDetailsOpen}
        expense={expense}
        currentUserId={currentUserId}
        creatorDisplayName={creatorDisplayName}
        initialSplits={initialSplits}
      />
    </>
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// GroupMembersDialog — Dedicated modal showing all group members
// ─────────────────────────────────────────────────────────────────────────────
function GroupMembersDialog({
  group,
  members,
  pendingMembers,
  profileMap,
  currentUserId,
  open,
  onOpenChange,
  onInviteClick,
  myFriendsIds,
  requestedUserIds,
  onAddFriend,
  isAddingFriend,
}: {
  group: Group;
  members: GroupMember[];
  pendingMembers: GroupMember[];
  profileMap: Map<string, Profile>;
  currentUserId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onInviteClick: () => void;
  myFriendsIds: Set<string>;
  requestedUserIds: Set<string>;
  onAddFriend: (userId: string) => void;
  isAddingFriend: string | null;
}) {
  const totalCount = members.length + pendingMembers.length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg rounded-2xl p-0 overflow-hidden border-border  bg-card flex flex-col max-h-[85vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-border shrink-0 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <DialogTitle className="font-display font-bold text-base text-foreground leading-tight">
                Group Members
              </DialogTitle>
              <p className="text-xs text-muted-foreground font-medium">
                {totalCount} {totalCount === 1 ? "member" : "members"} in {group.name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              onOpenChange(false);
              onInviteClick();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary hover:bg-primary/85 text-primary-foreground font-bold text-xs shadow-xs transition-all active:scale-95"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Invite</span>
          </button>
        </div>

        {/* Member List */}
        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          {/* Active Members */}
          <div className="space-y-2">
            <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider px-1">
              Active Members ({members.length})
            </span>
            <div className="space-y-1.5">
              {members.map((m) => {
                const p = profileMap.get(m.user_id);
                const isMe = m.user_id === currentUserId;
                const isAdmin = m.user_id === group.created_by;
                const dName = isMe ? "You" : p?.full_name?.trim() || p?.username?.trim() || "User";
                const avatarText = (p?.full_name || p?.username || "U").slice(0, 2).toUpperCase();

                return (
                  <div
                    key={m.id}
                    className="flex items-center justify-between p-2.5 rounded-2xl bg-secondary border border-border hover:bg-secondary transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar className="w-10 h-10 rounded-2xl ring-2 ring-white shadow-2xs shrink-0">
                        <AvatarImage src={p?.avatar_url || undefined} alt={dName} />
                        <AvatarFallback className="   bg-primary text-primary-foreground text-xs font-bold">
                          {avatarText}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-bold text-foreground truncate">{dName}</p>
                          {isMe && (
                            <span className="text-[10px] font-bold text-primary bg-primary/10 px-1.5 py-0.2 rounded-md">
                              You
                            </span>
                          )}
                        </div>
                        {p?.username && (
                          <p className="text-[11px] text-muted-foreground truncate">
                            @{p.username}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {isAdmin && (
                        <span className="text-[10px] font-bold text-primary bg-primary/10 border border-primary/20 px-2 py-0.5 rounded-lg shadow-2xs">
                          Admin
                        </span>
                      )}
                      {!isMe && !myFriendsIds.has(m.user_id) && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onAddFriend(m.user_id);
                          }}
                          disabled={isAddingFriend === m.user_id || requestedUserIds.has(m.user_id)}
                          className={cn(
                            "text-[10px] font-bold px-2 py-1 rounded-lg shadow-2xs transition-colors flex items-center gap-1",
                            requestedUserIds.has(m.user_id)
                              ? "bg-primary/10 text-primary"
                              : "bg-primary hover:bg-primary/85 text-primary-foreground",
                          )}
                        >
                          {isAddingFriend === m.user_id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : requestedUserIds.has(m.user_id) ? (
                            <Check className="w-3 h-3" />
                          ) : (
                            <UserPlus className="w-3 h-3" />
                          )}
                          {requestedUserIds.has(m.user_id) ? "Pending" : "Add"}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Pending Invitations */}
          {pendingMembers.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-border">
              <span className="text-[11px] font-bold text-warning uppercase tracking-wider px-1 flex items-center gap-1.5">
                <Clock className="w-3 h-3" />
                Pending Invites ({pendingMembers.length})
              </span>
              <div className="space-y-1.5">
                {pendingMembers.map((m) => {
                  const p = profileMap.get(m.user_id);
                  const dName = p?.full_name?.trim() || p?.username?.trim() || "Invited User";
                  const avatarText = dName.slice(0, 2).toUpperCase();

                  return (
                    <div
                      key={m.id}
                      className="flex items-center justify-between p-2.5 rounded-2xl bg-warning/10 border border-warning/25"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar className="w-9 h-9 rounded-2xl opacity-80 shrink-0">
                          <AvatarImage src={p?.avatar_url || undefined} alt={dName} />
                          <AvatarFallback className="bg-warning/10 text-warning text-xs font-bold">
                            {avatarText}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-foreground truncate">{dName}</p>
                          {p?.username && (
                            <p className="text-[10px] text-muted-foreground truncate">
                              @{p.username}
                            </p>
                          )}
                        </div>
                      </div>
                      <span className="text-[10px] font-bold text-warning bg-warning/10 border border-warning/25 px-2 py-0.5 rounded-lg">
                        Pending
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// DebtTransferRow — Inline entry in the group Expenses / Activity feed
// ─────────────────────────────────────────────────────────────────────────────
const DebtTransferRow = memo(function DebtTransferRow({
  transfer,
  nameOfDisplay,
}: {
  transfer: DebtTransfer;
  nameOfDisplay: (id: string) => string;
}) {
  const middleName = nameOfDisplay(transfer.middle_user_id);
  const creditorName = nameOfDisplay(transfer.creditor_id);
  const newDebtorName = nameOfDisplay(transfer.new_debtor_id);
  const amountText = `₹${Number(transfer.amount).toFixed(2)}`;

  const d = new Date(transfer.created_at);
  const timeStr = !isNaN(d.getTime())
    ? d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true })
    : "";

  return (
    <div className="flex items-center justify-between p-3.5 bg-secondary select-none">
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-10 h-10 rounded-2xl bg-card border border-primary/20 text-primary flex items-center justify-center shrink-0 shadow-2xs">
          <ArrowLeftRight className="w-4 h-4 stroke-[2.2]" />
        </div>
        <div className="min-w-0">
          <p className="font-display font-bold text-xs sm:text-sm text-foreground leading-snug line-clamp-1">
            {middleName} paid {newDebtorName}
          </p>
          <p className="text-[11px] text-muted-foreground font-medium truncate mt-0.5">
            Debt shifted to {creditorName}
            {transfer.note?.trim() ? ` • ${transfer.note.trim()}` : ""}
            {timeStr ? ` • ${timeStr}` : ""}
          </p>
        </div>
      </div>

      <div className="text-right shrink-0 pl-2">
        <p className="font-display font-bold tabular-nums text-sm text-muted-foreground">
          {amountText}
        </p>
      </div>
    </div>
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// MemberBalancesDialog — Clickable popup showing all member balances
// ─────────────────────────────────────────────────────────────────────────────
function MemberBalancesDialog({
  open,
  onOpenChange,
  debts,
  owedToMeInGroup,
  allowDebtTransfer,
  userId,
  profileMap,
  nameOfDisplay,
  groupName,
  groupId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  debts: PairwiseDebt[];
  owedToMeInGroup: PairwiseDebt[];
  allowDebtTransfer: boolean;
  userId: string;
  profileMap: Map<string, Profile>;
  nameOfDisplay: (id: string) => string;
  groupName: string;
  groupId: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg rounded-[24px] p-0 overflow-hidden border-border bg-card max-h-[85dvh] flex flex-col">
        <DialogHeader className="px-6 py-4 border-b border-border shrink-0">
          <DialogTitle className="font-display font-bold text-lg text-foreground">
            Your Group Balances
          </DialogTitle>
          <p className="text-xs text-muted-foreground font-medium">{groupName}</p>
        </DialogHeader>

        <div className="p-4 sm:p-6 space-y-3 max-h-[75vh] overflow-y-auto">
          {debts.length === 0 ? (
            <div className="py-8 text-center text-xs text-muted-foreground font-medium">
              Everyone is settled up in this group!
            </div>
          ) : (
            debts.map((d) => (
              <PendingSettlementDropdownRow
                key={`${d.from}-${d.to}`}
                debt={d}
                userId={userId}
                counterpartyName={nameOfDisplay(d.to === userId ? d.from : d.to)}
                counterpartyUsername={
                  profileMap.get(d.to === userId ? d.from : d.to)?.username ?? null
                }
                counterpartyInitials={nameOfDisplay(d.to === userId ? d.from : d.to)
                  .slice(0, 2)
                  .toUpperCase()}
                counterpartyAvatarUrl={
                  profileMap.get(d.to === userId ? d.from : d.to)?.avatar_url || null
                }
                groupName={groupName}
                payeeUpiId={profileMap.get(d.to)?.upi_id ?? null}
                groupId={groupId}
                counterpartyId={d.to === userId ? d.from : d.to}
                allowDebtTransfer={allowDebtTransfer}
                eligibleDebtors={owedToMeInGroup.filter((x) => x.from !== d.to)}
                profileMap={profileMap}
              />
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// InviteDialog — tabbed: Friends (from friend list) | Search (by username)
// ─────────────────────────────────────────────────────────────────────────────
function InviteDialog({
  groupId,
  groupName,
  inviterId,
  open: controlledOpen,
  onOpenChange: setControlledOpen,
}: {
  groupId: string;
  groupName: string;
  inviterId: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const setOpen = isControlled ? setControlledOpen! : setInternalOpen;

  const [tab, setTab] = useState<"friends" | "search">("friends");
  const [username, setUsername] = useState("");
  const [searchResults, setSearchResults] = useState<UserSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [invitedUserIds, setInvitedUserIds] = useState<Set<string>>(new Set());
  const [invitingUserId, setInvitingUserId] = useState<string | null>(null);
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [selectedFriends, setSelectedFriends] = useState<string[]>([]);
  const [invitingAll, setInvitingAll] = useState(false);
  const queryClient = useQueryClient();

  const handleSearchUsers = (val: string) => {
    setUsername(val);
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    if (!val.trim()) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }
    setIsSearching(true);
    searchDebounceRef.current = setTimeout(async () => {
      try {
        const res = await searchUsersByName(val.trim());
        setSearchResults(res.filter((u) => u.id !== inviterId));
      } catch {
        setSearchResults([]);
      } finally {
        setIsSearching(false);
      }
    }, 250);
  };

  const handleInviteUser = async (targetUserId: string) => {
    setInvitingUserId(targetUserId);
    try {
      await inviteToGroup({ groupId, groupName, targetUserId, inviterId });
      setInvitedUserIds((prev) => new Set(prev).add(targetUserId));
      toast.success("Invite sent!");
      queryClient.invalidateQueries({ queryKey: ["group-members", groupId] });
      queryClient.invalidateQueries({ queryKey: ["friends-not-in-group", inviterId, groupId] });
    } catch (err: unknown) {
      toast.error(getCleanErrorMessage(err));
    } finally {
      setInvitingUserId(null);
    }
  };

  // Load friends not yet in this group
  const friendsQuery = useQuery({
    queryKey: ["friends-not-in-group", inviterId, groupId],
    queryFn: () => getFriendsNotInGroup(inviterId, groupId),
    enabled: open,
    staleTime: 30_000,
  });
  const friendsAvailable = friendsQuery.data ?? [];

  const toggleFriend = (id: string) => {
    setSelectedFriends((prev) =>
      prev.includes(id) ? prev.filter((f) => f !== id) : [...prev, id],
    );
  };

  const handleInviteSelected = async () => {
    if (selectedFriends.length === 0) return;
    setInvitingAll(true);
    let successCount = 0;
    for (const friendId of selectedFriends) {
      try {
        await inviteToGroup({ groupId, groupName, targetUserId: friendId, inviterId });
        successCount++;
      } catch (e: unknown) {
        toast.error(getCleanErrorMessage(e) || "Could not invite friend");
      }
    }
    setInvitingAll(false);
    if (successCount > 0) {
      toast.success(`${successCount} invite${successCount > 1 ? "s" : ""} sent!`);
      queryClient.invalidateQueries({ queryKey: ["group-members", groupId] });
      queryClient.invalidateQueries({ queryKey: ["friends-not-in-group", inviterId, groupId] });
      setSelectedFriends([]);
      setOpen(false);
    }
  };

  const searchMutation = useMutation({
    mutationFn: async () => {
      const user = await findUserByUsername(username.trim().toLowerCase());
      if (!user) throw new Error("No user found with that username.");
      if (user.id === inviterId) throw new Error("You're already in this group.");
      await inviteToGroup({ groupId, groupName, targetUserId: user.id, inviterId });
    },
    onSuccess: () => {
      toast.success("Invite sent!");
      queryClient.invalidateQueries({ queryKey: ["group-members", groupId] });
      queryClient.invalidateQueries({ queryKey: ["friends-not-in-group", inviterId, groupId] });
      setOpen(false);
      setUsername("");
    },
    onError: (error: Error) => toast.error(getCleanErrorMessage(error)),
  });

  const handleClose = (o: boolean) => {
    if (!o) {
      setSelectedFriends([]);
      setUsername("");
      setSearchResults([]);
      setTab("friends");
    }
    setOpen(o);
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="p-0 gap-0 sm:max-w-md rounded-[24px] overflow-hidden border-border bg-card max-h-[85dvh] flex flex-col">
        {/* Handle */}
        <div className="pt-3 pb-1">
          <div className="w-10 h-1 bg-secondary rounded-full mx-auto" />
        </div>

        <DialogHeader className="px-6 py-5 border-b border-border shrink-0">
          <DialogTitle className="font-display font-bold text-foreground">
            Invite to Group
          </DialogTitle>
        </DialogHeader>

        {/* Tab Pills */}
        <div className="flex gap-2 px-5 pt-3 pb-0">
          {(["friends", "search"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={cn(
                "rounded-full px-4 py-1.5 text-xs font-bold transition-all capitalize",
                tab === t
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "bg-secondary text-muted-foreground hover:bg-secondary",
              )}
            >
              {t === "friends" ? "My Friends" : "Search User"}
            </button>
          ))}
        </div>

        {/* ── Friends Tab ── */}
        {tab === "friends" && (
          <div className="px-5 py-3 space-y-2 max-h-[55vh] overflow-y-auto">
            {friendsQuery.isLoading ? (
              <div className="py-6 flex justify-center">
                <Loader2 className="w-5 h-5 text-primary animate-spin" />
              </div>
            ) : friendsAvailable.length === 0 ? (
              <div className="py-8 text-center">
                <UserPlus className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
                <p className="text-sm font-semibold text-muted-foreground">No friends to invite</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  All your friends are already in this group, or you have no friends yet.
                </p>
              </div>
            ) : (
              <>
                {friendsAvailable.map((f) => {
                  const p = f.profile;
                  const name = p?.full_name?.trim() || p?.username?.replace(/^@/, "") || "Friend";
                  const uname = p?.username ? `@${p.username.replace(/^@/, "")}` : "";
                  const checked = selectedFriends.includes(f.friend_id);
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => toggleFriend(f.friend_id)}
                      className={cn(
                        "w-full flex items-center gap-3 p-2.5 rounded-2xl border transition-all text-left",
                        checked
                          ? "border-primary/25 bg-primary/10"
                          : "border-transparent hover:bg-secondary",
                      )}
                    >
                      <div
                        className={cn(
                          "w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 transition-all",
                          checked ? "bg-primary border-primary/25" : "border-border",
                        )}
                      >
                        {checked && <Check className="w-3 h-3 text-white stroke-[3]" />}
                      </div>
                      <div className="w-9 h-9 rounded-full bg-primary/10 text-primary font-bold text-sm flex items-center justify-center shrink-0">
                        {p?.avatar_url ? (
                          <img
                            src={p.avatar_url}
                            alt={name}
                            className="w-full h-full rounded-full object-cover"
                          />
                        ) : (
                          name.slice(0, 2).toUpperCase()
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-foreground truncate">{name}</p>
                        {uname && <p className="text-[11px] text-muted-foreground">{uname}</p>}
                      </div>
                    </button>
                  );
                })}

                <div className="pt-2 pb-1">
                  <button
                    type="button"
                    disabled={selectedFriends.length === 0 || invitingAll}
                    onClick={handleInviteSelected}
                    className="w-full h-11 rounded-2xl      bg-primary hover:bg-primary/85 text-primary-foreground font-bold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed shadow-lg "
                  >
                    {invitingAll ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <UserPlus className="w-4 h-4" />
                    )}
                    Invite{" "}
                    {selectedFriends.length > 0
                      ? `${selectedFriends.length} Friend${selectedFriends.length > 1 ? "s" : ""}`
                      : "Friends"}
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {/* ── Search Tab (Search all users) ── */}
        {tab === "search" && (
          <div className="px-5 py-4 space-y-3 max-h-[55vh] overflow-y-auto">
            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <input
                value={username}
                onChange={(e) => handleSearchUsers(e.target.value)}
                placeholder="Search users by name or username..."
                className="w-full h-11 bg-secondary border border-border rounded-2xl pl-10 pr-10 text-xs sm:text-sm text-foreground placeholder:text-muted-foreground outline-none focus:border-primary/25 focus:ring-1 focus:ring-emerald-500"
              />
              {isSearching && (
                <div className="absolute right-3.5 top-1/2 -translate-y-1/2">
                  <Loader2 className="w-4 h-4 text-primary animate-spin" />
                </div>
              )}
            </div>

            {searchResults.length > 0 ? (
              <div className="space-y-1.5 pt-1">
                {searchResults.map((user) => {
                  const name = user.full_name?.trim() || user.username?.replace(/^@/, "") || "User";
                  const uname = user.username ? `@${user.username.replace(/^@/, "")}` : "";
                  const initials = getInitials(name, "U");
                  const isInvited = invitedUserIds.has(user.id);
                  const isInvitingThis = invitingUserId === user.id;

                  return (
                    <div
                      key={user.id}
                      className="flex items-center justify-between p-2.5 rounded-2xl bg-secondary border border-border"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar className="w-9 h-9 rounded-full shrink-0 shadow-2xs">
                          <AvatarImage src={user.avatar_url || undefined} alt={name} />
                          <AvatarFallback className="bg-primary/10 text-primary font-bold text-xs">
                            {initials}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-foreground truncate">{name}</p>
                          {uname && (
                            <p className="text-[10px] text-muted-foreground truncate">{uname}</p>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={isInvited || isInvitingThis}
                        onClick={() => handleInviteUser(user.id)}
                        className={cn(
                          "px-3 py-1.5 rounded-xl font-bold text-xs flex items-center gap-1 transition-all active:scale-95 shrink-0",
                          isInvited
                            ? "bg-primary/10 text-primary"
                            : "bg-primary hover:bg-primary/85 text-primary-foreground shadow-2xs",
                        )}
                      >
                        {isInvitingThis ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : isInvited ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <UserPlus className="w-3.5 h-3.5" />
                        )}
                        <span>{isInvited ? "Invited" : "Invite"}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : username.trim() ? (
              !isSearching && (
                <div className="py-6 text-center space-y-3">
                  <p className="text-xs text-muted-foreground">
                    No users found matching "{username}"
                  </p>
                  <Button
                    type="button"
                    disabled={searchMutation.isPending}
                    onClick={() => searchMutation.mutate()}
                    className="w-full rounded-xl bg-primary hover:bg-primary/85 text-primary-foreground font-bold h-11"
                  >
                    {searchMutation.isPending ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : null}
                    Invite by exact handle "@{username.replace(/^@/, "")}"
                  </Button>
                </div>
              )
            ) : (
              <div className="py-8 text-center text-xs text-muted-foreground">
                <Search className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
                Type a name or @username to search across all Splity users
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// PendingSettlementDropdownRow
// ─────────────────────────────────────────────────────────────────────────────
function PendingSettlementDropdownRow({
  debt,
  userId,
  counterpartyName,
  counterpartyUsername,
  counterpartyInitials,
  counterpartyAvatarUrl,
  groupName,
  payeeUpiId,
  groupId,
  counterpartyId,
  allowDebtTransfer = false,
  eligibleDebtors = [],
  profileMap,
}: {
  debt: PairwiseDebt;
  userId: string;
  counterpartyName: string;
  counterpartyUsername: string | null;
  counterpartyInitials: string;
  counterpartyAvatarUrl?: string | null;
  groupName: string;
  payeeUpiId: string | null;
  groupId: string;
  counterpartyId: string;
  allowDebtTransfer?: boolean;
  eligibleDebtors?: PairwiseDebt[];
  profileMap?: Map<string, Profile>;
}) {
  const isNegative = debt.from === userId;
  const [sheetOpen, setSheetOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [remindSent, setRemindSent] = useState(false);
  const queryClient = useQueryClient();

  const canTransferDebt = isNegative && allowDebtTransfer && eligibleDebtors.length > 0;

  const remindMutation = useMutation({
    mutationFn: () =>
      sendSettlementRequest({
        recipientId: counterpartyId,
        senderId: userId,
        amount: debt.amount,
        message: `Please settle up ₹${debt.amount.toFixed(2)} for "${groupName}" on Splity`,
      }),
    onSuccess: () => {
      setRemindSent(true);
      toast.success(`Reminder sent to ${counterpartyName}`);
      queryClient.invalidateQueries({ queryKey: ["notifications", userId] });
    },
    onError: (err: Error) => toast.error(getCleanErrorMessage(err)),
  });

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl bg-[var(--surface-tint)] hover:bg-[var(--surface-hover)] border border-border transition-colors">
        <div
          onClick={() => setSheetOpen(true)}
          className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer select-none"
        >
          <Avatar className="w-9 h-9 rounded-full shrink-0 ring-1 ring-[var(--glass-border)] shadow-2xs">
            <AvatarImage src={counterpartyAvatarUrl || undefined} alt={counterpartyName} />
            <AvatarFallback
              className={cn(
                "font-bold text-xs",
                isNegative ? "bg-warning/15 text-warning" : "bg-primary/10 text-primary",
              )}
            >
              {counterpartyInitials}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <p className="text-xs font-bold text-foreground truncate">{counterpartyName}</p>
            <p className="text-[11px] text-muted-foreground truncate">
              {isNegative ? "You owe" : "Owes you"} • {groupName}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 ml-auto">
          <p
            className={cn(
              "font-display font-bold tabular-nums text-xs",
              isNegative ? "text-warning" : "text-primary",
            )}
          >
            {isNegative ? "−" : "+"}
            {formatCurrency(debt.amount)}
          </p>

          {isNegative ? (
            <div className="flex items-center gap-1">
              {canTransferDebt && (
                <button
                  type="button"
                  onClick={() => setTransferOpen(true)}
                  className="h-8 px-2.5 rounded-full border border-primary/25 bg-primary/10 hover:bg-primary/20 text-primary text-[11px] font-bold transition-colors active:scale-95 whitespace-nowrap"
                >
                  Transfer Debt
                </button>
              )}
              <QrPayDialog
                payeeName={counterpartyName}
                payeeUpiId={payeeUpiId}
                amount={debt.amount}
                note={`Splity settlement`}
                currentUserId={userId}
                counterpartyId={counterpartyId}
                groupId={groupId}
                trigger={
                  <button
                    type="button"
                    className="h-8 px-3 rounded-full bg-primary hover:bg-primary/85 text-primary-foreground text-[11px] font-bold shadow-xs active:scale-95"
                  >
                    Pay
                  </button>
                }
              />
            </div>
          ) : (
            <button
              type="button"
              disabled={remindMutation.isPending || remindSent}
              onClick={() => remindMutation.mutate()}
              className="h-8 px-3 rounded-full border border-primary/25 text-primary hover:bg-primary/10 disabled:opacity-60 text-[11px] font-bold transition-colors active:scale-95 whitespace-nowrap"
            >
              {remindSent ? "Sent" : "Remind"}
            </button>
          )}
        </div>
      </div>

      <ExpenseBreakdownSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        currentUserId={userId}
        counterpartyId={counterpartyId}
        displayName={counterpartyName}
        groupName={groupName}
        balanceAmount={debt.amount}
        negative={isNegative}
        groupId={groupId}
        payeeUpiId={payeeUpiId}
        onRemind={() => remindMutation.mutate()}
        remindBusy={remindMutation.isPending}
        remindSent={remindSent}
      />

      {canTransferDebt && profileMap && (
        <TransferDebtDialog
          open={transferOpen}
          onOpenChange={setTransferOpen}
          groupId={groupId}
          currentUserId={userId}
          creditorId={counterpartyId}
          creditorName={counterpartyName}
          owedToCreditor={debt.amount}
          eligibleDebtors={eligibleDebtors}
          profileMap={profileMap}
        />
      )}
    </>
  );
}
