import { AlertTriangle } from "lucide-react";
import { formatINR, formatPct } from "@/lib/format";
import { TONE_CLASS, type CommitmentTone, type ProjectMoney } from "@/lib/finance";
import { cn } from "@/lib/utils";

/** Spent against budget. Anything past 100% is drawn as a hatched overrun, never hidden. */
export function UtilisationBar({ money, compact = false }: { money: Pick<ProjectMoney, "spent" | "budget" | "utilisation" | "overBudget" | "received">; compact?: boolean }) {
  const u = money.utilisation;
  if (u === null) return <span className="text-xs text-muted-foreground">No budget set</span>;
  const spentW = Math.min(u, 1) * 100;
  const receivedW = money.budget > 0 ? Math.min(money.received / money.budget, 1) * 100 : 0;
  return (
    <div className="space-y-1">
      <div
        className="relative h-2.5 w-full overflow-hidden rounded-full bg-muted"
        role="img"
        aria-label={`${formatPct(u)} of budget spent${money.overBudget ? ", over budget" : ""}`}
      >
        {/* money received so far: a lighter band behind the spend */}
        <div className="absolute inset-y-0 left-0 bg-primary/20" style={{ width: `${receivedW}%` }} />
        <div
          className={cn("absolute inset-y-0 left-0 rounded-full", money.overBudget ? "bg-status-delayed" : u > 0.9 ? "bg-status-at-risk" : "bg-primary")}
          style={{ width: `${spentW}%` }}
        />
        {money.overBudget && (
          <div
            className="absolute inset-y-0 right-0 w-1/5"
            style={{ backgroundImage: "repeating-linear-gradient(135deg, transparent 0 3px, rgb(255 255 255 / 0.55) 3px 6px)" }}
          />
        )}
      </div>
      <p className={cn("text-xs tabular-nums", money.overBudget ? "font-medium text-status-delayed" : "text-muted-foreground")}>
        {formatPct(u)} used
        {!compact && ` · ${formatINR(money.spent)} of ${formatINR(money.budget)}`}
        {money.overBudget && " · over budget"}
      </p>
    </div>
  );
}

export function SpendSplit({ rows }: { rows: { category: string; label: string; amount: number; share: number }[] }) {
  if (!rows.length) return <p className="text-sm text-muted-foreground">No spending recorded yet.</p>;
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.category} className="space-y-1">
          <div className="flex justify-between gap-2 text-sm">
            <span>{r.label}</span>
            <span className="tabular-nums text-muted-foreground">
              {formatINR(r.amount)} · {Math.round(r.share * 100)}%
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
            <div className="h-full rounded-full bg-primary/80" style={{ width: `${Math.max(r.share * 100, 2)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function ToneBadge({ tone, children }: { tone: CommitmentTone; children: React.ReactNode }) {
  return (
    <span className={cn("inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium", TONE_CLASS[tone])}>
      {children}
    </span>
  );
}

export function MoneyFlags({ money }: { money: Pick<ProjectMoney, "overBudget" | "spendingAhead" | "spent" | "budget" | "received"> }) {
  if (!money.overBudget && !money.spendingAhead) return null;
  return (
    <div className="space-y-1.5">
      {money.overBudget && (
        <p className="flex items-start gap-2 rounded-md border border-status-delayed/30 bg-status-delayed/5 p-2 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-status-delayed" aria-hidden />
          Spending is {formatINR(money.spent - money.budget)} over the approved budget. Agree a revised budget with the donor.
        </p>
      )}
      {money.spendingAhead && !money.overBudget && (
        <p className="flex items-start gap-2 rounded-md border border-status-at-risk/30 bg-status-at-risk/5 p-2 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-status-at-risk" aria-hidden />
          {formatINR(money.spent - money.received)} has been spent ahead of money received. Follow up on pending donor funds.
        </p>
      )}
    </div>
  );
}

export function StatTile({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "warn" | "bad" }) {
  return (
    <div className="min-w-0 rounded-lg border bg-card p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("mt-0.5 text-lg font-semibold tabular-nums [overflow-wrap:anywhere]", tone === "bad" && "text-status-delayed", tone === "warn" && "text-status-at-risk")}>
        {value}
      </p>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
