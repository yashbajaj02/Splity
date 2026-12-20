import { ArrowLeftRight, ArrowRight, CheckCircle2, Sparkles } from "lucide-react";
import { formatCurrency } from "@/lib/debt";

export type ChainCandidate = {
  creditorId?: string;
  creditorName: string;
  owedToCreditor: number;
  debtorName: string;
  debtorOwesMe: number;
  transferAmount: number;
  groupName?: string | null;
};

/**
 * One-tap Auto Settle explainer summarizing real debt-transfer chains
 * or direct settlement priorities.
 */
export function AutoSettleExplainerCard({
  iOwe,
  owedToMe,
  allowDebtTransfer = true,
  onTransferClick,
}: {
  iOwe: { id?: string; name: string; amount: number; groupName?: string | null }[];
  owedToMe: { id?: string; name: string; amount: number; groupName?: string | null }[];
  allowDebtTransfer?: boolean;
  onTransferClick?: (candidate: ChainCandidate) => void;
}) {
  const candidates: ChainCandidate[] = [];
  if (allowDebtTransfer) {
    for (const debt of iOwe) {
      if (debt.amount <= 0.009) continue;
      const match = owedToMe.find(
        (c) =>
          c.amount > 0.009 &&
          c.name !== debt.name &&
          (!debt.groupName || !c.groupName || debt.groupName === c.groupName),
      );
      if (match) {
        candidates.push({
          creditorId: debt.id,
          creditorName: debt.name,
          owedToCreditor: debt.amount,
          debtorName: match.name,
          debtorOwesMe: match.amount,
          transferAmount: Math.min(debt.amount, match.amount),
          groupName: debt.groupName ?? match.groupName ?? null,
        });
      }
    }
  }

  const best = candidates[0];

  if (best) {
    return (
      <div className="glass-panel border-primary/25 p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-primary">
            <Sparkles size={14} /> One-tap Auto Settle tip
          </p>
          <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold text-primary">
            Saves 1 payment
          </span>
        </div>

        <div className="flex min-w-0 items-center justify-center gap-2 rounded-xl border border-border bg-[var(--surface-tint)] px-3 py-2 text-xs">
          <span className="min-w-0 flex-1 break-words text-right font-semibold leading-snug">
            {best.debtorName}
          </span>
          <ArrowRight size={13} className="shrink-0 text-primary" />
          <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-bold text-primary-foreground tabular-nums">
            {formatCurrency(best.transferAmount)}
          </span>
          <ArrowRight size={13} className="shrink-0 text-primary" />
          <span className="min-w-0 flex-1 break-words font-semibold leading-snug">
            {best.creditorName}
          </span>
        </div>

        <p className="text-[11px] leading-relaxed text-muted-foreground">
          Have <span className="font-semibold text-foreground">{best.debtorName}</span> pay{" "}
          <span className="font-semibold text-foreground">{best.creditorName}</span>{" "}
          {formatCurrency(best.transferAmount)} directly
          {best.groupName ? ` in ${best.groupName}` : ""}. Your debt to {best.creditorName} shrinks
          instantly.
        </p>

        {onTransferClick && best.creditorId && (
          <button
            type="button"
            onClick={() => onTransferClick(best)}
            className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-full bg-primary text-xs font-bold text-primary-foreground transition-colors hover:bg-primary/90 active:scale-[0.98]"
          >
            <ArrowLeftRight size={13} /> Open Transfer Debt
          </button>
        )}
      </div>
    );
  }

  if (iOwe.length === 0 && owedToMe.length === 0) {
    return (
      <div className="glass-panel flex items-center gap-2.5 p-3.5 text-xs text-muted-foreground">
        <CheckCircle2 size={16} className="shrink-0 text-primary" />
        <span>All settled — no payments or transfers needed.</span>
      </div>
    );
  }

  if (iOwe.length === 0) {
    const top = [...owedToMe].sort((a, b) => b.amount - a.amount)[0];
    return (
      <div className="glass-panel p-3.5 text-xs leading-relaxed text-muted-foreground">
        <span className="font-semibold text-primary">No debt owed.</span> Fastest way to close open
        credits: remind <span className="font-semibold text-foreground">{top.name}</span> (
        <span className="tabular-nums">{formatCurrency(top.amount)}</span>).
      </div>
    );
  }

  const top = [...iOwe].sort((a, b) => b.amount - a.amount)[0];
  return (
    <div className="glass-panel p-3.5 text-xs leading-relaxed text-muted-foreground">
      <span className="font-semibold text-warning">Direct settlement:</span> No pass-through chain
      available right now. Paying <span className="font-semibold text-foreground">{top.name}</span>{" "}
      (<span className="tabular-nums">{formatCurrency(top.amount)}</span>) clears your largest
      balance first.
    </div>
  );
}
