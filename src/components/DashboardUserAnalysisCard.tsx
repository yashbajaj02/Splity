import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Sparkles, CheckCircle2, ArrowLeftRight } from "lucide-react";
import { ElasticPill } from "@/components/ElasticPill";
import { CATEGORY_CONFIG, type ExpenseCategory } from "@/components/CategoryIcon";
import { analyzePeriodExpenses, type AnalysisPeriod } from "@/lib/groq-tools";
import { formatCurrency } from "@/lib/debt";
import type { Expense } from "@/lib/app-types";
import { cn } from "@/lib/utils";

const PERIODS: { id: AnalysisPeriod; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "week", label: "Week" },
  { id: "month", label: "Month" },
];

export function DashboardUserAnalysisCard({
  expenses,
  groupNames,
  iOwe,
  owedToMe,
  state,
}: {
  expenses: Expense[];
  groupNames: Map<string, string>;
  iOwe: { name: string; amount: number; groupName?: string | null }[];
  owedToMe: { name: string; amount: number; groupName?: string | null }[];
  state: "loading" | "error" | "ready";
}) {
  const [period, setPeriod] = useState<AnalysisPeriod>("week");

  const analysis = useMemo(
    () => analyzePeriodExpenses(expenses, groupNames, iOwe, owedToMe, period),
    [expenses, groupNames, iOwe, owedToMe, period],
  );

  const catKey = (analysis.topCategory?.category ?? "other") as ExpenseCategory;
  const catLabel = CATEGORY_CONFIG[catKey]?.label ?? "Other";

  return (
    <section
      className="glass-panel motion-surface p-5 sm:p-6"
      aria-label="Personal spending and settlement analysis"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-display text-xl font-semibold">
            <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-primary/15 text-primary">
              <Sparkles size={15} />
            </span>
            Your insights &amp; settle advice
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Real spending &amp; balance analysis across your groups
          </p>
        </div>

        <div
          role="group"
          aria-label="Analysis timeframe"
          className="theme-segments relative isolate inline-flex items-center rounded-full border border-border p-1"
        >
          <ElasticPill
            activeKey={period}
            className="bg-primary shadow-[0_0_20px_color-mix(in_srgb,var(--primary)_28%,transparent)]"
            radius={9999}
          />
          {PERIODS.map(({ id, label }) => {
            const active = period === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                data-pill-active={active ? "true" : undefined}
                onClick={() => setPeriod(id)}
                className={cn(
                  "relative h-8 rounded-full px-3.5 text-xs font-semibold transition-colors duration-200",
                  active
                    ? "text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {state === "loading" ? (
        <p className="mt-4 text-sm text-muted-foreground">Analyzing your expenses…</p>
      ) : state === "error" ? (
        <p className="mt-4 text-sm text-muted-foreground">Could not load insights right now.</p>
      ) : (
        <div className="mt-5 grid gap-4 lg:grid-cols-12 lg:items-center">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:col-span-7">
            <div className="rounded-2xl border border-border bg-[var(--surface-tint)] p-3.5">
              <p className="text-[11px] font-medium text-muted-foreground">
                {analysis.periodLabel} spend
              </p>
              <p className="mt-1 font-display text-lg font-semibold tabular-nums text-foreground">
                {formatCurrency(analysis.totalSpent)}
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                {analysis.expenseCount} expense{analysis.expenseCount === 1 ? "" : "s"}
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-[var(--surface-tint)] p-3.5">
              <p className="text-[11px] font-medium text-muted-foreground">Top category</p>
              {analysis.topCategory ? (
                <>
                  <p className="mt-1 flex items-center gap-1.5 font-display text-base font-semibold text-foreground truncate">
                    <span className="category-dot shrink-0" data-category={catKey} />
                    <span className="truncate">{catLabel}</span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                    {analysis.topCategory.sharePct}% · {formatCurrency(analysis.topCategory.amount)}
                  </p>
                </>
              ) : (
                <>
                  <p className="mt-1 font-display text-base font-semibold text-foreground">—</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">No spend yet</p>
                </>
              )}
            </div>

            <div className="col-span-2 sm:col-span-1 rounded-2xl border border-border bg-[var(--surface-tint)] p-3.5">
              <p className="text-[11px] font-medium text-muted-foreground">Settlement status</p>
              <p
                className={cn(
                  "mt-1 font-display text-base font-semibold tabular-nums",
                  analysis.chainCount > 0 || analysis.totalOwe > 0.005
                    ? "text-warning"
                    : "text-primary",
                )}
              >
                {analysis.chainCount > 0 ? (
                  <span className="inline-flex items-center gap-1">
                    <ArrowLeftRight size={14} /> {analysis.chainCount} chain
                    {analysis.chainCount === 1 ? "" : "s"}
                  </span>
                ) : analysis.openCount === 0 ? (
                  <span className="inline-flex items-center gap-1">
                    <CheckCircle2 size={14} /> All settled
                  </span>
                ) : (
                  `${analysis.openCount} open`
                )}
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground truncate">
                {analysis.topGroup ? `Led by ${analysis.topGroup.name}` : "No active group spend"}
              </p>
            </div>
          </div>

          <div className="flex flex-col justify-between gap-3 rounded-2xl border border-primary/20 bg-primary/10 p-4 lg:col-span-5">
            <div className="space-y-1.5 text-xs leading-relaxed text-foreground">
              {analysis.advice.map((line, i) => (
                <p key={i}>{line}</p>
              ))}
            </div>
            <div className="flex items-center justify-between gap-2 pt-1">
              <Link
                to="/app/settle"
                className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
              >
                Review Settle Up <ArrowRight size={13} />
              </Link>
              <span className="text-[10px] font-medium text-muted-foreground">
                Real data · no forecasts
              </span>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
