import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import {
  AtSign,
  CreditCard,
  Loader2,
  Mail,
  UserRound,
  LogOut,
  Info,
  Lock,
  UserPen,
  ChevronRight,
  Camera,
  Check,
  Settings,
  UserPlus,
  Users,
  Search,
  X,
  UserMinus,
  Plus,
  Gauge,
  Zap,
  Sparkles,
  Sun,
  Moon,
  Monitor,
  type LucideIcon,
} from "lucide-react";
import { useState, useCallback, useRef, useEffect } from "react";
import {
  detectLowPowerOrReduced,
  setMotionMode,
  useMotionMode,
  useResolvedMotionMode,
  type MotionMode,
} from "@/hooks/use-ambient-preference";
import { useThemePreference, setThemePreference } from "@/hooks/use-theme";
import { ElasticPill } from "@/components/ElasticPill";
import { useAuth } from "@/hooks/use-auth";
import {
  getProfile,
  getMyGroups,
  getAllMyExpenses,
  getFriends,
  sendFriendRequest,
  getFriendRequestStatus,
  removeFriend,
  searchUsersByName,
  updateProfile,
  getCleanExpenseDescription,
  isSettlementExpense,
} from "@/lib/api";
import { getCleanErrorMessage, getInitials, cn } from "@/lib/utils";
import { ProfileForm } from "@/components/ProfileForm";
import { ChangePasswordDialog } from "@/components/ChangePasswordDialog";
import {
  AvatarPickerDialog,
  defaultLogo,
  defaultGroupAvatar,
} from "@/components/AvatarPickerDialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { toast } from "sonner";
import type { FriendRequestStatus, UserSearchResult } from "@/lib/app-types";

function getTimeGreeting(): string {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return "Good Morning";
  if (h >= 12 && h < 17) return "Good Afternoon";
  if (h >= 17 && h < 21) return "Good Evening";
  return "Good Night";
}

