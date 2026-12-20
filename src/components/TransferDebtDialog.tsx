import { useCallback, useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, ArrowRightLeft, HelpCircle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { createDebtTransfer } from "@/lib/api";
import type { PairwiseDebt, Profile } from "@/lib/app-types";
import { cn, getCleanErrorMessage } from "@/lib/utils";
import { AutoSettleExampleCard } from "@/components/AutoSettleTour";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

interface TransferDebtDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groupId: string;
  currentUserId: string;
  creditorId: string;
  creditorName: string;
  owedToCreditor: number;
  /** Debts in this group where another member owes the current user money (excluding creditorId) */
  eligibleDebtors: PairwiseDebt[];
  profileMap: Map<string, Profile>;
}

export function TransferDebtDialog({
  open,
  onOpenChange,
  groupId,
  currentUserId,
  creditorId,
  creditorName,
  owedToCreditor,
  eligibleDebtors,
  profileMap,
}: TransferDebtDialogProps) {
  const queryClient = useQueryClient();

  const [selectedDebtorId, setSelectedDebtorId] = useState<string>("");
  const [amountInput, setAmountInput] = useState<string>("");
  const [note, setNote] = useState<string>("");
  const [showHelp, setShowHelp] = useState(false);

  const getName = useCallback(
    (id: string) => {
      const p = profileMap.get(id);
      return p?.full_name?.trim() || (p?.username ? `@${p.username}` : "Member");
    },
    [profileMap],
  );

  const selectedDebtor = useMemo(
    () => eligibleDebtors.find((d) => d.from === selectedDebtorId) ?? eligibleDebtors[0] ?? null,
    [eligibleDebtors, selectedDebtorId],
  );

  const maxTransferable = useMemo(() => {
    if (!selectedDebtor) return 0;
    return Math.round(Math.min(owedToCreditor, selectedDebtor.amount) * 100) / 100;
  }, [owedToCreditor, selectedDebtor]);

  // Reset form when dialog opens or eligible list changes
  useEffect(() => {
    if (!open) return;
    const first = eligibleDebtors[0];
    if (first) {
      setSelectedDebtorId(first.from);
      const initial = Math.round(Math.min(owedToCreditor, first.amount) * 100) / 100;
      setAmountInput(initial.toFixed(2));
    } else {
      setSelectedDebtorId("");
      setAmountInput("");
    }
    setNote("");
    setShowHelp(false);
  }, [open, owedToCreditor, eligibleDebtors]);

  const handleSelectDebtor = (debt: PairwiseDebt) => {
    setSelectedDebtorId(debt.from);
    const suggested = Math.round(Math.min(owedToCreditor, debt.amount) * 100) / 100;
    setAmountInput(suggested.toFixed(2));
  };

  const parsedAmount = Number(amountInput);
  const validationError = useMemo(() => {
    if (!selectedDebtor) return "Select a member who owes you money.";
    if (!amountInput.trim() || !Number.isFinite(parsedAmount)) {
      return "Enter a valid amount.";
    }
    if (parsedAmount <= 0) {
      return "Amount must be greater than ₹0.";
    }
    if (parsedAmount > owedToCreditor + 0.001) {
      return `Cannot exceed ₹${owedToCreditor.toFixed(2)} owed to ${creditorName}.`;
    }
    if (parsedAmount > selectedDebtor.amount + 0.001) {
      return `Cannot exceed ₹${selectedDebtor.amount.toFixed(2)} owed by ${getName(selectedDebtor.from)}.`;
    }
    return null;
  }, [selectedDebtor, amountInput, parsedAmount, owedToCreditor, creditorName, getName]);

  const transferMutation = useMutation({
    mutationFn: () =>
      createDebtTransfer({
        groupId,
        middleUserId: currentUserId,
        creditorId,
        newDebtorId: selectedDebtor!.from,
        amount: Math.round(parsedAmount * 100) / 100,
        note: note.trim() || undefined,
      }),
    onSuccess: () => {
      const debtorName = selectedDebtor ? getName(selectedDebtor.from) : "member";
      toast.success(
        `Transferred ₹${(Math.round(parsedAmount * 100) / 100).toFixed(2)} to ${debtorName}`,
      );
      queryClient.invalidateQueries({ queryKey: ["group-debt-transfers", groupId] });
      queryClient.invalidateQueries({ queryKey: ["group-expenses", groupId] });
      queryClient.invalidateQueries({ queryKey: ["group-splits", groupId] });
      queryClient.invalidateQueries({ queryKey: ["settle", currentUserId] });
      queryClient.invalidateQueries({ queryKey: ["notifications", currentUserId] });
      queryClient.invalidateQueries({ queryKey: ["expense-breakdown"] });
      onOpenChange(false);
    },
    onError: (err: Error) => {
      toast.error(getCleanErrorMessage(err));
    },
  });

  const selectedName = selectedDebtor ? getName(selectedDebtor.from) : "";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md rounded-3xl p-0 overflow-hidden border-border shadow-2xl bg-card">
        <DialogHeader className="px-6 py-4 border-b border-border shrink-0">
          <div className="flex items-center justify-between gap-2 pr-6">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-2xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <ArrowRightLeft className="w-4 h-4 stroke-[2.2]" />
              </div>
              <div className="min-w-0">
                <DialogTitle className="font-display font-bold text-base text-foreground">
                  Transfer Debt
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                  You owe{" "}
                  <span className="font-semibold text-destructive">
                    ₹{owedToCreditor.toFixed(2)}
                  </span>{" "}
                  to <span className="font-semibold text-foreground">{creditorName}</span>
                </DialogDescription>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowHelp((prev) => !prev)}
              aria-label="How debt transfer works"
              title="How it works?"
              className={cn(
                "inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors shrink-0",
                showHelp
                  ? "bg-primary/10 border-primary/25 text-primary"
                  : "bg-secondary border-border text-muted-foreground hover:text-primary hover:border-primary/25",
              )}
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">How it works?</span>
            </button>
          </div>
          {showHelp && (
            <div className="mt-3 text-left">
              <AutoSettleExampleCard />
            </div>
          )}
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          {/* Eligible Members List */}
          <div className="space-y-2">
            <Label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
              Assign to member who owes you
            </Label>
            {eligibleDebtors.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                No other group members currently owe you money.
              </div>
            ) : (
              <div className="space-y-1.5 max-h-44 overflow-y-auto">
                {eligibleDebtors.map((d) => {
                  const p = profileMap.get(d.from);
                  const dName = getName(d.from);
                  const isSelected = selectedDebtor?.from === d.from;
                  return (
                    <button
                      key={d.from}
                      type="button"
                      onClick={() => handleSelectDebtor(d)}
                      className={cn(
                        "w-full flex items-center justify-between p-2.5 rounded-2xl border transition-all text-left",
                        isSelected
                          ? "border-primary/25 bg-primary/10 ring-1 ring-emerald-200"
                          : "border-border bg-secondary hover:bg-secondary",
                      )}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar className="w-8 h-8 rounded-full shrink-0">
                          <AvatarImage src={p?.avatar_url || undefined} alt={dName} />
                          <AvatarFallback className="bg-primary/10 text-primary text-xs font-bold">
                            {dName.slice(0, 2).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-foreground truncate">{dName}</p>
                          <p className="text-[11px] text-primary font-semibold">
                            owes you ₹{d.amount.toFixed(2)}
                          </p>
                        </div>
                      </div>
                      <div
                        className={cn(
                          "w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center",
                          isSelected ? "border-primary/25 bg-primary" : "border-border",
                        )}
                      >
                        {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-card" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Amount Input */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label
                htmlFor="transfer-amount"
                className="text-xs font-semibold text-muted-foreground"
              >
                Amount (₹)
              </Label>
              {maxTransferable > 0 && (
                <button
                  type="button"
                  onClick={() => setAmountInput(maxTransferable.toFixed(2))}
                  className="text-[11px] font-bold text-primary hover:text-primary"
                >
                  Max ₹{maxTransferable.toFixed(2)}
                </button>
              )}
            </div>
            <Input
              id="transfer-amount"
              type="number"
              inputMode="decimal"
              min="0.01"
              step="0.01"
              max={maxTransferable > 0 ? maxTransferable : undefined}
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              placeholder="0.00"
              className="h-11 rounded-xl border-border font-display font-bold text-base focus:border-primary/25"
            />
            {validationError && amountInput !== "" && (
              <p className="text-[11px] font-medium text-destructive">{validationError}</p>
            )}
          </div>

          {/* Optional Note */}
          <div className="space-y-1.5">
            <Label htmlFor="transfer-note" className="text-xs font-semibold text-muted-foreground">
              Note <span className="text-muted-foreground font-normal">(optional)</span>
            </Label>
            <Textarea
              id="transfer-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Adjusting coffee split"
              rows={2}
              className="rounded-xl border-border text-xs resize-none focus:border-primary/25"
            />
          </div>

          {/* Live Preview */}
          {selectedDebtor && !validationError && parsedAmount > 0 && (
            <div className="rounded-2xl bg-primary/10 border border-primary/20 px-3.5 py-2.5 text-xs text-primary flex items-center gap-2">
              <ArrowRight className="w-3.5 h-3.5 text-primary shrink-0" />
              <span>
                <span className="font-bold">{selectedName}</span> will owe{" "}
                <span className="font-bold">{creditorName}</span>{" "}
                <span className="font-bold">
                  ₹{(Math.round(parsedAmount * 100) / 100).toFixed(2)}
                </span>{" "}
                directly.
              </span>
            </div>
          )}
        </div>

        <DialogFooter className="px-6 py-4 border-t border-border bg-secondary flex gap-2 sm:justify-end">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="rounded-xl h-10 flex-1 sm:flex-none"
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={!!validationError || transferMutation.isPending}
            onClick={() => transferMutation.mutate()}
            className="rounded-xl h-10 bg-primary hover:bg-primary text-primary-foreground font-bold flex-1 sm:flex-none"
          >
            {transferMutation.isPending ? (
              <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
            ) : null}
            Confirm Transfer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
