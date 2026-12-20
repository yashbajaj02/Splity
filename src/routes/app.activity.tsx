import { MotionReveal } from "@/components/MotionReveal";
import { useState, memo, useMemo, useEffect } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  Bell,
  Check,
  CheckCheck,
  HandCoins,
  Loader2,
  Receipt,
  UserPlus,
  X,
  ChevronRight,
  Filter,
  Calendar,
  ChevronDown,
  ArrowUpRight,
  ArrowDown,
  Utensils,
  ShoppingBag,
  Coffee,
  Clock,
  IndianRupee,
  Handshake,
  Infinity,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import {
  dismissAllNotifications,
  dismissNotification,
  getNotifications,
  getProfilesByIds,
  markAllNotificationsRead,
  markNotificationRead,
  respondToInvite,
  respondToFriendRequest,
  getMyGroups,
  getAllMyExpenses,
  parseExpenseDescription,
  getPendingFriendRequests,
  isSettlementExpense,
} from "@/lib/api";
import { cn, getCleanErrorMessage, getInitials } from "@/lib/utils";
import { CategoryIcon } from "@/components/CategoryIcon";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import type { AppNotification, Profile, Expense } from "@/lib/app-types";
import { Button } from "@/components/ui/button";
import { CountUpCurrency } from "@/components/CountUpCurrency";
import { ElasticPill } from "@/components/ElasticPill";
import { formatCurrency } from "@/lib/debt";
import { ActivityDetailsSheet } from "@/components/ActivityDetailsSheet";
import { ExpenseDetailsModal } from "@/components/ExpenseDetailsModal";
import { PaymentDetailsModal } from "@/components/PaymentDetailsModal";
import { ActivityExpenseDetailsModal } from "@/components/ActivityExpenseDetailsModal";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

function formatActivityTime(isoString: string): string {
  const date = new Date(isoString);
  if (isNaN(date.getTime())) return "";

  const now = new Date();
  const isToday =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();

  const isYesterday =
    date.getDate() === now.getDate() - 1 &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();

  let hours = date.getHours();
  const minutes = date.getMinutes().toString().padStart(2, "0");
  const ampm = hours >= 12 ? "PM" : "AM";
  hours = hours % 12;
  if (hours === 0) hours = 12;
  const timeStr = `${hours}:${minutes} ${ampm}`;

  if (isToday) return `Today • ${timeStr}`;
  if (isYesterday) return `Yesterday • ${timeStr}`;

  const monthNames = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"
  ];
  return `${date.getDate()} ${monthNames[date.getMonth()]} ${date.getFullYear()} • ${timeStr}`;
}

export const Route = createFileRoute("/app/activity")({
  component: ActivityPage,
});

type UnifiedActivityItem =
  | { type: "notification"; id: string; timestamp: string; notification: AppNotification }
  | { type: "expense"; id: string; timestamp: string; expense: Expense };

type DatePresetType =
  | "all"
  | "today"
  | "yesterday"
  | "last7"
  | "last30"
  | "thisMonth"
  | "custom";

