import { getCleanErrorMessage, getInitials } from "@/lib/utils";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { formatCurrency } from "@/lib/debt";
import {
  cleanExpenseDescription,
  matchParticipantNames,
  parseLocalExpenseDrafts,
} from "@/lib/groq-tools";
import {
  addExpense,
  getCleanMemberName,
  getGroupMembers,
  getProfilesByIds,
  parseExpenseDescription,
  updateExpense,
} from "@/lib/api";
import type { Expense, ExpenseSplit } from "@/lib/app-types";
import { getWarmCache, setCachedData } from "@/lib/offline-db";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog";

type Member = { id: string; name: string; avatar_url?: string | null };

export type ExpenseItem = {
  id: string;
  description: string;
  amount: string;
  paidBy: string;
  splitMode: "equal" | "amount" | "percentage";
  participants: string[];
  customAmounts: Record<string, string>;
  customNotes: Record<string, string>;
  customPercentages: Record<string, string>;
  isSplitOpen: boolean;
};

function createDefaultExpenseItem(defaultUserId: string, allMemberIds: string[]): ExpenseItem {
  return {
    id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    description: "",
    amount: "",
    paidBy: defaultUserId,
    splitMode: "equal",
    participants: [...allMemberIds],
    customAmounts: {},
    customNotes: {},
    customPercentages: {},
    isSplitOpen: false,
  };
}

