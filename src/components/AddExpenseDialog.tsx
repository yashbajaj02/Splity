import { getCleanErrorMessage, getInitials } from "@/lib/utils";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Loader2,
  Plus,
  Trash2,
  WifiOff,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  addExpense,
  getCleanMemberName,
  getGroupMembers,
  getProfilesByIds,
  parseExpenseDescription,
  updateExpense,
} from "@/lib/api";
import type { Expense, ExpenseSplit } from "@/lib/app-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { useOfflineSync } from "@/hooks/use-offline-sync";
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
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const setOpen = controlledOnOpenChange ?? setInternalOpen;

  const [selectedGroupId, setSelectedGroupId] = useState(fixedGroupId ?? groups?.[0]?.id ?? "");
  const [items, setItems] = useState<ExpenseItem[]>([]);
  const queryClient = useQueryClient();
  const { isOnline } = useOfflineSync();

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
          return [createDefaultExpenseItem(userId, members.map((m) => m.id))];
        }
        return prev.map((item) => ({
          ...item,
          participants: item.participants.length > 0 ? item.participants : members.map((m) => m.id),
        }));
      });
    }
  }, [open, members, mode, initialExpense, initialSplits, userId]);

  useEffect(() => {
    if (open && groups?.[0] && !fixedGroupId && mode !== "edit") {
      setSelectedGroupId(groups[0].id);
    }
  }, [open, groups, fixedGroupId, mode]);

  const resetForm = () => {
    setItems([createDefaultExpenseItem(userId, members.map((m) => m.id))]);
  };

  const handleAddItem = () => {
    setItems((prev) => [...prev, createDefaultExpenseItem(userId, members.map((m) => m.id))]);
  };

  const handleRemoveItem = (index: number) => {
    setItems((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== index)));
  };

  const updateItem = (index: number, updater: Partial<ExpenseItem> | ((prev: ExpenseItem) => ExpenseItem)) => {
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
        await updateExpense({
          expenseId: initialExpense.id,
          userId,
          description: item.description.trim(),
          amount: total,
          splits,
        });
      } else {
        for (const item of items) {
          const total = Number(item.amount);
          const splits = calculateSplits(item, total);
          await addExpense({
            groupId: activeGroupId,
            createdBy: userId,
            description: item.description.trim(),
            amount: total,
            splits,
          });
        }
      }
    },
    onSuccess: () => {
      const isOffline = !isOnline;
      const msg =
        mode === "edit"
          ? "Expense updated!"
          : isOffline
            ? items.length > 1
              ? `${items.length} expenses saved offline · will sync when back online`
              : "Expense saved offline · will sync when back online"
            : items.length > 1
              ? `${items.length} expenses added!`
              : "Expense added!";
      if (isOffline) {
        toast.warning(msg, { duration: 5000 });
      } else {
        toast.success(msg);
      }
      queryClient.invalidateQueries({
        queryKey: ["group-expenses", activeGroupId],
      });
      queryClient.invalidateQueries({
        queryKey: ["group-splits", activeGroupId],
      });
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
        className={`p-0 gap-0 rounded-3xl overflow-hidden border-slate-100 shadow-2xl transition-all duration-200 ${
          items.length > 1 ? "max-w-4xl" : "max-w-md"
        }`}
      >
        {/* Same Row Header: Title + Add More Button + Close (X) Button */}
        <div className="px-4 py-3 sm:px-6 sm:py-3.5 border-b border-slate-100 shrink-0 flex items-center justify-between gap-2 bg-white">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <h2 className="font-display text-base sm:text-lg font-bold text-slate-900 whitespace-nowrap">
              {mode === "edit" ? "Edit Expense" : "Add an Expense"}
            </h2>
            {items.length > 1 && (
              <span className="text-[10px] sm:text-[11px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80 shrink-0 whitespace-nowrap">
                {items.length} • ₹{grandTotal.toFixed(2)}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {mode !== "edit" && (
              <button
                type="button"
                onClick={handleAddItem}
                className="inline-flex items-center gap-1 px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-full bg-linear-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-xs font-bold transition-all shadow-xs hover:shadow-md cursor-pointer active:scale-95 shrink-0"
              >
                <Plus className="w-3.5 h-3.5 stroke-[3]" />
                <span className="whitespace-nowrap">Add More</span>
              </button>
            )}

            <DialogClose
              aria-label="Close"
              className="flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors cursor-pointer focus:outline-hidden shadow-2xs shrink-0"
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
          {needsGroupPicker && (
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-600">Group</label>
              <select
                value={selectedGroupId}
                onChange={(e) => setSelectedGroupId(e.target.value)}
                className="flex h-9 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 outline-none"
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
              <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
            </div>
          ) : members.length === 0 ? (
            <p className="text-sm text-slate-400 text-center py-4">No members in this group yet.</p>
          ) : (
            <div
              className={
                items.length > 1
                  ? "flex gap-3 overflow-x-auto pb-1.5 pt-0.5 scrollbar-thin snap-x snap-mandatory"
                  : "space-y-3"
              }
            >
              {items.map((item, index) => {
                const totalAmount = Number(item.amount) || 0;
                const allocatedAmountSum = item.participants.reduce(
                  (sum, pid) => sum + (Number(item.customAmounts[pid]) || 0),
                  0,
                );
                const amountRemaining = Math.round((totalAmount - allocatedAmountSum) * 100) / 100;

                const allocatedPercentageSum = item.participants.reduce(
                  (sum, pid) => sum + (Number(item.customPercentages[pid]) || 0),
                  0,
                );
                const percentageRemaining = Math.round((100 - allocatedPercentageSum) * 10) / 10;

                const allSelected =
                  members.length > 0 && item.participants.length === members.length;

                return (
                  <div
                    key={item.id}
                    className={`space-y-2.5 transition-all ${
                      items.length > 1
                        ? "min-w-[300px] sm:min-w-[320px] max-w-[340px] sm:max-w-[360px] flex-1 shrink-0 p-3 sm:p-3.5 rounded-2xl border border-slate-200 bg-slate-50/50 snap-center"
                        : ""
                    }`}
                  >
                    {items.length > 1 && (
                      <div className="flex items-center justify-between pb-1 border-b border-slate-200/80">
                        <span className="text-xs font-bold text-slate-700">
                          Expense #{index + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(index)}
                          className="text-slate-400 hover:text-rose-600 p-1 rounded-md transition-colors"
                          title="Remove expense"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    {/* Description */}
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-600">Description</label>
                      <Input
                        value={item.description}
                        onChange={(e) => updateItem(index, { description: e.target.value })}
                        placeholder="Dinner, cab, groceries..."
                        required
                        className="rounded-xl border-slate-200 bg-white h-9 text-sm"
                      />
                    </div>

                    {/* Row: Side-by-Side 2 Columns (Amount + Paid by) */}
                    <div className="grid grid-cols-2 gap-2">
                      {/* Column 1: Amount */}
                      <div className="space-y-1 min-w-0">
                        <label className="text-xs font-semibold text-slate-600 truncate block">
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
                          className="rounded-xl border-slate-200 bg-white text-sm font-bold h-9"
                        />
                      </div>

                      {/* Column 2: Paid by (Fixed to logged-in user only) */}
                      <div className="space-y-1 min-w-0">
                        <label className="text-xs font-semibold text-slate-600 truncate block">
                          Paid by
                        </label>
                        <div
                          className="flex h-9 w-full items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-800 select-none shadow-2xs"
                          title="Paid by you"
                        >
                          <Avatar className="w-5 h-5 rounded-full shrink-0 shadow-2xs">
                            <AvatarImage src={currentUser.avatar_url || undefined} alt={currentUser.name} />
                            <AvatarFallback className="bg-emerald-100 text-emerald-800 font-bold text-[9px]">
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
                        <label className="text-xs font-semibold text-slate-600">Split Method</label>
                        <button
                          type="button"
                          onClick={() =>
                            updateItem(index, (prev) => ({
                              ...prev,
                              isSplitOpen: !prev.isSplitOpen,
                            }))
                          }
                          className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600 hover:text-emerald-700 cursor-pointer select-none"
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
                        <div className="grid grid-cols-3 gap-1 rounded-2xl bg-slate-100 p-1 text-xs font-semibold animate-in fade-in-50 duration-150">
                          <button
                            type="button"
                            onClick={() => handleSetSplitMode(index, "equal")}
                            className={`rounded-xl py-1.5 px-2.5 transition-all duration-200 cursor-pointer ${
                              item.splitMode === "equal"
                                ? "bg-emerald-600 text-white shadow-xs font-bold"
                                : "text-slate-600 hover:text-slate-900"
                            }`}
                          >
                            Equal
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSetSplitMode(index, "amount")}
                            className={`rounded-xl py-1.5 px-2.5 transition-all duration-200 cursor-pointer ${
                              item.splitMode === "amount"
                                ? "bg-emerald-600 text-white shadow-xs font-bold"
                                : "text-slate-600 hover:text-slate-900"
                            }`}
                          >
                            Amount
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSetSplitMode(index, "percentage")}
                            className={`rounded-xl py-1.5 px-2.5 transition-all duration-200 cursor-pointer ${
                              item.splitMode === "percentage"
                                ? "bg-emerald-600 text-white shadow-xs font-bold"
                                : "text-slate-600 hover:text-slate-900"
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
                        <label className="text-xs font-semibold text-slate-600">
                          {item.splitMode === "equal"
                            ? "Split equally between"
                            : item.splitMode === "amount"
                              ? "Split by exact amount between"
                              : "Split by percentage between"}
                        </label>
                        <button
                          type="button"
                          onClick={() => toggleAllParticipants(index)}
                          className="text-xs font-bold text-emerald-600 hover:underline cursor-pointer"
                        >
                          {allSelected ? "Deselect all" : "Select all"}
                        </button>
                      </div>

                      <div className="max-h-48 space-y-1 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2">
                        {members.map((m) => {
                          const isSelected = item.participants.includes(m.id);
                          return (
                            <label
                              key={m.id}
                              className="flex cursor-pointer items-center gap-2 text-xs sm:text-sm select-none font-medium text-slate-700 py-1 px-1.5 rounded-lg hover:bg-slate-50 transition-colors"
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
                                    ? "bg-emerald-600 border-emerald-600 text-white"
                                    : "bg-transparent border-slate-300 text-transparent hover:border-slate-400"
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
                                <AvatarFallback className="bg-emerald-100 text-emerald-800 font-bold text-[9px] sm:text-[10px]">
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
                          <span className="text-slate-500 font-medium">
                            Member amounts & notes
                          </span>
                          <span
                            className={`font-semibold ${
                              Math.abs(amountRemaining) < 0.01
                                ? "text-emerald-600"
                                : amountRemaining > 0
                                  ? "text-amber-600"
                                  : "text-rose-600"
                            }`}
                          >
                            {Math.abs(amountRemaining) < 0.01
                              ? "✓ Total matched"
                              : amountRemaining > 0
                                ? `₹${amountRemaining.toFixed(2)} remaining`
                                : `Over by ₹${Math.abs(amountRemaining).toFixed(2)}`}
                          </span>
                        </div>
                        <div className="max-h-56 space-y-2.5 overflow-y-auto rounded-xl border border-slate-200 bg-white p-3">
                          {item.participants.length === 0 ? (
                            <p className="text-xs text-slate-400 text-center py-2">
                              Select members above to allocate amounts.
                            </p>
                          ) : (
                            item.participants.map((pid) => {
                              const m = members.find((x) => x.id === pid);
                              const displayName = m?.name || "Member";
                              return (
                                <div
                                  key={pid}
                                  className="space-y-1.5 rounded-xl bg-slate-50 p-2.5 border border-slate-100"
                                >
                                  <div className="flex items-center justify-between gap-3">
                                    <div className="flex items-center gap-2 min-w-0 flex-1">
                                      <Avatar className="w-5 h-5 rounded-full shrink-0 shadow-2xs">
                                        <AvatarImage src={m?.avatar_url || undefined} alt={displayName} />
                                        <AvatarFallback className="bg-emerald-100 text-emerald-800 font-bold text-[9px]">
                                          {getInitials(displayName, "U")}
                                        </AvatarFallback>
                                      </Avatar>
                                      <span className="text-sm font-medium truncate">
                                        {displayName}
                                      </span>
                                    </div>
                                    <div className="relative w-28 shrink-0">
                                      <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400 font-medium">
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
                                        className="pl-6 h-8 text-xs font-semibold bg-white"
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
                                      className="h-7 text-xs bg-white/90 placeholder:text-slate-400 pr-12"
                                    />
                                    {(item.customNotes[pid]?.length ?? 0) > 0 && (
                                      <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[9px] text-slate-400 bg-white px-1">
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
                          <span className="text-slate-500 font-medium">Member percentages</span>
                          <span
                            className={`font-semibold ${
                              Math.abs(percentageRemaining) < 0.01
                                ? "text-emerald-600"
                                : percentageRemaining > 0
                                  ? "text-amber-600"
                                  : "text-rose-600"
                            }`}
                          >
                            {Math.abs(percentageRemaining) < 0.01
                              ? "✓ 100% matched"
                              : percentageRemaining > 0
                                ? `${percentageRemaining.toFixed(1)}% remaining`
                                : `Over by ${Math.abs(percentageRemaining).toFixed(1)}%`}
                          </span>
                        </div>
                        <div className="max-h-44 space-y-2 overflow-y-auto rounded-xl border border-slate-200 bg-white p-3">
                          {item.participants.length === 0 ? (
                            <p className="text-xs text-slate-400 text-center py-2">
                              Select members above to allocate percentages.
                            </p>
                          ) : (
                            item.participants.map((pid) => {
                              const m = members.find((x) => x.id === pid);
                              const pctVal = Number(item.customPercentages[pid] || 0);
                              const calculatedAmt = totalAmount > 0 ? (totalAmount * pctVal) / 100 : 0;

                              return (
                                <div key={pid} className="flex items-center justify-between gap-3">
                                  <div className="flex items-center gap-2 min-w-0 flex-1">
                                    <Avatar className="w-5 h-5 rounded-full shrink-0 shadow-2xs">
                                      <AvatarImage src={m?.avatar_url || undefined} alt={m?.name || "Member"} />
                                      <AvatarFallback className="bg-emerald-100 text-emerald-800 font-bold text-[9px]">
                                        {getInitials(m?.name || "Member", "U")}
                                      </AvatarFallback>
                                    </Avatar>
                                    <div className="min-w-0 flex-1">
                                      <p className="text-sm font-medium truncate">{m?.name || "Member"}</p>
                                      <p className="text-[11px] text-slate-400">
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
                                      className="pr-6 h-8 text-xs font-semibold bg-white"
                                    />
                                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400 font-medium">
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
          )}

          <DialogFooter className="pt-1">
            {!isOnline && (
              <div className="flex items-center gap-1.5 text-amber-600 text-xs font-medium mb-1.5">
                <WifiOff className="h-3.5 w-3.5 shrink-0" />
                <span>Offline — expense will sync when back online</span>
              </div>
            )}
            <Button
              type="submit"
              disabled={mutation.isPending || isLoadingMembers || members.length === 0}
              className={`w-full text-white font-bold h-10 sm:h-11 rounded-xl text-sm transition-all shadow-xs cursor-pointer ${
                isOnline
                  ? "bg-emerald-600 hover:bg-emerald-700"
                  : "bg-amber-600 hover:bg-amber-700"
              }`}
            >
              {mutation.isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : !isOnline ? (
                <Clock className="mr-2 h-4 w-4" />
              ) : null}
              {mode === "edit"
                ? "Save Changes"
                : items.length > 1
                  ? `Add ${items.length} expenses (₹${grandTotal.toFixed(2)})`
                  : isOnline
                    ? "Add expense"
                    : "Save offline"}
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
        className="fixed bottom-20 right-4 z-20 flex h-12 items-center gap-2 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white px-4 shadow-xl transition-all duration-150 active:scale-[0.98] hover:scale-[1.02] hover:shadow-2xl text-xs font-bold"
        aria-label="Add expense"
      >
        <Plus className="h-4 w-4 stroke-[3]" />
        <span>Add Expense</span>
      </button>

      <AddExpenseDialog
        userId={userId}
        groups={groups}
        open={open}
        onOpenChange={setOpen}
      />
    </>
  );
}