function ActivityPage() {
  const { session } = useAuth();
  const userId = session?.user?.id ?? "";
  const queryClient = useQueryClient();

  const [typeFilter, setTypeFilter] = useState<"all" | "expenses" | "settlements" | "friend_requests">("all");
  const [datePreset, setDatePreset] = useState<DatePresetType>("all");
  const [dateSheetOpen, setDateSheetOpen] = useState(false);
  const [friendRequestsModalOpen, setFriendRequestsModalOpen] = useState(false);
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");

  const notifQuery = useQuery({
    queryKey: ["notifications", userId],
    queryFn: () => getNotifications(userId),
    enabled: !!userId,
    staleTime: 15_000,
  });

  const friendRequestsQuery = useQuery({
    queryKey: ["friend-requests", userId],
    queryFn: () => getPendingFriendRequests(userId),
    enabled: !!userId,
    staleTime: 15_000,
  });

  const expensesQuery = useQuery({
    queryKey: ["my-expenses", userId],
    queryFn: () => getAllMyExpenses(userId),
    enabled: !!userId,
    staleTime: 60_000,
  });

  const groupsQuery = useQuery({
    queryKey: ["my-groups", userId],
    queryFn: () => getMyGroups(userId),
    enabled: !!userId,
    staleTime: 60_000,
  });

  const groupMap = useMemo(
    () => new Map((groupsQuery.data ?? []).map((g) => [g.id, g.name])),
    [groupsQuery.data],
  );

  const profileIds = useMemo(() => {
    const ids = new Set<string>();
    for (const n of notifQuery.data ?? []) {
      if (n.sender_id) ids.add(n.sender_id);
      if (n.recipient_id) ids.add(n.recipient_id);
    }
    for (const fr of friendRequestsQuery.data ?? []) {
      if (fr.sender_id) ids.add(fr.sender_id);
    }
    for (const e of expensesQuery.data ?? []) {
      if (e.created_by) ids.add(e.created_by);
      if (e.paid_by) ids.add(e.paid_by);
    }
    return Array.from(ids);
  }, [notifQuery.data, friendRequestsQuery.data, expensesQuery.data]);

  const profilesQuery = useQuery({
    queryKey: ["profiles", profileIds.sort().join(",")],
    queryFn: () => getProfilesByIds(profileIds),
    enabled: profileIds.length > 0,
    staleTime: 60_000,
  });

  const profileMap = useMemo(
    () => new Map<string, Profile>((profilesQuery.data ?? []).map((p) => [p.id, p])),
    [profilesQuery.data],
  );

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["notifications", userId] });
    queryClient.invalidateQueries({ queryKey: ["friend-requests", userId] });
    queryClient.invalidateQueries({ queryKey: ["friends", userId] });
    queryClient.invalidateQueries({ queryKey: ["my-groups", userId] });
    queryClient.invalidateQueries({ queryKey: ["my-expenses", userId] });
    queryClient.invalidateQueries({ queryKey: ["settle", userId] });
  };

  const respond = useMutation({
    mutationFn: (values: { notificationId: string; groupId: string; accept: boolean }) =>
      respondToInvite({
        notificationId: values.notificationId,
        groupId: values.groupId,
        userId,
        accept: values.accept,
      }),
    onSuccess: (_data, values) => {
      toast.success(values.accept ? "Joined the group!" : "Invite declined");
      invalidate();
    },
    onError: (error: Error) => toast.error(getCleanErrorMessage(error)),
  });

  const respondFriend = useMutation({
    mutationFn: (values: { notificationId?: string; senderId: string; accept: boolean }) =>
      respondToFriendRequest({
        notificationId: values.notificationId,
        senderId: values.senderId,
        recipientId: userId,
        accept: values.accept,
      }),
    onSuccess: (_data, values) => {
      toast.success(values.accept ? "Friend request accepted! ✅" : "Friend request declined");
      invalidate();
      queryClient.invalidateQueries({ queryKey: ["friends", userId] });
      queryClient.invalidateQueries({ queryKey: ["friend-requests", userId] });
    },
    onError: (error: Error) => toast.error(getCleanErrorMessage(error)),
  });

  const dismiss = useMutation({
    mutationFn: (notificationId: string) => dismissNotification(notificationId),
    onSuccess: invalidate,
  });

  const dismissAll = useMutation({
    mutationFn: () => dismissAllNotifications(userId),
    onSuccess: () => {
      toast.success("All notifications dismissed");
      invalidate();
    },
    onError: (error: Error) => toast.error(getCleanErrorMessage(error)),
  });

  const markRead = useMutation({
    mutationFn: (notificationId: string) => markNotificationRead(notificationId),
    onSuccess: () => {
      toast.success("Marked as read");
      invalidate();
    },
    onError: (error: Error) => toast.error(getCleanErrorMessage(error)),
  });

  const markAllRead = useMutation({
    mutationFn: () => markAllNotificationsRead(userId),
    onSuccess: () => {
      toast.success("All marked as read");
      invalidate();
    },
    onError: (error: Error) => toast.error(getCleanErrorMessage(error)),
  });

  const notifications = notifQuery.data ?? [];
  const expenses = expensesQuery.data ?? [];

  const pendingFriendRequests = useMemo(() => {
    const list: AppNotification[] = [];
    const seenSenders = new Set<string>();

    // 1. From notifications table
    for (const n of notifications) {
      if (
        n.type === "friend_request" &&
        n.status === "pending" &&
        n.sender_id &&
        n.sender_id !== userId
      ) {
        list.push(n);
        seenSenders.add(n.sender_id);
      }
    }

    // 2. From friend_requests table (source of truth if notification was not created)
    for (const fr of friendRequestsQuery.data ?? []) {
      if (fr.status === "pending" && fr.sender_id !== userId && !seenSenders.has(fr.sender_id)) {
        list.push({
          id: `fr-${fr.id}`,
          recipient_id: fr.recipient_id,
          sender_id: fr.sender_id,
          type: "friend_request",
          status: "pending",
          group_id: null,
          amount: null,
          message: "sent you a friend request",
          sender_username: null,
          sender_upi: null,
          created_at: fr.created_at,
        });
        seenSenders.add(fr.sender_id);
      }
    }

    return list;
  }, [notifications, friendRequestsQuery.data, userId]);

  const pendingCount = useMemo(
    () => notifications.filter((n) => n.status === "pending").length + (friendRequestsQuery.data ?? []).length,
    [notifications, friendRequestsQuery.data],
  );

  const unifiedActivity = useMemo(() => {
    const items: UnifiedActivityItem[] = [];
    const seenFriendSenders = new Set<string>();

    for (const n of notifications) {
      if (n.type !== "expense_added" && n.type !== "settlement_confirmed") {
        if (typeFilter === "expenses") continue;
        if (typeFilter === "settlements" && n.type !== "debt_transfer") continue;
        if (typeFilter === "friend_requests" && n.type !== "friend_request") continue;

        if (n.type === "friend_request" && n.sender_id) {
          seenFriendSenders.add(n.sender_id);
        }

        items.push({
          type: "notification",
          id: `notif-${n.id}`,
          timestamp: n.created_at,
          notification: n,
        });
      }
    }

    // Add friend requests from friend_requests table if not already represented in notifications
    for (const pfr of pendingFriendRequests) {
      if (pfr.id.startsWith("fr-") && pfr.sender_id && !seenFriendSenders.has(pfr.sender_id)) {
        if (typeFilter === "expenses") continue;
        if (typeFilter === "settlements") continue;
        items.push({
          type: "notification",
          id: pfr.id,
          timestamp: pfr.created_at,
          notification: pfr,
        });
      }
    }

    if (typeFilter !== "friend_requests") {
      for (const e of expenses) {
        const { cleanDescription } = parseExpenseDescription(e.description);
        const isSettlement = isSettlementExpense(cleanDescription);

        if (typeFilter === "expenses" && isSettlement) continue;
        if (typeFilter === "settlements" && !isSettlement) continue;

        if (!isSettlement && e.created_by === userId) {
          continue;
        }

        items.push({
          type: "expense",
          id: `exp-${e.id}`,
          timestamp: e.created_at,
          expense: e,
        });
      }
    }

    items.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    return items;
  }, [notifications, expenses, pendingFriendRequests, userId, typeFilter]);

  // Date range filtering
  const filteredActivity = useMemo(() => {
    if (datePreset === "all") return unifiedActivity;

    const today = new Date();
    const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());

    return unifiedActivity.filter((item) => {
      const itemDate = new Date(item.timestamp);

      if (datePreset === "today") {
        return itemDate >= startOfToday;
      }
      if (datePreset === "yesterday") {
        const startOfYesterday = new Date(startOfToday);
        startOfYesterday.setDate(startOfYesterday.getDate() - 1);
        return itemDate >= startOfYesterday && itemDate < startOfToday;
      }
      if (datePreset === "last7") {
        const d = new Date(startOfToday);
        d.setDate(d.getDate() - 7);
        return itemDate >= d;
      }
      if (datePreset === "last30") {
        const d = new Date(startOfToday);
        d.setDate(d.getDate() - 30);
        return itemDate >= d;
      }
      if (datePreset === "thisMonth") {
        const startOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
        return itemDate >= startOfMonth;
      }
      if (datePreset === "custom" && customFrom && customTo) {
        const from = new Date(customFrom);
        const to = new Date(customTo);
        to.setHours(23, 59, 59, 999);
        return itemDate >= from && itemDate <= to;
      }
      return true;
    });
  }, [unifiedActivity, datePreset, customFrom, customTo]);

  // Group into "Today", "Yesterday", "Earlier"
  const groupedActivity = useMemo(() => {
    const today: UnifiedActivityItem[] = [];
    const yesterday: UnifiedActivityItem[] = [];
    const earlier: UnifiedActivityItem[] = [];

    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfYesterday = new Date(startOfToday);
    startOfYesterday.setDate(startOfYesterday.getDate() - 1);

    for (const item of filteredActivity) {
      const d = new Date(item.timestamp);
      if (d >= startOfToday) {
        today.push(item);
      } else if (d >= startOfYesterday) {
        yesterday.push(item);
      } else {
        earlier.push(item);
      }
    }

    return { today, yesterday, earlier };
  }, [filteredActivity]);

  // Date range label for Screen 2 dropdown pill
  const dateLabel = useMemo(() => {
    switch (datePreset) {
      case "today":
        return "Today";
      case "yesterday":
        return "Yesterday";
      case "last7":
        return "Last 7 Days";
      case "last30":
        return "Last 30 Days";
      case "thisMonth":
        return "This Month";
      case "custom":
        return customFrom && customTo ? `${customFrom} – ${customTo}` : "Custom Range";
      default:
        return "All Time";
    }
  }, [datePreset, customFrom, customTo]);

  const isFilterActive = datePreset !== "all" || typeFilter !== "all";

  const isLoading = notifQuery.isLoading || expensesQuery.isLoading;
  const isError = notifQuery.isError || expensesQuery.isError;

  return (
    <div className="activity-page">
      {/* Top Bar: Title & Subtitle on left, Actions & Filter button on right */}
      <div className="activity-heading">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-foreground">
            Activity
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Your shared expenses & settlements
          </p>
        </div>

        <div className="flex items-center gap-2">
          {notifications.length > 0 && (
            <div className="flex items-center gap-1.5">
              {pendingCount > 0 && (
                <button
                  type="button"
                  disabled={markAllRead.isPending}
                  onClick={() => markAllRead.mutate()}
                  className="px-2.5 py-1.5 rounded-full bg-secondary hover:bg-secondary text-foreground text-xs font-semibold flex items-center gap-1 transition-all active:scale-95 disabled:opacity-50"
                  title="Mark all notifications as read"
                >
                  <CheckCheck className="w-3.5 h-3.5 text-primary" />
                  <span className="hidden sm:inline">Mark read</span>
                </button>
              )}
              <button
                type="button"
                disabled={dismissAll.isPending}
                onClick={() => dismissAll.mutate()}
                className="px-2.5 py-1.5 rounded-full bg-secondary hover:bg-secondary text-foreground text-xs font-semibold flex items-center gap-1 transition-all active:scale-95 disabled:opacity-50"
                title="Dismiss all notifications"
              >
                <X className="w-3.5 h-3.5 text-muted-foreground" />
                <span className="hidden sm:inline">Dismiss all</span>
              </button>
            </div>
          )}

          {/* Filter Button with Active Indicator Dot */}
          <button
            type="button"
            onClick={() => setDateSheetOpen(true)}
            className={cn(
              "w-10 h-10 rounded-2xl flex items-center justify-center transition-all relative border",
              isFilterActive
                ? "bg-primary/10 border-primary/25 text-primary shadow-xs"
                : "bg-secondary border-border text-muted-foreground hover:bg-secondary",
            )}
            aria-label="Filter activity"
          >
            <Filter className="w-4 h-4 stroke-[2.2]" />
            {isFilterActive && (
              <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-primary ring-2 ring-background" />
            )}
          </button>
        </div>
      </div>

      {/* Type filters */}
      <div className="activity-filter-shell">
        <div className="activity-filter-bar relative isolate" role="group" aria-label="Filter activity by type">
          <ElasticPill activeKey={typeFilter} className="bg-primary" radius={9999} />
          {([
            ["all", "All"],
            ["expenses", "Expenses"],
            ["settlements", "Settlements"],
            ["friend_requests", "Friend Requests"],
          ] as const).map(([value, label]) => (
            <button key={value} type="button" aria-pressed={typeFilter === value}
              data-pill-active={typeFilter === value ? "true" : undefined}
              onClick={() => setTypeFilter(value)}
              className={cn("activity-filter-pill relative",
                typeFilter === value ? "text-primary-foreground" : "text-muted-foreground")}>
              {label}
              {value === "friend_requests" && pendingFriendRequests.length > 0 && (
                <span className={cn("activity-filter-count",
                  typeFilter === value ? "bg-primary-foreground/15" : "bg-destructive text-destructive-foreground")}>
                  {pendingFriendRequests.length}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Screen 3 in Mockup: Active Date Filter Badge */}
      {datePreset !== "all" && (
        <div className="flex items-center justify-between px-3.5 py-2 rounded-xl bg-primary/10 border border-primary/20 text-primary text-xs font-semibold shadow-2xs">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-primary" />
            <span>{dateLabel}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setDatePreset("all");
              setCustomFrom("");
              setCustomTo("");
            }}
            className="p-1 hover:bg-primary/10 rounded-lg text-primary transition-colors"
            aria-label="Clear date filter"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Activity List grouped by Today, Yesterday, Earlier */}
      {isLoading && unifiedActivity.length === 0 ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-3.5 p-4 rounded-2xl bg-card border border-border" style={{ "--stagger": i } as React.CSSProperties}>
              <div className="w-11 h-11 rounded-2xl skeleton-shimmer shrink-0" />
              <div className="flex-1 space-y-2">
                <div className="h-3.5 w-3/5 rounded-lg skeleton-shimmer" />
                <div className="h-3 w-2/5 rounded-lg skeleton-shimmer" />
              </div>
              <div className="h-4 w-14 rounded-lg skeleton-shimmer" />
            </div>
          ))}
        </div>
      ) : isError ? (
        <div className="rounded-2xl bg-card border border-border p-8 text-center">
          <p className="text-sm font-semibold text-foreground">Activity could not load</p>
          <Button
            className="mt-4"
            size="sm"
            variant="outline"
            onClick={() => {
              notifQuery.refetch();
              expensesQuery.refetch();
            }}
          >
            Try again
          </Button>
        </div>
      ) : filteredActivity.length === 0 ? (
        <div className="rounded-2xl bg-card border border-border p-8 text-center">
          <p className="text-sm font-semibold text-foreground">No activity found</p>
          <p className="text-xs text-muted-foreground mt-1">
            {datePreset === "all" && typeFilter === "all"
              ? "Transactions will show up here"
              : "Try adjusting your filters"}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {groupedActivity.today.length > 0 && (
            <MotionReveal><ActivitySection
              sectionType="today"
              items={groupedActivity.today}
              userId={userId}
              profileMap={profileMap}
              groupMap={groupMap}
              respond={respond}
              respondFriend={respondFriend}
              dismiss={dismiss}
              markRead={markRead}
            /></MotionReveal>
          )}

          {groupedActivity.yesterday.length > 0 && (
            <MotionReveal><ActivitySection
              sectionType="yesterday"
              items={groupedActivity.yesterday}
              userId={userId}
              profileMap={profileMap}
              groupMap={groupMap}
              respond={respond}
              respondFriend={respondFriend}
              dismiss={dismiss}
              markRead={markRead}
            /></MotionReveal>
          )}

          {groupedActivity.earlier.length > 0 && (
            <MotionReveal><ActivitySection
              sectionType="earlier"
              items={groupedActivity.earlier}
              userId={userId}
              profileMap={profileMap}
              groupMap={groupMap}
              respond={respond}
              respondFriend={respondFriend}
              dismiss={dismiss}
              markRead={markRead}
            /></MotionReveal>
          )}
        </div>
      )}

      {/* Friend Requests Modal */}
      <FriendRequestsModal
        open={friendRequestsModalOpen}
        onOpenChange={setFriendRequestsModalOpen}
        requests={pendingFriendRequests}
        profileMap={profileMap}
        onAccept={(req) => {
          respondFriend.mutate({
            notificationId: req.id,
            senderId: req.sender_id!,
            accept: true,
          });
        }}
        onDecline={(req) => {
          respondFriend.mutate({
            notificationId: req.id,
            senderId: req.sender_id!,
            accept: false,
          });
        }}
        busy={respondFriend.isPending}
      />

      {/* Screen 2: Expandable Mobile Activity Filter Modal */}
      <ActivityFilterModal
        open={dateSheetOpen}
        onOpenChange={setDateSheetOpen}
        typeFilter={typeFilter}
        onSelectType={setTypeFilter}
        selectedPreset={datePreset}
        onSelectPreset={setDatePreset}
        customFrom={customFrom}
        customTo={customTo}
        onCustomFromChange={setCustomFrom}
        onCustomToChange={setCustomTo}
      />
    </div>
  );
}