function ProfileDetail({
  icon: Icon,
  label,
  value,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
}) {
  return (
    <div className="flex min-w-0 items-start gap-2 rounded-lg bg-secondary/45 px-3 py-2">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <p className="truncate text-sm font-semibold text-foreground break-all">{value}</p>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Add Friend Modal
// ─────────────────────────────────────────────────────────────────────────────
function AddFriendModal({
  open,
  onOpenChange,
  currentUserId,
  onFriendRequestSent,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  currentUserId: string;
  onFriendRequestSent: () => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<UserSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [statuses, setStatuses] = useState<Record<string, FriendRequestStatus>>({});
  const [sending, setSending] = useState<Record<string, boolean>>({});
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleSearch = (value: string) => {
    setQuery(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (!value.trim()) {
      setResults([]);
      return;
    }
    debounceRef.current = setTimeout(async () => {
      setSearching(true);
      try {
        const data = await searchUsersByName(value.trim());
        setResults(data);
        const newStatuses: Record<string, FriendRequestStatus> = {};
        await Promise.all(
          data.map(async (u) => {
            newStatuses[u.id] = await getFriendRequestStatus(currentUserId, u.id);
          }),
        );
        setStatuses(newStatuses);
      } catch (e) {
        console.warn("Search error:", e);
      } finally {
        setSearching(false);
      }
    }, 400);
  };

  const handleAdd = async (targetId: string) => {
    setSending((prev) => ({ ...prev, [targetId]: true }));
    try {
      await sendFriendRequest(currentUserId, targetId);
      setStatuses((prev) => ({ ...prev, [targetId]: "pending_sent" }));
      toast.success("Friend request sent! ✅");
      onFriendRequestSent();
    } catch (e: unknown) {
      toast.error(getCleanErrorMessage(e) || "Could not send request");
    } finally {
      setSending((prev) => ({ ...prev, [targetId]: false }));
    }
  };

  const handleClose = (o: boolean) => {
    if (!o) {
      setQuery("");
      setResults([]);
      setStatuses({});
    }
    onOpenChange(o);
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="p-0 gap-0 max-w-sm rounded-3xl overflow-hidden border-border bg-card">
        <div className="pt-3 pb-1">
          <div className="w-10 h-1 bg-secondary rounded-full mx-auto" />
        </div>
        <div className="px-5 py-3 flex items-center justify-between border-b border-border">
          <DialogTitle className="font-display text-lg font-bold text-foreground">
            Add Friend
          </DialogTitle>
          <button
            type="button"
            onClick={() => handleClose(false)}
            className="w-8 h-8 rounded-full bg-secondary hover:bg-secondary flex items-center justify-center text-muted-foreground transition-colors"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="px-5 pt-4 pb-2">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input
              type="text"
              value={query}
              onChange={(e) => handleSearch(e.target.value)}
              placeholder="Search by name or username..."
              className="w-full pl-9 pr-4 py-2.5 rounded-xl border border-border bg-secondary text-sm font-medium text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-primary/25 transition-all"
              autoFocus
            />
            {searching && (
              <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-primary animate-spin" />
            )}
          </div>
        </div>
        <div className="px-5 pb-5 min-h-[140px] max-h-[55vh] overflow-y-auto">
          {!query.trim() ? (
            <div className="pt-6 text-center">
              <UserPlus className="w-10 h-10 text-muted-foreground mx-auto mb-2" />
              <p className="text-sm font-semibold text-muted-foreground">Find your friends</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Type a name or @username to search
              </p>
            </div>
          ) : !searching && results.length === 0 ? (
            <div className="pt-6 text-center">
              <p className="text-sm font-semibold text-muted-foreground">No users found</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Try a different name or username
              </p>
            </div>
          ) : (
            <div className="space-y-1 pt-1">
              {results.map((user) => {
                const name = user.full_name?.trim() || user.username?.replace(/^@/, "") || "User";
                const uname = user.username ? `@${user.username.replace(/^@/, "")}` : "";
                const initials = getInitials(name, "");
                const status = statuses[user.id] ?? "none";
                const isSending = sending[user.id] ?? false;
                return (
                  <div
                    key={user.id}
                    className="flex items-center gap-3 p-2.5 rounded-2xl hover:bg-secondary transition-colors"
                  >
                    <Avatar className="h-10 w-10 shrink-0">
                      <AvatarImage src={user.avatar_url || undefined} alt={name} />
                      <AvatarFallback className="bg-primary/10 text-primary font-bold text-sm">
                        {initials}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-foreground truncate">{name}</p>
                      {uname && <p className="text-[11px] text-muted-foreground">{uname}</p>}
                    </div>
                    {status === "friends" ? (
                      <span className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-primary/10 text-primary text-[11px] font-bold">
                        <Check className="w-3 h-3" /> Friends
                      </span>
                    ) : status === "pending_sent" ? (
                      <span className="px-2.5 py-1 rounded-full bg-secondary text-muted-foreground text-[11px] font-bold">
                        Sent
                      </span>
                    ) : status === "pending_received" ? (
                      <span className="px-2.5 py-1 rounded-full bg-warning/10 text-warning text-[11px] font-bold">
                        Respond ↑
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={isSending}
                        onClick={() => handleAdd(user.id)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-primary hover:bg-primary/85 text-primary-foreground text-[11px] font-bold transition-all active:scale-95 disabled:opacity-50"
                      >
                        {isSending ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <UserPlus className="w-3 h-3" />
                        )}
                        Add
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export const Route = createFileRoute("/app/profile")({
  component: ProfilePage,
});

function ProfilePage() {
  const { session, signOut } = useAuth();
  const userId = session?.user?.id ?? "";
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [passwordDialogOpen, setPasswordDialogOpen] = useState(false);
  const [profileDialogOpen, setProfileDialogOpen] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [addFriendOpen, setAddFriendOpen] = useState(false);
  const [friendsListOpen, setFriendsListOpen] = useState(false);
  const [groupsListOpen, setGroupsListOpen] = useState(false);
  const [avatarMenuOpen, setAvatarMenuOpen] = useState(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);

  const saveAvatar = async (url: string | null) => {
    setIsUploadingAvatar(true);
    try {
      await updateProfile(userId, { avatar_url: url });
      await queryClient.invalidateQueries({ queryKey: ["profile", userId] });
      toast.success(url ? "Profile photo updated" : "Profile photo removed");
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  const theme = useThemePreference();
  const motionMode = useMotionMode();
  const resolvedMotion = useResolvedMotionMode();
  const [autoReason, setAutoReason] = useState<string | null>(null);

  useEffect(() => {
    setAutoReason(detectLowPowerOrReduced().reason);
  }, [motionMode]);

  const profileQuery = useQuery({
    queryKey: ["profile", userId],
    queryFn: () => getProfile(userId),
    enabled: !!userId,
  });

  const groupsQuery = useQuery({
    queryKey: ["my-groups", userId],
    queryFn: () => getMyGroups(userId),
    enabled: !!userId,
    staleTime: 60_000,
  });

  const expensesQuery = useQuery({
    queryKey: ["my-expenses", userId],
    queryFn: () => getAllMyExpenses(userId),
    enabled: !!userId,
    staleTime: 60_000,
  });

  const friendsQuery = useQuery({
    queryKey: ["friends", userId],
    queryFn: () => getFriends(userId),
    enabled: !!userId,
    staleTime: 30_000,
  });

  const removeFriendMutation = useMutation({
    mutationFn: (friendId: string) => removeFriend(userId, friendId),
    onSuccess: () => {
      toast.success("Friend removed");
      queryClient.invalidateQueries({ queryKey: ["friends", userId] });
    },
    onError: (err: Error) => toast.error(err.message || "Could not remove friend"),
  });

  if (profileQuery.isLoading) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  if (profileQuery.isError) {
    return (
      <div className="space-y-3 py-16 text-center">
        <h1 className="font-display text-xl font-bold">Profile could not load</h1>
        <p className="text-sm text-muted-foreground">{(profileQuery.error as Error).message}</p>
        <button
          type="button"
          className="inline-flex items-center justify-center rounded-xl border border-border bg-card px-4 py-2 text-sm font-medium text-foreground"
          onClick={() => profileQuery.refetch()}
        >
          Try again
        </button>
      </div>
    );
  }

  const profile = profileQuery.data;
  const userMeta = session?.user?.user_metadata;
  const profileEmail = profile?.email ?? session?.user?.email ?? "";
  const displayName =
    profile?.full_name ??
    (userMeta?.full_name as string | undefined) ??
    (userMeta?.name as string | undefined) ??
    "Your profile";
  const rawUsername = profile?.username?.replace(/^@/, "") ?? "username";
  const username = `@${rawUsername}`;
  const initials = getInitials(displayName, profileEmail);

  const groupsCount = groupsQuery.data?.length ?? 0;
  const allExpenses = expensesQuery.data ?? [];
  const regularExpensesCount = allExpenses.filter((e) => {
    return !isSettlementExpense(getCleanExpenseDescription(e.description));
  }).length;
  const friendsCount = friendsQuery.data?.length ?? 0;
  const friends = friendsQuery.data ?? [];

  if (!profile) {
    return <p className="text-center text-sm text-muted-foreground">Profile not found.</p>;
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* Screen 8 Top Bar: Title + Settings button */}
      <div className="flex items-center justify-between pt-1">
        <h1 className="font-display text-3xl font-semibold tracking-tight text-foreground">
          Profile
        </h1>
        <button
          type="button"
          onClick={() => setProfileDialogOpen(true)}
          className="w-9 h-9 rounded-full flex items-center justify-center text-muted-foreground hover:bg-secondary transition-colors"
          aria-label="Settings"
        >
          <Settings className="w-5 h-5 stroke-[2]" />
        </button>
      </div>

      {/* Hero Section: Avatar + Name + Greeting */}
      <div className="apple-card grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-5 gap-y-1 p-5">
        <div className="relative row-span-3">
          <Avatar className="h-16 w-16 sm:h-20 sm:w-20 ring-2 ring-[var(--glass-border)]">
            <AvatarImage src={profile.avatar_url || defaultLogo(userId)} alt={displayName} />
            <AvatarFallback className="bg-primary/10 font-display text-2xl font-bold text-primary">
              {initials}
            </AvatarFallback>
          </Avatar>
          {isUploadingAvatar && (
            <div className="absolute inset-0 rounded-full bg-black/40 flex items-center justify-center">
              <Loader2 className="w-7 h-7 text-white animate-spin" />
            </div>
          )}
          <button
            type="button"
            disabled={isUploadingAvatar}
            onClick={() => setAvatarMenuOpen(true)}
            className="absolute bottom-0 right-0 flex h-7 w-7 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md ring-2 ring-background before:absolute before:-inset-2 before:content-['']"
            aria-label="Choose profile photo"
          >
            <Camera size={15} />
          </button>
          <AvatarPickerDialog
            open={avatarMenuOpen}
            onOpenChange={setAvatarMenuOpen}
            kind="profile"
            value={profile.avatar_url}
            onSave={saveAvatar}
          />
        </div>

        <h2 className="font-display text-xl font-semibold text-foreground truncate">
          {displayName}
        </h2>
        <div className="flex min-w-0 items-center gap-1">
          <span className="text-xs font-semibold text-muted-foreground">{username}</span>
          <div className="w-3.5 h-3.5 rounded-full bg-primary text-primary-foreground flex items-center justify-center">
            <Check className="w-2.5 h-2.5 stroke-[3]" />
          </div>
        </div>
        <p className="text-xs text-muted-foreground" style={{ animationDelay: "100ms" }}>
          {getTimeGreeting()}, {displayName.split(" ")[0]}!
        </p>
      </div>

      {/* 2-Column Stats Card */}
      <div className="apple-card grid grid-cols-2 divide-x divide-border p-3 text-center">
        {[
          { value: groupsCount, label: "Groups", onClick: () => setGroupsListOpen(true) },
          { value: friendsCount, label: "Friends", onClick: () => setFriendsListOpen(true) },
        ].map((stat, idx) => (
          <button
            key={stat.label}
            type="button"
            className="px-2 py-2 rounded-xl hover:bg-secondary transition-all active:scale-95 text-center flex flex-col items-center justify-center cursor-pointer"
            style={{ "--stagger": idx } as React.CSSProperties}
            onClick={stat.onClick}
          >
            <p className="font-display font-bold text-xl text-foreground">{stat.value}</p>
            <p className="text-[11px] font-semibold text-muted-foreground mt-0.5">{stat.label}</p>
          </button>
        ))}
      </div>

      {/* Friends Actions */}
      <div className="flex flex-wrap gap-2.5">
        <button
          type="button"
          onClick={() => {
            if (typeof navigator !== "undefined" && !navigator.onLine) {
              toast.error("Requires internet to add friends");
              return;
            }
            setAddFriendOpen(true);
          }}
          className="flex-1 sm:flex-none sm:px-5 h-11 rounded-2xl bg-primary hover:bg-primary/85 text-primary-foreground font-bold text-xs flex items-center justify-center gap-2 shadow-sm transition-all active:scale-95"
        >
          <UserPlus className="w-4 h-4" />
          <span>Add Friends</span>
        </button>
        <button
          type="button"
          onClick={() => setFriendsListOpen(true)}
          className="glass-pill flex-1 sm:flex-none h-11 px-4 hover:bg-[var(--surface-hover)] text-foreground font-bold text-xs flex items-center justify-center gap-1.5 shadow-2xs transition-all active:scale-95"
        >
          <Users className="w-4 h-4 text-primary" />
          <span>Friends ({friendsCount})</span>
        </button>
      </div>

      {/* PREFERENCES Section */}
      <div className="space-y-2">
        <h3 className="px-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">
          Preferences
        </h3>
        <div className="apple-inset-group">
          <div className="space-y-3 p-4">
            <div>
              <p className="text-sm font-semibold">Appearance</p>
              <p className="text-xs text-muted-foreground">Choose a theme or follow your device.</p>
            </div>
            <div
              className="theme-segments relative isolate flex gap-1 rounded-full p-1 border border-border"
              role="group"
              aria-label="Appearance"
            >
              <ElasticPill
                activeKey={theme}
                className="bg-[var(--glass-elevated)] border border-[var(--glass-border)] shadow-sm"
                radius={9999}
              />
              {(
                [
                  { value: "light", label: "Light", icon: Sun },
                  { value: "dark", label: "Dark", icon: Moon },
                  { value: "system", label: "System", icon: Monitor },
                ] as const
              ).map(({ value, label, icon: Icon }) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={theme === value}
                  onClick={() => setThemePreference(value)}
                  data-pill-active={theme === value ? "true" : undefined}
                  className={cn(
                    "relative flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full px-2 py-2 text-xs font-semibold transition-colors duration-200",
                    theme === value
                      ? "text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Icon size={15} /> {label}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-3 p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">Effects &amp; Motion</p>
                <p className="text-xs text-muted-foreground">
                  {motionMode === "auto"
                    ? autoReason
                      ? `Auto · Lite active (${autoReason})`
                      : "Auto · Full effects active for this device"
                    : motionMode === "full"
                      ? "Live lighting, sparks, blur & smooth transitions"
                      : "No blur, sparks or heavy animations · best for low-end devices"}
                </p>
              </div>
              <span
                className={cn(
                  "shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider",
                  resolvedMotion === "full"
                    ? "border-primary/25 bg-primary/10 text-primary"
                    : "border-border bg-secondary text-muted-foreground",
                )}
              >
                {resolvedMotion}
              </span>
            </div>
            <div
              className="theme-segments relative isolate flex gap-1 rounded-full p-1 border border-border"
              role="group"
              aria-label="Effects and motion"
            >
              <ElasticPill
                activeKey={motionMode}
                className="bg-[var(--glass-elevated)] border border-[var(--glass-border)] shadow-sm"
                radius={9999}
              />
              {(
                [
                  { value: "auto", label: "Auto", icon: Gauge },
                  { value: "full", label: "Full", icon: Sparkles },
                  { value: "lite", label: "Lite", icon: Zap },
                ] as const satisfies readonly {
                  value: MotionMode;
                  label: string;
                  icon: LucideIcon;
                }[]
              ).map(({ value, label, icon: Icon }) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={motionMode === value}
                  onClick={() => setMotionMode(value)}
                  data-pill-active={motionMode === value ? "true" : undefined}
                  className={cn(
                    "relative flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full px-2 py-2 text-xs font-semibold transition-colors duration-200 cursor-pointer",
                    motionMode === value
                      ? "text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Icon size={15} /> {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* FRIENDS List Modal */}
      <Dialog open={friendsListOpen} onOpenChange={setFriendsListOpen}>
        <DialogContent className="p-0 gap-0 max-w-sm rounded-3xl overflow-hidden border-border bg-card max-h-[85vh] flex flex-col">
          {/* Handle */}
          <div className="pt-3 pb-1">
            <div className="w-10 h-1 bg-secondary rounded-full mx-auto" />
          </div>

          <div className="px-5 py-3 flex items-center justify-between border-b border-border shrink-0">
            <DialogTitle className="font-display text-lg font-bold text-foreground flex items-center gap-2">
              Friends
              <span className="text-primary text-base">({friendsCount})</span>
            </DialogTitle>
            <button
              type="button"
              onClick={() => {
                setFriendsListOpen(false);
                setTimeout(() => setAddFriendOpen(true), 150);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-primary hover:bg-primary/85 text-primary-foreground text-[11px] font-bold transition-all active:scale-95 shadow-sm "
            >
              <UserPlus className="w-3.5 h-3.5" />
              Add
            </button>
          </div>

          <div className="overflow-y-auto flex-1 min-h-[150px] bg-secondary">
            {friendsQuery.isLoading ? (
              <div className="p-5 space-y-3">
                {[0, 1].map((i) => (
                  <div key={i} className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full skeleton-shimmer bg-secondary" />
                    <div className="flex-1 space-y-1.5">
                      <div className="h-3.5 w-1/2 rounded skeleton-shimmer bg-secondary" />
                      <div className="h-2.5 w-1/3 rounded skeleton-shimmer bg-secondary" />
                    </div>
                  </div>
                ))}
              </div>
            ) : friends.length === 0 ? (
              <div className="py-12 text-center px-4">
                <Users className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
                <p className="text-sm font-semibold text-muted-foreground">No friends yet</p>
                <p className="text-xs text-muted-foreground mt-1">
                  Add people to connect and invite them to groups easily.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setFriendsListOpen(false);
                    setTimeout(() => setAddFriendOpen(true), 150);
                  }}
                  className="mt-4 inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-primary hover:bg-primary/85 text-primary-foreground text-xs font-bold transition-all active:scale-95 shadow-md "
                >
                  <UserPlus className="w-3.5 h-3.5" /> Find Friends
                </button>
              </div>
            ) : (
              <div className="divide-y divide-border">
                {friends.map((friend) => {
                  const p = friend.profile;
                  const name = p?.full_name?.trim() || p?.username?.replace(/^@/, "") || "Friend";
                  const initials = getInitials(name, "");
                  const uname = p?.username ? `@${p.username.replace(/^@/, "")}` : "";
                  return (
                    <div
                      key={friend.id}
                      className="flex items-center gap-3 p-3.5 group hover:bg-card transition-colors"
                    >
                      <Avatar className="h-10 w-10 shrink-0 shadow-sm border border-border">
                        <AvatarImage src={p?.avatar_url || undefined} alt={name} />
                        <AvatarFallback className="bg-primary/10 text-primary font-bold text-sm">
                          {initials}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-foreground truncate">{name}</p>
                        {uname && (
                          <p className="text-[11px] text-muted-foreground font-medium">{uname}</p>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={removeFriendMutation.isPending}
                        onClick={() => removeFriendMutation.mutate(friend.friend_id)}
                        className="px-3 py-1.5 rounded-xl bg-secondary hover:bg-destructive/10 text-muted-foreground hover:text-destructive text-xs font-semibold flex items-center gap-1 transition-all active:scale-95 shrink-0"
                        title="Remove friend"
                      >
                        <UserMinus className="w-3.5 h-3.5" />
                        <span>Remove</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* GROUPS List Modal */}
      <Dialog open={groupsListOpen} onOpenChange={setGroupsListOpen}>
        <DialogContent className="p-0 gap-0 max-w-sm rounded-3xl overflow-hidden border-border bg-card max-h-[85vh] flex flex-col">
          {/* Handle */}
          <div className="pt-3 pb-1">
            <div className="w-10 h-1 bg-secondary rounded-full mx-auto" />
          </div>

          <div className="px-5 py-3 flex items-center justify-between border-b border-border shrink-0">
            <DialogTitle className="font-display text-lg font-bold text-foreground flex items-center gap-2">
              My Groups
              <span className="text-primary text-base">({groupsCount})</span>
            </DialogTitle>
            <Link
              to="/app"
              onClick={() => setGroupsListOpen(false)}
              className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-primary hover:bg-primary/85 text-primary-foreground text-[11px] font-bold transition-all active:scale-95 shadow-sm "
            >
              <Plus className="w-3.5 h-3.5" />
              New
            </Link>
          </div>

          <div className="overflow-y-auto flex-1 min-h-[150px] bg-secondary">
            {groupsQuery.isLoading ? (
              <div className="p-5 space-y-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-2xl skeleton-shimmer bg-secondary" />
                    <div className="flex-1 space-y-1.5">
                      <div className="h-3.5 w-1/2 rounded skeleton-shimmer bg-secondary" />
                      <div className="h-2.5 w-1/3 rounded skeleton-shimmer bg-secondary" />
                    </div>
                  </div>
                ))}
              </div>
            ) : (groupsQuery.data ?? []).length === 0 ? (
              <div className="py-12 text-center px-4">
                <Users className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
                <p className="text-sm font-semibold text-muted-foreground">No groups yet</p>
                <p className="text-xs text-muted-foreground mt-1">
                  You are not connected to any groups yet.
                </p>
                <Link
                  to="/app"
                  onClick={() => setGroupsListOpen(false)}
                  className="mt-4 inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-primary hover:bg-primary/85 text-primary-foreground text-xs font-bold transition-all active:scale-95 shadow-md "
                >
                  <Plus className="w-3.5 h-3.5" /> Create or Join Group
                </Link>
              </div>
            ) : (
              <div className="divide-y divide-border">
                {(groupsQuery.data ?? []).map((grp) => {
                  const isCreator = grp.created_by === userId;
                  const initials = grp.name.slice(0, 2).toUpperCase();
                  return (
                    <Link
                      key={grp.id}
                      to="/app/group/$groupId"
                      params={{ groupId: grp.id }}
                      onClick={() => setGroupsListOpen(false)}
                      className="flex items-center gap-3 p-3.5 group hover:bg-card transition-colors"
                    >
                      <Avatar className="h-11 w-11 rounded-2xl shrink-0 shadow-sm border border-border">
                        <AvatarImage
                          src={grp.avatar_url || defaultGroupAvatar(grp.id)}
                          alt={grp.name}
                          className="object-cover rounded-2xl"
                        />
                        <AvatarFallback className=" bg-primary text-primary-foreground font-bold text-xs rounded-2xl">
                          {initials}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <p className="text-sm font-bold text-foreground truncate group-hover:text-primary transition-colors">
                            {grp.name}
                          </p>
                          {isCreator && (
                            <span className="text-[10px] font-bold text-primary bg-primary/10 px-1.5 py-0.2 rounded-md">
                              Admin
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-muted-foreground font-medium mt-0.5">
                          Created{" "}
                          {new Date(grp.created_at).toLocaleDateString("en-IN", {
                            month: "short",
                            day: "numeric",
                            year: "numeric",
                          })}
                        </p>
                      </div>
                      <ChevronRight className="w-4 h-4 text-muted-foreground group-hover:text-primary group-hover:translate-x-0.5 transition-all shrink-0" />
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Payment Details */}
      <div className="space-y-2">
        <h3 className="px-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">
          Payment Details
        </h3>
        <div className="apple-inset-group">
          <div className="flex items-center gap-3 p-4 bg-transparent">
            <div className="w-9 h-9 rounded-xl bg-secondary text-muted-foreground flex items-center justify-center shrink-0">
              <CreditCard className="w-4 h-4 stroke-[2.2]" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-muted-foreground">UPI ID</p>
              <p className="text-xs font-bold text-foreground truncate">
                {profile.upi_id || "Not configured"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 p-4 bg-transparent">
            <div className="w-9 h-9 rounded-xl bg-secondary text-muted-foreground flex items-center justify-center shrink-0">
              <Mail className="w-4 h-4 stroke-[2.2]" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-muted-foreground">Email</p>
              <p className="text-xs font-bold text-foreground truncate">{profileEmail}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Account Actions */}
      <div className="space-y-2">
        <h3 className="px-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">
          Account
        </h3>
        <div className="apple-inset-group">
          <button
            type="button"
            className="flex w-full items-center justify-between p-3.5 text-left transition-colors hover:bg-secondary active:scale-[0.99] group"
            onClick={() => setProfileDialogOpen(true)}
          >
            <div className="flex items-center gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <UserPen className="h-4 w-4" />
              </div>
              <span className="font-semibold text-sm text-foreground">Edit Profile</span>
            </div>
            <ChevronRight className="h-4 w-4 text-muted-foreground transition-transform duration-200 group-hover:translate-x-0.5" />
          </button>
          <button
            type="button"
            className="flex w-full items-center justify-between p-3.5 text-left transition-colors hover:bg-secondary active:scale-[0.99] group"
            onClick={() => setPasswordDialogOpen(true)}
          >
            <div className="flex items-center gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-secondary text-muted-foreground">
                <Lock className="h-4 w-4" />
              </div>
              <span className="font-semibold text-sm text-foreground">Change Password</span>
            </div>
            <ChevronRight className="h-4 w-4 text-muted-foreground transition-transform duration-200 group-hover:translate-x-0.5" />
          </button>
          <div className="flex items-center justify-between p-3.5">
            <div className="flex items-center gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-secondary text-muted-foreground">
                <Info className="h-4 w-4" />
              </div>
              <span className="font-semibold text-sm text-foreground">App Version</span>
            </div>
            <span className="text-xs font-semibold text-muted-foreground bg-secondary px-2.5 py-0.5 rounded-full">
              {__APP_VERSION__}
            </span>
          </div>
        </div>
      </div>

      {/* Sign Out Button */}
      <div className="pt-2 pb-4">
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <button
              type="button"
              className="w-full h-12 rounded-2xl border border-destructive/20 bg-destructive/10 hover:bg-destructive/20 text-destructive font-bold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
            >
              <LogOut className="h-4 w-4" /> Sign Out
            </button>
          </AlertDialogTrigger>
          <AlertDialogContent className="rounded-3xl border-border">
            <AlertDialogHeader>
              <AlertDialogTitle className="font-display font-bold text-foreground">
                Sign Out?
              </AlertDialogTitle>
              <AlertDialogDescription className="text-muted-foreground">
                Are you sure you want to sign out of Splity?
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={isSigningOut} className="rounded-xl font-semibold">
                Cancel
              </AlertDialogCancel>
              <AlertDialogAction
                className="rounded-xl font-semibold bg-destructive hover:bg-destructive/90 text-destructive-foreground"
                disabled={isSigningOut}
                onClick={async (e) => {
                  e.preventDefault();
                  setIsSigningOut(true);
                  await signOut();
                  navigate({ to: "/auth" });
                }}
              >
                {isSigningOut ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Sign Out
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>

      <ChangePasswordDialog open={passwordDialogOpen} onOpenChange={setPasswordDialogOpen} />

      {/* Edit Profile Dialog */}
      <Dialog open={profileDialogOpen} onOpenChange={setProfileDialogOpen}>
        <DialogContent className="max-w-md rounded-3xl overflow-hidden border-border p-0 gap-0">
          <DialogHeader className="px-6 py-4 border-b border-border shrink-0">
            <DialogTitle className="font-display font-bold text-lg text-foreground">
              Edit Profile
            </DialogTitle>
          </DialogHeader>
          <div className="p-6 flex-1 overflow-y-auto max-h-[80vh]">
            <ProfileForm
              userId={userId}
              email={profileEmail}
              existing={profile}
              showAvatar
              showEmailField
              hideSignedInText
              submitLabel="Save Changes"
              onCancel={() => setProfileDialogOpen(false)}
              onDone={() => {
                queryClient.invalidateQueries({ queryKey: ["profile", userId] });
                setProfileDialogOpen(false);
              }}
            />
          </div>
        </DialogContent>
      </Dialog>

      {/* Add Friend Dialog */}
      <AddFriendModal
        open={addFriendOpen}
        onOpenChange={setAddFriendOpen}
        currentUserId={userId}
        onFriendRequestSent={() => {
          queryClient.invalidateQueries({ queryKey: ["friends", userId] });
        }}
      />
    </div>
  );
}