export function AddExpenseDialog({
  userId,
  groupId: fixedGroupId,
  members: fixedMembers,
  groups,
  trigger,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  mode = "add",
  initialExpense,
  initialSplits,
  initialDraft,
}: {
  userId: string;
  groupId?: string;
  members?: Member[];
  groups?: { id: string; name: string }[];
  trigger?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  mode?: "add" | "edit";
  initialExpense?: Expense;
  initialSplits?: ExpenseSplit[];
  initialDraft?: {
    description?: string;
    amount?: string;
    groupId?: string;
    splitMode?: "equal" | "amount" | "percentage";
    participants?: string[];
  };
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const setOpen = controlledOnOpenChange ?? setInternalOpen;

  const [selectedGroupId, setSelectedGroupId] = useState(fixedGroupId ?? groups?.[0]?.id ?? "");
  const [items, setItems] = useState<ExpenseItem[]>([]);
  const [quickText, setQuickText] = useState("");
  const [quickFilling, setQuickFilling] = useState(false);
  const [quickStatus, setQuickStatus] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const activeGroupId = fixedGroupId ?? initialExpense?.group_id ?? selectedGroupId;
  const needsGroupPicker = !!groups && !fixedGroupId && mode !== "edit";

  const membersQuery = useQuery({
    queryKey: ["group-members", activeGroupId],
    queryFn: () => getGroupMembers(activeGroupId),
    enabled: open && !!activeGroupId && !fixedMembers,
  });

  const memberIds = useMemo(() => {
    if (fixedMembers) return fixedMembers.map((m) => m.id);
    return (membersQuery.data ?? []).filter((m) => m.status === "accepted").map((m) => m.user_id);
  }, [fixedMembers, membersQuery.data]);

  const sortedMemberIds = memberIds;
  try {
    sortedMemberIds.sort();
  } catch (e) {
    console.error("CRASH STACK memberIds:", e instanceof Error ? e.stack : e);
  }

  const profilesQuery = useQuery({
    queryKey: ["profiles", sortedMemberIds.join(",")],
    queryFn: () => getProfilesByIds(memberIds),
    enabled: open && memberIds.length > 0 && !fixedMembers,
  });

  const members: Member[] = useMemo(() => {
    if (fixedMembers) {
      return fixedMembers.map((m) => ({
        id: m.id,
        name: getCleanMemberName(m.name),
        avatar_url: m.avatar_url || null,
      }));
    }
    const pmap = new Map((profilesQuery.data ?? []).map((p) => [p.id, p]));
    return (membersQuery.data ?? [])
      .filter((m) => m.status === "accepted")
      .map((m) => {
        const p = pmap.get(m.user_id);
        let displayName = "Member";
        if (p) {
          if (p.full_name?.trim()) displayName = p.full_name.trim();
          else if (p.username?.trim()) displayName = p.username.trim().replace(/^@/, "");
        }

        return {
          id: m.user_id,
          name: m.user_id === userId ? "You" : displayName,
          avatar_url: p?.avatar_url || null,
        };
      });
  }, [fixedMembers, membersQuery.data, profilesQuery.data, userId]);

  const currentUser: Member = useMemo(() => {
    return (
      members.find((m) => m.id === userId) || {
        id: userId,
        name: "You",
        avatar_url: null,
      }
    );
  }, [members, userId]);

  useEffect(() => {
    if (!open) return;
    if (mode === "edit" && initialExpense) {
      const { cleanDescription, splitNotes } = parseExpenseDescription(initialExpense.description);
      const amounts: Record<string, string> = {};
      const notes: Record<string, string> = {};
      let isEqual = true;
      let participantIds = members.map((m) => m.id);

      if (initialSplits && initialSplits.length > 0) {
        participantIds = initialSplits.map((s) => s.user_id);
        const exactEqual = initialExpense.amount / initialSplits.length;
        initialSplits.forEach((s) => {
          amounts[s.user_id] = s.amount_owed.toString();
          if (Math.abs(s.amount_owed - exactEqual) > 0.02) {
            isEqual = false;
          }
          if (s.note || splitNotes[s.user_id]) {
            notes[s.user_id] = s.note || splitNotes[s.user_id] || "";
          }
        });
      }

      setItems([
        {
          id: initialExpense.id,
          description: cleanDescription,
          amount: initialExpense.amount.toString(),
          paidBy: initialExpense.created_by || userId,
          splitMode: isEqual ? "equal" : "amount",
          participants: participantIds,
          customAmounts: amounts,
          customNotes: notes,
          customPercentages: {},
          isSplitOpen: !isEqual,
        },
      ]);
    } else {
      setItems((prev) => {
        if (prev.length === 0) {
          const base = createDefaultExpenseItem(
            userId,
            members.map((m) => m.id),
          );
          if (initialDraft) {
            return [
              {
                ...base,
                description: initialDraft.description ?? base.description,
                amount: initialDraft.amount ?? base.amount,
                splitMode: initialDraft.splitMode ?? base.splitMode,
                participants:
                  initialDraft.participants && initialDraft.participants.length > 0
                    ? initialDraft.participants
                    : base.participants,
              },
            ];
          }
          return [base];
        }
        return prev.map((item) => ({
          ...item,
          participants: item.participants.length > 0 ? item.participants : members.map((m) => m.id),
        }));
      });
    }
  }, [open, members, mode, initialExpense, initialSplits, initialDraft, userId]);

  useEffect(() => {
    if (!open) {
      setQuickText("");
      setQuickStatus(null);
      if (mode !== "edit") setItems([]);
    }
  }, [open, mode]);

  const handleQuickFill = async () => {
    const raw = quickText.trim();
    if (!raw || quickFilling) return;
    setQuickFilling(true);
    setQuickStatus(null);
    try {
      const memberNames = members.map((m) => m.name);
      const allMemberIds = members.map((m) => m.id);
      const drafts = parseLocalExpenseDrafts(raw, groups ?? [], memberNames);
      const matchIds = (names: string[], hasExplicitParticipants: boolean) => {
        if (!hasExplicitParticipants) return [...allMemberIds];
        const matchedNames = matchParticipantNames(names, memberNames);
        return members
          .filter((member) => matchedNames.includes(member.name))
          .map((member) => member.id)
          .filter((id, index, ids) => ids.indexOf(id) === index);
      };

      // Multi-item one-line batch: populate separate reviewable cards immediately.
      if (drafts.length > 1) {
        if (drafts[0].groupId && needsGroupPicker) {
          setSelectedGroupId(drafts[0].groupId);
        }
        const nextItems: ExpenseItem[] = drafts.map((d) => ({
          ...createDefaultExpenseItem(userId, allMemberIds),
          description: d.description,
          amount: d.amount,
          splitMode: d.splitMode,
          participants: matchIds(d.matchedParticipantNames, d.hasExplicitParticipants),
        }));
        const draftTotal = nextItems.reduce((sum, it) => sum + (Number(it.amount) || 0), 0);
        setItems(nextItems);
        const msg = `Filled ${nextItems.length} drafts below (${formatCurrency(draftTotal)}) — review & click "Add ${nextItems.length} expenses" at the bottom to save.`;
        setQuickStatus(msg);
        toast.success(`${nextItems.length} drafts filled — review before saving`);
        return;
      }

      const local = drafts[0];
      if (!local) return;
      if (local.groupId && needsGroupPicker) {
        setSelectedGroupId(local.groupId);
      }

      let description = local.description;
      let amount = local.amount;
      let sourceLabel = "Filled locally";
      let fallbackReason: string | null = null;
      let aiParticipantNames: string[] = [];

      try {
        const statusRes = await fetch("/api/groq");
        const status = (await statusRes.json().catch(() => ({}))) as {
          configured?: boolean;
          error?: string;
          setupHint?: string;
        };
        if (!statusRes.ok) {
          fallbackReason = status.error || `status endpoint returned HTTP ${statusRes.status}`;
        } else if (!status.configured) {
          fallbackReason = status.error || status.setupHint || "GROQ_API_KEY is not configured";
        } else {
          const res = await fetch("/api/groq", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              intent: "parse_expense_draft",
              text: raw,
              context: {
                totalOwe: 0,
                totalOwed: 0,
                groups: groups ?? [],
                balances: [],
                expenses: [],
                members: members.map((member) => ({ id: member.id, name: member.name })),
              },
            }),
          });
          const data = (await res.json()) as {
            error?: string;
            toolsUsed?: {
              name: string;
              result?: {
                description?: string;
                amount?: number;
                groupId?: string | null;
                participantNames?: string[];
              };
            }[];
          };
          if (!res.ok || data.error) {
            fallbackReason = data.error || `AI service returned HTTP ${res.status}`;
          } else {
            const draft = data.toolsUsed?.find((t) => t.name === "parse_expense_draft")?.result;
            if (!draft) {
              fallbackReason = "AI did not return an expense draft";
            } else {
              if (draft.description) {
                const cleanedDescription = cleanExpenseDescription(
                  draft.description,
                  local.matchedParticipantNames,
                );
                description = cleanedDescription
                  ? cleanedDescription.charAt(0).toUpperCase() + cleanedDescription.slice(1)
                  : local.description;
              }
              if (Array.isArray(draft.participantNames)) {
                aiParticipantNames = matchParticipantNames(draft.participantNames, memberNames);
              }
              if (draft.amount && Number(draft.amount) > 0) amount = String(draft.amount);
              if (draft.groupId && needsGroupPicker) setSelectedGroupId(draft.groupId);
              sourceLabel = "Filled by AI";
            }
          }
        }
      } catch (error) {
        fallbackReason = getCleanErrorMessage(error);
      }

      const participantNames =
        aiParticipantNames.length > 0 ? aiParticipantNames : local.matchedParticipantNames;
      const nextParticipants = matchIds(
        participantNames,
        local.hasExplicitParticipants || aiParticipantNames.length > 0,
      );
      setItems((prev) => {
        const first = prev[0] ?? createDefaultExpenseItem(userId, allMemberIds);
        const updated: ExpenseItem = {
          ...first,
          description: description || first.description,
          amount: amount || first.amount,
          participants: nextParticipants,
        };
        return prev.length <= 1 ? [updated] : [updated, ...prev.slice(1)];
      });
      const amtNum = Number(amount) || 0;
      const saveLabel = items.length > 1 ? `Add ${items.length} expenses` : "Add expense";
      const fallbackNote = fallbackReason ? ` AI fallback reason: ${fallbackReason}.` : "";
      setQuickStatus(
        `${sourceLabel} into Expense #1${amtNum > 0 ? ` (${formatCurrency(amtNum)})` : ""} — review & click "${saveLabel}" at the bottom to save.${fallbackNote}`,
      );
      if (fallbackReason) {
        toast.warning(`Filled locally — ${fallbackReason}`);
      } else {
        toast.success(`${sourceLabel} — review and confirm before saving`);
      }
    } finally {
      setQuickFilling(false);
    }
  };

  useEffect(() => {
    if (open && groups?.[0] && !fixedGroupId && mode !== "edit") {
      setSelectedGroupId(groups[0].id);
    }
  }, [open, groups, fixedGroupId, mode]);

  const resetForm = () => {
    setItems([
      createDefaultExpenseItem(
        userId,
        members.map((m) => m.id),
      ),
    ]);
  };

  const handleAddItem = () => {
    setItems((prev) => [
      ...prev,
      createDefaultExpenseItem(
        userId,
        members.map((m) => m.id),
      ),
    ]);
  };

  const handleDuplicateItem = (index: number) => {
    setItems((prev) => {
      const source = prev[index];
      if (!source) return prev;
      const clone: ExpenseItem = {
        ...source,
        id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        participants: [...source.participants],
        customAmounts: { ...source.customAmounts },
        customNotes: { ...source.customNotes },
        customPercentages: { ...source.customPercentages },
      };
      return [...prev.slice(0, index + 1), clone, ...prev.slice(index + 1)];
    });
  };

  const handleApplyFirstSplitToAll = () => {
    setItems((prev) => {
      if (prev.length < 2) return prev;
      const first = prev[0];
      return prev.map((item, i) =>
        i === 0
          ? item
          : {
              ...item,
              splitMode: first.splitMode,
              participants: [...first.participants],
              ...(first.splitMode === "percentage"
                ? { customPercentages: { ...first.customPercentages } }
                : {}),
            },
      );
    });
    toast.success("Applied Expense #1 split to all rows");
  };

  const handleRemoveItem = (index: number) => {
    setItems((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== index)));
  };

  const updateItem = (
    index: number,
    updater: Partial<ExpenseItem> | ((prev: ExpenseItem) => ExpenseItem),
  ) => {
    setItems((prev) => {
      const next = [...prev];
      if (typeof updater === "function") {
        next[index] = updater(next[index]);
      } else {
        next[index] = { ...next[index], ...updater };
      }
      return next;
    });
  };

  const handleSetSplitMode = (index: number, nextMode: "equal" | "amount" | "percentage") => {
    updateItem(index, (item) => {
      const total = Number(item.amount) || 0;
      const nextCustomAmounts = { ...item.customAmounts };
      const nextCustomPercentages = { ...item.customPercentages };

      if (nextMode === "amount" && item.participants.length > 0) {
        const defaultShare = total > 0 ? (total / item.participants.length).toFixed(2) : "";
        item.participants.forEach((pid) => {
          if (!nextCustomAmounts[pid]) nextCustomAmounts[pid] = defaultShare;
        });
      } else if (nextMode === "percentage" && item.participants.length > 0) {
        const defaultPct = (100 / item.participants.length).toFixed(1);
        item.participants.forEach((pid) => {
          if (!nextCustomPercentages[pid]) nextCustomPercentages[pid] = defaultPct;
        });
      }

      return {
        ...item,
        splitMode: nextMode,
        customAmounts: nextCustomAmounts,
        customPercentages: nextCustomPercentages,
      };
    });
  };

  const toggleParticipant = (itemIndex: number, memberId: string) => {
    updateItem(itemIndex, (item) => {
      const nextParts = item.participants.includes(memberId)
        ? item.participants.filter((x) => x !== memberId)
        : [...item.participants, memberId];
      return {
        ...item,
        participants: nextParts,
      };
    });
  };

  const toggleAllParticipants = (itemIndex: number) => {
    updateItem(itemIndex, (item) => {
      const allSelected = members.length > 0 && item.participants.length === members.length;
      return {
        ...item,
        participants: allSelected ? [] : members.map((m) => m.id),
      };
    });
  };

  const grandTotal = useMemo(() => {
    return items.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
  }, [items]);

  const mutation = useMutation({
    mutationFn: async () => {
      if (!activeGroupId) throw new Error("Select a group.");
      if (items.length === 0) throw new Error("Please add at least one expense.");

      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const prefix = items.length > 1 ? `Expense #${i + 1}: ` : "";
        const total = Number(item.amount);

        if (!item.description.trim()) {
          throw new Error(`${prefix}Please enter a description.`);
        }
        if (!(total > 0)) {
          throw new Error(`${prefix}Please enter a valid amount.`);
        }
        if (item.participants.length === 0) {
          throw new Error(`${prefix}Select at least one person to split with.`);
        }

        if (item.splitMode === "amount") {
          let sum = 0;
          item.participants.forEach((uid) => {
            sum += Number(item.customAmounts[uid]) || 0;
          });
          if (Math.abs(sum - total) > 0.02) {
            throw new Error(
              `${prefix}Allocated amounts (₹${sum.toFixed(2)}) must equal total (₹${total.toFixed(2)}).`,
            );
          }
        } else if (item.splitMode === "percentage") {
          let totalPct = 0;
          item.participants.forEach((uid) => {
            totalPct += Number(item.customPercentages[uid]) || 0;
          });
          if (Math.abs(totalPct - 100) > 0.05) {
            throw new Error(`${prefix}Total percentage (${totalPct.toFixed(1)}%) must equal 100%.`);
          }
        }
      }

      if (mode === "edit" && initialExpense) {
        const item = items[0];
        const total = Number(item.amount);
        const splits = calculateSplits(item, total);
        const updated = await updateExpense({
          expenseId: initialExpense.id,
          userId,
          description: item.description.trim(),
          amount: total,
          splits,
        });
        return [updated];
      } else {
        const added: Expense[] = [];
        for (const item of items) {
          const total = Number(item.amount);
          const splits = calculateSplits(item, total);
          const expense = await addExpense({
            groupId: activeGroupId,
            createdBy: userId,
            description: item.description.trim(),
            amount: total,
            splits,
          });
          added.push(expense);
        }
        return added;
      }
    },
    onSuccess: (expenses) => {
      const key = ["my-expenses", userId] as const;
      const cacheKey = `all_my_expenses:${userId}`;
      const merge = (previous: Expense[]) => {
        const ids = new Set(expenses.map((expense) => expense.id));
        return [...expenses, ...previous.filter((expense) => !ids.has(expense.id))]
          .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
          .slice(0, 100);
      };
      const previous =
        queryClient.getQueryData<Expense[]>(key) ?? getWarmCache<Expense[]>(cacheKey);
      if (previous || !navigator.onLine) {
        const next = merge(previous ?? []);
        queryClient.setQueryData(key, next);
        if (!navigator.onLine) void setCachedData(cacheKey, next);
      }
      void queryClient.invalidateQueries({ queryKey: key });
      const msg =
        mode === "edit"
          ? "Expense updated!"
          : items.length > 1
            ? `${items.length} expenses added!`
            : "Expense added!";
      toast.success(msg);
      queryClient.invalidateQueries({
        queryKey: ["group-expenses", activeGroupId],
      });
      queryClient.invalidateQueries({
        queryKey: ["group-splits", activeGroupId],
      });
      queryClient.invalidateQueries({ queryKey: ["all-group-splits", userId] });
      queryClient.invalidateQueries({ queryKey: ["settle", userId] });
      setOpen(false);
      resetForm();
    },
    onError: (e: Error) => toast.error(getCleanErrorMessage(e)),
  });

  const isLoadingMembers = !fixedMembers && !!activeGroupId && membersQuery.isLoading;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) resetForm();
      }}
    >
      {trigger ? <DialogTrigger asChild>{trigger}</DialogTrigger> : null}
      <DialogContent
        className={`p-0 gap-0 rounded-3xl overflow-hidden border-border shadow-2xl transition-all duration-200 ${
          items.length > 1 ? "max-w-3xl" : "max-w-md"
        }`}
      >
        {/* Same Row Header: Title + Add More Button + Close (X) Button */}
        <div className="px-4 py-3 sm:px-6 sm:py-3.5 border-b border-border shrink-0 flex items-center justify-between gap-2 bg-card">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <h2 className="min-w-0 flex-1 truncate font-display text-base font-bold text-foreground sm:text-lg">
              {mode === "edit" ? "Edit Expense" : "Add an Expense"}
            </h2>
            {items.length > 1 && (
              <span className="text-[10px] sm:text-[11px] font-bold px-2 py-0.5 rounded-full bg-primary/15 text-primary border border-primary/25 shrink-0 whitespace-nowrap tabular-nums">
                {items.length} • {formatCurrency(grandTotal)}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {mode !== "edit" && (
              <button
                type="button"
                onClick={handleAddItem}
                className="inline-flex h-10 items-center gap-1 rounded-full bg-primary px-3 text-xs font-bold text-primary-foreground transition-all shadow-xs cursor-pointer active:scale-95 shrink-0 hover:bg-primary/90"
              >
                <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                <span className="whitespace-nowrap">Add More</span>
              </button>
            )}

            <DialogClose
              aria-label="Close"
              className="flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-full border border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors cursor-pointer focus:outline-hidden shadow-2xs shrink-0"
            >
              <X className="h-3.5 w-3.5 sm:h-4 sm:w-4 stroke-[2.5]" />
              <span className="sr-only">Close</span>
            </DialogClose>
          </div>
        </div>

        <form
          className="p-3.5 sm:p-5 flex-1 overflow-y-auto max-h-[82vh] space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            mutation.mutate();
          }}
        >
          {mode !== "edit" && (
            <div className="space-y-1.5 rounded-2xl border border-primary/20 bg-primary/10 p-2.5">
              <label
                htmlFor="quick-add-expense"
                className="flex items-center gap-1.5 text-[11px] font-semibold text-primary"
              >
                <Sparkles className="h-3.5 w-3.5" /> Quick fill (AI / smart parser)
              </label>
              <div className="flex items-center gap-1.5">
                <Input
                  id="quick-add-expense"
                  value={quickText}
                  onChange={(e) => {
                    setQuickText(e.target.value);
                    if (quickStatus) setQuickStatus(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleQuickFill();
                    }
                  }}
                  placeholder='e.g. "Cab 1200 (Alex); Hotel 4800 (Alex, Priya)"'
                  className="h-8 rounded-xl border-border bg-background/80 text-xs"
                />
                <Button
                  type="button"
                  size="sm"
                  disabled={!quickText.trim() || quickFilling}
                  onClick={() => void handleQuickFill()}
                  className="h-8 shrink-0 rounded-xl px-3 text-xs font-bold"
                >
                  {quickFilling ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Fill"}
                </Button>
              </div>
              {quickStatus && (
                <p className="flex items-start gap-1.5 px-0.5 text-[11px] font-medium text-primary leading-snug">
                  <Check className="mt-0.5 h-3 w-3 shrink-0 stroke-[3]" />
                  <span>{quickStatus}</span>
                </p>
              )}
            </div>
          )}

          {needsGroupPicker && (
            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted-foreground">Group</label>
              <select
                value={selectedGroupId}
                onChange={(e) => setSelectedGroupId(e.target.value)}
                className="flex h-9 w-full rounded-xl border border-border bg-card px-3 py-1.5 text-sm text-foreground outline-none"
                required
              >
                {groups!.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {isLoadingMembers ? (
            <div className="flex justify-center py-6">
              <Loader2 className="h-6 w-6 animate-spin text-primary" />
            </div>
          ) : members.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">
              No members in this group yet.
            </p>
          ) : (
            <div className="space-y-2.5">
              {items.length > 1 && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-xs">
                  <span className="text-muted-foreground">
                    {items.length} expenses in this batch · total{" "}
                    <span className="font-semibold text-foreground tabular-nums">
                      {formatCurrency(grandTotal)}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={handleApplyFirstSplitToAll}
                    className="inline-flex h-7 items-center rounded-full border border-primary/25 bg-primary/10 px-2.5 text-[11px] font-semibold text-primary hover:bg-primary/15 transition-colors cursor-pointer"
                  >
                    Apply #1 split to all
                  </button>
                </div>
              )}
              <div
                className={items.length > 1 ? "grid grid-cols-1 md:grid-cols-2 gap-3" : "space-y-3"}
              >
                {items.map((item, index) => {
                  const totalAmount = Number(item.amount) || 0;
                  const allocatedAmountSum = item.participants.reduce(
                    (sum, pid) => sum + (Number(item.customAmounts[pid]) || 0),
                    0,
                  );
                  const amountRemaining =
                    Math.round((totalAmount - allocatedAmountSum) * 100) / 100;

                  const allocatedPercentageSum = item.participants.reduce(
                    (sum, pid) => sum + (Number(item.customPercentages[pid]) || 0),
                    0,
                  );
                  const percentageRemaining = Math.round((100 - allocatedPercentageSum) * 10) / 10;

                  const allSelected =
                    members.length > 0 && item.participants.length === members.length;

                  const isTrailingOddCard =
                    items.length >= 3 && items.length % 2 === 1 && index === items.length - 1;

                  return (
                    <div
                      key={item.id}
                      className={`min-w-0 space-y-2.5 transition-all ${
                        items.length > 1
                          ? `p-3.5 rounded-2xl border border-border bg-secondary/70${isTrailingOddCard ? " md:col-span-2" : ""}`
                          : ""
                      }`}
                    >
                      {items.length > 1 && (
                        <div className="flex items-center justify-between pb-1.5 border-b border-border">
                          <span className="text-xs font-bold text-foreground">
                            Expense #{index + 1}
                          </span>
                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => handleDuplicateItem(index)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-card hover:text-foreground transition-colors cursor-pointer"
                              title="Duplicate expense"
                              aria-label={`Duplicate expense ${index + 1}`}
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveItem(index)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-colors cursor-pointer"
                              title="Remove expense"
                              aria-label={`Remove expense ${index + 1}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Description */}
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-muted-foreground">
                          Description
                        </label>
                        <Input
                          value={item.description}
                          onChange={(e) => updateItem(index, { description: e.target.value })}
                          placeholder="Dinner, cab, groceries..."
                          required
                          className="rounded-xl border-border bg-card h-9 text-sm"
                        />
                      </div>

                      {/* Row: Side-by-Side 2 Columns (Amount + Paid by) */}
                      <div className="grid grid-cols-2 gap-2">
                        {/* Column 1: Amount */}
                        <div className="space-y-1 min-w-0">
                          <label className="text-xs font-semibold text-muted-foreground truncate block">
                            Amount (₹)
                          </label>
                          <Input
                            type="number"
                            inputMode="decimal"
                            step="0.01"
                            min="0"
                            value={item.amount}
                            onChange={(e) => updateItem(index, { amount: e.target.value })}
                            placeholder="0.00"
                            required
                            className="rounded-xl border-border bg-card text-sm font-bold h-9"
                          />
                        </div>

                        {/* Column 2: Paid by (Fixed to logged-in user only) */}
                        <div className="space-y-1 min-w-0">
                          <label className="text-xs font-semibold text-muted-foreground truncate block">
                            Paid by
                          </label>
                          <div
                            className="flex h-9 w-full items-center gap-2 rounded-xl border border-border bg-secondary px-2.5 py-1.5 text-xs font-semibold text-foreground select-none shadow-2xs"
                            title="Paid by you"
                          >
                            <Avatar className="w-5 h-5 rounded-full shrink-0 shadow-2xs">
                              <AvatarImage
                                src={currentUser.avatar_url || undefined}
                                alt={currentUser.name}
                              />
                              <AvatarFallback className="bg-primary/10 text-primary font-bold text-[9px]">
                                {getInitials(currentUser.name, "U")}
                              </AvatarFallback>
                            </Avatar>
                            <span className="truncate">{currentUser.name}</span>
                          </div>
                        </div>
                      </div>

                      {/* Split Method Bar with Arrow Up/Down Toggle */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-semibold text-muted-foreground">
                            Split Method
                          </label>
                          <button
                            type="button"
                            onClick={() =>
                              updateItem(index, (prev) => ({
                                ...prev,
                                isSplitOpen: !prev.isSplitOpen,
                              }))
                            }
                            className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:text-primary cursor-pointer select-none"
                          >
                            <span>
                              {item.splitMode === "equal"
                                ? "Equal"
                                : item.splitMode === "amount"
                                  ? "Amount"
                                  : "Percentage"}
                            </span>
                            {item.isSplitOpen ? (
                              <ChevronUp className="w-3.5 h-3.5 stroke-[2.5]" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5 stroke-[2.5]" />
                            )}
                          </button>
                        </div>

                        {/* Collapsible Tabs: Only Equal, Amount, Percentage toggled by Arrow */}
                        {item.isSplitOpen && (
                          <div className="grid grid-cols-3 gap-1 rounded-2xl bg-secondary p-1 text-xs font-semibold animate-in fade-in-50 duration-150">
                            <button
                              type="button"
                              onClick={() => handleSetSplitMode(index, "equal")}
                              className={`rounded-xl py-1.5 px-2.5 transition-all duration-200 cursor-pointer ${
                                item.splitMode === "equal"
                                  ? "bg-primary text-primary-foreground shadow-xs font-bold"
                                  : "text-muted-foreground hover:text-foreground"
                              }`}
                            >
                              Equal
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSetSplitMode(index, "amount")}
                              className={`rounded-xl py-1.5 px-2.5 transition-all duration-200 cursor-pointer ${
                                item.splitMode === "amount"
                                  ? "bg-primary text-primary-foreground shadow-xs font-bold"
                                  : "text-muted-foreground hover:text-foreground"
                              }`}
                            >
                              Amount
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSetSplitMode(index, "percentage")}
                              className={`rounded-xl py-1.5 px-2.5 transition-all duration-200 cursor-pointer ${
                                item.splitMode === "percentage"
                                  ? "bg-primary text-primary-foreground shadow-xs font-bold"
                                  : "text-muted-foreground hover:text-foreground"
                              }`}
                            >
                              Percentage
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Persons/Members Split List — Always visible */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-semibold text-muted-foreground">
                            {item.splitMode === "equal"
                              ? "Split equally between"
                              : item.splitMode === "amount"
                                ? "Split by exact amount between"
                                : "Split by percentage between"}
                          </label>
                          <button
                            type="button"
                            onClick={() => toggleAllParticipants(index)}
                            className="text-xs font-bold text-primary hover:underline cursor-pointer"
                          >
                            {allSelected ? "Deselect all" : "Select all"}
                          </button>
                        </div>

                        <div className="max-h-48 space-y-1 overflow-y-auto rounded-xl border border-border bg-card p-2">
                          {members.map((m) => {
                            const isSelected = item.participants.includes(m.id);
                            return (
                              <label
                                key={m.id}
                                className="flex cursor-pointer items-center gap-2 text-xs sm:text-sm select-none font-medium text-foreground py-1 px-1.5 rounded-lg hover:bg-secondary transition-colors"
                              >
                                <input
                                  type="checkbox"
                                  className="sr-only"
                                  checked={isSelected}
                                  onChange={() => toggleParticipant(index, m.id)}
                                />
                                <div
                                  aria-hidden="true"
                                  className={`w-4 h-4 sm:w-[18px] sm:h-[18px] rounded-md flex items-center justify-center shrink-0 border transition-all duration-200 ${
                                    isSelected
                                      ? "bg-primary border-primary/25 text-primary-foreground"
                                      : "bg-transparent border-border text-transparent hover:border-slate-400"
                                  }`}
                                >
                                  <Check
                                    className={`w-3 h-3 sm:w-3.5 sm:h-3.5 stroke-[2.5] transition-transform duration-200 ${
                                      isSelected ? "scale-100 opacity-100" : "scale-75 opacity-0"
                                    }`}
                                  />
                                </div>
                                <Avatar className="w-5 h-5 sm:w-5.5 sm:h-5.5 rounded-full shrink-0 shadow-2xs">
                                  <AvatarImage src={m.avatar_url || undefined} alt={m.name} />
                                  <AvatarFallback className="bg-primary/10 text-primary font-bold text-[9px] sm:text-[10px]">
                                    {getInitials(m.name, "U")}
                                  </AvatarFallback>
                                </Avatar>
                                <span className="truncate">{m.name}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>

                      {/* Amount Mode Inputs when selected */}
                      {item.splitMode === "amount" && (
                        <div className="space-y-2 pt-1 transition-all duration-200">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-muted-foreground font-medium">
                              Member amounts & notes
                            </span>
                            <span
                              className={`font-semibold ${
                                Math.abs(amountRemaining) < 0.01
                                  ? "text-primary"
                                  : amountRemaining > 0
                                    ? "text-warning"
                                    : "text-destructive"
                              }`}
                            >
                              {Math.abs(amountRemaining) < 0.01
                                ? "✓ Total matched"
                                : amountRemaining > 0
                                  ? `₹${amountRemaining.toFixed(2)} remaining`
                                  : `Over by ₹${Math.abs(amountRemaining).toFixed(2)}`}
                            </span>
                          </div>
                          <div className="max-h-56 space-y-2.5 overflow-y-auto rounded-xl border border-border bg-card p-3">
                            {item.participants.length === 0 ? (
                              <p className="text-xs text-muted-foreground text-center py-2">
                                Select members above to allocate amounts.
                              </p>
                            ) : (
                              item.participants.map((pid) => {
                                const m = members.find((x) => x.id === pid);
                                const displayName = m?.name || "Member";
                                return (
                                  <div
                                    key={pid}
                                    className="space-y-1.5 rounded-xl bg-secondary p-2.5 border border-border"
                                  >
                                    <div className="flex items-center justify-between gap-3">
                                      <div className="flex items-center gap-2 min-w-0 flex-1">
                                        <Avatar className="w-5 h-5 rounded-full shrink-0 shadow-2xs">
                                          <AvatarImage
                                            src={m?.avatar_url || undefined}
                                            alt={displayName}
                                          />
                                          <AvatarFallback className="bg-primary/10 text-primary font-bold text-[9px]">
                                            {getInitials(displayName, "U")}
                                          </AvatarFallback>
                                        </Avatar>
                                        <span className="text-sm font-medium truncate">
                                          {displayName}
                                        </span>
                                      </div>
                                      <div className="relative w-28 shrink-0">
                                        <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground font-medium">
                                          ₹
                                        </span>
                                        <Input
                                          type="number"
                                          inputMode="decimal"
                                          step="0.01"
                                          min="0"
                                          placeholder="0.00"
                                          value={item.customAmounts[pid] ?? ""}
                                          onChange={(e) =>
                                            updateItem(index, (prev) => ({
                                              ...prev,
                                              customAmounts: {
                                                ...prev.customAmounts,
                                                [pid]: e.target.value,
                                              },
                                            }))
                                          }
                                          className="pl-6 h-8 text-xs font-semibold bg-card"
                                        />
                                      </div>
                                    </div>
                                    <div className="relative">
                                      <Input
                                        type="text"
                                        placeholder={`Optional note for ${displayName}...`}
                                        value={item.customNotes[pid] ?? ""}
                                        onChange={(e) =>
                                          updateItem(index, (prev) => ({
                                            ...prev,
                                            customNotes: {
                                              ...prev.customNotes,
                                              [pid]: e.target.value,
                                            },
                                          }))
                                        }
                                        maxLength={200}
                                        className="h-7 text-xs bg-card/90 placeholder:text-muted-foreground pr-12"
                                      />
                                      {(item.customNotes[pid]?.length ?? 0) > 0 && (
                                        <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[9px] text-muted-foreground bg-card px-1">
                                          {item.customNotes[pid]?.length ?? 0}/200
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })
                            )}
                          </div>
                        </div>
                      )}

                      {/* Percentage Mode Inputs when selected */}
                      {item.splitMode === "percentage" && (
                        <div className="space-y-2 pt-1 transition-all duration-200">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-muted-foreground font-medium">
                              Member percentages
                            </span>
                            <span
                              className={`font-semibold ${
                                Math.abs(percentageRemaining) < 0.01
                                  ? "text-primary"
                                  : percentageRemaining > 0
                                    ? "text-warning"
                                    : "text-destructive"
                              }`}
                            >
                              {Math.abs(percentageRemaining) < 0.01
                                ? "✓ 100% matched"
                                : percentageRemaining > 0
                                  ? `${percentageRemaining.toFixed(1)}% remaining`
                                  : `Over by ${Math.abs(percentageRemaining).toFixed(1)}%`}
                            </span>
                          </div>
                          <div className="max-h-44 space-y-2 overflow-y-auto rounded-xl border border-border bg-card p-3">
                            {item.participants.length === 0 ? (
                              <p className="text-xs text-muted-foreground text-center py-2">
                                Select members above to allocate percentages.
                              </p>
                            ) : (
                              item.participants.map((pid) => {
                                const m = members.find((x) => x.id === pid);
                                const pctVal = Number(item.customPercentages[pid] || 0);
                                const calculatedAmt =
                                  totalAmount > 0 ? (totalAmount * pctVal) / 100 : 0;

                                return (
                                  <div
                                    key={pid}
                                    className="flex items-center justify-between gap-3"
                                  >
                                    <div className="flex items-center gap-2 min-w-0 flex-1">
                                      <Avatar className="w-5 h-5 rounded-full shrink-0 shadow-2xs">
                                        <AvatarImage
                                          src={m?.avatar_url || undefined}
                                          alt={m?.name || "Member"}
                                        />
                                        <AvatarFallback className="bg-primary/10 text-primary font-bold text-[9px]">
                                          {getInitials(m?.name || "Member", "U")}
                                        </AvatarFallback>
                                      </Avatar>
                                      <div className="min-w-0 flex-1">
                                        <p className="text-sm font-medium truncate">
                                          {m?.name || "Member"}
                                        </p>
                                        <p className="text-[11px] text-muted-foreground">
                                          ₹{calculatedAmt.toFixed(2)}
                                        </p>
                                      </div>
                                    </div>
                                    <div className="relative w-24 shrink-0">
                                      <Input
                                        type="number"
                                        inputMode="decimal"
                                        step="0.1"
                                        min="0"
                                        max="100"
                                        placeholder="0"
                                        value={item.customPercentages[pid] ?? ""}
                                        onChange={(e) =>
                                          updateItem(index, (prev) => ({
                                            ...prev,
                                            customPercentages: {
                                              ...prev.customPercentages,
                                              [pid]: e.target.value,
                                            },
                                          }))
                                        }
                                        className="pr-6 h-8 text-xs font-semibold bg-card"
                                      />
                                      <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground font-medium">
                                        %
                                      </span>
                                    </div>
                                  </div>
                                );
                              })
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <DialogFooter className="pt-1">
            <Button
              type="submit"
              disabled={mutation.isPending || isLoadingMembers || members.length === 0}
              className="w-full bg-primary hover:bg-primary/90 text-primary-foreground font-bold h-10 sm:h-11 rounded-xl text-sm transition-all shadow-xs cursor-pointer tabular-nums"
            >
              {mutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {mode === "edit"
                ? "Save Changes"
                : items.length > 1
                  ? `Add ${items.length} expenses (${formatCurrency(grandTotal)})`
                  : "Add expense"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function calculateSplits(item: ExpenseItem, total: number) {
  let splits: { userId: string; amount: number; note?: string }[] = [];

  if (item.splitMode === "equal") {
    const cents = Math.round(total * 100);
    const base = Math.floor(cents / item.participants.length);
    let remainder = cents - base * item.participants.length;
    splits = item.participants.map((uid) => {
      let c = base;
      if (remainder > 0) {
        c += 1;
        remainder -= 1;
      }
      return { userId: uid, amount: c / 100 };
    });
  } else if (item.splitMode === "amount") {
    splits = item.participants.map((uid) => {
      const val = Number(item.customAmounts[uid]) || 0;
      const note = item.customNotes[uid]?.trim() || undefined;
      return {
        userId: uid,
        amount: Math.round(val * 100) / 100,
        note,
      };
    });
  } else if (item.splitMode === "percentage") {
    const totalCents = Math.round(total * 100);
    let allocatedCents = 0;
    splits = item.participants.map((uid, idx) => {
      const pct = Number(item.customPercentages[uid]) || 0;
      let memberCents = Math.round((totalCents * pct) / 100);
      if (idx === item.participants.length - 1) {
        const currentSum = allocatedCents + memberCents;
        if (currentSum !== totalCents && Math.abs(currentSum - totalCents) <= 5) {
          memberCents = totalCents - allocatedCents;
        }
      }
      allocatedCents += memberCents;
      return { userId: uid, amount: memberCents / 100 };
    });
  }

  return splits;
}

export function AddExpenseFab({
  userId,
  groups,
}: {
  userId: string;
  groups: { id: string; name: string }[];
}) {
  const [open, setOpen] = useState(false);

  if (groups.length === 0) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-20 right-4 z-20 flex h-12 items-center gap-2 rounded-full bg-primary hover:bg-primary text-primary-foreground px-4 shadow-xl transition-all duration-150 active:scale-[0.98] hover:shadow-2xl text-xs font-bold"
        aria-label="Add expense"
      >
        <Plus className="h-4 w-4 stroke-[3]" />
        <span>Add Expense</span>
      </button>

      <AddExpenseDialog userId={userId} groups={groups} open={open} onOpenChange={setOpen} />
    </>
  );
}
