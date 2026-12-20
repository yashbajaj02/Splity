import { getCleanErrorMessage } from "@/lib/utils";
import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Bell, Check, Info, ArrowRight, ArrowLeftRight, ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { useSettleBalances } from "@/hooks/use-settle-balances";
import type { Balance } from "@/hooks/use-settle-balances";
import { sendSettlementRequest } from "@/lib/api";
import { CountUpCurrency } from "@/components/CountUpCurrency";
import { BalanceCard } from "@/components/BalanceCard";
import { AutoSettleExplainerCard } from "@/components/AutoSettleExplainerCard";
import { Button } from "@/components/ui/button";
import { QrPayDialog } from "@/components/QrPayDialog";
import { PaidDialog } from "@/components/PaidDialog";
import { ExpenseBreakdownSheet } from "@/components/ExpenseBreakdownSheet";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { formatCurrency } from "@/lib/currency";

export const Route = createFileRoute("/app/settle")({
  component: SettlePage,
});

function SettlePage() {
  const { session } = useAuth();
  const userId = session?.user?.id;
  const queryClient = useQueryClient();

  const query = useSettleBalances(userId ?? "");

  const remind = useMutation({
    mutationFn: (v: { debtorId: string; amount: number }) =>
      sendSettlementRequest({
        recipientId: v.debtorId,
        senderId: userId!,
        amount: v.amount,
        message: "Please settle up on Splity",
      }),
    onSuccess: () => {
      toast.success("Reminder sent!");
      queryClient.invalidateQueries({ queryKey: ["settle", userId] });
    },
    onError: (e: Error) => toast.error(getCleanErrorMessage(e)),
  });

  const totalOwe = useMemo(
    () => query.data?.iOwe.reduce((s, b) => s + b.amount, 0) ?? 0,
    [query.data?.iOwe],
  );
  const totalOwed = useMemo(
    () => query.data?.owedToMe.reduce((s, b) => s + b.amount, 0) ?? 0,
    [query.data?.owedToMe],
  );

  const netBalance = totalOwed - totalOwe;

  if (query.isPending || !userId) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  if (query.isError) {
    return (
      <div className="space-y-3 py-16 text-center">
        <h1 className="font-display text-lg font-bold">Balances could not load</h1>
        <p className="text-xs text-muted-foreground">{(query.error as Error).message}</p>
        <Button size="sm" variant="outline" onClick={() => query.refetch()}>
          Try again
        </Button>
      </div>
    );
  }

  const data = query.data!;

  return (
    <div className="space-y-6">
      {/* Screen 3 Top Bar: Title + Info button */}
      <div className="flex items-center justify-between pt-1">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Money movement
          </p>
          <h1 className="font-display text-3xl font-semibold tracking-tight">Settle Up</h1>
        </div>
        <button
          type="button"
          onClick={() => toast.info("Balances are simplified across all mutual groups.")}
          className="w-9 h-9 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
          aria-label="Info"
        >
          <Info className="w-5 h-5 stroke-[2]" />
        </button>
      </div>

      {/* Interactive Balance Card with State Switcher & Moving Wave */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.4fr)] lg:items-start">
        <aside className="flex min-w-0 flex-col gap-3 lg:sticky lg:top-6">
          <BalanceCard totalOwe={totalOwe} totalOwed={totalOwed} />
          <AutoSettleExplainerCard
            iOwe={data.iOwe.map((b) => ({
              id: b.counterpartyId,
              name: b.profile?.full_name?.trim() || b.profile?.username?.trim() || "Member",
              amount: b.amount,
              groupName: b.settlementGroupName,
            }))}
            owedToMe={data.owedToMe.map((b) => ({
              id: b.counterpartyId,
              name: b.profile?.full_name?.trim() || b.profile?.username?.trim() || "Member",
              amount: b.amount,
              groupName: b.settlementGroupName,
            }))}
          />
          <p className="px-1 text-xs text-muted-foreground">Balances across your shared groups</p>
        </aside>
        <div className="min-w-0 space-y-6">
          {/* Screen 3: "You owe" Section */}
          <div className="space-y-2.5">
            <h3 className="text-[11px] font-bold text-muted-foreground uppercase tracking-widest px-1">
              You owe
            </h3>
            {data.iOwe.length === 0 ? (
              <div className="glass-panel p-5 text-center text-xs text-muted-foreground font-medium">
                You don't owe anyone. You're all settled!
              </div>
            ) : (
              <div className="apple-inset-group">
                {data.iOwe.map((b, idx) => (
                  <BalanceItemRow
                    key={b.counterpartyId}
                    b={b}
                    userId={userId}
                    negative
                    index={idx}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Screen 3: "Owed to you" Section */}
          <div className="space-y-2.5">
            <h3 className="text-[11px] font-bold text-muted-foreground uppercase tracking-widest px-1">
              Owed to you
            </h3>
            {data.owedToMe.length === 0 ? (
              <div className="glass-panel p-5 text-center text-xs text-muted-foreground font-medium">
                No one owes you right now.
              </div>
            ) : (
              <div className="apple-inset-group">
                {data.owedToMe.map((b, idx) => (
                  <BalanceItemRow
                    key={b.counterpartyId}
                    b={b}
                    userId={userId}
                    index={idx}
                    onRemind={() => remind.mutate({ debtorId: b.counterpartyId, amount: b.amount })}
                    remindBusy={remind.isPending}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Screen 3: Bottom "Settle Up Now" button */}
          {data.iOwe.length > 0 && (
            <div className="pt-2">
              <QrPayDialog
                payeeName={
                  data.iOwe[0].profile?.full_name?.trim() ||
                  data.iOwe[0].profile?.username?.trim() ||
                  "friend"
                }
                payeeUpiId={data.iOwe[0].profile?.upi_id ?? null}
                amount={data.iOwe[0].amount}
                note="Splity settlement"
                currentUserId={userId}
                counterpartyId={data.iOwe[0].counterpartyId}
                groupId={data.iOwe[0].settlementGroupId ?? undefined}
                trigger={
                  <button
                    type="button"
                    className="w-full h-12 rounded-2xl bg-primary hover:bg-primary/85 text-primary-foreground font-bold flex items-center justify-center gap-2 shadow-[var(--shadow-2)] transition-all duration-150 active:scale-[0.98] "
                  >
                    <span>Settle Up Now</span>
                    <ArrowRight className="w-4 h-4 stroke-[2.5]" />
                  </button>
                }
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function BalanceItemRow({
  b,
  userId,
  negative,
  onRemind,
  remindBusy,
  index = 0,
}: {
  b: Balance;
  userId: string;
  negative?: boolean;
  onRemind?: () => void;
  remindBusy?: boolean;
  index?: number;
}) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const displayName = b.profile?.full_name?.trim() || b.profile?.username?.trim() || "User";
  const initials = displayName.slice(0, 2).toUpperCase();

  const [cooldownEnd, setCooldownEnd] = useState<number | null>(() => {
    const saved = localStorage.getItem(`remind_cooldown_${b.counterpartyId}`);
    if (!saved) return null;
    const end = parseInt(saved, 10);
    return end > Date.now() ? end : null;
  });

  const [remainingMs, setRemainingMs] = useState<number>(() => {
    return cooldownEnd ? Math.max(0, cooldownEnd - Date.now()) : 0;
  });

  useEffect(() => {
    if (!cooldownEnd) return;

    const interval = setInterval(() => {
      const left = cooldownEnd - Date.now();
      if (left <= 0) {
        setCooldownEnd(null);
        setRemainingMs(0);
        localStorage.removeItem(`remind_cooldown_${b.counterpartyId}`);
      } else {
        setRemainingMs(left);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [cooldownEnd, b.counterpartyId]);

  const handleRemindClick = () => {
    if (onRemind) {
      onRemind();
      const end = Date.now() + 5 * 60 * 1000;
      setCooldownEnd(end);
      setRemainingMs(5 * 60 * 1000);
      localStorage.setItem(`remind_cooldown_${b.counterpartyId}`, end.toString());
    }
  };

  return (
    <>
      <div
        style={{ "--stagger": index } as React.CSSProperties}
        className="inset-row flex flex-wrap items-center justify-between gap-3 p-4 bg-transparent"
      >
        {/* Left: Avatar & Name (tap to view breakdown) */}
        <div
          onClick={() => setSheetOpen(true)}
          className="flex min-w-0 flex-1 cursor-pointer select-none items-center gap-3"
        >
          <Avatar className="w-10 h-10 rounded-full shrink-0 shadow-2xs">
            <AvatarImage src={b.profile?.avatar_url || undefined} alt={displayName} />
            <AvatarFallback
              className={`font-bold text-xs ${negative ? "bg-warning/15 text-warning" : "bg-primary/10 text-primary"}`}
            >
              {initials}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <p className="break-words font-display text-sm font-bold leading-snug text-foreground">
              {displayName}
            </p>
            {b.settlementGroupName && (
              <p className="break-words text-xs font-medium leading-snug text-muted-foreground">
                {b.settlementGroupName}
              </p>
            )}
          </div>
        </div>

        {/* Right: Amount and Action Button (Pay / Remind) */}
        <div className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-2 sm:pl-2">
          <p
            className={`whitespace-nowrap font-display text-sm font-bold tabular-nums ${negative ? "text-warning" : "text-primary"}`}
          >
            {formatCurrency(b.amount)}
          </p>

          {negative ? (
            <div className="flex items-center gap-1.5">
              <QrPayDialog
                payeeName={displayName}
                payeeUpiId={b.profile?.upi_id ?? null}
                amount={b.amount}
                note="Splity settlement"
                currentUserId={userId}
                counterpartyId={b.counterpartyId}
                groupId={b.settlementGroupId ?? undefined}
                trigger={
                  <button
                    type="button"
                    className="h-9 px-4 rounded-full bg-primary hover:bg-primary/85 text-primary-foreground text-xs font-bold shadow-sm transition-all duration-150 active:scale-[0.98]"
                  >
                    Pay
                  </button>
                }
              />
              <PaidDialog
                payeeName={displayName}
                groupName={b.settlementGroupName}
                amount={b.amount}
                groupId={b.settlementGroupId}
                payeeId={b.counterpartyId}
                payerId={userId}
              />
            </div>
          ) : (
            <button
              type="button"
              disabled={remindBusy || (!!cooldownEnd && remainingMs > 0)}
              onClick={handleRemindClick}
              className="h-9 px-3.5 rounded-full border border-primary/25 text-primary hover:bg-primary/10 disabled:opacity-60 text-xs font-bold transition-all duration-150 active:scale-[0.98] hover:shadow-sm"
            >
              {cooldownEnd && remainingMs > 0 ? (
                <span className="flex items-center gap-1">
                  <Check className="w-3 h-3 text-primary" />
                  Sent
                </span>
              ) : (
                "Remind"
              )}
            </button>
          )}
          <ChevronRight className="hidden sm:block h-4 w-4 text-muted-foreground/70" />
        </div>
      </div>

      <ExpenseBreakdownSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        currentUserId={userId}
        counterpartyId={b.counterpartyId}
        displayName={displayName}
        groupName={b.settlementGroupName}
        balanceAmount={b.amount}
        negative={negative}
        groupId={b.settlementGroupId}
        payeeUpiId={b.profile?.upi_id ?? null}
        onRemind={handleRemindClick}
        remindBusy={remindBusy}
        remindSent={!!cooldownEnd && remainingMs > 0}
      />
    </>
  );
}