function FriendRequestsModal({
  open,
  onOpenChange,
  requests,
  profileMap,
  onAccept,
  onDecline,
  busy,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  requests: AppNotification[];
  profileMap: Map<string, Profile>;
  onAccept: (req: AppNotification) => void;
  onDecline: (req: AppNotification) => void;
  busy: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
 <DialogContent className="p-0 gap-0 max-w-sm rounded-3xl overflow-hidden border-border bg-card max-h-[85vh] flex flex-col">
        <div className="pt-3 pb-1">
          <div className="w-10 h-1 bg-secondary rounded-full mx-auto" />
        </div>

        <DialogHeader className="px-5 py-3 border-b border-border shrink-0">
          <DialogTitle className="font-display text-lg font-bold text-foreground flex items-center gap-2">
            Friend Requests
            <span className="text-primary text-base">({requests.length})</span>
          </DialogTitle>
        </DialogHeader>

        <div className="p-4 space-y-3 overflow-y-auto flex-1">
          {requests.length === 0 ? (
            <div className="py-10 text-center px-4">
              <UserPlus className="w-10 h-10 text-muted-foreground mx-auto mb-2.5" />
              <p className="text-sm font-semibold text-foreground">No pending friend requests</p>
              <p className="text-xs text-muted-foreground mt-1">When someone sends you a friend request, it will appear here.</p>
            </div>
          ) : (
            requests.map((req) => {
              const sender = req.sender_id ? profileMap.get(req.sender_id) : undefined;
              const name = sender?.full_name?.trim() || sender?.username?.replace(/^@/, "").trim() || req.sender_username || "Someone";
              const uname = sender?.username ? `@${sender.username.replace(/^@/, "")}` : "";
              const initials = getInitials(name, "U");

              return (
                <div key={req.id} className="flex items-center justify-between p-3 rounded-2xl bg-secondary border border-border">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar className="h-10 w-10 shrink-0 shadow-2xs">
                      <AvatarImage src={sender?.avatar_url || undefined} alt={name} />
                      <AvatarFallback className="bg-primary/10 text-primary font-bold text-xs">
                        {initials}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-foreground truncate">{name}</p>
                      {uname && <p className="text-[10px] text-muted-foreground truncate">{uname}</p>}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onAccept(req)}
                      className="h-11 px-4 rounded-2xl bg-card border border-border hover:bg-secondary text-foreground font-bold text-xs flex items-center justify-center gap-1.5 shadow-2xs transition-all active:scale-95"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Accept</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onDecline(req)}
                      className="h-11 px-4 rounded-2xl bg-card border border-border hover:bg-secondary text-foreground font-bold text-xs flex items-center justify-center gap-1.5 shadow-2xs transition-all active:scale-95"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ActivitySection({
  sectionType,
  items,
  userId,
  profileMap,
  groupMap,
  respond,
  respondFriend,
  dismiss,
  markRead,
}: {
  sectionType: "today" | "yesterday" | "earlier";
  items: UnifiedActivityItem[];
  userId: string;
  profileMap: Map<string, Profile>;
  groupMap: Map<string, string>;
  respond: any;
  respondFriend: any;
  dismiss: any;
  markRead: any;
}) {
  return (
    <div className="space-y-2">
      {sectionType === "today" ? (
        <h3 className="flex items-center gap-1.5 text-[11px] font-bold text-primary uppercase tracking-widest px-1">
 <span className="w-1.5 h-1.5 rounded-full bg-primary " />
          TODAY
        </h3>
      ) : sectionType === "yesterday" ? (
        <h3 className="flex items-center gap-1.5 text-[11px] font-bold text-muted-foreground uppercase tracking-widest px-1">
          <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/50" />
          YESTERDAY
        </h3>
      ) : (
        <h3 className="flex items-center gap-1.5 text-[11px] font-bold text-muted-foreground uppercase tracking-widest px-1">
          <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/50" />
          EARLIER
        </h3>
      )}

 <div className="apple-inset-group">
        {items.map((item) => {
          if (item.type === "notification") {
            return (
 <div key={item.id} className="inset-row ui-content-enter">
                <NotificationCard
                  notification={item.notification}
                  senderProfile={
                    item.notification.sender_id
                      ? profileMap.get(item.notification.sender_id)
                      : undefined
                  }
                  recipientProfile={
                    item.notification.recipient_id
                      ? profileMap.get(item.notification.recipient_id)
                      : undefined
                  }
                  groupName={
                    item.notification.group_id
                      ? groupMap.get(item.notification.group_id)
                      : undefined
                  }
                  currentUserId={userId}
                  onAccept={() => {
                    if (item.notification.type === "friend_request") {
                      respondFriend.mutate({
                        notificationId: item.notification.id,
                        senderId: item.notification.sender_id!,
                        accept: true,
                      });
                    } else {
                      respond.mutate({
                        notificationId: item.notification.id,
                        groupId: item.notification.group_id!,
                        accept: true,
                      });
                    }
                  }}
                  onDecline={() => {
                    if (item.notification.type === "friend_request") {
                      respondFriend.mutate({
                        notificationId: item.notification.id,
                        senderId: item.notification.sender_id!,
                        accept: false,
                      });
                    } else {
                      respond.mutate({
                        notificationId: item.notification.id,
                        groupId: item.notification.group_id!,
                        accept: false,
                      });
                    }
                  }}
                  onDismiss={() => dismiss.mutate(item.notification.id)}
                  onMarkRead={() => markRead.mutate(item.notification.id)}
                  busy={respond.isPending || respondFriend.isPending || dismiss.isPending || markRead.isPending}
                />
              </div>
            );
          } else {
            return (
 <div key={item.id} className="inset-row ui-content-enter">
                <ActivityExpenseCard
                  expense={item.expense}
                  currentUserId={userId}
                  groupName={groupMap.get(item.expense.group_id)}
                  creatorProfile={
                    item.expense.created_by ? profileMap.get(item.expense.created_by) : undefined
                  }
                />
              </div>
            );
          }
        })}
      </div>
    </div>
  );
}

// Screen 2: Expandable, mobile-friendly Activity Filter Modal
function ActivityFilterModal({
  open,
  onOpenChange,
  typeFilter,
  onSelectType,
  selectedPreset,
  onSelectPreset,
  customFrom,
  customTo,
  onCustomFromChange,
  onCustomToChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  typeFilter: "all" | "expenses" | "settlements" | "friend_requests";
  onSelectType: (t: "all" | "expenses" | "settlements" | "friend_requests") => void;
  selectedPreset: DatePresetType;
  onSelectPreset: (p: DatePresetType) => void;
  customFrom: string;
  customTo: string;
  onCustomFromChange: (v: string) => void;
  onCustomToChange: (v: string) => void;
}) {
  const [draftType, setDraftType] = useState<"all" | "expenses" | "settlements" | "friend_requests">(typeFilter);
  const [draftPreset, setDraftPreset] = useState<DatePresetType>(selectedPreset);

  // Sync state when opened
  useEffect(() => {
    if (open) {
      setDraftType(typeFilter);
      setDraftPreset(selectedPreset);
    }
  }, [open, typeFilter, selectedPreset]);

  // Compute realistic dynamic dates for subtitles
  const now = new Date();
  const yesterday = new Date();
  yesterday.setDate(now.getDate() - 1);
  const last7 = new Date();
  last7.setDate(now.getDate() - 7);
  const last30 = new Date();
  last30.setDate(now.getDate() - 30);
  const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0);

  const monthNames = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"
  ];
  const todayLabel = `${now.getDate()} ${monthNames[now.getMonth()]} ${now.getFullYear()}`;
  const yesterdayLabel = `${yesterday.getDate()} ${monthNames[yesterday.getMonth()]} ${yesterday.getFullYear()}`;
  const last7Label = `${last7.getDate()} ${monthNames[last7.getMonth()]} – ${now.getDate()} ${monthNames[now.getMonth()]}`;
  const last30Label = `${last30.getDate()} ${monthNames[last30.getMonth()]} – ${now.getDate()} ${monthNames[now.getMonth()]}`;
  const thisMonthLabel = `1 ${monthNames[now.getMonth()]} – ${endOfMonth.getDate()} ${monthNames[now.getMonth()]}`;

  const presets = [
    { id: "all" as const, label: "All Time", sub: "Show all activity", isInfinity: true },
    { id: "today" as const, label: "Today", sub: todayLabel },
    { id: "yesterday" as const, label: "Yesterday", sub: yesterdayLabel },
    { id: "last7" as const, label: "Last 7 Days", sub: last7Label },
    { id: "last30" as const, label: "Last 30 Days", sub: last30Label },
    { id: "thisMonth" as const, label: "This Month", sub: thisMonthLabel },
    { id: "custom" as const, label: "Custom Range", sub: "Choose start and end date" },
  ];

  const handleApply = () => {
    onSelectType(draftType);
    onSelectPreset(draftPreset);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
 <DialogContent className="p-0 gap-0 max-w-sm rounded-[28px] overflow-hidden border-border bg-card">
        {/* Top Handle Bar */}
        <div className="pt-3 pb-1">
          <div className="w-10 h-1 bg-secondary rounded-full mx-auto" />
        </div>

        {/* Modal Header */}
        <div className="px-6 py-2.5 flex items-center justify-between">
          <DialogTitle className="font-display text-lg font-bold text-foreground">
            Filter Activity
          </DialogTitle>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="w-8 h-8 rounded-full bg-secondary hover:bg-secondary flex items-center justify-center text-muted-foreground transition-colors"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 py-3 space-y-5 flex-1 min-h-0 overflow-y-auto">
          {/* Section 1: Activity Type Filter (3 clean cards) */}
          <div>
            <h3 className="text-xs font-bold text-foreground mb-2.5">
              Activity Type
            </h3>
            <div className="grid grid-cols-2 gap-2.5">
              {/* Card 1: All */}
              <button
                type="button"
                onClick={() => setDraftType("all")}
                className={cn(
                  "p-3 rounded-2xl flex flex-col items-center justify-center transition-all relative border",
                  draftType === "all"
                    ? "bg-primary/10 border-primary/50 shadow-xs"
                    : "bg-card border-border hover:bg-secondary",
                )}
              >
                <div className="w-9 h-9 rounded-full bg-primary/10 text-primary flex items-center justify-center mb-1.5">
                  <IndianRupee className="w-4 h-4 stroke-[2.5]" />
                </div>
                <span className="text-xs font-bold text-foreground">All</span>
                {draftType === "all" && (
                  <div className="absolute bottom-1.5 right-1.5 w-4 h-4 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow-xs">
                    <Check className="w-2.5 h-2.5 stroke-[3]" />
                  </div>
                )}
              </button>

              {/* Card 2: Expenses */}
              <button
                type="button"
                onClick={() => setDraftType("expenses")}
                className={cn(
                  "p-3 rounded-2xl flex flex-col items-center justify-center transition-all relative border",
                  draftType === "expenses"
                    ? "bg-primary/10 border-primary/50 shadow-xs"
                    : "bg-card border-border hover:bg-secondary",
                )}
              >
                <div className="w-9 h-9 rounded-full bg-destructive/10 text-destructive flex items-center justify-center mb-1.5">
                  <Receipt className="w-4 h-4 stroke-[2.2]" />
                </div>
                <span className="text-xs font-bold text-foreground">Expenses</span>
                {draftType === "expenses" && (
                  <div className="absolute bottom-1.5 right-1.5 w-4 h-4 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow-xs">
                    <Check className="w-2.5 h-2.5 stroke-[3]" />
                  </div>
                )}
              </button>

              {/* Card 3: Settlements */}
              <button
                type="button"
                onClick={() => setDraftType("settlements")}
                className={cn(
                  "p-3 rounded-2xl flex flex-col items-center justify-center transition-all relative border",
                  draftType === "settlements"
                    ? "bg-primary/10 border-primary/50 shadow-xs"
                    : "bg-card border-border hover:bg-secondary",
                )}
              >
                <div className="w-9 h-9 rounded-full bg-[color-mix(in_srgb,#A991E4_18%,transparent)] text-[#A991E4] flex items-center justify-center mb-1.5">
                  <Handshake className="w-4 h-4 stroke-[2.2]" />
                </div>
                <span className="text-xs font-bold text-foreground">Settlements</span>
                {draftType === "settlements" && (
                  <div className="absolute bottom-1.5 right-1.5 w-4 h-4 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow-xs">
                    <Check className="w-2.5 h-2.5 stroke-[3]" />
                  </div>
                )}
              </button>

              {/* Card 4: Friend Requests */}
              <button
                type="button"
                onClick={() => setDraftType("friend_requests")}
                className={cn(
                  "p-3 rounded-2xl flex flex-col items-center justify-center transition-all relative border",
                  draftType === "friend_requests"
                    ? "bg-primary/10 border-primary/50 shadow-xs"
                    : "bg-card border-border hover:bg-secondary",
                )}
              >
                <div className="w-9 h-9 rounded-full bg-[color-mix(in_srgb,#69B6D6_18%,transparent)] text-[#69B6D6] flex items-center justify-center mb-1.5">
                  <UserPlus className="w-4 h-4 stroke-[2.2]" />
                </div>
                <span className="text-xs font-bold text-foreground">Friends</span>
                {draftType === "friend_requests" && (
                  <div className="absolute bottom-1.5 right-1.5 w-4 h-4 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow-xs">
                    <Check className="w-2.5 h-2.5 stroke-[3]" />
                  </div>
                )}
              </button>
            </div>
          </div>

          {/* Section 2: Date Range Filter */}
          <div>
            <h3 className="text-xs font-bold text-foreground mb-2.5">
              Date Range
            </h3>
            <div className="space-y-2">
              {presets.map((p) => {
                const isSelected = draftPreset === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setDraftPreset(p.id)}
                    className={cn(
                      "w-full flex items-center justify-between p-3 rounded-2xl border text-left transition-all",
                      isSelected
                        ? "bg-primary/10 border-primary/25 shadow-2xs"
                        : "bg-card border-border hover:bg-secondary",
                    )}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className={cn(
                          "w-9 h-9 rounded-xl flex items-center justify-center shrink-0",
                          p.isInfinity
                            ? "bg-primary/10 text-primary"
                            : "bg-secondary text-muted-foreground",
                        )}
                      >
                        {p.isInfinity ? (
                          <Infinity className="w-4 h-4 stroke-[2.5]" />
                        ) : (
                          <Calendar className="w-4 h-4" />
                        )}
                      </div>
                      <div>
                        <p className="text-xs font-bold text-foreground leading-tight">
                          {p.label}
                        </p>
                        <p className="text-[11px] text-muted-foreground font-medium mt-0.5">
                          {p.sub}
                        </p>
                      </div>
                    </div>

                    {isSelected && (
                      <div className="w-5 h-5 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow-xs">
                        <Check className="w-3 h-3 stroke-[3]" />
                      </div>
                    )}
                  </button>
                );
              })}

              {draftPreset === "custom" && (
                <div className="grid grid-cols-2 gap-2 p-3 bg-secondary rounded-2xl border border-border mt-2">
                  <div>
                    <label className="text-[10px] font-bold text-muted-foreground">From</label>
                    <input
                      type="date"
                      value={customFrom}
                      onChange={(e) => onCustomFromChange(e.target.value)}
                      className="w-full bg-card border border-border rounded-xl px-2 py-1.5 text-xs text-foreground outline-none mt-1"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-muted-foreground">To</label>
                    <input
                      type="date"
                      value={customTo}
                      onChange={(e) => onCustomToChange(e.target.value)}
                      className="w-full bg-card border border-border rounded-xl px-2 py-1.5 text-xs text-foreground outline-none mt-1"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Modal Footer: Apply Filters Button */}
        <div className="p-4 border-t border-border bg-secondary">
          <button
            type="button"
            onClick={handleApply}
 className="w-full h-12 rounded-2xl bg-primary hover:bg-primary/85 text-primary-foreground font-bold text-sm shadow-lg flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
          >
            <Filter className="w-4 h-4" />
            <span>Apply Filters</span>
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ActivityMotionCard({
  children, onClick, className,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  className?: string;
}) {
 return <div onClick={onClick} className={cn("cursor-pointer transition-colors hover:bg-[var(--surface-hover)]", className)}>{children}</div>;
}

const ActivityExpenseCard = memo(function ActivityExpenseCard({
  expense,
  currentUserId,
  groupName,
  creatorProfile,
}: {
  expense: Expense;
  currentUserId: string;
  groupName?: string;
  creatorProfile?: Profile;
}) {
  const { cleanDescription } = parseExpenseDescription(expense.description);
  const isSettlement = isSettlementExpense(cleanDescription);
  const descLower = cleanDescription.toLowerCase();
  const isCash = descLower.includes("cash");
  const isUpi = descLower.includes("upi") || (!isCash && isSettlement);
  const isPayer = expense.paid_by === currentUserId;

  const creatorDisplayName = isPayer
    ? "You"
    : creatorProfile?.full_name?.trim() ||
      creatorProfile?.username?.replace(/^@/, "").trim() ||
      "Someone";

  const expenseDate = new Date(expense.created_at);
  const timeStr = !isNaN(expenseDate.getTime())
    ? expenseDate.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true })
    : "";

  let title = cleanDescription;
  let subtitle = "";
  let badgeText: string | null = null;
  let isOutgoing = false;
  let isIncoming = false;

  if (isSettlement) {
    title = isCash ? "Cash Settlement" : "UPI Settlement";
    badgeText = isCash ? "Cash" : "UPI";

    if (isPayer) {
      isOutgoing = true;
      subtitle = `You paid out${timeStr ? ` • ${timeStr}` : ""}${groupName ? ` • ${groupName}` : ""}`;
    } else {
      isIncoming = true;
      subtitle = `${creatorDisplayName} paid you${timeStr ? ` • ${timeStr}` : ""}${groupName ? ` • ${groupName}` : ""}`;
    }
  } else {
    // Normal expense
    subtitle = `Paid by ${creatorDisplayName}${timeStr ? ` • ${timeStr}` : ""}${groupName ? ` • ${groupName}` : ""}`;
  }

  const [detailsOpen, setDetailsOpen] = useState(false);

  return (
    <>
      <ActivityMotionCard
        onClick={() => setDetailsOpen(true)}
        className={cn(
          "flex items-center justify-between p-3.5 sm:p-4 rounded-2xl border",
          isSettlement
            ? isOutgoing
              ? "bg-destructive/10 border-destructive/25"
              : "bg-primary/10 border-primary/20"
            : "bg-card border-border",
        )}
      >
        <div className="flex items-center gap-3.5 min-w-0">
          {/* Category Icon or Settlement Arrow */}
          {isSettlement ? (
            <div
              className={cn(
                "w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 border",
                isOutgoing
                  ? "bg-destructive/10 text-destructive border-destructive/25"
                  : "bg-primary/10 text-primary border-primary/20",
              )}
            >
              {isOutgoing ? (
                <ArrowUpRight className="w-5 h-5 stroke-[2.2]" />
              ) : (
                <ArrowDown className="w-5 h-5 stroke-[2.2]" />
              )}
            </div>
          ) : (
            <CategoryIcon description={cleanDescription} size="md" />
          )}

          <div className="min-w-0">
            <p className="font-display font-bold text-sm text-foreground truncate">
              {title}
            </p>
            <p className="text-xs text-muted-foreground font-medium truncate mt-0.5">
              {subtitle}
            </p>
          </div>
        </div>

        {/* Right side: Badge (if settlement) + Amount */}
        <div className="shrink-0 text-right pl-2 flex flex-col items-end gap-1">
          {badgeText && (
            <span
              className={cn(
                "px-2 py-0.5 rounded-md text-[10px] font-bold border",
                isOutgoing
                  ? "bg-destructive/10 text-destructive border-destructive/25"
                  : "bg-primary/10 text-primary border-primary/20",
              )}
            >
              {badgeText}
            </span>
          )}
          <p
            className={cn(
              "font-display font-bold text-sm sm:text-base",
              isOutgoing
                ? "text-destructive"
                : isIncoming || isPayer
                  ? "text-primary"
                  : "text-foreground",
            )}
          >
            {isOutgoing ? "−" : isIncoming ? "+" : ""}
            {formatCurrency(Number(expense.amount))}
          </p>
        </div>
      </ActivityMotionCard>

      {isSettlement ? (
        <PaymentDetailsModal
          open={detailsOpen}
          onOpenChange={setDetailsOpen}
          expense={expense}
          currentUserId={currentUserId}
        />
      ) : (
        <ActivityExpenseDetailsModal
          open={detailsOpen}
          onOpenChange={setDetailsOpen}
          expense={expense}
          currentUserId={currentUserId}
        />
      )}
    </>
  );
});

const NotificationCard = memo(function NotificationCard({
  notification,
  senderProfile,
  recipientProfile,
  groupName,
  currentUserId,
  onAccept,
  onDecline,
  onDismiss,
  onMarkRead,
  busy,
}: {
  notification: AppNotification;
  senderProfile?: Profile;
  recipientProfile?: Profile;
  groupName?: string;
  currentUserId: string;
  onAccept: () => void;
  onDecline: () => void;
  onDismiss: () => void;
  onMarkRead: () => void;
  busy: boolean;
}) {
  const navigate = useNavigate();
  const [sheetOpen, setSheetOpen] = useState(false);

  const isInvite = notification.type === "group_invite";
  const isFriendRequest = notification.type === "friend_request";
  const isSettlementRequest = notification.type === "settlement_request";
  const isDebtTransfer = notification.type === "debt_transfer";
  const pending = notification.status === "pending";
  const isAccepted = notification.status === "accepted";

  const isSenderCurrentUser = notification.sender_id === currentUserId;

  const senderDisplayName = isSenderCurrentUser
    ? "You"
    : senderProfile?.full_name?.trim() ||
      senderProfile?.username?.replace(/^@/, "").trim() ||
      notification.sender_username ||
      "Someone";

  const counterpartyId = notification.sender_id || "";

  let cardDisplayName = senderDisplayName;
  let actionText = "";

  if (isDebtTransfer) {
    cardDisplayName = senderDisplayName;
    actionText = notification.message || "Transferred a debt payment";
  } else if (isSettlementRequest) {
    cardDisplayName = senderDisplayName;
    actionText = "Requested a settlement";
  } else if (isInvite) {
    cardDisplayName = senderDisplayName;
    actionText = "Invited you to join group";
  } else if (isFriendRequest) {
    cardDisplayName = senderDisplayName;
    if (isAccepted && isSenderCurrentUser) {
      // "You" accepted notification — shouldn't normally appear; just show as read.
      actionText = "Friend request accepted";
    } else if (isAccepted) {
      actionText = "Accepted your friend request";
    } else {
      actionText = isSenderCurrentUser ? "You sent a friend request" : "Sent you a friend request";
    }
  }

  const handleCardClick = () => {
    if (isInvite || isFriendRequest) {
      // Do not open details sheet for invites or friend requests
      return;
    }
    if (isDebtTransfer) {
      if (pending) onMarkRead();
      if (notification.group_id) {
        navigate({ to: "/app/group/$groupId", params: { groupId: notification.group_id } });
      }
      return;
    }
    if (counterpartyId) {
      setSheetOpen(true);
      if (pending) {
        onMarkRead();
      }
    }
  };

  return (
    <>
      <ActivityMotionCard
        onClick={handleCardClick}
        className={cn(
          "flex items-start sm:items-center gap-3 sm:gap-3.5 rounded-2xl border border-border bg-card p-3.5 sm:p-4 shadow-sm active:scale-[0.98] overflow-hidden",
        )}
      >
        {senderProfile?.avatar_url ? (
          <Avatar className="h-10 w-10 shrink-0 rounded-2xl shadow-2xs">
            <AvatarImage src={senderProfile.avatar_url} alt={cardDisplayName} />
            <AvatarFallback className="rounded-2xl bg-primary/10 text-primary font-bold text-xs">
              {getInitials(cardDisplayName, "U")}
            </AvatarFallback>
          </Avatar>
        ) : (
          <div
            className={cn(
              "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
              isInvite || isFriendRequest
                ? "bg-secondary text-primary"
                : "bg-emerald-500/10 text-primary dark:text-primary",
            )}
          >
            {isInvite || isFriendRequest ? <UserPlus className="h-5 w-5" /> : <HandCoins className="h-5 w-5" />}
          </div>
        )}

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 min-w-0">
            <span className="font-semibold text-foreground text-sm truncate max-w-full">
              {cardDisplayName}
            </span>
          </div>

          <p className="text-xs text-muted-foreground mt-0.5 break-words">{actionText}</p>

          <p className="text-[11px] sm:text-xs text-muted-foreground mt-1 font-medium">
            {formatActivityTime(notification.created_at)}
          </p>

          {(isInvite || isFriendRequest) && pending && !isSenderCurrentUser ? (
            <div className="mt-3 flex flex-wrap gap-2" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={onAccept}
                disabled={busy}
                className="h-11 px-4 rounded-2xl bg-card border border-border hover:bg-secondary text-foreground font-bold text-xs flex items-center justify-center gap-1.5 shadow-2xs transition-all active:scale-95"
              >
                <Check className="mr-1 h-4 w-4" /> Accept
              </button>
              <button
                type="button"
                onClick={onDecline}
                disabled={busy}
                className="h-11 px-4 rounded-2xl bg-card border border-border hover:bg-secondary text-foreground font-bold text-xs flex items-center justify-center gap-1.5 shadow-2xs transition-all active:scale-95"
              >
                <X className="mr-1 h-4 w-4" /> Decline
              </button>
            </div>
          ) : (
            <div className="mt-2.5 flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
              {pending && (
                <button
                  type="button"
                  onClick={onMarkRead}
                  disabled={busy}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-primary bg-primary/10 hover:bg-primary/10 flex items-center gap-1 transition-colors disabled:opacity-50"
                  title="Mark as read"
                >
                  <Check className="w-3 h-3" /> Mark read
                </button>
              )}
              <button
                type="button"
                onClick={onDismiss}
                disabled={busy}
                className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-muted-foreground bg-secondary hover:bg-secondary flex items-center gap-1 transition-colors disabled:opacity-50"
                title="Dismiss"
              >
                <X className="w-3 h-3" /> Dismiss
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0 text-right ml-auto pl-1">
          {notification.amount != null ? (
            <div>
              <p className="font-display font-bold text-sm sm:text-base text-foreground whitespace-nowrap">
                <CountUpCurrency amount={Number(notification.amount)} />
              </p>
              <p className="text-xs text-muted-foreground mt-0.5 font-medium whitespace-nowrap">
                Pending Balance
              </p>
            </div>
          ) : (
            !(isInvite || isFriendRequest) && (
              <ChevronRight className="h-5 w-5 text-muted-foreground" />
            )
          )}
        </div>
      </ActivityMotionCard>

      {counterpartyId && sheetOpen ? (
        <ActivityDetailsSheet
          open={sheetOpen}
          onOpenChange={setSheetOpen}
          currentUserId={currentUserId}
          counterpartyId={counterpartyId}
          notification={notification}
          groupName={groupName}
        />
      ) : null}
    </>
  );
});
